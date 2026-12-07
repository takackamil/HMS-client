import { useEffect, useId, useState } from 'react'
import { ApiError, errorMessage } from './api'
import type { ApiRequest } from './api'
import { schedulingZone } from './scheduling'
import { Notice } from './ui'

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const monthFormat = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dayFormat = new Intl.DateTimeFormat('en', { dateStyle: 'full', timeZone: 'UTC' })
const twoDigits = (value: number) => String(value).padStart(2, '0')
const monthKey = (date: Date) => date.getUTCFullYear() + '-' + twoDigits(date.getUTCMonth() + 1)

type CalendarRole = 'patient' | 'doctor'
type Appointment = { id: number; date: string; scheduledAt: string; counterpartDisplayName: string }
type Appointments = { schedulingTimezone: string; appointments: Appointment[] }
type MonthResult = {
  month: string
  dates?: Map<string, Appointment[]>
  timeFormat?: Intl.DateTimeFormat
  timezone?: string
  error?: string
  unavailable?: boolean
}

function currentDateKey(zone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date())
    const part = (type: string) => parts.find(item => item.type === type)?.value
    return part('year') + '-' + part('month') + '-' + part('day')
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

async function loadMonth(api: ApiRequest, role: CalendarRole, key: string, daysInMonth: number): Promise<MonthResult> {
  const validDay = (date: unknown): date is string => typeof date === 'string' &&
    date.startsWith(key + '-') && /^\d{4}-\d{2}-(0[1-9]|[12]\d|3[01])$/.test(date) &&
    Number(date.slice(-2)) <= daysInMonth
  const dates = new Map<string, Appointment[]>()
  let data: Appointments
  try {
    data = await api<Appointments>('/' + role + '/appointments?month=' + key)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error
    if (role === 'doctor') return { month: key, unavailable: true }
    const legacy = await api<{ dates: string[] }>('/patient/visit-days?month=' + key)
    if (!Array.isArray(legacy?.dates) || legacy.dates.some(date => !validDay(date))) {
      throw new Error('The server returned an invalid visit calendar.')
    }
    legacy.dates.forEach(date => dates.set(date, []))
    return { month: key, dates }
  }

  if (!Array.isArray(data?.appointments) || typeof data.schedulingTimezone !== 'string' ||
      data.appointments.some(appointment => !appointment || !validDay(appointment.date) ||
        typeof appointment.counterpartDisplayName !== 'string' ||
        typeof appointment.scheduledAt !== 'string' ||
        !/(Z|[+-]\d{2}:\d{2})$/i.test(appointment.scheduledAt) ||
        !Number.isFinite(Date.parse(appointment.scheduledAt)))) {
    throw new Error('The server returned an invalid visit calendar.')
  }
  const timeFormat = new Intl.DateTimeFormat('en', {
    timeZone: data.schedulingTimezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  for (const appointment of data.appointments) {
    const day = dates.get(appointment.date)
    if (day) day.push(appointment)
    else dates.set(appointment.date, [appointment])
  }
  dates.forEach(day => day.sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)))
  return { month: key, dates, timeFormat, timezone: data.schedulingTimezone }
}

export default function AppointmentCalendar({ api, role }: { api: ApiRequest; role: CalendarRole }) {
  const id = useId()
  const [month, setMonth] = useState(() => new Date(currentDateKey(schedulingZone).slice(0, 7) + '-01T00:00:00Z'))
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<MonthResult | null>(null)
  const [previewDay, setPreviewDay] = useState<string | null>(null)
  const [pinnedDay, setPinnedDay] = useState<string | null>(null)
  const key = monthKey(month)
  const current = result?.month === key ? result : null
  const daysInMonth = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate()
  const offset = (month.getUTCDay() + 6) % 7
  const weeks = Math.ceil((offset + daysInMonth) / 7)
  const today = currentDateKey(current?.timezone ?? schedulingZone)
  const selectedDay = previewDay ?? pinnedDay
  const appointments = selectedDay ? current?.dates?.get(selectedDay) : undefined

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setAttempt(value => value + 1)
    }
    const timer = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  useEffect(() => {
    let active = true
    void loadMonth(api, role, key, daysInMonth).then(data => {
      if (active) setResult(data)
    }).catch(error => {
      if (!active) return
      setResult(error instanceof ApiError && error.status === 404
        ? { month: key, unavailable: true }
        : { month: key, error: errorMessage(error) })
    })
    return () => { active = false }
  }, [api, role, key, attempt, daysInMonth])

  function closeDetails() {
    setPreviewDay(null)
    setPinnedDay(null)
  }

  function moveMonth(amount: number) {
    closeDetails()
    setResult(null)
    setMonth(date => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1)))
  }

  return <section className="panel visit-calendar" aria-labelledby={id + '-title'}
    onMouseLeave={() => setPreviewDay(null)}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setPreviewDay(null)
    }}
    onKeyDown={event => {
      if (event.key === 'Escape') closeDetails()
    }}>
    <h2 id={id + '-title'}>{role === 'doctor' ? 'Doctor schedule' : 'Doctor visits'}</h2>
    <div className="calendar-toolbar">
      <button type="button" className="outline" aria-label="Previous month" onClick={() => moveMonth(-1)}>‹</button>
      <h3 id={id + '-month'} aria-live="polite">{monthFormat.format(month)}</h3>
      <button type="button" className="outline" aria-label="Next month" onClick={() => moveMonth(1)}>›</button>
    </div>
    <table className="calendar-grid" aria-labelledby={id + '-title ' + id + '-month'}>
      <thead><tr>{weekdays.map(day =>
        <th key={day} scope="col" aria-label={day}>{day.slice(0, 3)}</th>
      )}</tr></thead>
      <tbody>{Array.from({ length: weeks }, (_, week) => <tr key={week}>
        {weekdays.map((weekday, index) => {
          const day = week * 7 + index - offset + 1
          if (day < 1 || day > daysInMonth) return <td key={weekday} />
          const date = key + '-' + twoDigits(day)
          const planned = current?.dates?.get(date)
          const isToday = date === today ? 'date' : undefined
          const label = dayFormat.format(new Date(date + 'T00:00:00Z'))
          const marker = <span aria-hidden="true">{day}{planned && <span className="visit-dot" />}</span>

          return <td key={weekday}>{planned?.length ? <button type="button" className="calendar-day visit-planned"
            aria-label={label + ', ' + planned.length + (planned.length === 1 ? ' planned visit' : ' planned visits')}
            aria-current={isToday} aria-expanded={selectedDay === date} aria-controls={id + '-details'}
            onMouseEnter={() => setPreviewDay(date)} onFocus={() => setPreviewDay(date)}
            onClick={() => {
              setPreviewDay(null)
              setPinnedDay(previous => previous === date ? null : date)
            }}>
            {marker}
          </button> : <time dateTime={date} aria-current={isToday} className={'calendar-day' + (planned ? ' visit-planned' : '')}>
            {marker}
            <span className="visually-hidden">{label}{planned ? ', planned doctor visit' : ''}</span>
          </time>}</td>
        })}
      </tr>)}</tbody>
    </table>
    <div id={id + '-details'} className="calendar-appointments" aria-live="polite" hidden={!appointments?.length}>
      {selectedDay && !!appointments?.length && <div>
        <h3>{dayFormat.format(new Date(selectedDay + 'T00:00:00Z'))}</h3>
        <p className="hint">Hospital timezone · {current?.timezone}</p>
        <ul aria-label={role === 'doctor' ? 'Patient appointments' : 'Doctor appointments'}>
          {appointments.map(appointment => <li key={appointment.id}>
            <time dateTime={appointment.scheduledAt}>{current?.timeFormat?.format(new Date(appointment.scheduledAt))}</time>
            <span>{appointment.counterpartDisplayName}</span>
          </li>)}
        </ul>
      </div>}
    </div>
    <div className="calendar-status">
      {!current && <p className="hint" role="status">Loading planned visits…</p>}
      {current?.unavailable && <p className="hint" role="status">Visit data is currently unavailable.</p>}
      <Notice message={current?.error ?? ''} />
      {(current?.error || current?.unavailable) && <button type="button" className="outline" onClick={() => {
        setResult(null)
        setAttempt(value => value + 1)
      }}>Retry visits</button>}
      {current?.dates && <p className="hint" role="status">{current.dates.size
        ? <><span className="visit-dot" aria-hidden="true" /> {current.timeFormat
          ? 'Hover, focus, or tap a green day to see appointments.'
          : 'Planned visit. Appointment details are currently unavailable.'}</>
        : 'No planned doctor visits this month.'}</p>}
    </div>
  </section>
}
