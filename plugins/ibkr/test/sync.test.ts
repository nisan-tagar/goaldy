import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GoaldyApiError, type GoaldyClient, type JobAccount, type PluginPermission } from '@goaldy/sdk'
import { PluginError, type SyncOutcome, type SyncProvider } from '@goaldy/sdk/plugin'
import { fakeGoaldy, testContext, type TestContext } from '@goaldy/sdk/testing'
import { makeProvider } from '../src/provider.ts'
import { msg } from '../src/messages.ts'
import { backfillFrom, capped, fitState, spans, WARNINGS_MAX, type SavedSync } from '../src/sync.ts'
import { buildReport } from './fixtures/build-report.ts'
import { errorText, text } from './text.ts'

const TOKEN = '123456789012345678901234'
const settings = { token: TOKEN, queryId: '987654' }
const ALL = { trades: true, transfers: true, valueHistory: true }
const link = (externalId: string, accountId: string, historyFrom = '2026-11-01', sync: Record<string, unknown> = ALL): JobAccount =>
  ({ externalId, accountId, sync, historyFrom })
const LINKS = [link('U0000001', 'acc-1'), link('U0000002', 'acc-2')]
/** The report the fake service answers, built for the range asked (none: the query's own period). */
type Build = (range: { fd: string; td: string } | null) => string
/** The same report whatever is asked: a month, ending on the 1st of December. */
const SAME: Build = () => buildReport({ period: { from: '20261101', to: '20261201' } })

const answer = (status: string, more: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<FlexStatementResponse>\n<Status>${status}</Status>\n${more}\n</FlexStatementResponse>\n`
const sent = answer('Success', '<ReferenceCode>5555555555</ReferenceCode>')

/** A fake Flex Web Service, a virtual clock that the waits move, and a provider over them. */
function service(build: Build = SAME, budgetMs?: number) {
  const urls: URL[] = []
  const signals: (AbortSignal | null | undefined)[] = []
  const pending: string[] = []
  let clock = Date.UTC(2026, 11, 2, 9)
  const at: number[] = []
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    urls.push(url)
    signals.push(init?.signal)
    at.push(clock)
    if (url.pathname.endsWith('/SendRequest')) {
      const fd = url.searchParams.get('fd'), td = url.searchParams.get('td')
      pending.push(build(fd && td ? { fd, td } : null))
      return new Response(sent)
    }
    return new Response(pending.shift() ?? 'nothing pending')
  }) as typeof globalThis.fetch
  const wait = async (ms: number) => { clock += ms }
  const provider = (budget = budgetMs) => shown(makeProvider({ fetch, wait, now: () => clock, ...(budget !== undefined ? { budgetMs: budget } : {}) }))
  const requests = () => urls.filter((u) => u.pathname.endsWith('/SendRequest')).map((u) => (u.searchParams.get('fd') ? `${u.searchParams.get('fd')}-${u.searchParams.get('td')}` : 'period'))
  const setClock = (ms: number) => { clock = ms }
  return { provider: provider(), withBudget: provider, urls, signals, at, requests, setClock }
}

/** A sync's outcome as Goaldy shows it: each account's keyed warnings, and the job's, in English. */
type Shown = SyncOutcome & { jobWarnings: string[] }

/**
 * The provider, with each sync's outcome read as Goaldy shows it: the warnings this job gave
 * `ctx.warn` (rendered from `locales/en.json`, so a key, a placeholder or a value out of place
 * fails the test) joined to their accounts, and the message rendered. Every warning is keyed: the
 * plugin leaves no plain sentence in `warnings`.
 */
function shown(provider: SyncProvider) {
  return {
    ...provider,
    async sync(ctx: TestContext): Promise<Shown> {
      const from = ctx.warned.length
      const out = await provider.sync(ctx)
      const given = ctx.warned.slice(from)
      for (const a of out.perAccount) assert.deepEqual(a.warnings, [], 'a plain warning')
      return {
        ...out,
        perAccount: out.perAccount.map((a) => ({ ...a, warnings: given.filter((w) => w.account === a.externalId).map((w) => text(w)) })),
        ...(out.message !== undefined ? { message: text({ key: out.message, values: out.messageValues }) } : {}),
        jobWarnings: given.filter((w) => w.account === undefined).map((w) => text(w)),
      }
    },
  }
}

function context(accounts = LINKS, more: { state?: Record<string, unknown> | null; permissions?: PluginPermission[]; currency?: string } = {}): TestContext {
  const ctx = testContext({ settings, accounts, state: more.state ?? null, permissions: more.permissions })
  return more.currency ? { ...ctx, goaldy: fakeGoaldy({ accounts, permissions: more.permissions, currency: more.currency }) } : ctx
}
/** The same Goaldy, the next job: the state the last one saved. */
const again = (ctx: TestContext, out: SyncOutcome): TestContext => ({ ...ctx, state: out.state ?? null })
/** The same Goaldy with one call answered by `over` (which may hand on to the fake). */
const intercept = (ctx: TestContext, over: Partial<GoaldyClient>): TestContext =>
  ({ ...ctx, goaldy: new Proxy(ctx.goaldy, { get: (t, k) => (k in over ? over[k as keyof GoaldyClient] : Reflect.get(t, k)) }) })

const of = (out: SyncOutcome, id: string) => out.perAccount.find((a) => a.externalId === id)!
const writes = (ctx: TestContext) => ctx.goaldy.calls.map((c) => `${c.method} ${c.path.replace(/^\/api/, '')}`)
const stateOf = (out: SyncOutcome) => out.state as unknown as SavedSync

test('a first sync writes each linked account: statement, trades, dividends, conversions, deposits, month ends', async () => {
  const s = service()
  const ctx = context()
  const out = await s.provider.sync(ctx)
  assert.deepEqual(of(out, 'U0000001'), {
    externalId: 'U0000001',
    counts: { statements: 1, trades: 3, dividends: 2, conversions: 1, transfers: 2, value_points: 1 },
    warnings: [],
  })
  assert.deepEqual(of(out, 'U0000002').counts, { statements: 1, trades: 1, dividends: 1, transfers: 1, value_points: 1 })
  assert.match(of(out, 'U0000002').warnings[0]!, /ACME {2}261218C00200000 is an option/)
  assert.equal(out.message, undefined)
  assert.deepEqual(out.accounts.map((a) => a.externalId), ['U0000001', 'U0000002'])
  const acme = ctx.goaldy.trades.find((t) => t.trade.externalId === 'div-7000000001')!
  assert.deepEqual([acme.accountId, acme.trade.amount, acme.trade.note], ['acc-1', 10.62, 'Gross 12.50, tax withheld 1.88'])
  assert.deepEqual(ctx.goaldy.valuations.map((v) => [v.accountId, v.row.asOfDate]), [['acc-1', '2026-11-30'], ['acc-2', '2026-11-30']])
  assert.deepEqual(ctx.goaldy.statements.map((st) => [st.accountId, st.statement.date]), [['acc-1', '2026-12-01'], ['acc-2', '2026-12-01']])
  // The order per account: the statement, the trades, the cash rows, the month ends.
  assert.deepEqual(writes(ctx).filter((w) => w.includes('acc-1')).map((w) => w.split('/')[3]), ['positions', 'trades', 'trades', 'trades', 'trades', 'trades', 'trades', 'valuations'])
  assert.ok(ctx.progressed.some((p) => /Family brokerage: 2026-11-01 to 2026-12-01/.test(p.message)))
  assert.ok(ctx.progressed.some((p) => p.message === 'Individual account: the statement of 2026-12-01'))
  // No progress line and no warning value shows a whole account ID: Goaldy masks account numbers everywhere.
  for (const id of ['U0000001', 'U0000002']) {
    assert.ok(!JSON.stringify(ctx.progressed).includes(id), `progress shows ${id}`)
    assert.ok(!JSON.stringify(ctx.warned.map((w) => w.values ?? {})).includes(id), `a warning shows ${id}`)
  }
  assert.ok(ctx.progressed.some((p) => /Fetching the report from 2026-11-01 to 2026-12-01/.test(p.message)))
  assert.deepEqual(Object.keys(stateOf(out).accounts.U0000001!).sort(), ['h', 't', 'w'], 'the backfill is done: no next span')
  assert.equal(stateOf(out).accounts.U0000001!.t, '2026-12-01', 'synced through the report\'s last day')
})

test('the first sync asks the query\'s period, then History from to yesterday; every fetch carries ctx.signal', async () => {
  const s = service()
  const ctx = context()
  await s.provider.sync(ctx)
  assert.deepEqual(s.requests(), ['period', '20261101-20261201'])
  assert.ok(s.signals.length > 0 && s.signals.every((sig) => sig === ctx.signal))
})

test('the same report synced twice writes nothing new', async () => {
  const s = service()
  const ctx = context()
  const first = await s.provider.sync(ctx)
  const trades = ctx.goaldy.trades.length, transactions = ctx.goaldy.transactions.length, valuations = ctx.goaldy.valuations.length
  const calls = ctx.goaldy.calls.length
  const second = await s.provider.sync(again(ctx, first))
  assert.deepEqual([ctx.goaldy.trades.length, ctx.goaldy.transactions.length, ctx.goaldy.valuations.length], [trades, transactions, valuations])
  assert.ok(!writes(ctx).slice(calls).some((w) => w.includes('/trades')), 'no trade is sent again')
  assert.deepEqual(of(second, 'U0000001').counts, { unchanged: 4 }) // the statement, two deposits, a month end
  assert.deepEqual(second.state, first.state)
  assert.deepEqual(s.requests().slice(2), ['period'], 'a later sync asks with the query\'s own period only')
})

const noTax: Build = () => SAME(null).split('\n').filter((l) => !l.includes('transactionID="9000000204"')).join('\n')

test('a dividend whose tax row arrives in a later report is replaced by the net one, once', async () => {
  let build = noTax
  const s = service((r) => build(r))
  const ctx = context([LINKS[0]!])
  const first = await s.provider.sync(ctx)
  assert.equal(ctx.goaldy.trades.find((t) => t.trade.externalId === 'div-7000000001')!.trade.amount, 12.5)
  build = SAME
  const second = await s.provider.sync(again(ctx, first))
  assert.deepEqual(of(second, 'U0000001').counts, { corrected: 1, unchanged: 4 })
  const acme = ctx.goaldy.trades.filter((t) => t.trade.externalId === 'div-7000000001')
  assert.deepEqual(acme.map((t) => [t.trade.amount, t.trade.note]), [[10.62, 'Gross 12.50, tax withheld 1.88']])
  const third = await s.provider.sync(again(ctx, second))
  assert.deepEqual(of(third, 'U0000001').counts, { unchanged: 4 })
  assert.equal(writes(ctx).filter((w) => w.startsWith('DELETE')).length, 1)
})

test('a delete that finds nothing and a post answering unchanged is "could not correct", never counted', async () => {
  let build = noTax
  const s = service((r) => build(r))
  const ctx = context([LINKS[0]!])
  const first = await s.provider.sync(ctx)
  build = SAME
  const blocked = intercept(again(ctx, first), {
    deleteTrade: async () => { throw new GoaldyApiError(404, { error: 'No trade div-7000000001 written by this link' }, 'DELETE /trades') },
  })
  const second = await s.provider.sync(blocked)
  assert.equal(of(second, 'U0000001').counts.corrected, undefined)
  assert.equal(of(second, 'U0000001').counts.removed, undefined)
  assert.ok(of(second, 'U0000001').warnings.some((w) => /Could not correct the dividend of ACME on 2026-11-16: Goaldy holds div-7000000001 as the household's/.test(w)))
})

test('one refused trade is a warning for that trade: the account carries on, and the trade is tried next sync', async () => {
  const s = service()
  const base = context([LINKS[0]!])
  const ctx = intercept(base, {
    postTrade: async (accountId, trade) => {
      if (trade.externalId === '9000000102') throw new GoaldyApiError(400, { error: 'Invalid trade' }, 'POST /trades')
      return base.goaldy.postTrade(accountId, trade)
    },
  })
  const out = await s.provider.sync(ctx)
  assert.equal(of(out, 'U0000001').error, undefined)
  assert.equal(of(out, 'U0000001').counts.trades, 2)
  assert.ok(of(out, 'U0000001').warnings.some((w) => /9000000102.*HTTP 400.*Invalid trade/.test(w)))
  assert.equal(stateOf(out).accounts.U0000001!.w['9000000102'], undefined)
  const next = await s.provider.sync(again(base, out))
  assert.equal(of(next, 'U0000001').counts.trades, 1)
})

test('a 5xx is the account\'s error; the other account syncs and the failed one keeps its saved state', async () => {
  const s = service()
  const base = context()
  const ctx = intercept(base, {
    putValuations: async (accountId, rows) => {
      if (accountId === 'acc-2') throw new GoaldyApiError(503, { error: 'busy' }, 'PUT /valuations')
      return base.goaldy.putValuations(accountId, rows)
    },
  })
  const kept = { v: 2, accounts: { U0000002: { h: '2026-11-01', n: '2026-11-01', w: {} } } }
  const out = await s.provider.sync({ ...ctx, state: kept })
  assert.equal(of(out, 'U0000002').error, 'plugin-error')
  // Why it failed comes first: the cap never hides it.
  assert.match(of(out, 'U0000002').warnings[0]!, /Goaldy refused a write \(HTTP 503\): busy/)
  assert.equal(of(out, 'U0000001').error, undefined)
  assert.deepEqual(stateOf(out).accounts.U0000002, kept.accounts.U0000002)
  assert.match(out.message!, /1 of 2 linked accounts did not sync/)
})

test('when every linked account fails, the job fails', async () => {
  const s = service()
  const ctx = context(LINKS, { permissions: ['positions:write', 'trades:write', 'trades:delete', 'transactions:write'] })
  await assert.rejects(s.provider.sync(ctx), (e) => e instanceof PluginError && e.kind === 'plugin-error' && /HTTP 403/.test(errorText(e)))
  const missing = service()
  await assert.rejects(missing.provider.sync(context([link('U0000009', 'acc-9')])), (e) => e instanceof PluginError && /^The account ••••0009 is not in the Flex Query's report/.test(errorText(e)))
})

test('a query without a section a link needs fails naming it, before anything is written; an empty one does not', async () => {
  for (const [section, name] of [['Trades', 'Trades'], ['CashTransactions', 'Cash Transactions'], ['EquitySummaryInBase', 'Net Asset Value']] as const) {
    const s = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, omit: [section] }))
    const ctx = context()
    await assert.rejects(s.provider.sync(ctx), (e) => e instanceof PluginError && e.kind === 'plugin-error' && errorText(e).includes(name))
    assert.equal(ctx.goaldy.calls.length, 0)
  }
  const empty = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, empty: ['Trades', 'CashTransactions'] }))
  const out = await empty.provider.sync(context())
  assert.deepEqual(of(out, 'U0000001').counts, { statements: 1, value_points: 1 })
  // A section the links do not need may be missing.
  const noTrades = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, omit: ['Trades'] }))
  const statementOnly = context([link('U0000001', 'acc-1', '2026-11-01', { transfers: true })])
  assert.deepEqual(of(await noTrades.provider.sync(statementOnly), 'U0000001').counts, { statements: 1, transfers: 2 })
})

test('the Flex Query\'s Trades level unticked: the sync fails naming Trades, and nothing is taken back', async () => {
  let build = SAME
  const s = service((r) => build(r))
  const ctx = context([LINKS[0]!])
  const first = await s.provider.sync(ctx)
  build = () => SAME(null).replaceAll('levelOfDetail="EXECUTION"', 'levelOfDetail="ORDER"')
  const calls = ctx.goaldy.calls.length
  await assert.rejects(s.provider.sync(again(ctx, first)), (e) => e instanceof PluginError && /Trades/.test(errorText(e)))
  assert.deepEqual(writes(ctx).slice(calls), [])
})

test('an account the report holds but no link names is written nowhere', async () => {
  const s = service()
  const ctx = context([LINKS[0]!])
  const out = await s.provider.sync(ctx)
  assert.ok(ctx.goaldy.calls.every((c) => !c.path.includes('acc-2')))
  assert.deepEqual(out.perAccount.map((a) => a.externalId), ['U0000001'])
  assert.deepEqual(out.accounts.map((a) => a.externalId), ['U0000001', 'U0000002'])
})

test('a linked account missing from the report gets an error: the sync is partial, the others are written', async () => {
  const s = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, accounts: ['U0000001'] }))
  const ctx = context()
  const out = await s.provider.sync(ctx)
  assert.equal(of(out, 'U0000002').error, 'plugin-error')
  assert.match(of(out, 'U0000002').warnings[0]!, /^The account ••••0002 is not in the Flex Query's report/)
  assert.equal(of(out, 'U0000001').error, undefined)
  assert.match(out.message!, /1 of 2 linked accounts did not sync/)
  assert.ok(ctx.goaldy.calls.every((c) => !c.path.includes('acc-2')))
  assert.deepEqual(Object.keys(stateOf(out).accounts), ['U0000001'])
})

test('the saved state of an account this job was not handed is carried forward unchanged', async () => {
  const s = service()
  const other = { h: '2025-01-01', w: { 123: ['2026-11-20', 'aaaaaaaaaaaaaaaa', 't'] } }
  const out = await s.provider.sync(context([LINKS[0]!], { state: { v: 2, accounts: { U0000002: other } } }))
  assert.deepEqual(stateOf(out).accounts.U0000002, other)
})

test('when the Goaldy account\'s currency is not the base currency, only the statement and cash movements sync', async () => {
  const s = service()
  const ctx = context([LINKS[0]!], { currency: 'ILS' })
  const out = await s.provider.sync(ctx)
  assert.deepEqual(writes(ctx), ['PUT /accounts/acc-1/positions', 'POST /transactions'])
  assert.deepEqual(of(out, 'U0000001').counts, { statements: 1, transfers: 2 })
  assert.match(of(out, 'U0000001').warnings[0]!, /in ILS and the broker's base currency is USD: only the statement/)
})

test('many decimals, negative zero and a currency with no minor unit reach Goaldy exact, in major units', async () => {
  const extra = {
    U0000001: [
      { type: 'Deposits/Withdrawals', transactionID: '9000000250', dateTime: '20261105', amount: '1000.004999', description: 'MANY DECIMALS' },
      { type: 'Deposits/Withdrawals', transactionID: '9000000251', dateTime: '20261106', amount: '-0.000', description: 'NEGATIVE ZERO' },
      { type: 'Deposits/Withdrawals', transactionID: '9000000252', dateTime: '20261107', amount: '1234.5', currency: 'JPY', fxRateToBase: '0.0066789123', description: 'YEN' },
      { type: 'Dividends', transactionID: '9000000253', actionID: '7000000050', dateTime: '20261108', amount: '0.105', symbol: 'ACME', conid: '100000001', description: 'ACME DIVIDEND' },
      { type: 'Withholding Tax', transactionID: '9000000254', actionID: '7000000050', dateTime: '20261108', amount: '-0.0150000001', symbol: 'ACME', conid: '100000001', description: 'ACME TAX' },
    ],
  }
  const s = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, extraCashTransactions: extra }))
  const ctx = context([LINKS[0]!])
  const out = await s.provider.sync(ctx)
  const by = (d: string) => ctx.goaldy.transactions.find((t) => t.description?.endsWith(d))
  assert.deepEqual([by('9000000250')!.amount, by('9000000252')!.amount, by('9000000252')!.currency], [1000, 1235, 'JPY'])
  assert.equal(by('9000000251'), undefined)
  assert.ok(of(out, 'U0000001').warnings.some((w) => /9000000251.*rounds to nothing/.test(w)))
  const small = ctx.goaldy.trades.find((t) => t.trade.externalId === 'div-7000000050')!
  assert.deepEqual([small.trade.amount, small.trade.note], [0.09, 'Gross 0.11, tax withheld 0.02']) // 0.105 - 0.0150000001 = 0.0899999999
})

/** Rows only in the span holding November 2026; the older spans have the sections, empty. */
const history: Build = (r) => {
  if (r === null) return SAME(null)
  const period = { from: r.fd, to: r.td }
  return r.td >= '20261130' ? buildReport({ period }) : buildReport({ period, empty: ['Trades', 'CashTransactions', 'EquitySummaryInBase', 'OpenPositions'] })
}

test('a first sync from long ago asks in spans of at most 365 days, oldest first, paced', async () => {
  const s = service(history)
  const ctx = context([link('U0000001', 'acc-1', '2024-06-01')])
  const out = await s.provider.sync(ctx)
  assert.deepEqual(s.requests(), ['period', '20240601-20241201', '20241202-20251201', '20251202-20261201'])
  assert.equal(of(out, 'U0000001').error, undefined)
  assert.equal(of(out, 'U0000001').counts.trades, 3)
  for (let i = 1; i < s.at.length; i++) assert.ok(s.at[i]! - s.at[i - 1]! >= 1000, `request ${i} a second after the last`)
  for (let i = 10; i < s.at.length; i++) assert.ok(s.at[i]! - s.at[i - 10]! >= 60_000, `request ${i}: ten a minute`)
  assert.equal(ctx.goaldy.statements.length, 1, 'only the current report\'s statement is written')
})

test('a backfill past its time budget stops after a span and the next sync goes on from the next one, writing nothing twice', async () => {
  const s = service(history)
  const ctx = context([link('U0000001', 'acc-1', '2024-06-01')])
  const first = await s.withBudget(1).sync(ctx)
  assert.deepEqual(s.requests(), ['period', '20240601-20241201'])
  assert.match(first.message!, /synced up to 2024-12-01; the next sync goes on from 2024-12-02/)
  assert.equal(stateOf(first).accounts.U0000001!.n, '2024-12-02')
  const second = await s.withBudget(60_000_000).sync(again(ctx, first))
  assert.deepEqual(s.requests().slice(2), ['period', '20241202-20251201', '20251202-20261201'])
  assert.equal(stateOf(second).accounts.U0000001!.n, undefined)
  const posted = ctx.goaldy.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/trades')).map((c) => (c.body as { externalId: string }).externalId)
  assert.equal(new Set(posted).size, posted.length, 'no trade sent twice')
  assert.ok(posted.length > 0)
})

test('a link whose History from moves earlier backfills again from it', async () => {
  const s = service()
  const ctx = context()
  const first = await s.provider.sync(ctx)
  const earlier = [link('U0000001', 'acc-1', '2025-11-01'), LINKS[1]!]
  const next = await s.provider.sync({ ...again(ctx, first), accounts: earlier })
  assert.deepEqual(s.requests().slice(2), ['period', '20251101-20251201', '20251202-20261201'])
  assert.equal(stateOf(next).accounts.U0000001!.h, '2025-11-01')
  assert.equal(stateOf(next).accounts.U0000002!.h, '2026-11-01')
})

test('a state over its cap forgets the oldest remembered rows first, and says so once', async () => {
  const w: Record<string, [string, string, 't']> = {}
  for (let i = 0; i < 3000; i++) w[`${9100000000 + i}`] = [`2026-${String(1 + (i % 11)).padStart(2, '0')}-10`, 'abcdef0123456789', 't']
  const state: SavedSync = { v: 2, accounts: { U0000009: { h: '2026-01-01', w: { ...w } } } }
  const dropped = fitState(state)
  assert.ok(dropped > 0)
  assert.ok(new TextEncoder().encode(JSON.stringify(state)).length <= 64 * 1024 - 1024)
  const left = Object.values(state.accounts.U0000009!.w).map((e) => e[0]).sort()
  const gone = Object.entries(w).filter(([id]) => !(id in state.accounts.U0000009!.w)).map(([, e]) => e[0]).sort()
  assert.ok(gone.at(-1)! <= left[0]!, 'the oldest went first')
  const s = service()
  const out = await s.provider.sync(context([LINKS[0]!], { state: { v: 2, accounts: { U0000009: { h: '2026-01-01', w } } } }))
  assert.match(out.message!, /The saved state was full: the \d+ oldest remembered rows were forgotten/)
})

test('the token is in no message, warning, progress line or saved state', async () => {
  const s = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, accounts: ['U0000001'] }))
  const ctx = context()
  const out = await s.provider.sync(ctx)
  assert.ok(!JSON.stringify(out).includes(TOKEN))
  assert.ok(!JSON.stringify(ctx.progressed).includes(TOKEN))
  assert.ok(!JSON.stringify(ctx.warned).includes(TOKEN))
})

test('a sync without a token fails as sign-in and asks nothing', async () => {
  const s = service()
  await assert.rejects(s.provider.sync(testContext({ settings: { queryId: '987654' }, accounts: LINKS })), (e) => e instanceof PluginError && e.kind === 'sign-in')
  assert.equal(s.urls.length, 0)
})

test('an unreadable saved state is forgotten, never trusted', async () => {
  const s = service()
  const out = await s.provider.sync(context(LINKS, { state: { v: 2, accounts: { U0000001: { h: 'soon', w: 7 } } } }))
  assert.equal(of(out, 'U0000001').counts.trades, 3)
})

test('spans cut from the end: only the oldest may be short', () => {
  assert.deepEqual(spans('2026-11-01', '2026-12-01'), [{ from: '2026-11-01', to: '2026-12-01' }])
  assert.deepEqual(spans('2025-12-01', '2026-12-01'), [{ from: '2025-12-01', to: '2025-12-01' }, { from: '2025-12-02', to: '2026-12-01' }])
  assert.deepEqual(spans('2026-12-02', '2026-12-01'), [])
})

const posts = (ctx: TestContext) => ctx.goaldy.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/trades')).map((c) => (c.body as { externalId: string }).externalId)
const day = (iso: string) => Date.parse(`${iso}T09:00:00Z`)
const flex = (iso: string) => iso.replaceAll('-', '')

test('a trade the broker no longer shows is taken back, and "taken back" is said only once the delete succeeded', async () => {
  let build = SAME
  const s = service((r) => build(r))
  const ctx = context([LINKS[0]!])
  const first = await s.provider.sync(ctx)
  build = () => SAME(null).split('\n').filter((l) => !l.includes('transactionID="9000000103"')).join('\n')
  const refused = intercept(again(ctx, first), {
    deleteTrade: async () => { throw new GoaldyApiError(404, { error: 'No such trade' }, 'DELETE /trades') },
  })
  const kept = await s.provider.sync(refused)
  assert.ok(!of(kept, 'U0000001').warnings.some((w) => /taken back/.test(w)))
  assert.equal(of(kept, 'U0000001').counts.removed, undefined)
  const out = await s.provider.sync(again(ctx, first))
  assert.equal(of(out, 'U0000001').counts.removed, 1)
  assert.ok(of(out, 'U0000001').warnings.includes('Trade of GLBX on 2026-11-20 (9000000103) is no longer in the broker\'s report: taken back.'))
  assert.equal(ctx.goaldy.trades.find((t) => t.trade.externalId === '9000000103'), undefined)
})

/** The query's own period: the 30 days to yesterday of the clock. Rows only in a report holding November 2026. */
function rolling(clock: () => number): Build {
  return (r) => {
    const to = new Date(clock() - 86_400_000).toISOString().slice(0, 10)
    const period = r === null ? { from: flex(new Date(clock() - 30 * 86_400_000).toISOString().slice(0, 10)), to: flex(to) } : { from: r.fd, to: r.td }
    const holds = period.from <= '20261101' && period.to >= '20261130'
    return holds ? buildReport({ period }) : buildReport({ period, empty: ['Trades', 'CashTransactions', 'EquitySummaryInBase', 'OpenPositions'] })
  }
}

test('unlinked for three months then linked again with the same History from: the gap is fetched, nothing written twice', async () => {
  let now = day('2026-09-02')
  const s = service(rolling(() => now))
  s.setClock(now)
  const links = [link('U0000001', 'acc-1', '2026-08-01'), link('U0000002', 'acc-2', '2026-08-01')]
  const ctx = context(links)
  const first = await s.provider.sync(ctx)
  assert.equal(stateOf(first).accounts.U0000001!.t, '2026-09-01')
  now = day('2026-10-02'); s.setClock(now)
  const alone = await s.provider.sync({ ...again(ctx, first), accounts: [links[1]!] })
  assert.equal(stateOf(alone).accounts.U0000001!.t, '2026-09-01', 'the unlinked account\'s state is carried forward')
  now = day('2026-12-02'); s.setClock(now)
  const asked = s.requests().length
  const back = await s.provider.sync({ ...again(ctx, alone), accounts: links })
  assert.deepEqual(s.requests().slice(asked), ['period', '20260902-20261201'])
  assert.equal(of(back, 'U0000001').counts.trades, 3)
  assert.equal(of(back, 'U0000002').counts.trades, 1)
  assert.deepEqual([stateOf(back).accounts.U0000001!.t, stateOf(back).accounts.U0000001!.n], ['2026-12-01', undefined])
  const posted = posts(ctx)
  assert.ok(posted.length > 0)
  assert.equal(new Set(posted).size, posted.length, 'no trade sent twice')
})

test('a job failing for 40 days then recovering fetches the gap', async () => {
  let now = day('2026-10-22')
  let down = false
  const build = rolling(() => now)
  const s = service((r) => (down ? 'not a report' : build(r)))
  s.setClock(now)
  const ctx = context([link('U0000001', 'acc-1', '2026-09-01')])
  const first = await s.provider.sync(ctx)
  assert.equal(stateOf(first).accounts.U0000001!.t, '2026-10-21')
  down = true
  now = day('2026-11-15'); s.setClock(now)
  await assert.rejects(s.provider.sync(again(ctx, first)), (e) => e instanceof PluginError && e.kind === 'provider-down')
  down = false
  now = day('2026-12-02'); s.setClock(now)
  const asked = s.requests().length
  const out = await s.provider.sync(again(ctx, first))
  assert.deepEqual(s.requests().slice(asked), ['period', '20261022-20261201'])
  assert.equal(of(out, 'U0000001').counts.trades, 3)
  assert.equal(new Set(posts(ctx)).size, posts(ctx).length)
})

test('a span\'s fetch failing keeps the spans written, ends partial naming the span, and the next sync resumes there', async () => {
  let broken = true
  const s = service((r) => (broken && r?.fd === '20241202' ? 'not a report' : history(r)))
  const ctx = context([link('U0000001', 'acc-1', '2024-06-01')])
  const first = await s.provider.sync(ctx)
  assert.deepEqual(s.requests(), ['period', '20240601-20241201', '20241202-20251201'])
  assert.equal(of(first, 'U0000001').error, 'provider-down')
  assert.ok(of(first, 'U0000001').warnings.some((w) => /report from 2024-12-02 to 2025-12-01 could not be fetched/.test(w)))
  assert.equal(stateOf(first).accounts.U0000001!.n, '2024-12-02')
  // The job's message says why it is partial; where the history stands is the job's own warning.
  assert.match(first.message!, /The linked account did not sync in full: see its warnings/)
  assert.deepEqual(first.jobWarnings, ['History is synced up to 2024-12-01; the next sync goes on from 2024-12-02.'])
  // The span, then why it could not be fetched, in the service's own words.
  const told = of(first, 'U0000001').warnings
  assert.match(told[told.findIndex((w) => /could not be fetched/.test(w)) + 1]!, /^Interactive Brokers answered with something other than a report \(HTTP 200\)\./)
  broken = false
  const second = await s.provider.sync(again(ctx, first))
  assert.deepEqual(s.requests().slice(3), ['period', '20241202-20251201', '20251202-20261201'])
  assert.equal(of(second, 'U0000001').error, undefined)
  assert.equal(stateOf(second).accounts.U0000001!.n, undefined)
  assert.equal(new Set(posts(ctx)).size, posts(ctx).length)
})

test('a sign-in error on a span still fails the job', async () => {
  const s = service((r) => (r?.fd === '20241202'
    ? answer('Fail', '<ErrorCode>1015</ErrorCode>\n<ErrorMessage>Token is invalid.</ErrorMessage>')
    : history(r)))
  const ctx = context([link('U0000001', 'acc-1', '2024-06-01')])
  await assert.rejects(s.provider.sync(ctx), (e) => e instanceof PluginError && e.kind === 'sign-in')
})

test('backfillFrom: a gap after the last day synced through starts at the day after; a paused backfill goes on from its next span', () => {
  const l = link('U0000001', 'acc-1', '2025-01-01')
  assert.equal(backfillFrom({ h: '2025-01-01', t: '2026-08-31', w: {} }, l, '2026-11-01'), '2026-09-01')
  assert.equal(backfillFrom({ h: '2025-01-01', t: '2026-10-31', w: {} }, l, '2026-11-01'), null, 'no gap: the day after is the report\'s first')
  assert.equal(backfillFrom({ h: '2025-01-01', t: '2026-08-31', n: '2026-10-01', w: {} }, l, '2026-11-01'), '2026-10-01')
  assert.equal(backfillFrom({ h: '2025-01-01', t: '2024-06-30', w: {} }, l, '2026-11-01'), '2025-01-01', 'never before History from')
})

test('a span that keeps failing never stops the recent data: each sync writes the current period, and the gap fills once the span answers', async () => {
  let broken = true
  const s = service((r) => (broken && r?.fd === '20241202' ? 'not a report' : history(r)))
  const ctx = context([link('U0000001', 'acc-1', '2024-06-01')])
  let out = await s.provider.sync(ctx)
  assert.equal(of(out, 'U0000001').counts.trades, 3, 'the current period is written in the stalled job')
  assert.equal(ctx.goaldy.statements.length, 1)
  assert.equal(ctx.goaldy.valuations.length, 1)
  assert.equal(ctx.goaldy.transactions.length, 2)
  for (let i = 0; i < 2; i++) {
    out = await s.provider.sync(again(ctx, out))
    assert.equal(of(out, 'U0000001').error, 'provider-down')
    assert.ok(of(out, 'U0000001').warnings.some((w) => /report from 2024-12-02 to 2025-12-01 could not be fetched/.test(w)))
    assert.ok(of(out, 'U0000001').counts.unchanged! > 0, 'the current period is sent again, answered unchanged')
    assert.equal(stateOf(out).accounts.U0000001!.n, '2024-12-02')
    assert.equal(stateOf(out).accounts.U0000001!.t, undefined, 'never synced through past an unfetched gap')
  }
  assert.equal(new Set(posts(ctx)).size, posts(ctx).length, 'nothing sent twice')
  broken = false
  const asked = s.requests().length
  out = await s.provider.sync(again(ctx, out))
  assert.deepEqual(s.requests().slice(asked), ['period', '20241202-20251201', '20251202-20261201'])
  assert.equal(of(out, 'U0000001').error, undefined)
  assert.deepEqual([stateOf(out).accounts.U0000001!.n, stateOf(out).accounts.U0000001!.t], [undefined, '2026-12-01'])
  assert.equal(new Set(posts(ctx)).size, posts(ctx).length)
  assert.deepEqual([ctx.goaldy.transactions.length, ctx.goaldy.valuations.length], [2, 1])
})

test('a gap whose span fails keeps the day synced through where it was', async () => {
  const s = service((r) => (r !== null ? 'not a report' : SAME(r)))
  const ctx = context([LINKS[0]!], { state: { v: 2, accounts: { U0000001: { h: '2026-08-01', t: '2026-09-01', w: {} } } } })
  const out = await s.provider.sync({ ...ctx, accounts: [link('U0000001', 'acc-1', '2026-08-01')] })
  assert.equal(of(out, 'U0000001').error, 'provider-down')
  assert.equal(of(out, 'U0000001').counts.trades, 3)
  assert.deepEqual([stateOf(out).accounts.U0000001!.t, stateOf(out).accounts.U0000001!.n], ['2026-09-01', '2026-09-02'])
})

test('an account\'s warnings are given once each, at most 50, the last saying how many more', () => {
  const many = Array.from({ length: 60 }, (_, i) => msg('short_position', { symbol: `S${i}` }))
  const out = capped([...many, ...many])
  assert.equal(out.length, WARNINGS_MAX)
  assert.deepEqual(out.at(-1), msg('more_warnings', { count: 11 }))
  assert.equal(text(out.at(-1)!), 'And 11 more warnings.')
  assert.deepEqual(capped([many[0]!, many[0]!]), [many[0]!])
})

test('sixty unmatched tax rows stay within the 50 warnings an account may hold', async () => {
  const taxes = Array.from({ length: 60 }, (_, i) => ({ type: 'Withholding Tax', transactionID: `90000007${String(i).padStart(2, '0')}`,
    actionID: `70000007${String(i).padStart(2, '0')}`, dateTime: '20261110', amount: `-0.${String(i + 10)}`, symbol: 'ACME', conid: '100000001', description: 'ACME TAX' }))
  const s = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, extraCashTransactions: { U0000001: taxes } }))
  const ctx = context([LINKS[0]!])
  const out = await s.provider.sync(ctx)
  const told = of(out, 'U0000001').warnings
  assert.equal(told.length, WARNINGS_MAX)
  assert.match(told.at(-1)!, /^And \d+ more warnings\.$/)
})

test('a dividend the household already holds is never corrected: the fake answers its delete 404 and its post unchanged', async () => {
  let build = noTax
  const s = service((r) => build(r))
  // The 13.1 fake: a trade another link or the household wrote is present, but not this link's.
  const ctx = testContext({ settings, accounts: [LINKS[0]!], otherTrades: [{ accountId: 'acc-1', externalId: 'div-7000000001' }] })
  const first = await s.provider.sync(ctx)
  assert.equal(ctx.goaldy.trades.some((t) => t.trade.externalId === 'div-7000000001'), false, 'the household\'s row is not written over')
  build = SAME // its tax row arrives: the fingerprint changes
  const second = await s.provider.sync(again(ctx, first))
  assert.ok(ctx.goaldy.calls.some((c) => c.method === 'DELETE' && c.status === 404))
  assert.equal(of(second, 'U0000001').counts.corrected, undefined)
  assert.ok(of(second, 'U0000001').warnings.some((w) => /Could not correct the dividend of ACME on 2026-11-16: Goaldy holds div-7000000001/.test(w)))
})

test('the lines saying why an account failed come first, so the 50-warning cap never hides them', async () => {
  // Sixty options in the statement: sixty left-out warnings before anything fails.
  const options = Array.from({ length: 60 }, (_, i) => ({ symbol: `OPT${i}`, conid: `5${String(i).padStart(8, '0')}`, assetCategory: 'OPT' }))
  const s = service((r) => (r === null ? buildReport({ period: { from: '20261101', to: '20261201' }, extraPositions: { U0000001: options } })
    : r.fd === '20241202' ? 'not a report' : history(r)))
  const ctx = context([link('U0000001', 'acc-1', '2024-06-01')])
  const out = await s.provider.sync(ctx)
  const told = of(out, 'U0000001').warnings
  assert.equal(of(out, 'U0000001').error, 'provider-down')
  assert.equal(told.length, WARNINGS_MAX)
  assert.match(told[0]!, /^The report from 2024-12-02 to 2025-12-01 could not be fetched/)
  assert.match(told[1]!, /^Interactive Brokers answered with something other than a report/)
  assert.match(told.at(-1)!, /^And \d+ more warnings\.$/)
})
