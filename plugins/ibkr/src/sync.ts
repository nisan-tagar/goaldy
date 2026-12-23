/**
 * One sync, written through `ctx.goaldy`.
 *
 * 1. The report with the query's own period. Each linked account's statement is written from it
 *    first: its answer gives the Goaldy account's currency.
 * 2. For each account still backfilling (never synced from its History from, paused part way, or
 *    last synced through a day before the current report's first: a pause, a relink, a run of
 *    failed jobs), one span of at most 365 days at a time, oldest first: fetched, then written,
 *    then the account's next span start is remembered. Past the time budget, or when a span cannot
 *    be fetched (rate limit, service down, network), the rest waits for the next sync (the job's
 *    state is saved only with its result, never at its deadline). A sign-in refusal fails the job.
 * 3. The query's own period again, for every account (one whose backfill stalled on a span too): trades, dividends and conversions through
 *    the corrections (when the trades option is on and the currencies match), deposits and
 *    withdrawals, month-end values (when on and the currencies match).
 *
 * An account the report lacks, a Goaldy refusal of the account, or Goaldy out of reach is that
 * account's `error` (`partial`); when every linked account fails, the job fails. One refused trade
 * is a warning for that trade. Counts are the routes' own answers.
 */
import { JOB_STATE_MAX_BYTES, type AccountOutcome, type FeedValuation, type JobAccount, type JobError, type ProviderAccount, type StatementResult } from '@goaldy/sdk'
import { PluginError, type SyncContext, type SyncOutcome } from '@goaldy/sdk/plugin'
import { accountLabels, accountsOf, baseCurrencyOf } from './accounts.ts'
import { addDays, kindOf, planCorrections, rowValues, type Entry, type RowKind, type Written } from './corrections.ts'
import { dividendsFor } from './dividends.ts'
import type { PlannedTrade } from './fingerprint.ts'
import { monthEnds } from './history.ts'
import { msg, msgId, type Msg } from './messages.ts'
import type { FlexReport, FlexStatement, Section } from './report.ts'
import { statementFor } from './statement.ts'
import { tradesFor } from './trades.ts'
import { transfersFor } from './transfers.ts'

/** What one account keeps between syncs, in short keys: the state is capped at 64 KiB. */
export interface AccountState {
  /** The History from its backfill started at: an earlier one backfills again. */
  h: string
  /** The next span's first day while a backfill is paused part way; absent once done. */
  n?: string | undefined
  /** The last day synced through: a later report starting after the day after it leaves a gap. */
  t?: string | undefined
  /** What was written: id to [date, fingerprint, kind, symbol, amount]. */
  w: Written
}

export interface SavedSync {
  v: 2
  accounts: Record<string, AccountState>
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The saved state, or an empty one: anything unreadable is forgotten, never trusted. */
export function readState(state: unknown): SavedSync {
  const out: SavedSync = { v: 2, accounts: {} }
  if (!isRecord(state) || state.v !== 2 || !isRecord(state.accounts)) return out
  for (const [id, a] of Object.entries(state.accounts)) {
    if (!isRecord(a) || typeof a.h !== 'string' || !DAY.test(a.h) || !isRecord(a.w)) continue
    if (a.n !== undefined && (typeof a.n !== 'string' || !DAY.test(a.n))) continue
    if (a.t !== undefined && (typeof a.t !== 'string' || !DAY.test(a.t))) continue
    const w: Record<string, Entry> = {}
    for (const [tid, e] of Object.entries(a.w)) {
      if (!Array.isArray(e) || e.length < 3 || e.length > 5) continue
      const [date, fp, kind, symbol, amount] = e as unknown[]
      if (typeof date !== 'string' || !DAY.test(date) || typeof fp !== 'string' || (kind !== 't' && kind !== 'd')) continue
      if (symbol !== undefined && typeof symbol !== 'string') continue
      if (amount !== undefined && (typeof amount !== 'number' || !Number.isFinite(amount))) continue
      w[tid] = amount !== undefined ? [date, fp, kind, symbol as string | undefined ?? '', amount] : symbol !== undefined ? [date, fp, kind, symbol] : [date, fp, kind]
    }
    out.accounts[id] = { h: a.h, ...(a.n ? { n: a.n } : {}), ...(a.t ? { t: a.t } : {}), w }
  }
  return out
}

/**
 * The day a link's backfill starts or resumes at; null when it has none to do. `currentFrom` is the
 * current report's first day: an account last synced through a day before the day before it (a
 * pause, a relink, a run of failed jobs) backfills the gap from the day after.
 */
export function backfillFrom(kept: AccountState | undefined, link: JobAccount, currentFrom?: string): string | null {
  if (kept === undefined || link.historyFrom < kept.h) return link.historyFrom
  const gap = kept.t !== undefined && currentFrom !== undefined && addDays(kept.t, 1) < currentFrom
    ? (addDays(kept.t, 1) > link.historyFrom ? addDays(kept.t, 1) : link.historyFrom)
    : undefined
  // A paused backfill runs to yesterday from its next span, and every day before that is synced.
  return kept.n ?? gap ?? null
}

/** The most days one request may span (the service's documented limit). */
export const SPAN_DAYS = 365

/**
 * `from` to `to` in spans of at most SPAN_DAYS days, oldest first; none when `from` is after `to`.
 * Cut from the end, so the latest span is a whole one and only the oldest may be short.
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
 * section present with no rows is not missing; Trades or Open Positions at another level of
 * detail only is.
 */
export function requireSections(report: FlexReport, links: JobAccount[]): void {
  const lacking = new Set<Section>()
  for (const link of links) {
    const want = needed(link)
    const st = report.statements.find((s) => s.accountId === link.externalId)
    for (const m of st?.missing ?? []) if (want.includes(m)) lacking.add(m)
  }
  if (lacking.size === 0) return
  const names = [...lacking].map((m) => SECTION_NAMES[m])
  throw new PluginError('plugin-error', 'sections_missing', { sections: names.join(', ') })
}

type Counts = Record<string, number>
const add = (counts: Counts, key: string, n = 1) => { if (n > 0) counts[key] = (counts[key] ?? 0) + n }

const KIND_COUNT: Record<string, string> = { buy: 'trades', sell: 'trades', dividend: 'dividends', fx: 'conversions' }

/**
 * At most the contract's 50 warnings an account (one more fails the job), each once: the last one
 * says how many more there were.
 */
export const WARNINGS_MAX = 50
export function capped(warnings: Msg[]): Msg[] {
  const seen = new Set<string>()
  const unique = warnings.filter((w) => { const id = msgId(w); if (seen.has(id)) return false; seen.add(id); return true })
  if (unique.length <= WARNINGS_MAX) return unique
  return [...unique.slice(0, WARNINGS_MAX - 1), msg('more_warnings', { count: unique.length - (WARNINGS_MAX - 1) })]
}

/** A non-2xx answer from Goaldy, by its shape: the SDK's entries may each hold their own class. */
interface ApiError { status: number; body: unknown }
const isApiError = (e: unknown): e is ApiError & Error =>
  e instanceof Error && e.name === 'GoaldyApiError' && typeof (e as Partial<ApiError>).status === 'number'

/** Refusals about one row (a bad row, a security not found, a conflict): never the account's. */
const ROW_REFUSALS = new Set([400, 404, 409, 413, 422])
const rowRefusal = (e: unknown): e is ApiError & Error => isApiError(e) && ROW_REFUSALS.has(e.status)

/** A message key with Goaldy's own reason for a refusal, and one without. */
interface RefusalKeys { plain: string; said: string }

/** A refusal from Goaldy as one message: its HTTP status, and its own text when it gave one. */
function refusal(keys: RefusalKeys, e: ApiError, values: Record<string, string | number> = {}): Msg {
  const body = e.body
  const said = (isRecord(body) && typeof body.error === 'string' ? body.error : typeof body === 'string' ? body : '').trim().slice(0, 200)
  // A status is a code, not a quantity: text, so Goaldy never formats it as a number.
  const status = String(e.status)
  return said ? msg(keys.said, { ...values, status, said }) : msg(keys.plain, { ...values, status })
}

const REFUSED: RefusalKeys = { plain: 'goaldy_refused', said: 'goaldy_refused_said' }
/** The message keys about one row, by its kind: a trade (a conversion included) or a dividend. */
const ROW: Record<RowKind, { takenBack: string; notTakenBack: RefusalKeys; notWritten: RefusalKeys; notCorrected: string }> = {
  t: {
    takenBack: 'trade_taken_back',
    notTakenBack: { plain: 'trade_not_taken_back', said: 'trade_not_taken_back_said' },
    notWritten: { plain: 'trade_not_written', said: 'trade_not_written_said' },
    notCorrected: 'trade_not_corrected',
  },
  d: {
    takenBack: 'dividend_taken_back',
    notTakenBack: { plain: 'dividend_not_taken_back', said: 'dividend_not_taken_back_said' },
    notWritten: { plain: 'dividend_not_written', said: 'dividend_not_written_said' },
    notCorrected: 'dividend_not_corrected',
  },
}

/** A planned row's values in a message: "the trade of {symbol} on {date} ({id})". */
const label = (t: PlannedTrade) => ({ symbol: t.symbol || '-', date: t.date, id: t.externalId })

/** One linked account through one job. */
interface Run {
  link: JobAccount
  /** The account as progress lines and warnings name it: its name, never its whole ID (`accountLabels`). */
  label: string
  counts: Counts
  /**
   * Why the account failed or syncs only in part: given to `ctx.warn` first, so the 50-warning cap
   * never hides them behind the warnings about single rows.
   */
  problems: Msg[]
  /** Given to `ctx.warn` on the account after its problems, each once and at most 50 in all. */
  warnings: Msg[]
  error?: JobError | undefined
  /** The working state; saved only when the account does not fail. */
  state: AccountState
  /** The broker's base currency, and whether the Goaldy account is in it. */
  base: string | null
  sameCurrency: boolean
  /** Its backfill reached yesterday in this job: the last span already held the query's period. */
  caughtUp?: boolean | undefined
  /** A span could not be fetched: the error is the account's, but what was written is kept. */
  stalled?: boolean | undefined
}

/** Records a failure as the account's error; an abort (the deadline) still ends the job. */
function failed(ctx: SyncContext, run: Run, e: unknown): void {
  if (ctx.signal.aborted) throw e
  // A write failing after a stall is the account's failure: its saved state stays as it was.
  run.stalled = false
  if (isApiError(e)) { run.error = 'plugin-error'; run.problems.push(refusal(REFUSED, e)); return }
  if (e instanceof PluginError) { run.error = e.kind; run.problems.push(msg(e.message, e.values)); return }
  run.error = 'plugin-error'
  run.problems.push(msg('goaldy_unreachable', { reason: reasonOf(e) }))
}

/** Writes the account's statement from the current report and learns the Goaldy account's currency. */
async function writeStatement(ctx: SyncContext, run: Run, st: FlexStatement): Promise<void> {
  const { link, counts, warnings } = run
  const base = baseCurrencyOf(st)
  run.base = base
  ctx.progress(`${run.label}: the statement of ${st.to}`)
  const planned = statementFor(st)
  warnings.push(...planned.warnings)
  const answer = await ctx.goaldy.putPositions(link.accountId, planned.request)
  let currency: string | null = null
  if (answer.beforeHistory === 1) {
    add(counts, 'before_history')
    run.problems.push(msg('statement_before_history', { date: st.to, from: link.historyFrom }))
  } else {
    const result = answer as StatementResult
    currency = result.currency
    add(counts, result.unchanged ? 'unchanged' : 'statements')
    if (result.replacedHousehold) add(counts, 'replaced_household')
  }
  run.sameCurrency = currency === base
  if (currency !== null && !run.sameCurrency && (on(link, 'trades') || on(link, 'valueHistory'))) {
    run.problems.push(msg('currency_mismatch', { currency, base }))
  }
}

/** Trades, dividends and conversions of one statement, through the corrections. */
async function writeTrades(ctx: SyncContext, run: Run, st: FlexStatement, from: string): Promise<void> {
  const { link, counts, warnings } = run
  const trades = tradesFor(st, from)
  const dividends = dividendsFor(st, from)
  warnings.push(...trades.warnings, ...dividends.warnings)
  const prev = run.state.w
  const c = planCorrections(prev, [...trades.trades, ...dividends.dividends], { from: st.from > from ? st.from : from, to: st.to, currency: run.base ?? undefined })
  warnings.push(...c.warnings)
  const next: Record<string, Entry> = { ...c.next }
  const changed = new Set<string>(), notFound = new Set<string>(), stuck = new Set<string>()

  for (const r of c.remove) {
    ctx.signal.throwIfAborted()
    try {
      await ctx.goaldy.deleteTrade(link.accountId, r.externalId)
      if (r.why === 'gone') {
        add(counts, 'removed')
        warnings.push(msg(ROW[r.kind].takenBack, rowValues(r.externalId, [r.date, '', r.kind, r.symbol])))
      }
    } catch (e) {
      if (isApiError(e) && e.status === 404) {
        // Not this link's (the household's, another link's) or already gone: nothing taken back.
        notFound.add(r.externalId)
      } else if (rowRefusal(e)) {
        warnings.push(refusal(ROW[r.kind].notTakenBack, e, rowValues(r.externalId, [r.date, '', r.kind, r.symbol])))
        stuck.add(r.externalId)
        const old = prev[r.externalId]
        if (old) next[r.externalId] = old // tried again next sync
        continue
      } else {
        throw e
      }
    }
    if (r.why === 'changed') changed.add(r.externalId)
  }

  for (const t of c.write) {
    if (stuck.has(t.externalId)) continue
    ctx.signal.throwIfAborted()
    let got
    try {
      got = await ctx.goaldy.postTrade(link.accountId, t.request)
    } catch (e) {
      if (!rowRefusal(e)) throw e
      warnings.push(refusal(ROW[kindOf(t)].notWritten, e, label(t)))
      delete next[t.externalId]
      continue
    }
    if (got.beforeHistory === 1) { add(counts, 'before_history'); delete next[t.externalId]; continue }
    const unchanged = 'unchanged' in got && got.unchanged
    if (changed.has(t.externalId)) {
      if (notFound.has(t.externalId) && unchanged) {
        warnings.push(msg(ROW[kindOf(t)].notCorrected, label(t)))
      } else {
        add(counts, 'corrected')
      }
    } else {
      add(counts, unchanged ? 'unchanged' : KIND_COUNT[t.request.kind] ?? 'trades')
    }
  }
  run.state.w = next
}

/** Deposits and withdrawals of one statement. */
async function writeTransfers(ctx: SyncContext, run: Run, st: FlexStatement): Promise<void> {
  const { link, counts, warnings } = run
  const t = transfersFor(st, link)
  warnings.push(...t.warnings)
  if (t.transfers.length === 0) return
  const got = await ctx.goaldy.postTransactions(t.transfers)
  add(counts, 'transfers', got.created)
  add(counts, 'unchanged', got.unchanged)
  add(counts, 'before_history', got.beforeHistory)
  for (const e of [...got.errors, ...got.warnings]) {
    warnings.push(msg('goaldy_row_note', { row: t.transfers[e.index]?.description ?? `#${e.index + 1}`, said: e.message.slice(0, 200) }))
  }
}

/** Month-end values of one statement, never on or after the current statement's day. */
async function writeValues(ctx: SyncContext, run: Run, st: FlexStatement, own: string, currentTo: string): Promise<void> {
  const points: FeedValuation[] = monthEnds(st.equity, run.link.historyFrom, own, run.base!).filter((p) => p.asOfDate < currentTo)
  if (points.length === 0) return
  const got = await ctx.goaldy.putValuations(run.link.accountId, points)
  add(run.counts, 'value_points', got.created + got.updated)
  add(run.counts, 'unchanged', got.unchanged)
  add(run.counts, 'before_history', got.beforeHistory)
  add(run.counts, 'replaced_household', got.replacedHousehold.length)
}

/** Everything of one statement after the account's statement: `own` is the day monthEnds leaves out the month of. */
async function writeRows(ctx: SyncContext, run: Run, st: FlexStatement, from: string, own: string, currentTo: string): Promise<void> {
  if (on(run.link, 'trades') && run.sameCurrency) await writeTrades(ctx, run, st, from)
  if (on(run.link, 'transfers')) await writeTransfers(ctx, run, st)
  if (on(run.link, 'valueHistory') && run.sameCurrency) await writeValues(ctx, run, st, own, currentTo)
}

/**
 * The saved state held under JOB_STATE_MAX_BYTES, less room for the envelope: the oldest
 * remembered rows go first. Answers how many went.
 */
export function fitState(state: SavedSync, max = JOB_STATE_MAX_BYTES - 1024): number {
  const encoder = new TextEncoder()
  const size = () => encoder.encode(JSON.stringify(state)).length
  if (size() <= max) return 0
  const all = Object.values(state.accounts).flatMap((a) => Object.entries(a.w).map(([id, e]) => ({ a, id, date: e[0] })))
  all.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
  let dropped = 0
  while (size() > max && dropped < all.length) {
    // In steps of a tenth of what is over, so a large state does not measure itself once a row.
    const step = Math.max(1, Math.ceil(((size() - max) / Math.max(1, size())) * all.length))
    for (const { a, id } of all.slice(dropped, dropped + step)) delete a.w[id]
    dropped += step
  }
  return Math.min(dropped, all.length)
}

export interface SyncDeps {
  /** One report: the query's own period, or a date range. */
  fetch(range?: { from: string; to: string }): Promise<FlexReport>
  /** The clock, in milliseconds. */
  now(): number
  /** How long the backfill may keep starting spans, in milliseconds. */
  budgetMs: number
}

/** The default time a job keeps backfilling: the manifest asks 30 minutes, this leaves room to write. */
export const BACKFILL_BUDGET_MS = 20 * 60_000

export async function syncAll(ctx: SyncContext, deps: SyncDeps): Promise<SyncOutcome> {
  const started = deps.now()
  const saved = readState(ctx.state)
  const yesterday = addDays(new Date(started).toISOString().slice(0, 10), -1)

  ctx.progress('Fetching the report')
  const current = await deps.fetch()
  requireSections(current, ctx.accounts)
  const accounts: ProviderAccount[] = accountsOf(current)
  const labelOf = accountLabels(accounts)

  const runs: Run[] = []
  for (const link of ctx.accounts) {
    const kept = saved.accounts[link.externalId]
    const run: Run = { link, label: labelOf(link.externalId), counts: {}, problems: [], warnings: [], state: kept ? { ...kept, w: { ...kept.w } } : { h: link.historyFrom, w: {} }, base: null, sameCurrency: false }
    runs.push(run)
    const st = current.statements.find((s) => s.accountId === link.externalId)
    const start = backfillFrom(kept, link, st?.from)
    if (start !== null) {
      // A History from earlier than the one backfilled from starts over; otherwise it resumes.
      if (kept === undefined || link.historyFrom < kept.h) run.state.h = link.historyFrom
      if (start <= yesterday) run.state.n = start
      else delete run.state.n
    }
    if (st === undefined) {
      run.error = 'plugin-error'
      run.problems.push(msg('account_not_in_report', { account: run.label }))
      continue
    }
    try { await writeStatement(ctx, run, st) } catch (e) { failed(ctx, run, e) }
  }

  // The backfill, a span at a time.
  const backfilling = () => runs.filter((r) => r.error === undefined && r.state.n !== undefined)
  let paused: string | null = null
  const first = backfilling().map((r) => r.state.n!).sort()[0]
  if (first !== undefined) {
    const ranges = spans(first, yesterday)
    for (const [i, range] of ranges.entries()) {
      const due = backfilling().filter((r) => r.state.n! <= range.to)
      if (due.length === 0) continue
      if (i > 0 && deps.now() - started > deps.budgetMs) { paused = range.from; break }
      ctx.progress(`Fetching the report from ${range.from} to ${range.to} (${i + 1} of ${ranges.length})`)
      let report: FlexReport
      try {
        report = await deps.fetch(range)
        requireSections(report, due.map((r) => r.link))
      } catch (e) {
        // The deadline ends the job (its state cannot be saved then); a refused token fails it.
        if (ctx.signal.aborted || (e instanceof PluginError && e.kind === 'sign-in')) throw e
        const kind: JobError = e instanceof PluginError ? e.kind : 'provider-down'
        // The span, then why: the reason is a message of its own (the service's, in the household's language).
        const why = e instanceof PluginError ? msg(e.message, e.values) : msg('reason', { reason: reasonOf(e) })
        for (const run of due) {
          run.error = kind
          run.stalled = true
          run.problems.push(msg('span_not_fetched', { from: range.from, to: range.to, next: run.state.n! }), why)
        }
        paused = range.from
        break
      }
      for (const run of due) {
        const st = report.statements.find((s) => s.accountId === run.link.externalId)
        try {
          if (st !== undefined) {
            ctx.progress(`${run.label}: ${range.from} to ${range.to}`)
            const from = run.state.n! > run.link.historyFrom ? run.state.n! : run.link.historyFrom
            await writeRows(ctx, run, st, from, addDays(range.to, 1), currentTo(current, run))
          }
          const next = addDays(range.to, 1)
          if (next > yesterday) { delete run.state.n; run.caughtUp = true } else run.state.n = next
        } catch (e) { failed(ctx, run, e) }
      }
    }
  }

  // The query's own period, for every account: a stalled backfill never holds back the recent data.
  for (const run of runs) {
    if ((run.error !== undefined && !run.stalled) || run.caughtUp) continue
    const st = current.statements.find((s) => s.accountId === run.link.externalId)!
    try {
      ctx.progress(`${run.label}: trades, dividends, cash movements and month ends`)
      await writeRows(ctx, run, st, run.link.historyFrom, st.to, st.to)
    } catch (e) { failed(ctx, run, e) }
  }

  const ok = runs.filter((r) => r.error === undefined)
  // A stalled account keeps what it wrote: its state is saved, and the job ends partial.
  const kept = runs.filter((r) => r.error === undefined || r.stalled)
  if (runs.length > 0 && kept.length === 0) {
    const firstRun = runs[0]!
    const last = firstRun.problems.at(-1) ?? firstRun.warnings.at(-1) ?? msg('no_account_synced')
    throw new PluginError(firstRun.error!, last.key, last.values)
  }

  // Accounts this job was not handed keep their state as it was.
  const next: SavedSync = { v: 2, accounts: { ...saved.accounts } }
  for (const run of kept) {
    // Synced through the current report's last day; never past a gap still to fetch (`n`).
    if (run.state.n === undefined) run.state.t = currentTo(current, run)
    next.accounts[run.link.externalId] = run.state
  }
  const dropped = fitState(next)

  // Each account's warnings by key, in the household's language; none is left in `warnings`.
  for (const r of runs) for (const w of capped([...r.problems, ...r.warnings])) ctx.warn(w.key, w.values, { account: r.link.externalId })
  const perAccount: AccountOutcome[] = runs.map((r) => ({
    externalId: r.link.externalId, counts: r.counts, warnings: [], ...(r.error ? { error: r.error } : {}),
  }))
  // The job's lines: the first is its message, any other a warning of the job's own.
  const lines: Msg[] = []
  const bad = runs.length - ok.length
  // One link alone gets here only when its backfill stalled: it failed in part, and kept what it wrote.
  if (bad > 0) lines.push(runs.length === 1 ? msg('account_failed') : msg('accounts_failed', { failed: bad, total: runs.length }))
  if (paused !== null) lines.push(msg('history_paused', { through: addDays(paused, -1), next: paused }))
  if (dropped > 0) lines.push(msg('state_full', { count: dropped }))
  const [message, ...more] = lines
  for (const w of more) ctx.warn(w.key, w.values)
  return {
    perAccount, accounts, state: { ...next },
    ...(message ? { message: message.key, ...(message.values ? { messageValues: message.values } : {}) } : {}),
  }
}

/** A failure that is not the plugin's own, as a short text: an exception's message. */
function reasonOf(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').trim().slice(0, 200) || '?'
}

/** The current statement's day, before which every month-end value lies. */
function currentTo(current: FlexReport, run: Run): string {
  return current.statements.find((s) => s.accountId === run.link.externalId)!.to
}
