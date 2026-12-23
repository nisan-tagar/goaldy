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
import { msg, type Msg } from './messages.ts'
import { amountText } from './money.ts'
import { exact } from './report.ts'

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
  /** The base currency, which a dividend's logged amount is in; a warning shows the amount only with it. */
  currency?: string | undefined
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
  warnings: Msg[]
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
/**
 * The message keys for rows the report no longer shows (a header for one or many, then one
 * `gone_row` per row named, then how many more), and for a change too old to correct, by kind.
 */
const GONE_KEPT: Record<RowKind, { one: string; many: string; more: string }> = {
  t: { one: 'gone_trade_kept', many: 'gone_trades_kept', more: 'gone_trades_more' },
  d: { one: 'gone_dividend_kept', many: 'gone_dividends_kept', more: 'gone_dividends_more' },
}
/** The most rows a warning names one by one; the rest are counted. */
export const GONE_NAMED = 5
const CHANGED_TOO_OLD: Record<RowKind, string> = { t: 'changed_too_old_trade', d: 'changed_too_old_dividend' }

/** What the state remembers of a planned row. */
export function entryOf(t: PlannedTrade): Entry {
  const symbol = t.symbol
  return kindOf(t) === 'd' && t.request.amount !== undefined
    ? [t.date, t.fingerprint, 'd', symbol, t.request.amount]
    : [t.date, t.fingerprint, kindOf(t), symbol]
}

/** A remembered row's values in a message: "Trade of {symbol} on {date} ({id})". */
export function rowValues(id: string, e: Entry): { symbol: string; date: string; id: string } {
  return { symbol: e[3] || '-', date: e[0], id }
}

/**
 * The warnings for rows of one kind the report no longer shows and that were kept: a header, one
 * warning a row (its symbol, date and ID each a value of its own) for at most GONE_NAMED, then how
 * many more.
 */
export function goneKept(kind: RowKind, rows: [string, Entry][]): Msg[] {
  const keys = GONE_KEPT[kind]
  const out = [rows.length === 1 ? msg(keys.one) : msg(keys.many, { count: rows.length })]
  for (const [id, e] of rows.slice(0, GONE_NAMED)) out.push(msg('gone_row', rowValues(id, e)))
  if (rows.length > GONE_NAMED) out.push(msg(keys.more, { more: rows.length - GONE_NAMED }))
  return out
}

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
  const warnings: Msg[] = []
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
      warnings.push(...goneKept(kind, gone))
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
      const row = { ...rowValues(t.externalId, old), from: window.from }
      warnings.push(old[2] === 't' ? msg('partial_trade', row)
        : old[4] !== undefined && window.currency !== undefined
          ? msg('partial_dividend', { ...row, amount: amountText(exact(String(old[4])), window.currency), currency: window.currency })
        : msg('partial_dividend_no_amount', row))
      next[t.externalId] = old
    } else if (t.date < keepFrom) {
      warnings.push(msg(CHANGED_TOO_OLD[kindOf(t)], { symbol: t.symbol || '-', date: t.date, id: t.externalId, days: KEEP_DAYS }))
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
