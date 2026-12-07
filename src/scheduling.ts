export const schedulingZone = import.meta.env.VITE_HMS_SCHEDULING_TIMEZONE?.trim() || 'UTC'

export const quarterHourTimes = Array.from({ length: 96 }, (_, index) => {
  const hour = String(Math.floor(index / 4)).padStart(2, '0')
  const minute = String(index % 4 * 15).padStart(2, '0')
  return hour + ':' + minute
})

export function schedulingFormat(timeZone = schedulingZone) {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23', timeZone,
  })
}

export function appointmentTimestamp(value: string, timeZone = schedulingZone) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Enter an appointment date and time.')
  const wallTime = Date.parse(value + ':00Z')
  if (!Number.isFinite(wallTime)) throw new Error('Enter a valid appointment date and time.')
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset',
  })

  function partsAt(instant: number) {
    return Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]))
  }

  // Sample offsets on both sides of a clock change, then verify each candidate round-trips.
  const offsets = new Set([-86400000, 0, 86400000].map(delta =>
    partsAt(wallTime + delta).timeZoneName.replace('GMT', '').replace('−', '-') || '+00:00'
  ))
  const matches = [...offsets].flatMap(offset => {
    const instant = Date.parse(value + ':00' + offset)
    if (!Number.isFinite(instant)) return []
    const parts = partsAt(instant)
    const local = parts.year.padStart(4, '0') + '-' + parts.month + '-' + parts.day +
      'T' + parts.hour + ':' + parts.minute
    return local === value ? [{ instant, offset }] : []
  }).sort((a, b) => a.instant - b.instant)

  if (!matches.length) throw new Error('This local time does not exist in ' + timeZone + '. Choose another time.')
  const match = matches.find(candidate => candidate.instant > Date.now())
  if (!match) throw new Error('Choose an appointment in the future.')
  return value + ':00' + match.offset
}
