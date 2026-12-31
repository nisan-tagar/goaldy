/** Calendar days in Asia/Jerusalem, whatever zone the process runs in. A day is `YYYY-MM-DD`. */

const ZONE = 'Asia/Jerusalem'
const DAY_MS = 86_400_000

const dayFormat = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
const offsetFormat = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, timeZoneName: 'longOffset' })

/** YYYY-MM-DD of that instant in Asia/Jerusalem. */
export function jerusalemDay(at: Date | string): string {
  const parts = dayFormat.formatToParts(typeof at === 'string' ? new Date(at) : at)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

/** The zone's offset from UTC at an instant, in milliseconds ("GMT+02:00" is 7,200,000). */
function offsetAt(t: number): number {
  const name = offsetFormat.formatToParts(new Date(t)).find((p) => p.type === 'timeZoneName')!.value
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name)
  if (!m) return 0
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000
}

const utcMidnight = (day: string): number => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return Date.UTC(y, m - 1, d)
}

const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10)

/** The instant 00:00 Asia/Jerusalem begins that day. */
export function jerusalemMidnight(day: string): Date {
  const utc = utcMidnight(day)
  let t = utc - offsetAt(utc)
  // The offset at the result can differ from the one at UTC midnight across a summer-time switch.
  const corrected = utc - offsetAt(t)
  if (corrected !== t) t = corrected
  return new Date(t)
}

export function addDays(day: string, n: number): string {
  return dayOf(utcMidnight(day) + n * DAY_MS)
}

/** The same day n months on, clamped to the month's last day. */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return dayOf(Date.UTC(y, m - 1 + n, Math.min(d, last)))
}
