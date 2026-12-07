import { useEffect, useRef, useState } from 'react'
import { ApiError, errorMessage } from './api'
import type { ApiRequest } from './api'
import { appointmentTimestamp, quarterHourTimes, schedulingFormat, schedulingZone } from './scheduling'
import { Field, Notice, fieldText, submitForm, useTask } from './ui'

type PatientKind = 'registered' | 'unregistered'
type Patient = { id: number; displayName: string; kind: PatientKind }
type Doctor = { id: number; displayName: string }
type Medication = { id: number; name: string }
type Report = { issuedDate: string; doctorDisplayName: string; note: string | null; medication: Medication | null }
type RecordPage = { records: Report[]; nextBefore: number | null }
type Appointment = { id: number; kind: PatientKind; patientId: number; doctorId: number; scheduledAt: string; status: string }
type DoctorAvailability = { date: string; schedulingTimezone: string; bookedTimes: string[] }
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })

const patientKey = (patient: Patient) => patient.kind + '/' + patient.id
const kindLabel = (kind: PatientKind) => kind === 'registered' ? 'Registered' : 'Unregistered'

function useReceptionResource<T>(api: ApiRequest, path: string) {
  const [data, setData] = useState<T | null>(null)
  const { busy, error, run } = useTask()
  const load = () => run(async () => setData(await api<T>(path)))
  useEffect(() => {
    void run(async () => setData(await api<T>(path)))
  }, [api, path, run])
  return { data, busy, error, load }
}

function PatientIntake({ api, onSelect }: { api: ApiRequest; onSelect: (patient: Patient, created?: boolean) => void }) {
  const task = useTask()
  const formRef = useRef<HTMLFormElement>(null)
  const [creating, setCreating] = useState(false)
  const [results, setResults] = useState<Patient[] | null>(null)

  useEffect(() => {
    const clearForm = () => formRef.current?.reset()
    window.addEventListener('pagehide', clearForm)
    return () => window.removeEventListener('pagehide', clearForm)
  }, [])

  return <section className="panel" aria-labelledby="reception-intake">
    <div className="editor-heading">
      <h2 id="reception-intake">{creating ? 'Create a patient' : 'Find a patient'}</h2>
      <button type="button" className="outline" disabled={task.busy} onClick={() => {
        setCreating(!creating)
        setResults(null)
      }}>{creating ? 'Back to search' : 'Create patient'}</button>
    </div>
    <p className="hint">{creating
      ? 'Create an unregistered clinical record for a patient without a login account.'
      : 'Enter a name, surname, government ID number, or any combination.'}</p>
    <form method="post" autoComplete="off" ref={formRef} className="visit-report" onSubmit={event => {
      const form = event.currentTarget
      const data = submitForm(event)
      void task.run(async () => {
        setResults(null)
        const name = fieldText(data, 'receptionName').trim()
        const surname = fieldText(data, 'receptionSurname').trim()
        const governmentIdNumber = fieldText(data, 'receptionGovernmentId').trim()
        if (creating && (!name || !surname)) throw new Error('Enter the patient’s name and surname.')
        if (!name && !surname && !governmentIdNumber) throw new Error('Enter at least one search field.')
        const body = {
          ...(name && { name }),
          ...(surname && { surname }),
          ...(governmentIdNumber && { governmentIdNumber }),
        }
        if (creating) {
          const patient = await api<Patient>('/reception/patients', 'POST', body)
          form.reset()
          setCreating(false)
          onSelect(patient, true)
        } else {
          const response = await api<{ patients: Patient[] }>('/reception/patients/lookup', 'POST', body)
          setResults(response.patients)
        }
      })
    }}>
      <fieldset disabled={task.busy}>
        <div className="pair">
          <Field name="receptionName" label="Name" required={creating} maxLength={120} />
          <Field name="receptionSurname" label="Surname" required={creating} maxLength={120} />
        </div>
        <Field name="receptionGovernmentId" label={creating ? 'Government ID number (optional)' : 'Government ID number'}
          type="text" autoComplete="off" spellCheck={false} maxLength={128} />
        <button className="primary">{task.busy ? (creating ? 'Creating…' : 'Searching…') : creating ? 'Save patient' : 'Search'}</button>
      </fieldset>
    </form>
    <Notice message={task.error} />
    {results?.length === 0 && <p className="lookup-results" role="status">No patient matched those details.</p>}
    {!!results?.length && <ul className="lookup-results">
      {results.map(patient => <li key={patientKey(patient)}>
        <div><strong>{patient.displayName}</strong><p className="hint">{kindLabel(patient.kind)} · #{patient.id}</p></div>
        <button type="button" className="outline"
          aria-label={'Select ' + patient.displayName + ', ' + kindLabel(patient.kind) + ', record ' + patient.id}
          onClick={() => { formRef.current?.reset(); setResults(null); onSelect(patient) }}>Select patient</button>
      </li>)}
    </ul>}
  </section>
}

function ScheduleAppointment({ api, patient, onBusy }: { api: ApiRequest; patient: Patient; onBusy: (busy: boolean) => void }) {
  const doctors = useReceptionResource<{ doctors: Doctor[] }>(api, '/reception/doctors')
  const save = useTask()
  const [doctorId, setDoctorId] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [availability, setAvailability] = useState<DoctorAvailability | null>(null)
  const [availabilityError, setAvailabilityError] = useState('')
  const [confirmed, setConfirmed] = useState<{ id: number; doctorName: string; time: string; timezone: string } | null>(null)
  const canCheck = Boolean(doctorId && date)

  function refreshAvailability() {
    setTime('')
    setAvailability(null)
    setAvailabilityError('')
    setAttempt(value => value + 1)
  }

  useEffect(() => {
    if (!doctorId || !date) return
    let active = true
    const path = '/reception/doctors/' + encodeURIComponent(doctorId) + '/availability?date=' + encodeURIComponent(date)
    void api<DoctorAvailability>(path).then(data => {
      if (!active) return
      if (data?.date !== date || typeof data.schedulingTimezone !== 'string' || !data.schedulingTimezone.trim() ||
          !Array.isArray(data.bookedTimes) || data.bookedTimes.some(time => !quarterHourTimes.includes(time))) {
        throw new Error('The server returned invalid appointment availability.')
      }
      schedulingFormat(data.schedulingTimezone)
      setAvailability(data)
    }).catch(error => {
      if (!active) return
      setAvailabilityError(error instanceof ApiError && error.status === 404
        ? 'Doctor availability is unavailable on this server.'
        : errorMessage(error))
    })
    return () => { active = false }
  }, [api, doctorId, date, attempt])

  return <section aria-labelledby="reception-schedule">
    <h3 id="reception-schedule">Schedule an appointment</h3>
    <Notice message={doctors.error} />
    {doctors.error && <button type="button" className="outline" onClick={() => void doctors.load()}>Retry doctors</button>}
    {!doctors.data && !doctors.error && <p className="hint" role="status">Loading doctors…</p>}
    {doctors.data?.doctors.length === 0 && <p className="hint">No doctors are available.</p>}
    <Notice message={save.error} />
    {confirmed && <div className="notice success" role="status">
      <strong>Appointment confirmed</strong>
      <p>{confirmed.doctorName} · {confirmed.time} ({confirmed.timezone})</p>
      <p className="hint">Appointment #{confirmed.id}</p>
    </div>}
    {!!doctors.data?.doctors.length && <form method="post" className="visit-report" onSubmit={event => {
      const data = submitForm(event)
      void save.run(async () => {
        onBusy(true)
        try {
          setConfirmed(null)
          const doctor = doctors.data?.doctors.find(item => String(item.id) === fieldText(data, 'receptionDoctor'))
          if (!doctor) throw new Error('Select a doctor.')
          if (!availability || availability.date !== date) throw new Error('Check the doctor’s availability before booking.')
          if (!quarterHourTimes.includes(time)) throw new Error('Select an appointment time in 15-minute increments.')
          if (availability.bookedTimes.includes(time)) throw new Error('That time is already booked. Choose another time.')
          const appointment = await api<Appointment>('/reception/visits', 'POST', {
            kind: patient.kind,
            patientId: patient.id,
            doctorId: doctor.id,
            scheduledAt: appointmentTimestamp(date + 'T' + time, availability.schedulingTimezone),
          })
          setConfirmed({
            id: appointment.id,
            doctorName: doctor.displayName,
            time: schedulingFormat(availability.schedulingTimezone).format(new Date(appointment.scheduledAt)),
            timezone: availability.schedulingTimezone,
          })
          refreshAvailability()
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) refreshAvailability()
          throw error
        } finally {
          onBusy(false)
        }
      })
    }}>
      <fieldset disabled={save.busy}>
        <div className="field">
          <label htmlFor="receptionDoctor">Doctor</label>
          <select id="receptionDoctor" name="receptionDoctor" value={doctorId} required onChange={event => {
            setDoctorId(event.target.value)
            refreshAvailability()
          }}>
            <option value="" disabled>Select a doctor</option>
            {doctors.data.doctors.map(doctor => <option key={doctor.id} value={doctor.id}>{doctor.displayName} · #{doctor.id}</option>)}
          </select>
        </div>
        <div className="pair">
          <Field name="receptionDate" label="Appointment date" type="date" value={date} required onChange={event => {
            setDate(event.target.value)
            refreshAvailability()
          }} />
          <div className="field">
            <label htmlFor="receptionTime">Appointment time (24-hour)</label>
            <select id="receptionTime" name="receptionTime" value={time} required disabled={!availability}
              onChange={event => setTime(event.target.value)} aria-describedby="reception-timezone">
              <option value="" disabled>Select a time</option>
              {quarterHourTimes.map(slot => {
                const booked = availability?.bookedTimes.includes(slot)
                return <option key={slot} value={slot} disabled={booked}>{slot}{booked ? ' — Booked' : ''}</option>
              })}
            </select>
          </div>
        </div>
        <p id="reception-timezone" className="hint">Hospital timezone: {availability?.schedulingTimezone ?? schedulingZone}. Booked times are unavailable.</p>
        {!canCheck && <p className="hint">Select a doctor and date to check available times.</p>}
        {canCheck && !availability && !availabilityError && <p className="hint" role="status">Checking doctor availability…</p>}
        <Notice message={availabilityError} />
        {availabilityError && <button type="button" className="outline" onClick={refreshAvailability}>Retry availability</button>}
        <button className="primary" disabled={!availability || !time || save.busy}>{save.busy ? 'Scheduling…' : 'Schedule appointment'}</button>
      </fieldset>
    </form>}
  </section>
}

function ClinicalRecords({ api, patient }: { api: ApiRequest; patient: Patient }) {
  const [page, setPage] = useState<RecordPage | null>(null)
  const { busy, error, run } = useTask()
  const path = '/reception/patients/' + patientKey(patient) + '/records'
  useEffect(() => {
    void run(async () => setPage(await api<RecordPage>(path)))
  }, [api, path, run])

  function loadOlder() {
    void run(async () => {
      const cursor = page?.nextBefore
      const next = await api<RecordPage>(path + (cursor == null ? '' : '?before=' + encodeURIComponent(cursor)))
      setPage({ records: [...(page?.records ?? []), ...next.records], nextBefore: next.nextBefore })
    })
  }

  return <section className="reception-records" aria-labelledby="reception-records">
    <h3 id="reception-records">Clinical reports</h3>
    <Notice message={error} />
    {(!page && !error || busy) && <p className="hint" role="status">Loading reports…</p>}
    {page?.records.length === 0 && <p className="hint">No clinical reports recorded.</p>}
    {!!page?.records.length && <ol className="reception-report-list">
      {page.records.map((record, index) => <li key={index}>
        <article className="last-visit">
          <h4><time dateTime={record.issuedDate}>{dateFormat.format(new Date(record.issuedDate + 'T00:00:00Z'))}</time>
            {' · '}{record.doctorDisplayName}</h4>
          <dl className="visit-details">
            <dt>Doctor’s note</dt><dd className="visit-note">{record.note ?? 'No note recorded.'}</dd>
            <dt>Medication</dt><dd>{record.medication?.name ?? 'None prescribed.'}</dd>
          </dl>
        </article>
      </li>)}
    </ol>}
    {(page?.nextBefore != null || error) && <button type="button" className="outline" disabled={busy} onClick={loadOlder}>
      {error ? 'Retry reports' : 'Load older reports'}
    </button>}
  </section>
}

export default function Reception({ api }: { api: ApiRequest }) {
  const [patient, setPatient] = useState<Patient | null>(null)
  const [created, setCreated] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  const patientHeading = useRef<HTMLHeadingElement>(null)
  const medications = useReceptionResource<{ medications: Medication[] }>(api, '/reception/medications')

  useEffect(() => {
    if (patient) patientHeading.current?.focus()
  }, [patient])

  return <section className="reception-workspace" aria-labelledby="reception-title">
    <h1 id="reception-title">Reception</h1>
    <div className="reception-layout">
      <div className="reception-column">
        {!patient ? <PatientIntake api={api} onSelect={(next, isNew) => {
          setPatient(next)
          setCreated(Boolean(isNew))
        }} /> : <section className="panel" aria-labelledby="reception-selected" key={patientKey(patient)}>
          <div className="editor-heading">
            <div>
              <h2 id="reception-selected" tabIndex={-1} ref={patientHeading}>{patient.displayName}</h2>
              <p className="hint">{kindLabel(patient.kind)} · #{patient.id}</p>
            </div>
            <button type="button" className="outline" disabled={scheduling} onClick={() => {
              setPatient(null)
              setCreated(false)
            }}>Change patient</button>
          </div>
          <Notice message={created ? 'Patient record created.' : ''} kind="success" />
          <ScheduleAppointment api={api} patient={patient} onBusy={setScheduling} />
          <ClinicalRecords api={api} patient={patient} />
        </section>}
      </div>
      <section className="panel" aria-labelledby="reception-medications">
        <h2 id="reception-medications">Medication catalog</h2>
        <Notice message={medications.error} />
        {medications.error && <button type="button" className="outline" onClick={() => void medications.load()}>Retry medications</button>}
        {!medications.data && !medications.error && <p className="hint" role="status">Loading medications…</p>}
        {medications.data?.medications.length === 0 && <p className="hint">No medications in the catalog.</p>}
        {!!medications.data?.medications.length && <ul className="reception-catalog">
          {medications.data.medications.map(item => <li key={item.id}>{item.name}</li>)}
        </ul>}
      </section>
    </div>
  </section>
}
