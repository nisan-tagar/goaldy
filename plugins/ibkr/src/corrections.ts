/**
 * Corrections, from fingerprints of what was written (Decisions, 2026-12-22): they do not depend
 * on how the provider marks a cancellation or a correction. Pure.
 *
 * The saved state holds, per account, each written trade's `externalId` with its date and
 * fingerprint, for the KEEP_DAYS days before the report's last day. Against a new report:
 * - a trade not remembered is written (a repeat of one written long ago answers `unchanged`);
 * - a remembered trade with the same fingerprint is left alone, so a replay writes nothing;
 * - one whose fingerprint changed is taken back and written again;
 * - a remembered trade dated inside the report's window that the report no longer holds is taken
 *   back, with a warning;
 * - a change to a trade older than the kept days is a warning naming its date and security.
 */
import type { PlannedTrade } from './fingerprint.ts'

/** How many days before a report's last day the state remembers. */
export const KEEP_DAYS = 45

/** Each written trade: its `externalId` to its date and fingerprint. */
export type Written = Record<string, readonly [date: string, fingerprint: string]>

/** The days a report covers for an account: History from or the report's first day, to its last. */
export interface Window {
  from: string
  to: string
}

export interface Removal {
  externalId: string
  date: string
  /** `changed`: written again after; `gone`: the report no longer holds it. */
  why: 'changed' | 'gone'
}

export interface Corrections {
  /** Taken back first, in this order. */
  remove: Removal[]
  /** Then written. */
  write: PlannedTrade[]
  warnings: string[]
  /** The state once every write is done; the caller drops what was not written. */
  next: Written
}

/** `YYYY-MM-DD` moved by `days`. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const what = (t: PlannedTrade): string =>
  `The ${t.request.kind}${t.request.symbol ? ` of ${t.request.symbol}` : ''} ${t.externalId} of ${t.date}`

export function planCorrections(prev: Written, now: PlannedTrade[], window: Window): Corrections {
  const keepFrom = addDays(window.to, -KEEP_DAYS)
  const remove: Removal[] = []
  const write: PlannedTrade[] = []
  const warnings: string[] = []
  const next: Record<string, readonly [string, string]> = {}
  const present = new Set(now.map((t) => t.externalId))

  for (const [id, entry] of Object.entries(prev)) {
    if (present.has(id)) continue
    const [date] = entry
    if (date >= window.from && date <= window.to && date >= keepFrom) {
      remove.push({ externalId: id, date, why: 'gone' })
      warnings.push(`Trade ${id} of ${date} is no longer in the broker's report: taken back.`)
    } else {
      next[id] = entry
    }
  }

  for (const t of now) {
    const old = prev[t.externalId]
    if (old === undefined) {
      write.push(t)
      next[t.externalId] = [t.date, t.fingerprint]
    } else if (old[1] === t.fingerprint) {
      next[t.externalId] = old
    } else if (t.date < keepFrom) {
      warnings.push(`${what(t)} changed at the broker. It is older than ${KEEP_DAYS} days, so Goaldy keeps it as first written.`)
      next[t.externalId] = old
    } else {
      remove.push({ externalId: t.externalId, date: old[0], why: 'changed' })
      write.push(t)
      next[t.externalId] = [t.date, t.fingerprint]
    }
  }

  for (const [id, [date]] of Object.entries(next)) if (date < keepFrom) delete next[id]
  return { remove, write, warnings, next }
}
