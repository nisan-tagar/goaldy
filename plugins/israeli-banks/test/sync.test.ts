import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import type { FeedTransaction, JobAccount, SavedState } from '@goaldy/sdk'
import { Plugin, SiteBlockedError, run } from '@goaldy/sdk/plugin'
import { fakeBrowser, fakeGoaldy, testContext, type TestContext } from '@goaldy/sdk/testing'
import { externalIdOf } from '../src/accounts.ts'
import { addDays, jerusalemMidnight } from '../src/dates.ts'
import { institutionOf } from '../src/institutions.ts'
import { makeProvider } from '../src/provider.ts'
import { accountRows, dayBatches } from '../src/rows.ts'
import { READ_BUDGET_MS } from '../src/scrape.ts'
import { syncJob } from '../src/sync.ts'
import { earliestReadable, linkKey, readState, type SavedSync } from '../src/window.ts'
import { fakeDeps, NOW, type Outcome } from './fakes.ts'
import { BEINLEUMI_ACCOUNT, VISA_CAL_CARD, beinleumiResult, visaCalResult } from './fixtures/results.ts'
import { warned } from './text.ts'

const TODAY = '2026-12-24' // NOW in Jerusalem
const SECOND = '999111222333'
const BEIN = { institution: 'beinleumi', username: 'someone', password: 'secret' }
const link = (accountId: string, number: string, historyFrom: string, inst = 'beinleumi'): JobAccount =>
  ({ externalId: externalIdOf(inst, number), accountId, sync: {}, historyFrom })

function ctxFor(accounts: JobAccount[], o: { state?: SavedState; sync?: TestContext['sync']; settings?: Record<string, string> } = {}): TestContext {
  return testContext({
    permissions: ['transactions:write'],
    accounts,
    currencies: { 'acc-1': 'ILS', 'acc-2': 'ILS' },
    sync: o.sync ?? { recentStarts: [] },
    state: o.state ?? null,
    settings: o.settings ?? BEIN,
    browser: fakeBrowser(),
  })
}

/** Beinleumi with two accounts, the second the first's rows under another number. */
function twoAccounts(): Outcome {
  const r = beinleumiResult()
  r.accounts!.push({ ...structuredClone(r.accounts![0]!), accountNumber: SECOND })
  return r
}
const posts = (ctx: TestContext) => ctx.goaldy.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/transactions'))
const through = (a: JobAccount, day: string): SavedSync => ({ v: 1, links: { [linkKey(a)]: { through: day } } })
const outcomeOf = (out: Awaited<ReturnType<typeof syncJob>>, a: JobAccount) => out.perAccount.find((p) => p.externalId === a.externalId)!

test('a sync with no linked accounts never signs in', async () => {
  const deps = fakeDeps(twoAccounts())
  const out = await syncJob(ctxFor([]), deps)
  assert.deepEqual(out, { perAccount: [], accounts: [] })
  assert.equal(deps.options.length, 0)
  assert.equal(deps.sessions.length, 0)
})

test('one sign-in, one write per account', async () => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')
  const a2 = link('acc-2', SECOND, '2026-01-01')
  const ctx = ctxFor([a1, a2])
  const deps = fakeDeps(twoAccounts())
  const out = await syncJob(ctx, deps)
  assert.equal(deps.scrapes.length, 1)
  assert.equal(deps.options.length, 1)
  const calls = posts(ctx)
  assert.equal(calls.length, 2)
  const completed = accountRows(beinleumiResult().accounts![0]!.txns, 'x', '2026-01-01').rows.length
  for (const [i, id] of ['acc-1', 'acc-2'].entries()) {
    const body = calls[i]!.body as { account_id?: string }[] | { transactions?: { account_id?: string }[] }
    const rows = Array.isArray(body) ? body : body.transactions ?? []
    assert.equal(rows.length, completed)
    assert.ok(rows.every((r) => r.account_id === id), JSON.stringify(rows[0]))
  }
  assert.deepEqual(out.perAccount.map((p) => p.error), [undefined, undefined])
  assert.ok(ctx.goaldy.transactions.every((t) => !('externalId' in t) || t.externalId === undefined))
})

test('sync reports its stages in order', async () => {
  const ctx = ctxFor([link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')])
  await syncJob(ctx, fakeDeps(twoAccounts()))
  const stages = ctx.progressed.map((p) => p.stage)
  const order = ['signing-in', 'reading', 'writing']
  assert.ok(stages.every((s) => s !== undefined && order.includes(s)), String(stages))
  const ranks = stages.map((s) => order.indexOf(s!))
  assert.deepEqual([...new Set(ranks)], [0, 1, 2])
  assert.deepEqual(ranks, [...ranks].sort())
})

test('each account from its own start', async () => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')
  const a2 = link('acc-2', SECOND, '2026-12-01')
  const result = twoAccounts() as ReturnType<typeof beinleumiResult>
  for (const acc of result.accounts!) acc.txns.push({ ...acc.txns[0]!, date: jerusalemMidnight('2026-12-05').toISOString(), description: 'בין התאריכים' })
  const ctx = ctxFor([a1, a2], { state: through(a1, '2026-12-20') as unknown as SavedState })
  const deps = fakeDeps(result)
  await syncJob(ctx, deps)
  assert.deepEqual(deps.options[0]!.startDate, jerusalemMidnight('2026-12-01'))
  const sent = (id: string) => ctx.goaldy.transactions.filter((t) => t.accountId === id)
  assert.ok(sent('acc-1').every((t) => t.date >= '2026-12-10'), JSON.stringify(sent('acc-1').map((t) => t.date)))
  assert.ok(sent('acc-2').some((t) => t.date === '2026-12-05'))
})

test('a second sync writes nothing new', async () => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')
  const first = ctxFor([a1])
  const out1 = await syncJob(first, fakeDeps(twoAccounts()))
  const second = { ...ctxFor([a1], { state: out1.state ?? null }), goaldy: first.goaldy }
  const out2 = await syncJob(second, fakeDeps(twoAccounts()))
  const counts = outcomeOf(out2, a1).counts
  assert.equal(counts.created, 0)
  assert.equal(counts.unchanged, accountRows(beinleumiResult().accounts![0]!.txns, 'x', '2026-12-10').rows.length)
})

test('Goaldy\'s window is used', async () => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')
  const state = through(a1, addDays(TODAY, -1)) as unknown as SavedState
  const thirty = fakeDeps(twoAccounts())
  await syncJob(ctxFor([a1], { state, sync: { readBackDays: 30, recentStarts: [] } }), thirty)
  assert.deepEqual(thirty.options[0]!.startDate, jerusalemMidnight(addDays(TODAY, -30)))
  const fourteen = fakeDeps(twoAccounts())
  await syncJob(ctxFor([a1], { state, sync: { recentStarts: [] } }), fourteen)
  assert.deepEqual(fourteen.options[0]!.startDate, jerusalemMidnight(addDays(TODAY, -14)))
})

test('a sync past the budget never signs in', async () => {
  const ago = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString()
  const ctx = ctxFor([link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')], { sync: { recentStarts: [ago(10), ago(100), ago(1000)] } })
  const deps = fakeDeps(twoAccounts())
  await assert.rejects(syncJob(ctx, deps), (e: unknown) => (e as { kind?: string }).kind === 'rate-limit' && (e as Error).message === 'sign_in_budget')
  assert.equal(deps.sessions.length, 0)
  assert.equal(deps.options.length, 0)
  assert.equal(posts(ctx).length, 0)
})

test('pending counted, and the bank balance reported', async () => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')
  const out = await syncJob(ctxFor([a1]), fakeDeps(twoAccounts()))
  const fixture = beinleumiResult().accounts![0]!
  assert.deepEqual(outcomeOf(out, a1).reportedBalance, { date: TODAY, amount: fixture.balance, currency: 'ILS', pendingSkipped: 1 })
  assert.equal(outcomeOf(out, a1).counts.pending_skipped, 1)
  const card = link('acc-1', VISA_CAL_CARD, '2026-01-01', 'visaCal')
  const cal = await syncJob(ctxFor([card], { settings: { institution: 'visaCal', username: 'someone', password: 'secret' } }), fakeDeps(visaCalResult()))
  assert.equal(outcomeOf(cal, card).reportedBalance, undefined)
  assert.equal(outcomeOf(cal, card).counts.pending_skipped, 1)
})

test('a linked account the scrape lacks is partial, not missing', async () => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')
  const gone = link('acc-2', '555000111222', '2026-01-01')
  const ctx = ctxFor([a1, gone])
  const out = await syncJob(ctx, fakeDeps(beinleumiResult()))
  assert.equal(outcomeOf(out, gone).error, 'provider-down')
  assert.deepEqual(ctx.warned.filter((w) => w.account === gone.externalId).map((w) => w.key), ['account_not_found'])
  warned(ctx, gone.externalId)
  assert.equal(outcomeOf(out, a1).error, undefined)
  assert.ok(ctx.goaldy.transactions.some((t) => t.accountId === 'acc-1'))
  assert.deepEqual(Object.keys(readState(out.state).links), [linkKey(a1)])
  assert.deepEqual(out.accounts.map((a) => a.externalId), [a1.externalId])
})

test('refused rows are counted and warned', async () => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')
  const result = beinleumiResult()
  result.accounts![0]!.txns.push({ ...result.accounts![0]!.txns[0]!, description: 'א'.repeat(501) })
  const ctx = ctxFor([a1])
  const out = await syncJob(ctx, fakeDeps(result))
  assert.equal(outcomeOf(out, a1).counts.refused, 1)
  assert.equal(outcomeOf(out, a1).error, undefined)
  assert.deepEqual(ctx.warned.filter((w) => w.account === a1.externalId).map((w) => w.key), ['rows_refused'])
  warned(ctx, a1.externalId)
})

test('a failed scrape saves nothing', async () => {
  const ctx = ctxFor([link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')])
  await assert.rejects(syncJob(ctx, fakeDeps({ success: false, errorType: 'GENERIC' as never, errorMessage: 'Sorry, you have been blocked' })), SiteBlockedError)
  assert.equal(posts(ctx).length, 0)
})

test('first sync reads the whole history in one sign-in', async () => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2023-12-29')
  const result = beinleumiResult()
  result.accounts![0]!.txns.push({ ...result.accounts![0]!.txns[0]!, date: jerusalemMidnight('2024-03-01').toISOString(), description: 'ישן' })
  const ctx = ctxFor([a1])
  const deps = fakeDeps(result)
  await syncJob(ctx, deps)
  assert.equal(deps.options.length, 1)
  assert.equal(deps.scrapes.length, 1)
  assert.deepEqual(deps.options[0]!.startDate, jerusalemMidnight('2023-12-29'))
  const expected = dayBatches(accountRows(result.accounts![0]!.txns, 'acc-1', '2023-12-29').rows)
  assert.equal(posts(ctx).length, expected.length)
  assert.ok(ctx.goaldy.transactions.some((t: FeedTransaction) => t.date === '2024-03-01'))
  assert.ok(ctx.goaldy.transactions.every((t) => t.date >= '2023-12-29'))
})

test('a capped first sync warns once', async () => {
  const yahav = institutionOf('yahav')!
  const settings = { institution: 'yahav', username: 'someone', nationalID: '123456789', password: 'secret' }
  const floor = earliestReadable(yahav, TODAY)!
  const capped = link('acc-1', BEINLEUMI_ACCOUNT, '2025-01-01', 'yahav')
  const ctx = ctxFor([capped], { settings })
  const deps = fakeDeps(beinleumiResult())
  await syncJob(ctx, deps)
  assert.deepEqual(ctx.warned.filter((w) => w.key === 'history_capped').map((w) => w.values), [{ institution: 'Bank Yahav', from: floor }])
  assert.deepEqual(warned(ctx, capped.externalId), [`Bank Yahav keeps no more: read from ${floor}.`])
  assert.deepEqual(deps.options[0]!.startDate, jerusalemMidnight(floor))
  const near = ctxFor([link('acc-1', BEINLEUMI_ACCOUNT, addDays(floor, -3), 'yahav')], { settings })
  await syncJob(near, fakeDeps(beinleumiResult()))
  assert.equal(near.warned.filter((w) => w.key === 'history_capped').length, 0)
})

test('a later sync reads the window', async () => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2023-12-29')
  const deps = fakeDeps(beinleumiResult())
  await syncJob(ctxFor([a1], { state: through(a1, addDays(TODAY, -1)) as unknown as SavedState, sync: { readBackDays: 14, recentStarts: [] } }), deps)
  assert.deepEqual(deps.options[0]!.startDate, jerusalemMidnight(addDays(TODAY, -14)))
})

test('a first read too long resumes from a year', async (t) => {
  const a1 = link('acc-1', BEINLEUMI_ACCOUNT, '2023-12-29')
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const ctx = ctxFor([a1])
  const deps = fakeDeps('never')
  const job = syncJob(ctx, deps)
  while (deps.scrapes.length === 0) await new Promise((r) => setImmediate(r))
  mock.timers.tick(READ_BUDGET_MS)
  const out = await job
  mock.timers.reset()
  assert.equal(posts(ctx).length, 0)
  assert.equal(outcomeOf(out, a1).error, 'provider-down')
  const next = addDays(TODAY, -365)
  assert.deepEqual(warned(ctx, a1.externalId), [`Beinleumi's whole history took too long: read from ${next} next time.`])
  assert.deepEqual(readState(out.state).links[linkKey(a1)], { tooLong: true })
  const again = fakeDeps(beinleumiResult())
  const out2 = await syncJob(ctxFor([a1], { state: out.state ?? null }), again)
  assert.deepEqual(again.options[0]!.startDate, jerusalemMidnight(next))
  assert.deepEqual(readState(out2.state).links[linkKey(a1)], { through: TODAY })
})

test('History from moved earlier reads again', async () => {
  const before = link('acc-1', BEINLEUMI_ACCOUNT, '2026-06-01')
  const moved = link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')
  const deps = fakeDeps(beinleumiResult())
  const out = await syncJob(ctxFor([moved], { state: through(before, addDays(TODAY, -1)) as unknown as SavedState }), deps)
  assert.equal(deps.options.length, 1)
  assert.equal(deps.scrapes.length, 1)
  assert.deepEqual(deps.options[0]!.startDate, jerusalemMidnight('2026-01-01'))
  assert.deepEqual(Object.keys(readState(out.state).links), [linkKey(moved)])
})

test('credentials never leave', async () => {
  const user = 'someone-user-77'
  const pass = 'pw secret/99!'
  const account = link('acc-1', BEINLEUMI_ACCOUNT, '2026-01-01')
  const failure: Outcome = { success: false, errorType: 'GENERIC' as never, errorMessage: `no page for ${user} with ${pass} at /x?u=${encodeURIComponent(user)}&p=${encodeURIComponent(pass)}` }
  for (const outcome of [twoAccounts(), failure]) {
    const deps = fakeDeps(outcome)
    class TestPlugin extends Plugin {
      onload(): void { this.registerSyncProvider(makeProvider(deps)) }
    }
    const job = {
      jobId: 'job-1', kind: 'sync', plugin: 'israeli-banks', version: '0.1.0', connectionId: 'conn-1',
      settings: { institution: 'beinleumi', username: user, password: pass },
      secretSettings: ['username', 'password'],
      state: null,
      accounts: [account],
      deadlineAt: new Date(Date.now() + 60_000).toISOString(),
      expectedSha256: null,
      requires: ['browser'],
      sync: { recentStarts: [] },
    }
    const goaldy = fakeGoaldy({ accounts: [account], currencies: { 'acc-1': 'ILS' } })
    const out: string[] = []
    await run(TestPlugin, { input: async () => JSON.stringify(job), output: async (line) => { out.push(line) }, fetch: goaldy.fetch, browser: () => fakeBrowser() })
    const text = out.join('')
    assert.ok(out.some((l) => l.includes('"t":"result"')), text)
    assert.equal(deps.scrapes.length, 1)
    for (const s of [user, pass, encodeURIComponent(pass), encodeURIComponent(user)]) assert.ok(!text.includes(s), `${s} in ${text}`)
    assert.ok(!JSON.stringify(goaldy.transactions).includes(user))
  }
})
