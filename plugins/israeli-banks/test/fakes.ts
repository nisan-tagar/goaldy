/**
 * Fakes for the library and the browser session: nothing here opens a browser or reaches a bank.
 * `fakeDeps` records every `createScraper` option, every `scrape` call and every session.
 */
import type { BrowserContext } from 'puppeteer-core'
import type { ScraperScrapingResult } from 'israeli-bank-scrapers-core/lib/scrapers/interface.js'
import type { Deps } from '../src/scrape.ts'
import type { Session } from '../src/browser.ts'

export const NOW = new Date('2026-12-24T10:00:00Z')

/** What `scrape` does: answer a result, throw, or never settle. */
export type Outcome = ScraperScrapingResult | Error | 'never'

export interface FakeDeps extends Deps {
  readonly options: Record<string, unknown>[]
  readonly scrapes: Record<string, string>[]
  readonly sessions: { closed: number }[]
}

export function fakeSession(challenge = false): Session & { closed: number } {
  const s = {
    context: {} as BrowserContext,
    closed: 0,
    challengeSeen: () => challenge,
    close: async () => { s.closed++ },
  }
  return s
}

export function fakeDeps(outcome: Outcome, opts: { now?: Date; progress?: string[]; challenge?: boolean } = {}): FakeDeps {
  const options: Record<string, unknown>[] = []
  const scrapes: Record<string, string>[] = []
  const sessions: (Session & { closed: number })[] = []
  return {
    options,
    scrapes,
    sessions,
    now: () => opts.now ?? NOW,
    openSession: async () => {
      const s = fakeSession(opts.challenge)
      sessions.push(s)
      return s
    },
    createScraper: (o) => {
      options.push(o as Record<string, unknown>)
      let listener: ((id: string, p: { type: string }) => void) | undefined
      return {
        onProgress: (f) => { listener = f },
        scrape: async (c) => {
          scrapes.push(c)
          for (const type of opts.progress ?? ['START_SCRAPING', 'LOGGING_IN', 'LOGIN_SUCCESS', 'END_SCRAPING']) listener?.(String(o && (o as { companyId?: string }).companyId), { type })
          if (outcome === 'never') return new Promise<ScraperScrapingResult>(() => {})
          if (outcome instanceof Error) throw outcome
          return structuredClone(outcome)
        },
      }
    },
  }
}
