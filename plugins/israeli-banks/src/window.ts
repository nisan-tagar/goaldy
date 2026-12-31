/**
 * Where each link starts reading, and the state that remembers how far each one got. A link is an
 * account, as linked: the same bank account under another Goaldy account or another History from
 * is a new link, and reads from its History from again.
 */
import type { JobAccount } from '@goaldy/sdk'
import { addDays, addMonths } from './dates.ts'
import { historyDays, readBackCap, type Institution } from './institutions.ts'

export interface SavedSync {
  v: 1
  /** tooLong: its first read passed READ_BUDGET_MS. */
  links: Record<string, { through?: string; tooLong?: true }>
}

export const READ_BACK_DEFAULT = 14 // the manifest's sync.readBack.defaultDays
export const READ_BACK_MAX = 365 // the manifest's sync.readBack.maxDays
/** After a first read too long for one job: how far back the next one reads. */
export const FALLBACK_DAYS = 365

const DAY = /^\d{4}-\d{2}-\d{2}$/

export function linkKey(a: JobAccount): string {
  return `${a.externalId}|${a.accountId}|${a.historyFrom}`
}

/** The saved state, or an empty one for anything else. A malformed link record is dropped. */
export function readState(state: unknown): SavedSync {
  const out: SavedSync = { v: 1, links: {} }
  if (typeof state !== 'object' || state === null || Array.isArray(state)) return out
  const { v, links } = state as { v?: unknown; links?: unknown }
  if (v !== 1 || typeof links !== 'object' || links === null || Array.isArray(links)) return out
  for (const [key, rec] of Object.entries(links as Record<string, unknown>)) {
    if (typeof rec !== 'object' || rec === null) continue
    const { through, tooLong } = rec as { through?: unknown; tooLong?: unknown }
    if (through !== undefined && !(typeof through === 'string' && DAY.test(through))) continue
    if (tooLong !== undefined && tooLong !== true) continue
    if (through === undefined && tooLong === undefined) continue
    out.links[key] = { ...(through !== undefined ? { through } : {}), ...(tooLong ? { tooLong: true as const } : {}) }
  }
  return out
}

/** The window in force: Goaldy's when a whole number of at least 1, else the default; capped. */
export function readBackDays(sync: { readBackDays?: number | undefined }, inst: Institution): number {
  const given = sync.readBackDays
  const days = typeof given === 'number' && Number.isInteger(given) && given >= 1 ? given : READ_BACK_DEFAULT
  return Math.min(days, READ_BACK_MAX, readBackCap(inst) ?? READ_BACK_MAX)
}

const later = (a: string, b: string): string => (a > b ? a : b)
const earlier = (a: string, b: string): string => (a < b ? a : b)

/**
 * Where one link starts reading:
 * - no record: its History from;
 * - a first read that was too long: a year back, or the institution's reach when less;
 * - a record: the window back from today, or the day it got to when that is earlier.
 * Never before History from.
 */
export function linkStart(a: JobAccount, saved: SavedSync, today: string, readBack: number, inst: Institution): string {
  const rec = saved.links[linkKey(a)]
  if (rec?.through !== undefined) return later(a.historyFrom, earlier(rec.through, addDays(today, -readBack)))
  if (rec?.tooLong) return later(a.historyFrom, addDays(today, -Math.min(FALLBACK_DAYS, historyDays(inst) ?? FALLBACK_DAYS)))
  return a.historyFrom
}

/** The earliest day the institution's scraper reads on `today`; null when it has no limit. */
export function earliestReadable(inst: Institution, today: string): string | null {
  const { reach } = inst
  if (reach === null) return null
  return addDays(addMonths(today, -(12 * reach.years + reach.months)), reach.addDays)
}

/** The job's one start: the earliest link's, but no earlier than the institution reads. */
export function jobStart(starts: string[], inst: Institution, today: string): string {
  const first = starts.reduce(earlier)
  const floor = earliestReadable(inst, today)
  return floor === null ? first : later(first, floor)
}

/**
 * The state after a job: the links that finished are through today; the first-sync links whose
 * read was too long are marked; every other record in `kept` is carried as it was.
 */
export function nextState(done: JobAccount[], today: string, tooLong: JobAccount[] = [], kept?: SavedSync): SavedSync {
  const links: SavedSync['links'] = { ...(kept?.links ?? {}) }
  for (const a of tooLong) links[linkKey(a)] = { ...links[linkKey(a)], tooLong: true }
  for (const a of done) links[linkKey(a)] = { through: today }
  return { v: 1, links }
}
