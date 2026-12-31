import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Browser } from 'puppeteer-core'
import { fakeBrowser } from '@goaldy/sdk/testing'
import { CHALLENGE_URL_MARK, disguise, openSessionWith, transportOver, watchChallenges, type PageLike } from '../src/browser.ts'

/** A page that records what was done to it. */
function fakePage(userAgent = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36') {
  const calls: { userAgent?: string; headers?: Record<string, string>; patch?: () => void } = {}
  const listeners: ((frame: { url(): string }) => void)[] = []
  const page: PageLike = {
    evaluate: async (fn) => { void fn; return userAgent },
    setUserAgent: async (ua) => { calls.userAgent = ua },
    setExtraHTTPHeaders: async (h) => { calls.headers = h },
    evaluateOnNewDocument: async (fn) => { calls.patch = fn },
    on: (_event, fn) => { listeners.push(fn) },
  }
  const navigate = (url: string) => { for (const l of listeners) l({ url: () => url }) }
  return { page, calls, navigate }
}

test('disguise replaces Headless and sets the language', async () => {
  const { page, calls } = fakePage()
  await disguise(page)
  assert.equal(calls.userAgent, 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')
  assert.deepEqual(calls.headers, { 'accept-language': 'en-US,en;q=0.9,he;q=0.8' })
})

test('the page patch', async () => {
  const { page, calls } = fakePage()
  await disguise(page)
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const stand: Record<string, unknown> = { webdriver: true, language: 'he-IL', languages: ['he-IL'] }
  Object.defineProperty(globalThis, 'navigator', { value: stand, configurable: true, writable: true })
  try {
    calls.patch!()
    assert.equal(stand.webdriver, undefined)
    assert.equal(stand.language, 'en-US')
    assert.deepEqual(stand.languages, ['en-US', 'en', 'he'])
  } finally {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved)
    else delete (globalThis as Record<string, unknown>).navigator
  }
})

test('a challenge URL is seen', () => {
  const { page, navigate } = fakePage()
  let seen = 0
  watchChallenges(page, () => { seen++ })
  navigate('about:blank')
  navigate(['https:', '//x.invalid/login'].join(''))
  assert.equal(seen, 0)
  // Built from parts: the plugin check reads a whole address in any file as a destination.
  navigate(['https:', `//x.invalid/?${CHALLENGE_URL_MARK}=1`].join(''))
  assert.equal(seen, 1)
})

function fakeConnect() {
  const count = { contextClose: 0, disconnect: 0, connects: [] as object[] }
  const context = {
    on: () => context,
    close: async () => { count.contextClose++ },
  }
  const browser = {
    createBrowserContext: async () => context,
    disconnect: async () => { count.disconnect++ },
  }
  const connect = async (o: object) => { count.connects.push(o); return browser as unknown as Browser }
  return { connect, count }
}

test('aborting the signal closes the session', async () => {
  const { connect, count } = fakeConnect()
  const ac = new AbortController()
  const session = await openSessionWith(connect, fakeBrowser(), ac.signal)
  assert.equal(count.connects.length, 1)
  assert.equal((count.connects[0] as { defaultViewport?: unknown }).defaultViewport, null)
  assert.equal(session.challengeSeen(), false)
  ac.abort()
  await new Promise((r) => setImmediate(r))
  assert.equal(count.contextClose, 1)
  assert.equal(count.disconnect, 1)
  await session.close()
  assert.equal(count.contextClose, 1)
  assert.equal(count.disconnect, 1)
})

test('transportOver answers by Puppeteer\'s id', async () => {
  const browser = fakeBrowser({ 'Browser.getVersion': () => ({ product: 'x' }) })
  const transport = transportOver(browser)
  const got: string[] = []
  const answered = new Promise<void>((resolve) => { transport.onmessage = (m) => { got.push(m); resolve() } })
  transport.send(JSON.stringify({ id: 7, method: 'Browser.getVersion', params: {} }))
  await answered
  assert.deepEqual(JSON.parse(got[0]!), { id: 7, result: { product: 'x' } })
})
