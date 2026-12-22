import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { JobAccount, PluginPermission } from '@goaldy/sdk'
import { PluginError, type SyncOutcome } from '@goaldy/sdk/plugin'
import { fakeGoaldy, testContext, type TestContext } from '@goaldy/sdk/testing'
import { makeProvider } from '../src/provider.ts'
import { spans } from '../src/sync.ts'
import { buildReport, type BuildOptions } from './fixtures/build-report.ts'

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
function service(build: Build = SAME) {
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
  return { provider: makeProvider({ fetch, wait, now: () => clock }), urls, signals, at }
}

function context(accounts = LINKS, more: { state?: Record<string, unknown> | null; permissions?: PluginPermission[]; currency?: string } = {}): TestContext {
  const ctx = testContext({ settings, accounts, state: more.state ?? null, permissions: more.permissions })
  return more.currency ? { ...ctx, goaldy: fakeGoaldy({ accounts, permissions: more.permissions, currency: more.currency }) } : ctx
}
/** The same Goaldy, the next job: the state the last one saved. */
const again = (ctx: TestContext, out: SyncOutcome): TestContext => ({ ...ctx, state: out.state ?? null })

const of = (out: SyncOutcome, id: string) => out.perAccount.find((a) => a.externalId === id)!
const writes = (ctx: TestContext) => ctx.goaldy.calls.map((c) => `${c.method} ${c.path.replace(/^\/api/, '')}`)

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
  // Every write is the route's own body, in major units (the fake refuses minor units).
  const acme = ctx.goaldy.trades.find((t) => t.trade.externalId === '9000000203')!
  assert.deepEqual([acme.accountId, acme.trade.amount, acme.trade.note], ['acc-1', 10.62, 'Gross 12.50, tax withheld 1.88'])
  assert.deepEqual(ctx.goaldy.valuations.map((v) => [v.accountId, v.row.asOfDate]), [['acc-1', '2026-11-30'], ['acc-2', '2026-11-30']])
  assert.deepEqual(ctx.goaldy.statements.map((st) => [st.accountId, st.statement.date]), [['acc-1', '2026-12-01'], ['acc-2', '2026-12-01']])
  // The order per account: the statement, the trades, the cash rows, the month ends.
  assert.deepEqual(writes(ctx).filter((w) => w.includes('acc-1')).map((w) => w.split('/')[3]), ['positions', 'trades', 'trades', 'trades', 'trades', 'trades', 'trades', 'valuations'])
  assert.ok(ctx.progressed.some((p) => /U0000001: trades/.test(p.message)))
  assert.ok(ctx.progressed.some((p) => /Fetching the report from 2026-11-01 to 2026-12-01/.test(p.message)))
})

test('the first sync asks from History from to yesterday; every fetch carries ctx.signal', async () => {
  const s = service()
  const ctx = context()
  await s.provider.sync(ctx)
  const request = s.urls.find((u) => u.pathname.endsWith('/SendRequest'))!
  assert.deepEqual([request.searchParams.get('fd'), request.searchParams.get('td')], ['20261101', '20261201'])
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
  const sentNow = writes(ctx).slice(calls)
  assert.ok(!sentNow.some((w) => w.includes('/trades')), 'no trade is sent again')
  assert.deepEqual(of(second, 'U0000001').counts, { unchanged: 4 }) // the statement, two deposits, a month end
  assert.deepEqual(second.state, first.state)
  // A later sync asks with the query's own period.
  const last = s.urls.filter((u) => u.pathname.endsWith('/SendRequest')).at(-1)!
  assert.equal(last.searchParams.get('fd'), null)
})

test('a dividend whose tax row arrives in a later report is replaced by the net one, once', async () => {
  const noTax: Build = () => SAME(null).split('\n').filter((l) => !l.includes('transactionID="9000000204"')).join('\n')
  let build = noTax
  const s = service((r) => build(r))
  const ctx = context([LINKS[0]!])
  const first = await s.provider.sync(ctx)
  assert.equal(ctx.goaldy.trades.find((t) => t.trade.externalId === '9000000203')!.trade.amount, 12.5)
  build = SAME
  const second = await s.provider.sync(again(ctx, first))
  assert.deepEqual(of(second, 'U0000001').counts, { corrected: 1, unchanged: 4 })
  const acme = ctx.goaldy.trades.filter((t) => t.trade.externalId === '9000000203')
  assert.deepEqual(acme.map((t) => [t.trade.amount, t.trade.note]), [[10.62, 'Gross 12.50, tax withheld 1.88']])
  const third = await s.provider.sync(again(ctx, second))
  assert.deepEqual(of(third, 'U0000001').counts, { unchanged: 4 })
  assert.equal(writes(ctx).filter((w) => w.startsWith('DELETE')).length, 1)
})

test('a query without a section a link needs fails naming it, before anything is written; an empty one does not', async () => {
  for (const [section, name] of [['Trades', 'Trades'], ['CashTransactions', 'Cash Transactions'], ['EquitySummaryInBase', 'Net Asset Value']] as const) {
    const s = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, omit: [section] }))
    const ctx = context()
    await assert.rejects(s.provider.sync(ctx), (e) => e instanceof PluginError && e.kind === 'plugin-error' && e.message.includes(name))
    assert.equal(ctx.goaldy.calls.length, 0)
  }
  const empty = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, empty: ['Trades', 'CashTransactions'] }))
  const ctx = context()
  const out = await empty.provider.sync(ctx)
  assert.deepEqual(of(out, 'U0000001').counts, { statements: 1, value_points: 1 })
  // A section the links do not need may be missing.
  const noTrades = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, omit: ['Trades'] }))
  const statementOnly = context([link('U0000001', 'acc-1', '2026-11-01', { transfers: true })])
  assert.deepEqual(of(await noTrades.provider.sync(statementOnly), 'U0000001').counts, { statements: 1, transfers: 2 })
})

test('an account the report holds but no link names is written nowhere', async () => {
  const s = service()
  const ctx = context([LINKS[0]!])
  const out = await s.provider.sync(ctx)
  assert.ok(ctx.goaldy.calls.every((c) => !c.path.includes('acc-2')))
  assert.ok(ctx.goaldy.transactions.every((t) => t.accountId === 'acc-1'))
  assert.deepEqual(out.perAccount.map((a) => a.externalId), ['U0000001'])
  assert.deepEqual(out.accounts.map((a) => a.externalId), ['U0000001', 'U0000002'])
})

test('a linked account missing from the report gets an error: the sync is partial, the others are written', async () => {
  const s = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, accounts: ['U0000001'] }))
  const ctx = context()
  const out = await s.provider.sync(ctx)
  assert.equal(of(out, 'U0000002').error, 'plugin-error')
  assert.match(of(out, 'U0000002').warnings[0]!, /U0000002 is not in the Flex Query's report/)
  assert.equal(of(out, 'U0000001').error, undefined)
  assert.match(out.message!, /1 of 2 linked accounts did not sync/)
  assert.ok(ctx.goaldy.calls.every((c) => !c.path.includes('acc-2')))
  // Its next sync backfills again: nothing was remembered for it.
  assert.deepEqual(Object.keys((out.state as { accounts: object }).accounts), ['U0000001'])
})

test('a Goaldy refusal fails that account only, and keeps its saved state', async () => {
  const s = service()
  const ctx = context(LINKS, { permissions: ['positions:write', 'trades:write', 'trades:delete', 'transactions:write'] })
  const out = await s.provider.sync(ctx)
  for (const id of ['U0000001', 'U0000002']) {
    assert.equal(of(out, id).error, 'plugin-error')
    assert.match(of(out, id).warnings.at(-1)!, /Goaldy refused a write \(HTTP 403\)/)
  }
  assert.deepEqual((out.state as { accounts: object }).accounts, {})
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
  const small = ctx.goaldy.trades.find((t) => t.trade.externalId === '9000000253')!
  assert.deepEqual([small.trade.amount, small.trade.note], [0.09, 'Gross 0.11, tax withheld 0.02']) // 0.105 - 0.0150000001 = 0.0899999999
})

test('a first sync from long ago asks in spans of at most 365 days, oldest first, paced', async () => {
  const asked: string[] = []
  const s = service((r) => {
    asked.push(`${r!.fd}-${r!.td}`)
    const period = { from: r!.fd, to: r!.td }
    return r!.td >= '20261130' ? buildReport({ period }) : buildReport({ period, empty: ['Trades', 'CashTransactions', 'EquitySummaryInBase', 'OpenPositions'] })
  })
  const ctx = context([link('U0000001', 'acc-1', '2024-06-01')])
  const out = await s.provider.sync(ctx)
  assert.deepEqual(asked, ['20240601-20241201', '20241202-20251201', '20251202-20261201'])
  assert.equal(of(out, 'U0000001').error, undefined)
  assert.equal(of(out, 'U0000001').counts.trades, 3)
  for (let i = 1; i < s.at.length; i++) assert.ok(s.at[i]! - s.at[i - 1]! >= 1000, `request ${i} a second after the last`)
  for (let i = 10; i < s.at.length; i++) assert.ok(s.at[i]! - s.at[i - 10]! >= 60_000, `request ${i}: ten a minute`)
  assert.equal(ctx.goaldy.statements.length, 1, 'only the latest report\'s statement is written')
})

test('a link whose History from moves earlier backfills again; one already synced reads only the latest report', async () => {
  const s = service()
  const ctx = context()
  const first = await s.provider.sync(ctx)
  const earlier = [link('U0000001', 'acc-1', '2025-11-01'), LINKS[1]!]
  const next = await s.provider.sync({ ...again(ctx, first), accounts: earlier })
  const requests = s.urls.filter((u) => u.pathname.endsWith('/SendRequest')).slice(1)
  assert.deepEqual(requests.map((u) => u.searchParams.get('fd')), ['20251101', '20251202'])
  assert.equal((next.state as { accounts: Record<string, { historyFrom: string }> }).accounts.U0000001!.historyFrom, '2025-11-01')
})

test('the token is in no message, warning, progress line or saved state', async () => {
  const s = service(() => buildReport({ period: { from: '20261101', to: '20261201' }, accounts: ['U0000001'] }))
  const ctx = context()
  const out = await s.provider.sync(ctx)
  assert.ok(!JSON.stringify(out).includes(TOKEN))
  assert.ok(!JSON.stringify(ctx.progressed).includes(TOKEN))
})

test('a sync without a token fails as sign-in and asks nothing', async () => {
  const s = service()
  await assert.rejects(s.provider.sync(testContext({ settings: { queryId: '987654' }, accounts: LINKS })), (e) => e instanceof PluginError && e.kind === 'sign-in')
  assert.equal(s.urls.length, 0)
})

test('an unreadable saved state is forgotten, never trusted', async () => {
  const s = service()
  const ctx = context(LINKS, { state: { v: 1, accounts: { U0000001: { historyFrom: 'soon', written: 7 } } } })
  const out = await s.provider.sync(ctx)
  assert.equal(of(out, 'U0000001').counts.trades, 3)
})

test('spans cut from the end: only the oldest may be short', () => {
  assert.deepEqual(spans('2026-11-01', '2026-12-01'), [{ from: '2026-11-01', to: '2026-12-01' }])
  assert.deepEqual(spans('2025-12-01', '2026-12-01'), [{ from: '2025-12-01', to: '2025-12-01' }, { from: '2025-12-02', to: '2026-12-01' }])
  assert.deepEqual(spans('2026-12-02', '2026-12-01'), [])
})
