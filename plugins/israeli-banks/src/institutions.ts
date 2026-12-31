/**
 * The institutions the plugin signs in to: every company of `israeli-bank-scrapers-core` that
 * needs no one-time code. `id`, `name` and `fields` are the library's own (`lib/definitions.js`).
 * `reach` is how far back each scraper reads: its own clamp in `fetchData`
 * (`moment.max(<limit>, startDate)`). The library exports no limits, so they are read from each
 * scraper's source, named in `source`; `test/institutions.test.ts` fails when one changes.
 */

export type SignInField = 'userCode' | 'username' | 'id' | 'num' | 'nationalID' | 'card6Digits' | 'password'

export interface Institution {
  /** The library's CompanyTypes value, e.g. 'beinleumi'. */
  id: string
  /** The library's SCRAPERS[id].name, e.g. 'Beinleumi'. */
  name: string
  kind: 'bank' | 'card'
  /** SCRAPERS[id].loginFields, in order. */
  fields: readonly SignInField[]
  /** The scraper's own clamp: today − years − months + addDays; null: no limit. */
  reach: { years: number; months: number; addDays: number } | null
  /** Where the clamp is, e.g. "lib/scrapers/yahav.js: subtract(3, 'months').add(1, 'day')". */
  source: string
}

const UP: readonly SignInField[] = ['username', 'password']
const year = (addDays: number) => ({ years: 1, months: 0, addDays })
const BEINLEUMI_GROUP = 'lib/scrapers/base-beinleumi-group.js: year: 1600'

/** In the select's order: the banks, then the card companies. */
export const INSTITUTIONS: readonly Institution[] = [
  { id: 'hapoalim', name: 'Bank Hapoalim', kind: 'bank', fields: ['userCode', 'password'], reach: year(1), source: "lib/scrapers/hapoalim.js: subtract(1, 'years').add(1, 'day')" },
  { id: 'leumi', name: 'Bank Leumi', kind: 'bank', fields: UP, reach: { years: 3, months: 0, addDays: 1 }, source: "lib/scrapers/leumi/leumi.js: subtract(3, 'years').add(1, 'day')" },
  { id: 'mizrahi', name: 'Mizrahi Bank', kind: 'bank', fields: UP, reach: year(0), source: "lib/scrapers/mizrahi.js: subtract(1, 'years')" },
  { id: 'discount', name: 'Discount Bank', kind: 'bank', fields: ['id', 'password', 'num'], reach: year(2), source: "lib/scrapers/discount.js: subtract(1, 'years').add(2, 'day')" },
  // Mercantile's scraper extends Discount's and keeps its fetchData.
  { id: 'mercantile', name: 'Mercantile Bank', kind: 'bank', fields: ['id', 'password', 'num'], reach: year(2), source: "lib/scrapers/discount.js: subtract(1, 'years').add(2, 'day')" },
  { id: 'otsarHahayal', name: 'Bank Otsar Hahayal', kind: 'bank', fields: UP, reach: null, source: BEINLEUMI_GROUP },
  { id: 'beinleumi', name: 'Beinleumi', kind: 'bank', fields: UP, reach: null, source: BEINLEUMI_GROUP },
  { id: 'massad', name: 'Massad', kind: 'bank', fields: UP, reach: null, source: BEINLEUMI_GROUP },
  { id: 'pagi', name: 'Pagi', kind: 'bank', fields: UP, reach: null, source: BEINLEUMI_GROUP },
  { id: 'union', name: 'Union', kind: 'bank', fields: UP, reach: year(1), source: "lib/scrapers/union-bank.js: subtract(1, 'years').add(1, 'day')" },
  { id: 'yahav', name: 'Bank Yahav', kind: 'bank', fields: ['username', 'nationalID', 'password'], reach: { years: 0, months: 3, addDays: 1 }, source: "lib/scrapers/yahav.js: subtract(3, 'months').add(1, 'day')" },
  { id: 'visaCal', name: 'Visa Cal', kind: 'card', fields: UP, reach: { years: 1, months: 6, addDays: 1 }, source: "lib/scrapers/visa-cal.js: subtract(1, 'years').subtract(6, 'months').add(1, 'day')" },
  { id: 'max', name: 'Max', kind: 'card', fields: UP, reach: { years: 4, months: 0, addDays: 0 }, source: "lib/scrapers/max.js: subtract(4, 'years')" },
  { id: 'isracard', name: 'Isracard', kind: 'card', fields: ['id', 'card6Digits', 'password'], reach: year(0), source: "lib/scrapers/base-isracard-amex.js: subtract(1, 'years')" },
  { id: 'amex', name: 'Amex', kind: 'card', fields: ['id', 'card6Digits', 'password'], reach: year(0), source: "lib/scrapers/base-isracard-amex.js: subtract(1, 'years')" },
  // Behatsdaa's scraper has no clamp: it sends the start as FromDate.
  { id: 'behatsdaa', name: 'Behatsdaa', kind: 'card', fields: ['id', 'password'], reach: null, source: 'lib/scrapers/behatsdaa.js: no clamp, the start is sent as FromDate' },
  { id: 'beyahadBishvilha', name: 'Beyahad Bishvilha', kind: 'card', fields: ['id', 'password'], reach: year(0), source: "lib/scrapers/beyahad-bishvilha.js: subtract(1, 'years')" },
]

const BY_ID = new Map(INSTITUTIONS.map((i) => [i.id, i]))

export function institutionOf(id: unknown): Institution | undefined {
  return typeof id === 'string' ? BY_ID.get(id) : undefined
}

/** The manifest's sync.history.maxDays, for an institution with no limit (spec, owner question 6). */
export const HISTORY_CEILING_DAYS = 1095

const DAY_MS = 86_400_000

/** moment's subtract(n, 'months') on a UTC day: the same day of the month, or the month's last. */
function monthsBack(day: Date, n: number): Date {
  const y = day.getUTCFullYear()
  const m = day.getUTCMonth() - n
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(day.getUTCDate(), last)))
}

/**
 * The shortest window `reach` gives on any day (a walk of days to 2099): the most days back a
 * read may start on every day. Null when `reach` is null. The manifest's
 * `sync.history.maxDaysBy.days[id]`.
 */
export function historyDays(inst: Institution): number | null {
  const { reach } = inst
  if (reach === null) return null
  let shortest = Infinity
  for (let t = Date.UTC(2024, 0, 1); t <= Date.UTC(2099, 11, 31); t += DAY_MS) {
    const day = new Date(t)
    // In moment's order: years, then months, each keeping the day of the month or the month's last.
    const limit = monthsBack(monthsBack(day, reach.years * 12), reach.months).getTime() + reach.addDays * DAY_MS
    shortest = Math.min(shortest, Math.round((t - limit) / DAY_MS))
  }
  return shortest
}

/** `historyDays` when under 365; undefined otherwise. */
export function readBackCap(inst: Institution): number | undefined {
  const days = historyDays(inst)
  return days !== null && days < 365 ? days : undefined
}
