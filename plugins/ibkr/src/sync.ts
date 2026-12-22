/**
 * One sync: the reports already fetched, written through `ctx.goaldy` for each linked account.
 *
 * Per linked account, in this order: the statement of the latest report; then, when the trades
 * option is on and the Goaldy account's currency is the broker's base currency, trades, dividends
 * and conversions of every report, oldest first, through the corrections; then deposits and
 * withdrawals; then month-end values. An account the report lacks gets an `error` (the job is
 * `partial`); an account the report holds but no link names is written nowhere.
 *
 * Counts are the routes' own answers: what they wrote, what they already held (`unchanged`), and
 * what they did not write because it is before History from (`before_history`).
 */
import type { AccountOutcome, FeedTransaction, FeedValuation, JobAccount, StatementResult } from '@goaldy/sdk'
import { PluginError, type SyncContext } from '@goaldy/sdk/plugin'
import { baseCurrencyOf } from './accounts.ts'
import { addDays, planCorrections, type Written } from './corrections.ts'
import { dividendsFor } from './dividends.ts'
import type { PlannedTrade } from './fingerprint.ts'
import { monthEnds } from './history.ts'
import type { FlexReport, FlexStatement, Section } from './report.ts'
import { statementFor } from './statement.ts'
import { tradesFor } from './trades.ts'
import { transfersFor } from './transfers.ts'

/** What one account keeps between syncs. */
export interface AccountState {
  /** The History from its backfill started at: an earlier one backfills again. */
  historyFrom: string
  written: Written
}

export interface SavedSync {
  v: 1
  accounts: Record<string, AccountState>
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The saved state, or an empty one: anything unreadable is forgotten, never trusted. */
export function readState(state: unknown): SavedSync {
  const out: SavedSync = { v: 1, accounts: {} }
  if (!isRecord(state) || state.v !== 1 || !isRecord(state.accounts)) return out
  for (const [id, a] of Object.entries(state.accounts)) {
    if (!isRecord(a) || typeof a.historyFrom !== 'string' || !DAY.test(a.historyFrom) || !isRecord(a.written)) continue
    const written: Record<string, readonly [string, string]> = {}
    for (const [tid, entry] of Object.entries(a.written)) {
      if (Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && DAY.test(entry[0]) && typeof entry[1] === 'string') {
        written[tid] = [entry[0], entry[1]]
      }
    }
    out.accounts[id] = { historyFrom: a.historyFrom, written }
  }
  return out
}

/** Whether a link has never synced from its History from: its first sync backfills. */
export function needsBackfill(state: SavedSync, link: JobAccount): boolean {
  const kept = state.accounts[link.externalId]
  return kept === undefined || link.historyFrom < kept.historyFrom
}

/** The most days one request may span (the service's documented limit). */
export const SPAN_DAYS = 365

/**
 * `from` to `to` in spans of at most SPAN_DAYS days, oldest first; none when `from` is after `to`.
 * Cut from the end, so the latest span is a whole one (the one a link without backfill reads)
 * and only the oldest may be short.
 */
export function spans(from: string, to: string): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = []
  for (let end = to; end >= from; end = addDays(end, -SPAN_DAYS)) {
    const start = addDays(end, -(SPAN_DAYS - 1))
    out.push({ from: start > from ? start : from, to: end })
  }
  return out.reverse()
}

/** The household's names for the sections, as the Flex Query editor shows them. */
const SECTION_NAMES: Record<Section, string> = {
  AccountInformation: 'Account Information', OpenPositions: 'Open Positions', CashReport: 'Cash Report',
  EquitySummaryInBase: 'Net Asset Value (NAV) in Base', Trades: 'Trades', CashTransactions: 'Cash Transactions',
}

const on = (link: JobAccount, option: string) => link.sync[option] === true

/** The sections a link needs: the statement's always, the others by its options. */
function needed(link: JobAccount): Section[] {
  const out: Section[] = ['AccountInformation', 'OpenPositions', 'CashReport', 'EquitySummaryInBase']
  if (on(link, 'trades')) out.push('Trades', 'CashTransactions')
  if (on(link, 'transfers') && !out.includes('CashTransactions')) out.push('CashTransactions')
  return out
}

/**
 * Fails the sync, before anything is written, when the query lacks a section a link needs. A
 * section present with no rows is not missing.
 */
export function requireSections(reports: FlexReport[], links: JobAccount[]): void {
  const lacking = new Set<Section>()
  for (const link of links) {
    const want = needed(link)
    for (const r of reports) {
      const st = r.statements.find((s) => s.accountId === link.externalId)
      for (const m of st?.missing ?? []) if (want.includes(m)) lacking.add(m)
    }
  }
  if (lacking.size === 0) return
  const names = [...lacking].map((m) => SECTION_NAMES[m])
  throw new PluginError('plugin-error', `The Flex Query has no ${names.join(', ')} section${names.length === 1 ? '' : 's'}: tick ${names.length === 1 ? 'it' : 'them'} in the query.`)
}

type Counts = Record<string, number>
const add = (counts: Counts, key: string, n = 1) => { if (n > 0) counts[key] = (counts[key] ?? 0) + n }

const KIND_COUNT: Record<string, string> = { buy: 'trades', sell: 'trades', dividend: 'dividends', fx: 'conversions' }

/** At most the contract's 50 warnings an account: the last one says how many more there were. */
export const WARNINGS_MAX = 50
function capped(warnings: string[]): string[] {
  const unique = [...new Set(warnings)]
  if (unique.length <= WARNINGS_MAX) return unique
  return [...unique.slice(0, WARNINGS_MAX - 1), `And ${unique.length - (WARNINGS_MAX - 1)} more warnings.`]
}

/** A non-2xx answer from Goaldy, by its shape: the SDK's entries may each hold their own class. */
interface ApiError { status: number; body: unknown }
const isApiError = (e: unknown): e is ApiError & Error =>
  e instanceof Error && e.name === 'GoaldyApiError' && typeof (e as Partial<ApiError>).status === 'number'

/** A refusal from Goaldy as one short line. */
function refusal(e: ApiError): string {
  const body = e.body
  const said = isRecord(body) && typeof body.error === 'string' ? body.error : typeof body === 'string' ? body : ''
  return `Goaldy refused a write (HTTP ${e.status})${said ? `: ${said.slice(0, 200)}` : ''}.`
}

export interface AccountResult {
  outcome: AccountOutcome
  /** The account's next state; undefined keeps the one saved. */
  state: AccountState | undefined
}

/** Syncs one linked account from the reports (oldest first; the last is the latest). */
export async function syncAccount(ctx: SyncContext, link: JobAccount, reports: FlexReport[], kept: AccountState | undefined): Promise<AccountResult> {
  const counts: Counts = {}
  const warnings: string[] = []
  const id = link.externalId
  const statements = reports
    .map((r) => r.statements.find((s) => s.accountId === id))
    .filter((s): s is FlexStatement => s !== undefined && s.to >= link.historyFrom)
  const latest = reports.at(-1)?.statements.find((s) => s.accountId === id)
  if (latest === undefined) {
    return {
      outcome: { externalId: id, counts, warnings: [`${id} is not in the Flex Query's report: add the account to the query, or unlink it.`], error: 'plugin-error' },
      state: undefined,
    }
  }

  try {
    const base = baseCurrencyOf(latest)
    ctx.progress(`${id}: the statement of ${latest.to}`)
    const planned = statementFor(latest)
    warnings.push(...planned.warnings)
    const answer = await ctx.goaldy.putPositions(link.accountId, planned.request)
    let currency: string | null = null
    if (answer.beforeHistory === 1) {
      add(counts, 'before_history')
      warnings.push(`The statement of ${latest.to} is before History from (${link.historyFrom}): not written.`)
    } else {
      const result = answer as StatementResult
      currency = result.currency
      add(counts, result.unchanged ? 'unchanged' : 'statements')
      if (result.replacedHousehold) add(counts, 'replaced_household')
    }
    const sameCurrency = currency === base
    const blocked = currency !== null && !sameCurrency
    if (blocked && (on(link, 'trades') || on(link, 'valueHistory'))) {
      warnings.push(`The Goaldy account is in ${currency} and the broker's base currency is ${base}: only the statement and cash movements sync. Trades, dividends, conversions and value history need the two to match.`)
    }

    let written: Written = kept?.written ?? {}
    if (on(link, 'trades') && sameCurrency) {
      ctx.progress(`${id}: trades, dividends and conversions`)
      for (const st of statements) {
        const trades = tradesFor(st, link.historyFrom)
        const dividends = dividendsFor(st, link.historyFrom)
        warnings.push(...trades.warnings, ...dividends.warnings)
        const now: PlannedTrade[] = [...trades.trades, ...dividends.dividends]
        const window = { from: st.from > link.historyFrom ? st.from : link.historyFrom, to: st.to }
        const c = planCorrections(written, now, window)
        warnings.push(...c.warnings)
        const changed = new Set<string>()
        for (const r of c.remove) {
          ctx.signal.throwIfAborted()
          try {
            await ctx.goaldy.deleteTrade(link.accountId, r.externalId)
          } catch (e) {
            // Already gone (a sync that failed after its delete): nothing to take back.
            if (!(isApiError(e) && e.status === 404)) throw e
          }
          if (r.why === 'changed') changed.add(r.externalId)
          else add(counts, 'removed')
        }
        const next: Record<string, readonly [string, string]> = { ...c.next }
        for (const t of c.write) {
          ctx.signal.throwIfAborted()
          const got = await ctx.goaldy.postTrade(link.accountId, t.request)
          if (got.beforeHistory === 1) { add(counts, 'before_history'); delete next[t.externalId]; continue }
          if (changed.has(t.externalId)) add(counts, 'corrected')
          else if ('unchanged' in got && got.unchanged) add(counts, 'unchanged')
          else add(counts, KIND_COUNT[t.request.kind] ?? 'trades')
        }
        written = next
      }
    }

    if (on(link, 'transfers')) {
      ctx.progress(`${id}: deposits and withdrawals`)
      const rows: FeedTransaction[] = []
      for (const st of statements) {
        const t = transfersFor(st, link)
        rows.push(...t.transfers)
        warnings.push(...t.warnings)
      }
      if (rows.length > 0) {
        const got = await ctx.goaldy.postTransactions(rows)
        add(counts, 'transfers', got.created)
        add(counts, 'unchanged', got.unchanged)
        add(counts, 'before_history', got.beforeHistory)
        for (const e of [...got.errors, ...got.warnings]) warnings.push(`Goaldy on ${rows[e.index]?.description ?? `row ${e.index}`}: ${e.message}`)
      }
    }

    if (on(link, 'valueHistory') && sameCurrency) {
      ctx.progress(`${id}: month-end values`)
      const byDate = new Map<string, FeedValuation>()
      for (const st of statements) {
        // An earlier span's last month is the next span's when the span ends inside it; a span
        // ending on a month's last day has that month whole.
        const own = st.to === latest.to ? st.to : addDays(st.to, 1)
        for (const p of monthEnds(st.equity, link.historyFrom, own, base)) byDate.set(p.asOfDate, p)
      }
      // The latest report's statement writes its own day: a month end on that day is the statement's.
      byDate.delete(latest.to)
      const points = [...byDate.values()].sort((a, b) => (a.asOfDate < b.asOfDate ? -1 : 1))
      if (points.length > 0) {
        const got = await ctx.goaldy.putValuations(link.accountId, points)
        add(counts, 'value_points', got.created + got.updated)
        add(counts, 'unchanged', got.unchanged)
        add(counts, 'before_history', got.beforeHistory)
        add(counts, 'replaced_household', got.replacedHousehold.length)
      }
    }

    return {
      outcome: { externalId: id, counts, warnings: capped(warnings) },
      state: { historyFrom: kept && kept.historyFrom < link.historyFrom ? kept.historyFrom : link.historyFrom, written },
    }
  } catch (e) {
    if (ctx.signal.aborted) throw e
    if (isApiError(e)) {
      return { outcome: { externalId: id, counts, warnings: capped([...warnings, refusal(e)]), error: 'plugin-error' }, state: undefined }
    }
    if (e instanceof PluginError && e.kind === 'plugin-error') {
      return { outcome: { externalId: id, counts, warnings: capped([...warnings, e.message]), error: 'plugin-error' }, state: undefined }
    }
    throw e
  }
}
