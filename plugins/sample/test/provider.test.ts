import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { testContext } from '@goaldy/sdk/testing'
import { provider } from '../src/provider.ts'

// The fake Goaldy refuses any write the manifest does not ask for, as Goaldy does.
const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'))
const account = { externalId: 'S1', accountId: 'acc-1', sync: {}, historyFrom: '2026-01-01' }

test('check needs no sign-in', async () => {
  assert.deepEqual(await provider.check(testContext({ permissions: manifest.permissions })), { ok: true })
})

test('discover lists the one account', async () => {
  const accounts = await provider.discover(testContext({ permissions: manifest.permissions }))
  assert.deepEqual(accounts.map((a) => a.externalId), ['S1'])
})

test('sync writes one trade and one value point, dated History from', async () => {
  const ctx = testContext({ accounts: [account], permissions: manifest.permissions })
  const outcome = await provider.sync(ctx)
  assert.equal(ctx.goaldy.trades.length, 1)
  assert.equal(ctx.goaldy.trades[0]?.trade.date, '2026-01-01')
  assert.deepEqual(ctx.goaldy.valuations.map((v) => [v.row.asOfDate, v.row.value]), [['2026-01-01', 1234.5]])
  assert.deepEqual(outcome.perAccount[0]?.counts, { trades: 1, valuations: 1 })
})

test('a second sync is a replay: nothing is written twice', async () => {
  const ctx = testContext({ accounts: [account], permissions: manifest.permissions })
  await provider.sync(ctx)
  await provider.sync(ctx)
  assert.equal(ctx.goaldy.trades.length, 1)
  assert.equal(ctx.goaldy.valuations.length, 1)
})
