import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PluginError } from '@goaldy/sdk/plugin'
import { testContext } from '@goaldy/sdk/testing'
import { provider } from '../src/provider.ts'

// The fake Goaldy refuses any write the manifest does not ask for, as Goaldy does.
const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'))
const permissions = manifest.permissions
const settings = { token: 'an-example-token' }
const linked = { externalId: 'A1', accountId: 'acc-1', sync: {}, historyFrom: '2026-01-01' }

test('check without a token fails as sign-in', async () => {
  await assert.rejects(provider.check(testContext({ permissions })), (e) => e instanceof PluginError && e.kind === 'sign-in')
})

test('check with a token works', async () => {
  assert.equal((await provider.check(testContext({ settings, permissions }))).ok, true)
})

test('discover lists the accounts', async () => {
  const accounts = await provider.discover(testContext({ settings, permissions }))
  assert.deepEqual(accounts.map((a) => a.externalId), ['A1'])
})

test('sync writes one value point to the connected account', async () => {
  const ctx = testContext({ settings, permissions, accounts: [linked] })
  const outcome = await provider.sync(ctx)
  assert.equal(ctx.goaldy.valuations.length, 1)
  assert.equal(ctx.goaldy.valuations[0]?.accountId, 'acc-1')
  assert.deepEqual(outcome.perAccount[0]?.counts, { valuations: 1 })
})

test('sync writes nothing dated before History from', async () => {
  const ctx = testContext({ settings, permissions, accounts: [{ ...linked, historyFrom: '2999-01-01' }] })
  await provider.sync(ctx)
  assert.equal(ctx.goaldy.calls.length, 0)
  assert.deepEqual(ctx.warned, [{ key: 'no_balance', values: { account: 'A1' }, account: 'A1' }])
})

test('every message the code warns with has its English text', () => {
  const en = JSON.parse(readFileSync(new URL('../locales/en.json', import.meta.url), 'utf8'))
  assert.equal(typeof en.messages.no_balance, 'string')
})
