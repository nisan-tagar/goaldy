import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { PROGRESS_STAGES } from '@goaldy/sdk'
import { PluginError } from '@goaldy/sdk/plugin'
import { fakeBrowser, testContext } from '@goaldy/sdk/testing'
import { jerusalemMidnight } from '../src/dates.ts'
import { externalIdOf } from '../src/accounts.ts'
import { makeProvider } from '../src/provider.ts'
import { READ_BUDGET_MS, ReadTooLong, SCRAPER_OPTIONS } from '../src/scrape.ts'
import { fakeDeps, type Outcome } from './fakes.ts'
import { BEINLEUMI_ACCOUNT, beinleumiResult, visaCalResult } from './fixtures/results.ts'

const ctxFor = (settings: Record<string, string> = { institution: 'beinleumi', username: 'someone', password: 'secret' }) =>
  testContext({ settings, browser: fakeBrowser(), sync: { recentStarts: [] } })
const twoAccounts = (): Outcome => {
  const r = beinleumiResult()
  r.accounts!.push({ ...r.accounts![0]!, accountNumber: '999111222333' })
  return r
}

test('one sign-in', async () => {
  const deps = fakeDeps(twoAccounts())
  await makeProvider(deps).discover(ctxFor())
  assert.equal(deps.scrapes.length, 1)
  assert.equal(deps.options.length, 1)
  assert.equal(deps.sessions.length, 1)
  const o = deps.options[0]!
  for (const [k, v] of Object.entries(SCRAPER_OPTIONS)) assert.deepEqual(o[k], v, k)
  assert.equal(o.companyId, 'beinleumi')
  assert.deepEqual(o.startDate, jerusalemMidnight('2026-12-21'))
  assert.ok('browserContext' in o)
  assert.ok(!('storeFailureScreenShotPath' in o))
  assert.deepEqual(deps.scrapes[0], { username: 'someone', password: 'secret' })
})

test('discover reports its stages', async () => {
  const ctx = ctxFor()
  await makeProvider(fakeDeps(twoAccounts())).discover(ctx)
  const stages = ctx.progressed.map((p) => p.stage)
  assert.ok(stages.every((s) => s !== undefined && (PROGRESS_STAGES as readonly string[]).includes(s)), String(stages))
  assert.equal(stages[0], 'signing-in')
  assert.ok(stages.includes('reading'))
  assert.ok(!stages.includes('writing'))
  assert.ok(stages.indexOf('reading') > stages.lastIndexOf('signing-in'))
})

test('the library\'s START_SCRAPING comes before the sign-in: it is still signing in', async () => {
  const ctx = ctxFor()
  await makeProvider(fakeDeps(twoAccounts(), { progress: ['START_SCRAPING', 'LOGGING_IN'] })).discover(ctx)
  const stages = ctx.progressed.map((p) => p.stage)
  assert.ok(stages.length > 1, String(stages))
  assert.ok(stages.every((s) => s === 'signing-in'), String(stages))
})

test('the accounts', async () => {
  const accounts = await makeProvider(fakeDeps(twoAccounts())).discover(ctxFor())
  assert.equal(accounts.length, 2)
  for (const a of accounts) {
    assert.equal(a.kind, 'checking')
    assert.ok(a.name.endsWith('****2333'), a.name)
    assert.deepEqual(a.currencies, ['ILS'])
    assert.deepEqual(a.offers, [])
    assert.equal(a.institution, 'Beinleumi')
  }
  assert.deepEqual(accounts.map((a) => a.number), [BEINLEUMI_ACCOUNT, '999111222333'])
  assert.notEqual(accounts[0]!.externalId, accounts[1]!.externalId)
  const again = await makeProvider(fakeDeps(twoAccounts())).discover(ctxFor())
  assert.deepEqual(again.map((a) => a.externalId), accounts.map((a) => a.externalId))
  assert.equal(accounts[0]!.externalId, externalIdOf('beinleumi', BEINLEUMI_ACCOUNT))
  assert.match(accounts[0]!.externalId, /^acct-[0-9a-f]{16}$/)
  assert.notEqual(externalIdOf('massad', BEINLEUMI_ACCOUNT), externalIdOf('beinleumi', BEINLEUMI_ACCOUNT))
  const cards = await makeProvider(fakeDeps(visaCalResult())).discover(ctxFor({ institution: 'visaCal', username: 'someone', password: 'secret' }))
  assert.deepEqual(cards.map((a) => a.kind), ['credit'])
})

test('the session is always closed', async () => {
  for (const outcome of [twoAccounts(), { success: false, errorType: 'GENERIC', errorMessage: 'x' } as Outcome, new Error('boom')]) {
    const deps = fakeDeps(outcome)
    await makeProvider(deps).discover(ctxFor()).catch(() => {})
    assert.equal(deps.sessions.length, 1)
    assert.equal(deps.sessions[0]!.closed, 1)
  }
})

test('a read past its budget', async (t) => {
  assert.equal(READ_BUDGET_MS, 25 * 60_000)
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const deps = fakeDeps('never')
  const job = makeProvider(deps).discover(ctxFor())
  while (deps.scrapes.length === 0) await new Promise((r) => setImmediate(r))
  mock.timers.tick(READ_BUDGET_MS)
  await assert.rejects(job, ReadTooLong)
  assert.equal(deps.sessions[0]!.closed, 1)
  assert.equal(deps.scrapes.length, 1)
  assert.equal(deps.options.length, 1)
})

test('check never signs in', async () => {
  const deps = fakeDeps(twoAccounts())
  assert.deepEqual(await makeProvider(deps).check(ctxFor()), { ok: true })
  assert.equal(deps.sessions.length, 0)
  assert.equal(deps.options.length, 0)
})

test('a refusal ends sign-in', async () => {
  const deps = fakeDeps({ success: false, errorType: 'INVALID_PASSWORD' as never, errorMessage: 'bad' })
  await assert.rejects(makeProvider(deps).discover(ctxFor()), (e: unknown) => e instanceof PluginError && e.kind === 'sign-in' && e.message === 'sign_in_refused')
  assert.equal(deps.scrapes.length, 1)
})

test('settings are checked before the bank', async () => {
  const deps = fakeDeps(twoAccounts())
  await assert.rejects(makeProvider(deps).discover(ctxFor({ institution: 'beinleumi', username: 'someone' })), (e: unknown) => e instanceof PluginError && e.message === 'field_missing')
  assert.equal(deps.options.length, 0)
  assert.equal(deps.sessions.length, 0)
})
