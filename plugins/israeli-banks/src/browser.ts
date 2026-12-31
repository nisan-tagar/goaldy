/**
 * The browser session: Puppeteer over the host's browser, one fresh context per job, each page
 * given Moneyman's disguises, and a Cloudflare challenge noted, never answered. The browser itself
 * is the host's: the plugin closes its context and disconnects, and the host ends Chromium.
 */
import type { Browser, BrowserContext, ConnectionTransport } from 'puppeteer-core'
import { BrowserProtocolError, type PluginBrowser } from '@goaldy/sdk/plugin'

/** Puppeteer's transport over the host's browser: each call sent with the SDK's own id, answered with Puppeteer's. */
export function transportOver(browser: PluginBrowser): ConnectionTransport {
  const transport: ConnectionTransport = {
    send(message) {
      const { id, method, params, sessionId } = JSON.parse(message) as { id: number; method: string; params?: Record<string, unknown>; sessionId?: string }
      const answer = (body: object) => transport.onmessage?.(JSON.stringify({ id, ...body, ...(sessionId ? { sessionId } : {}) }))
      browser.send(method, params ?? {}, sessionId).then(
        (result) => answer({ result }),
        (err: unknown) => answer({ error: err instanceof BrowserProtocolError ? { code: err.code, message: err.message } : { code: -32000, message: String(err) } }),
      )
    },
    close() { browser.close() },
  }
  browser.on((event) => transport.onmessage?.(JSON.stringify(event)))
  browser.onClose(() => transport.onclose?.())
  return transport
}

/** What the plugin does to a page: Puppeteer's `Page`, as far as it is used. */
export interface PageLike {
  evaluate(fn: () => string): Promise<string>
  setUserAgent(ua: string): Promise<void>
  setExtraHTTPHeaders(h: Record<string, string>): Promise<void>
  evaluateOnNewDocument(fn: () => void): Promise<unknown>
  on(event: 'framenavigated', fn: (frame: { url(): string }) => void): unknown
}

/** Moneyman's per-page treatment (src/scraper/browser.ts lines 56 to 92 at e1e538d). */
export async function disguise(page: PageLike): Promise<void> {
  const userAgent = await page.evaluate(() => navigator.userAgent)
  await page.setUserAgent(userAgent.replace('HeadlessChrome/', 'Chrome/'))
  await page.setExtraHTTPHeaders({ 'accept-language': 'en-US,en;q=0.9,he;q=0.8' })
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
    Object.defineProperty(navigator, 'language', { get: () => 'en-US' })
    Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en', 'he'] })
  })
}

/** The query parameter of a Cloudflare challenge navigation. */
export const CHALLENGE_URL_MARK = '__cf_chl_rt_tk'

/** Calls `seen` on each navigation to a challenge. Nothing is clicked or solved. */
export function watchChallenges(page: PageLike, seen: () => void): void {
  page.on('framenavigated', (frame) => {
    const url = frame.url()
    if (!url || url === 'about:blank') return
    if (url.includes(CHALLENGE_URL_MARK)) seen()
  })
}

export interface Session {
  context: BrowserContext
  challengeSeen(): boolean
  /** Closes the context, then disconnects; never throws; a second call does nothing. */
  close(): Promise<void>
}

export async function openSessionWith(connect: (o: object) => Promise<Browser>, browser: PluginBrowser, signal: AbortSignal): Promise<Session> {
  const pptr = await connect({ transport: transportOver(browser), defaultViewport: null })
  const context = await pptr.createBrowserContext()
  let challenge = false
  context.on('targetcreated', (target) => {
    if (String(target.type()) !== 'page') return
    void (async () => {
      const page = await target.page()
      if (!page) return
      const like = page as unknown as PageLike
      await disguise(like)
      watchChallenges(like, () => { challenge = true })
    })().catch(() => {})
  })
  let closing: Promise<void> | undefined
  const close = (): Promise<void> => {
    closing ??= (async () => {
      try { await context.close() } catch { /* the host ends the browser anyway */ }
      try { await pptr.disconnect() } catch { /* as above */ }
    })()
    return closing
  }
  if (signal.aborted) void close()
  else signal.addEventListener('abort', () => { void close() }, { once: true })
  return { context, challengeSeen: () => challenge, close }
}

/** The real session: Puppeteer is required here, never imported as a value, so it bundles once. */
export async function openSession(browser: PluginBrowser, signal: AbortSignal): Promise<Session> {
  const { connect } = require('puppeteer-core') as { connect: (o: object) => Promise<Browser> }
  return openSessionWith(connect, browser, signal)
}
