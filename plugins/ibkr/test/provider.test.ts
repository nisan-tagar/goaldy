import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PluginError } from '@goaldy/sdk/plugin'
import { testContext } from '@goaldy/sdk/testing'
import { accountsOf } from '../src/accounts.ts'
import { makeProvider } from '../src/provider.ts'
import { parseReport } from '../src/report.ts'
import { buildReport } from './fixtures/build-report.ts'

const TOKEN = '123456789012345678901234'
const settings = { token: TOKEN, queryId: '987654', tokenExpires: '2027-06-30' }

const answer = (status: string, more: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<FlexStatementResponse>\n<Status>${status}</Status>\n${more}\n</FlexStatementResponse>\n`
const sent = answer('Success', '<ReferenceCode>5555555555</ReferenceCode>')
const invalid = answer('Fail', '<ErrorCode>1015</ErrorCode>\n<ErrorMessage>Token is invalid.</ErrorMessage>')

/** A fake service: answers the request, then the report (or the replies given). */
function service(replies: string[] = [sent, buildReport()]) {
  const urls: string[] = []
  const fetch = (async (input: string | URL | Request) => {
    urls.push(String(input))
    const reply = replies.shift()
    if (reply === undefined) throw new Error('asked more than the test expected')
    return new Response(reply, { status: 200 })
  }) as typeof globalThis.fetch
  return { provider: makeProvider({ fetch, wait: async () => {} }), urls }
}

const kind = (k: string) => (e: unknown) => e instanceof PluginError && e.kind === k && !e.message.includes(TOKEN)

test('check fetches one report with the query\'s own period and answers the token\'s expiry', async () => {
  const s = service()
  assert.deepEqual(await s.provider.check(testContext({ settings })), { ok: true, expires: '2027-06-30' })
  assert.equal(s.urls.length, 2)
  assert.equal(new URL(s.urls[0]!).searchParams.get('fd'), null)
})

test('check without an expiry setting answers no expiry', async () => {
  const s = service()
  const result = await s.provider.check(testContext({ settings: { token: TOKEN, queryId: '987654' } }))
  assert.deepEqual(result, { ok: true })
})

test('check without a token or a query ID fails as sign-in and asks nothing', async () => {
  for (const missing of [{ queryId: '987654' }, { token: TOKEN }, { token: '', queryId: '987654' }]) {
    const s = service()
    await assert.rejects(s.provider.check(testContext({ settings: missing })), kind('sign-in'))
    assert.equal(s.urls.length, 0)
  }
})

test('check with a wrong token fails as sign-in, the token in no message', async () => {
  const s = service([invalid])
  await assert.rejects(s.provider.check(testContext({ settings })), kind('sign-in'))
})

test('discover answers one account per statement', async () => {
  const s = service()
  const accounts = await s.provider.discover(testContext({ settings }))
  assert.deepEqual(accounts, [
    { externalId: 'U0000001', number: 'U0000001', name: 'Family brokerage', institution: 'Interactive Brokers', kind: 'investment', currencies: ['USD', 'EUR'], offers: ['trades', 'transfers', 'valueHistory'] },
    { externalId: 'U0000002', number: 'U0000002', name: 'Individual account', institution: 'Interactive Brokers', kind: 'investment', currencies: ['USD', 'EUR'], offers: ['trades', 'transfers', 'valueHistory'] },
  ])
})

test('an account with neither alias nor customer type is named by its ID', () => {
  const xml = buildReport().replace('acctAlias="" currency="USD" customerType="Individual"', 'acctAlias="" currency="USD" customerType=""')
  const [, two] = accountsOf(parseReport(xml))
  assert.equal(two!.name, 'Account U0000002')
})

test('a query without Account Information fails discover naming the section', () => {
  assert.throws(() => accountsOf(parseReport(buildReport({ omit: ['AccountInformation'] }))),
    (e) => e instanceof PluginError && e.kind === 'plugin-error' && /Account Information/.test(e.message))
})

test('sync is not built yet: it fails as a plugin error and writes nothing', async () => {
  const s = service()
  const ctx = testContext({ settings })
  await assert.rejects(s.provider.sync(ctx), kind('plugin-error'))
  assert.equal(ctx.goaldy.calls.length, 0)
})
