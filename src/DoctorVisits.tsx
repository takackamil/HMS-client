import { useEffect, useRef, useState } from 'react'
import { ApiError, errorMessage } from './api'
import type { ApiRequest } from './api'
import { Field, Notice, fieldText, submitForm, useTask } from './ui'

type Patient = { id: number; displayName: string; kind?: 'registered' | 'unregistered' }
type Medication = { id: number; name: string }
type Visit = { issuedDate: string; doctorDisplayName: string; note: string | null; medication: Medication | null }
type VisitContext = { lastVisit: Visit | null; medications: Medication[] }

function patientPath(patient: Patient) {
  const collection = patient.kind === 'unregistered' ? '/doctor/unregistered-patients/' : '/doctor/patients/'
  return collection + patient.id
}

const localZone = new Intl.DateTimeFormat().resolvedOptions().timeZone
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' })

function appointmentInstant(value: string) {
  const local = new Date(value)
  if (!Number.isFinite(local.getTime()) || local.getTime() <= Date.now()) {
    throw new Error('Choose a follow-up appointment in the future.')
  }
  const time = String(local.getHours()).padStart(2, '0') + ':' + String(local.getMinutes()).padStart(2, '0')
  if (value.slice(11, 16) !== time) {
    throw new Error('This local time does not exist due to a clock change. Choose a different time.')
  }
  return local.toISOString()
}

function VisitEditor({ api, patient, context, onSaved, onSaving }: {
  api: ApiRequest; patient: Patient | 'new'; context: VisitContext;
  onSaved: (visit: Visit, scheduled: boolean) => void; onSaving: (saving: boolean) => void
}) {
  const save = useTask()
  const latest = context.lastVisit
  const retry = useRef<{ payload: string; requestId: string } | null>(null)
  const reportForm = useRef<HTMLFormElement>(null)
  const isNew = patient === 'new'
  const hasDashboard = !isNew && patient.kind !== 'unregistered'

  useEffect(() => {
    const clearReport = () => reportForm.current?.reset()
    window.addEventListener('pagehide', clearReport)
    return () => window.removeEventListener('pagehide', clearReport)
  }, [])

  return <>
    {!isNew && <section className="last-visit" aria-labelledby="last-visit-title">
      <h3 id="last-visit-title">Last visit</h3>
      {latest ? <>
        <p className="hint"><time dateTime={latest.issuedDate}>{dateFormat.format(new Date(latest.issuedDate + 'T00:00:00Z'))}</time>
          {' · '}{latest.doctorDisplayName}</p>
        <dl className="visit-details">
          <dt>Doctor’s note</dt>
          <dd className="visit-note">{latest.note ?? 'No note recorded.'}</dd>
          <dt>Prescribed medication</dt>
          <dd>{latest.medication?.name ?? 'None prescribed.'}</dd>
        </dl>
      </> : <p className="hint">No previous visit is recorded.</p>}
    </section>}
    <h3 id="report-title">New report</h3>
    <Notice message={save.error} />
    <form ref={reportForm} method="post" autoComplete="off" className="visit-report" aria-labelledby="report-title" onSubmit={event => {
      const form = event.currentTarget
      const data = submitForm(event)
      onSaving(true)
      void save.run(async () => {
        const note = fieldText(data, 'note').trim()
        if (!note) throw new Error('Enter a report for this visit.')
        const medication = fieldText(data, 'medication')
        const followUp = fieldText(data, 'followUp')
        const name = fieldText(data, 'patientName').trim()
        const surname = fieldText(data, 'patientSurname').trim()
        const governmentIdNumber = fieldText(data, 'patientGovernmentId').trim()
        if (isNew && (!name || !surname)) throw new Error('Enter the patient’s name and surname.')
        const body = {
          note,
          medicationId: medication ? Number(medication) : null,
          followUpAt: followUp ? appointmentInstant(followUp) : null,
          ...(isNew ? { patient: { name, surname, ...(governmentIdNumber && { governmentIdNumber }) } } : {}),
        }
        const payload = JSON.stringify(body)
        if (retry.current?.payload !== payload) retry.current = { payload, requestId: crypto.randomUUID() }
        const visit = await api<Visit>(isNew ? '/doctor/unregistered-patients/visits' : patientPath(patient) + '/visits', 'POST', {
          ...body, requestId: retry.current.requestId,
        })
        retry.current = null
        form.reset()
        onSaved(visit, Boolean(followUp))
      }).finally(() => onSaving(false))
    }}>
      <fieldset disabled={save.busy}>
        {isNew && <div className="pair">
          <Field label="Name" name="patientName" required maxLength={120} />
          <Field label="Surname" name="patientSurname" required maxLength={120} />
        </div>}
        {isNew && <Field label="Government ID number (optional)" name="patientGovernmentId" type="text"
          autoComplete="off" spellCheck={false} maxLength={128} />}
        <div className="field">
          <label htmlFor="note">Doctor’s report</label>
          <textarea id="note" name="note" rows={6} maxLength={4000} required />
        </div>
        <div className="field">
          <label htmlFor="medication">Prescribed medication (optional)</label>
          <select id="medication" name="medication">
            <option value="">None</option>
            {context.medications.map(medication => <option key={medication.id} value={medication.id}>{medication.name}</option>)}
          </select>
          {!context.medications.length && <p className="hint">No medications are available in the catalog.</p>}
        </div>
        <Field name="followUp" label="Follow-up appointment (optional)" type="datetime-local"
          hint={'Enter the time in ' + localZone + '. ' + (hasDashboard
            ? 'The scheduled day will appear on the patient’s calendar.'
            : 'Provide the appointment details to the patient directly.')} />
        <button className="primary">{save.busy ? 'Saving visit…' : 'Save visit'}</button>
      </fieldset>
    </form>
  </>
}

export default function DoctorVisits({ api }: { api: ApiRequest }) {
  const lookup = useTask()
  const lookupForm = useRef<HTMLFormElement>(null)
  const [results, setResults] = useState<Patient[] | null>(null)
  const [patient, setPatient] = useState<Patient | 'new' | null>(null)
  const [context, setContext] = useState<VisitContext | null>(null)
  const [contextError, setContextError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const clearLookup = () => lookupForm.current?.reset()
    window.addEventListener('pagehide', clearLookup)
    return () => window.removeEventListener('pagehide', clearLookup)
  }, [])

  useEffect(() => {
    if (!patient) return
    let active = true
    const request = patient === 'new'
      ? api<{ medications: Medication[] }>('/doctor/medications').then(({ medications }) => ({ lastVisit: null, medications }))
      : api<VisitContext>(patientPath(patient) + '/visit-context')
    void request.then(data => {
      if (active) setContext(data)
    }).catch(error => {
      if (!active) return
      if (error instanceof ApiError && error.status === 403 &&
          error.message === 'Recent patient identity confirmation is required for this session') {
        setContextError('This server still uses the previous patient confirmation workflow. A server update is required to open this record.')
      } else if (patient === 'new' && error instanceof ApiError && error.status === 404) {
        setContextError('Recording visits without a patient account requires a server update.')
      } else {
        setContextError(errorMessage(error))
      }
    })
    return () => { active = false }
  }, [api, patient, attempt])

  useEffect(() => {
    if (patient) heading.current?.focus()
  }, [patient])

  return <section aria-labelledby="doctor-visits-title">
    <h1 id="doctor-visits-title">Record a patient visit</h1>
    {!patient ? <section className="panel doctor-panel" aria-labelledby="lookup-title">
      <h2 id="lookup-title">Find a patient</h2>
      <p className="hint">Enter at least one of the patient’s name, surname, or government ID number.</p>
      <Notice message={lookup.error} />
      <form method="post" autoComplete="off" ref={lookupForm} className="visit-report" onSubmit={event => {
        const form = event.currentTarget
        const data = submitForm(event)
        void lookup.run(async () => {
          setResults(null)
          const name = fieldText(data, 'name').trim()
          const surname = fieldText(data, 'surname').trim()
          const governmentIdNumber = fieldText(data, 'governmentIdNumber').trim()
          if (!name && !surname && !governmentIdNumber) {
            throw new Error('Enter at least one search field.')
          }
          try {
            const response = await api<{ patients: Patient[] }>('/doctor/patients/lookup', 'POST', {
              ...(name && { name }),
              ...(surname && { surname }),
              ...(governmentIdNumber && { governmentIdNumber }),
            })
            setResults(response.patients)
          } catch (error) {
            if (error instanceof ApiError && error.status === 404) throw new Error('Patient lookup is currently unavailable.')
            if (error instanceof ApiError && error.status === 400 &&
                /^(name|surname|governmentIdNumber) must be a string$/.test(error.message)) {
              throw new Error('This server still requires all three fields for patient lookup.')
            }
            throw error
          } finally {
            form.reset()
          }
        })
      }}>
        <fieldset disabled={lookup.busy}>
          <div className="pair">
            <Field label="Name" name="name" maxLength={120} />
            <Field label="Surname" name="surname" maxLength={120} />
          </div>
          <Field label="Government ID number" name="governmentIdNumber" type="text" autoComplete="off" spellCheck={false} maxLength={128} />
          <button className="primary">{lookup.busy ? 'Searching…' : 'Find patient'}</button>
        </fieldset>
      </form>
      <button type="button" className="outline unregistered-visit" disabled={lookup.busy} onClick={() => {
        setResults(null)
        setPatient('new')
      }}>Record visit without an account</button>
      {results?.length === 0 && <p className="lookup-results" role="status">No patient matched those details.</p>}
      {!!results?.length && <ul className="lookup-results">
        {results.map(match => <li key={patientPath(match)}>
          <span>{match.displayName} · {match.kind === 'unregistered' ? 'Unregistered record' : 'Patient'} #{match.id}</span>
          <button type="button" className="outline" aria-label={'Select ' + match.displayName + ', patient ' + match.id}
            onClick={() => { setPatient(match); setResults(null) }}>Select patient</button>
        </li>)}
      </ul>}
    </section> : <section className="panel doctor-panel" aria-labelledby="selected-patient">
      <div className="editor-heading">
        <h2 id="selected-patient" tabIndex={-1} ref={heading}>
          {patient === 'new' ? 'Visit without a patient account' : patient.displayName}
        </h2>
        <button type="button" className="outline" disabled={saving} onClick={() => {
          setPatient(null)
          setContext(null)
          setContextError('')
          setNotice('')
        }}>{patient === 'new' ? 'Back to patient search' : 'Change patient'}</button>
      </div>
      {!context && !contextError && <p role="status">{patient === 'new' ? 'Loading medication catalog…' : 'Loading patient history…'}</p>}
      <Notice message={contextError} />
      {contextError && <button type="button" className="outline" onClick={() => {
        setContextError('')
        setAttempt(value => value + 1)
      }}>Retry</button>}
      <Notice message={notice} kind="success" />
      {context && !(patient === 'new' && notice) && <VisitEditor api={api} patient={patient} context={context} onSaving={setSaving} onSaved={(visit, scheduled) => {
        setContext({ ...context, lastVisit: visit })
        setNotice(scheduled ? 'Visit saved and follow-up appointment scheduled.' : 'Visit saved.')
      }} />}
    </section>}
  </section>
}
