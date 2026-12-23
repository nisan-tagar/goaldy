import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PluginError } from '@goaldy/sdk/plugin'
import { fetchReport, makePacer, sleep } from '../src/flex.ts'
import { buildReport } from './fixtures/build-report.ts'
import { errorText } from './text.ts'

const TOKEN = '123456789012345678901234'
const QUERY = '987654'
const SERVICE = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService'
const report = buildReport()

const answer = (status: string, more: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<FlexStatementResponse timestamp="22 December, 2026 09:00 AM EST">\n<Status>${status}</Status>\n${more}\n</FlexStatementResponse>\n`
const sent = answer('Success', `<ReferenceCode>5555555555</ReferenceCode>\n<Url>${SERVICE}/GetStatement</Url>`)
const failed = (code: number, message: string, status = 'Fail') =>
  answer(status, `<ErrorCode>${code}</ErrorCode>\n<ErrorMessage>${message}</ErrorMessage>`)
const notReady = failed(1019, 'Statement generation in progress. Please try again shortly.', 'Warn')

type Reply = string | { body: string; status: number } | Error

/** A fake fetch that answers in order and records each address it was asked. */
function fakeFetch(replies: Reply[]) {
  const urls: string[] = []
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    urls.push(String(input))
    init?.signal?.throwIfAborted()
    const reply = replies.shift()
    if (reply === undefined) throw new Error('the fake service was asked more than the test expected')
    if (reply instanceof Error) throw reply
    return typeof reply === 'string' ? new Response(reply, { status: 200 }) : new Response(reply.body, { status: reply.status })
  }
  return { fetch: fetch as typeof globalThis.fetch, urls }
}

const noWait = async () => {}
const options = (fetch: typeof globalThis.fetch, more: object = {}) =>
  ({ token: TOKEN, queryId: QUERY, signal: new AbortController().signal, fetch, wait: noWait, ...more })

const kind = (k: string) => (e: unknown) => e instanceof PluginError && e.kind === k

test('sends the request, then collects the report by its reference code', async () => {
  const f = fakeFetch([sent, report])
  assert.equal(await fetchReport(options(f.fetch)), report)
  assert.equal(f.urls.length, 2)
  const [send, get] = f.urls.map((u) => new URL(u))
  assert.equal(`${send!.origin}${send!.pathname}`, `${SERVICE}/SendRequest`)
  assert.deepEqual(Object.fromEntries(send!.searchParams), { t: TOKEN, q: QUERY, v: '3' })
  assert.equal(`${get!.origin}${get!.pathname}`, `${SERVICE}/GetStatement`)
  assert.deepEqual(Object.fromEntries(get!.searchParams), { t: TOKEN, q: '5555555555', v: '3' })
})

test('a date range is sent as fd and td, yyyymmdd', async () => {
  const f = fakeFetch([sent, report])
  await fetchReport(options(f.fetch, { from: '2026-01-01', to: '2026-11-30' }))
  const send = new URL(f.urls[0]!)
  assert.equal(send.searchParams.get('fd'), '20260101')
  assert.equal(send.searchParams.get('td'), '20261130')
})

test('a range needs both ends', async () => {
  await assert.rejects(fetchReport(options(fakeFetch([]).fetch, { from: '2026-01-01' })), kind('plugin-error'))
})

test('"not ready" (1019) is asked again, after a wait, until the report is ready', async () => {
  const f = fakeFetch([sent, notReady, notReady, report])
  const waits: number[] = []
  const wait = async (ms: number) => { waits.push(ms) }
  assert.equal(await fetchReport(options(f.fetch, { wait, pace: async () => {} })), report)
  assert.equal(f.urls.filter((u) => u.includes('/GetStatement')).length, 3)
  assert.equal(waits.length, 3, 'one wait before each collection')
  assert.ok(waits.every((ms) => ms >= 1000), 'never more than one request a second')
})

test('"not ready" stops when the signal aborts', async () => {
  const controller = new AbortController()
  const f = fakeFetch([sent, ...Array<string>(50).fill(notReady)])
  let waited = 0
  const wait = async (_ms: number, signal: AbortSignal) => {
    if (++waited === 4) controller.abort(new Error('the job deadline'))
    signal.throwIfAborted()
  }
  await assert.rejects(fetchReport({ ...options(f.fetch, { wait }), signal: controller.signal }), /the job deadline/)
  assert.ok(f.urls.length <= 5)
})

test('an invalid token (1015) is a sign-in error, on either request', async () => {
  const invalid = failed(1015, 'Token is invalid.')
  await assert.rejects(fetchReport(options(fakeFetch([invalid]).fetch)), kind('sign-in'))
  await assert.rejects(fetchReport(options(fakeFetch([sent, invalid]).fetch)), kind('sign-in'))
})

test('an expired token (1012) is a sign-in error', async () => {
  await assert.rejects(fetchReport(options(fakeFetch([failed(1012, 'Token has expired.')]).fetch)), kind('sign-in'))
})

test('too many requests (1018) is a rate-limit error', async () => {
  const f = fakeFetch([failed(1018, 'Too many requests have been made from this token. Please try again shortly.')])
  await assert.rejects(fetchReport(options(f.fetch)), kind('rate-limit'))
})

test('a service fault is provider-down', async () => {
  for (const replies of [
    [failed(1009, 'The server is under heavy load. Statement could not be generated at this time. Please try again shortly.')],
    [sent, failed(1021, 'Statement could not be retrieved at this time. Please try again shortly.')],
    [{ body: '<html><body>Service Unavailable</body></html>', status: 503 }],
    [sent, { body: '', status: 502 }],
    [new TypeError('fetch failed')],
    [answer('Success', '<Url>nothing to collect</Url>')],
  ] as Reply[][]) {
    await assert.rejects(fetchReport(options(fakeFetch(replies).fetch)), kind('provider-down'))
  }
})

test('an unknown error code is provider-down and names the code', async () => {
  await assert.rejects(fetchReport(options(fakeFetch([failed(1999, 'Something new.')]).fetch)), (e) => kind('provider-down')(e) && /1999/.test(errorText(e)))
})

test('an error code is passed as text, never as a number Goaldy would format ("1,015")', async () => {
  await assert.rejects(fetchReport(options(fakeFetch([failed(1015, 'Token is invalid.')]).fetch)),
    (e) => e instanceof PluginError && e.values?.code === '1015' && errorText(e) === 'Interactive Brokers refused the request (1015: Token is invalid.).')
})

test('no thrown message holds the token', async () => {
  const echo = `Token ${TOKEN} is invalid.`
  const cases: Reply[][] = [
    [failed(1015, echo)],
    [failed(1018, echo)],
    [failed(1009, echo)],
    [failed(1999, echo)],
    [sent, failed(1015, echo)],
    [{ body: `<html>${TOKEN}</html>`, status: 500 }],
    [new TypeError(`fetch failed for ${SERVICE}/SendRequest?t=${TOKEN}`)],
  ]
  for (const replies of cases) {
    const err = await fetchReport(options(fakeFetch(replies).fetch)).then(() => null, (e: unknown) => e)
    assert.ok(err instanceof Error, 'it fails')
    const seen = [err.message, String(err), err.stack ?? '', JSON.stringify(err), String((err as { cause?: unknown }).cause ?? '')].join('\n')
    assert.ok(!seen.includes(TOKEN), `the token leaked: ${err.message}`)
  }
})

test('the default wait ends early when the signal aborts', async () => {
  const controller = new AbortController()
  const pending = sleep(60_000, controller.signal)
  controller.abort(new Error('stopped'))
  await assert.rejects(pending, /stopped/)
})

test('the pacer keeps requests a second apart and ten to a minute', async () => {
  let clock = 0
  const waits: number[] = []
  const wait = async (ms: number) => { waits.push(ms); clock += ms }
  const pace = makePacer(wait, () => clock)
  const signal = new AbortController().signal
  const at: number[] = []
  for (let i = 0; i < 12; i++) { await pace(signal); at.push(clock) }
  for (let i = 1; i < at.length; i++) assert.ok(at[i]! - at[i - 1]! >= 1000, `request ${i}`)
  for (let i = 10; i < at.length; i++) assert.ok(at[i]! - at[i - 10]! >= 60_000, `request ${i} within a minute of ten others`)
  assert.equal(waits[0], 1000)
})

test('every request of a report goes through the pacer it is given', async () => {
  const { fetch } = fakeFetch([sent, notReady, report])
  let paced = 0
  await fetchReport(options(fetch, { pace: async () => { paced++ } }))
  assert.equal(paced, 3)
})
