/**
 * Corrections, from fingerprints of what was written (Decisions, 2026-12-22): they do not depend
 * on how the provider marks a cancellation or a correction. Pure.
 *
 * The saved state holds, per account, each written trade's `externalId` with its date,
 * fingerprint and kind, for the KEEP_DAYS days before the report's last day. Against a new report:
 * - a trade not remembered is written (a repeat of one written long ago answers `unchanged`);
 * - a remembered trade with the same fingerprint is left alone, so a replay writes nothing;
 * - one whose fingerprint changed is taken back and written again, unless it is remembered as
 *   dated before the report's window (the report sees only part of it) or older than KEEP_DAYS:
 *   then it is a warning, never a rewrite;
 * - a remembered trade inside the window that the report no longer holds is taken back only when
 *   it is safe (`goneIsSafe`); otherwise nothing of its kind is taken back, with one warning.
 */
import type { PlannedTrade } from './fingerprint.ts'

/** How many days before a report's last day the state remembers. */
export const KEEP_DAYS = 45
/** The days after a window's first day where a missing row proves nothing: the edge is uncertain. */
export const EDGE_DAYS = 3
/** The most rows of one kind one sync may take back as gone, in number and as a share. */
export const GONE_MAX = 5
export const GONE_MAX_SHARE = 0.2

/** `t` a row of the Trades section (a trade or a conversion), `d` a dividend. */
export type RowKind = 't' | 'd'

/**
 * One written row: date, fingerprint, kind, symbol, and for a dividend the amount logged (so a
 * warning can name what Goaldy holds).
 */
export type Entry = readonly [date: string, fingerprint: string, kind: RowKind, symbol?: string | undefined, amount?: number | undefined]

/** Each written trade: its `externalId` to its entry. */
export type Written = Record<string, Entry>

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
  kind: RowKind
  symbol: string | undefined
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

export const kindOf = (t: PlannedTrade): RowKind => (t.request.kind === 'dividend' ? 'd' : 't')
const NOUN: Record<RowKind, [string, string]> = { t: ['trade', 'trades'], d: ['dividend', 'dividends'] }

/** What the state remembers of a planned row. */
export function entryOf(t: PlannedTrade): Entry {
  const symbol = t.request.symbol ?? ''
  return kindOf(t) === 'd' && t.request.amount !== undefined
    ? [t.date, t.fingerprint, 'd', symbol, t.request.amount]
    : [t.date, t.fingerprint, kindOf(t), symbol]
}

/** "Trade of ACME on 2026-11-03 (9000000101)": a remembered row in a sentence. */
export function rowText(id: string, e: Entry): string {
  return `${e[2] === 'd' ? 'Dividend' : 'Trade'}${e[3] ? ` of ${e[3]}` : ''} on ${e[0]} (${id})`
}

/** At most five rows named, then how many more. */
function listed(rows: [string, Entry][]): string {
  const named = rows.slice(0, 5).map(([id, e]) => rowText(id, e)).join('; ')
  return rows.length > 5 ? `${named}; and ${rows.length - 5} more` : named
}

const what = (t: PlannedTrade): string =>
  `The ${t.request.kind}${t.request.symbol ? ` of ${t.request.symbol}` : ''} ${t.externalId} of ${t.date}`

/**
 * Whether the rows of one kind the report no longer holds may be taken back: the report holds
 * another row of that kind in the window (so the section was read), none of them is on the
 * window's uncertain first days, and they are few, in number and as a share of what is
 * remembered there (at most five, and at most a fifth of them or one, whichever is more).
 */
export function goneIsSafe(gone: string[], remembered: number, othersInWindow: number, window: Window): boolean {
  const edge = addDays(window.from, EDGE_DAYS)
  return othersInWindow >= 1
    && gone.every((date) => date >= edge)
    && gone.length <= GONE_MAX
    && gone.length <= Math.max(1, GONE_MAX_SHARE * remembered)
}

export function planCorrections(prev: Written, now: PlannedTrade[], window: Window): Corrections {
  const keepFrom = addDays(window.to, -KEEP_DAYS)
  const remove: Removal[] = []
  const write: PlannedTrade[] = []
  const warnings: string[] = []
  const next: Record<string, Entry> = {}
  const present = new Set(now.map((t) => t.externalId))
  const inWindow = (date: string) => date >= window.from && date <= window.to && date >= keepFrom

  for (const kind of ['t', 'd'] as const) {
    const remembered = Object.entries(prev).filter(([, e]) => e[2] === kind && inWindow(e[0]))
    const gone = remembered.filter(([id]) => !present.has(id))
    if (gone.length === 0) continue
    const others = now.filter((t) => kindOf(t) === kind && t.date >= window.from && t.date <= window.to).length
    if (goneIsSafe(gone.map(([, e]) => e[0]), remembered.length, others, window)) {
      // The caller says "taken back" once the delete succeeded.
      for (const [id, e] of gone) remove.push({ externalId: id, date: e[0], why: 'gone', kind: e[2], symbol: e[3] })
    } else {
      const [one, many] = NOUN[kind]
      const them = gone.length === 1 ? 'it' : 'them'
      warnings.push(`The report no longer shows ${gone.length} ${gone.length === 1 ? one : many} Goaldy holds: ${listed(gone)}. Nothing was taken back. If the broker cancelled ${them}, remove ${them} in Goaldy.`)
    }
  }
  const taken = new Set(remove.map((r) => r.externalId))
  for (const [id, entry] of Object.entries(prev)) if (!present.has(id) && !taken.has(id)) next[id] = entry

  for (const t of now) {
    const old = prev[t.externalId]
    if (old === undefined) {
      write.push(t)
      next[t.externalId] = entryOf(t)
    } else if (old[1] === t.fingerprint) {
      next[t.externalId] = old
    } else if (old[0] < window.from) {
      const logged = old[4] !== undefined ? `, logged as ${old[4]}` : ''
      warnings.push(`${rowText(t.externalId, old)}${logged}: the broker's report from ${window.from} holds only part of it (a reversal or a reissue, say), so it was left as written and the logged ${old[2] === 'd' ? 'amount' : 'trade'} may be out of date. Check it against the broker's statement.`)
      next[t.externalId] = old
    } else if (t.date < keepFrom) {
      warnings.push(`${what(t)} changed at the broker. It is older than ${KEEP_DAYS} days, so Goaldy keeps it as first written.`)
      next[t.externalId] = old
    } else {
      remove.push({ externalId: t.externalId, date: old[0], why: 'changed', kind: old[2], symbol: old[3] })
      write.push(t)
      next[t.externalId] = entryOf(t)
    }
  }

  for (const [id, [date]] of Object.entries(next)) if (date < keepFrom) delete next[id]
  return { remove, write, warnings, next }
}
