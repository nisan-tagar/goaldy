import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PluginError } from '@goaldy/sdk/plugin'
import { fakeBrowser, testContext } from '@goaldy/sdk/testing'
import { budgetRefusal } from '../src/budget.ts'
import { makeProvider } from '../src/provider.ts'
import { fakeDeps, NOW } from './fakes.ts'
import { beinleumiResult } from './fixtures/results.ts'
import { errorText } from './text.ts'

const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()
const after = (iso: string, minutes: number) => new Date(new Date(iso).getTime() + minutes * 60_000).toISOString()

test('no starts and two starts an hour apart may sign in', () => {
  assert.equal(budgetRefusal([], NOW), null)
  assert.equal(budgetRefusal([ago(60), ago(120)], NOW), null)
})

test('three starts in the last 24 hours refuse until the oldest is a day old', () => {
  const starts = [ago(60), ago(600), ago(1200)]
  assert.deepEqual(budgetRefusal(starts, NOW), { after: after(ago(1200), 24 * 60) })
})

test('one start a moment ago may be followed at once: the first sync after finding accounts', () => {
  assert.equal(budgetRefusal([ago(0.5)], NOW), null)
})

test('two starts in the last five minutes refuse until the older is five minutes old', () => {
  assert.deepEqual(budgetRefusal([ago(1), ago(4)], NOW), { after: after(NOW.toISOString(), 1) })
  assert.equal(budgetRefusal([ago(1), ago(6)], NOW), null)
})

test('a start 25 hours ago is not counted', () => {
  assert.equal(budgetRefusal([ago(60), ago(120), ago(25 * 60)], NOW), null)
})

test('an unreadable start counts as now', () => {
  assert.deepEqual(budgetRefusal(['not a time', 'nor this'], NOW), { after: after(NOW.toISOString(), 5) })
})

test('a spent budget never opens the browser', async () => {
  const deps = fakeDeps(beinleumiResult())
  const ctx = testContext({
    settings: { institution: 'beinleumi', username: 'someone', password: 'secret' },
    browser: fakeBrowser(),
    sync: { recentStarts: [ago(30), ago(300), ago(900)] },
  })
  await assert.rejects(makeProvider(deps).discover(ctx), (e: unknown) => {
    assert.ok(e instanceof PluginError)
    assert.equal(e.kind, 'rate-limit')
    assert.equal(e.message, 'sign_in_budget')
    errorText(e)
    return true
  })
  assert.equal(deps.sessions.length, 0)
  assert.equal(deps.options.length, 0)
  assert.equal(ctx.progressed.length, 0)
})
