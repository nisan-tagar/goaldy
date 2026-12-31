/**
 * One sign-in and one scrape: the budget first, then one session, one scraper and one `scrape()`,
 * whatever the range. A refused or blocked sign-in is never retried. The read stops at
 * READ_BUDGET_MS so the job can still answer before Goaldy's deadline.
 */
import type { PluginBrowser, SyncContext } from '@goaldy/sdk/plugin'
import { PluginError } from '@goaldy/sdk/plugin'
import type { ScraperScrapingResult } from 'israeli-bank-scrapers-core/lib/scrapers/interface.js'
import type { TransactionsAccount } from 'israeli-bank-scrapers-core/lib/transactions.js'
import type { Session } from './browser.ts'
import { budgetRefusal } from './budget.ts'
import { jerusalemMidnight } from './dates.ts'
import { endingOf, endingOfThrow } from './endings.ts'
import type { ConnectionSettings } from './settings.ts'

/**
 * Moneyman's scraperOptions (src/scraper/index.ts lines 20-29 at e1e538d) and its futureMonths
 * default (src/config.schema.ts line 122). Moneyman also passes additionalTransactionInformation
 * and includeRawTransaction (both false, the library's default too), and
 * storeFailureScreenShotPath, not carried: the plugin writes no files.
 */
export const SCRAPER_OPTIONS = {
  navigationRetryCount: 3,
  viewportSize: { width: 1920, height: 1080 },
  futureMonthsToScrape: 1,
  optInFeatures: ['mizrahi:pendingIfHasGenericDescription', 'mizrahi:pendingIfNoIdentifier',
    'mizrahi:pendingIfTodayTransaction', 'isracard-amex:skipAdditionalTransactionInformation'],
} as const

export interface Deps {
  createScraper: (o: object) => {
    scrape(c: Record<string, string>): Promise<ScraperScrapingResult>
    onProgress(f: (id: string, p: { type: string }) => void): void
  }
  openSession: (b: PluginBrowser, s: AbortSignal) => Promise<Session>
  now: () => Date
}

/** Of maxJobMinutes 30: room to write and answer. */
export const READ_BUDGET_MS = 25 * 60_000

/** The scrape passed READ_BUDGET_MS; the session is closed first. */
export class ReadTooLong extends Error {
  constructor() { super('The read took longer than the plugin allows one job.') }
}

export async function signInAndScrape(ctx: SyncContext, s: ConnectionSettings, startDay: string, deps: Deps): Promise<TransactionsAccount[]> {
  const refusal = budgetRefusal(ctx.sync.recentStarts, deps.now())
  if (refusal !== null) throw new PluginError('rate-limit', 'sign_in_budget', { after: refusal.after })
  if (!ctx.browser) throw new Error('The job has no browser.')
  ctx.progress('Signing in', undefined, 'signing-in')
  const session = await deps.openSession(ctx.browser, ctx.signal)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    let result: ScraperScrapingResult
    try {
      const scraper = deps.createScraper({
        companyId: s.institution.id,
        startDate: jerusalemMidnight(startDay),
        browserContext: session.context,
        ...SCRAPER_OPTIONS,
      })
      scraper.onProgress((_id, p) => {
        // The library sends START_SCRAPING at the start of scrape(), before it signs in.
        if (p.type === 'START_SCRAPING') ctx.progress('Signing in', undefined, 'signing-in')
        else if (p.type === 'LOGIN_SUCCESS') ctx.progress('Signed in', undefined, 'reading')
      })
      const scraping = scraper.scrape(s.credentials)
      scraping.catch(() => {}) // a scrape cut by the budget may fail later: nobody waits for it
      const tooLong = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ReadTooLong()), READ_BUDGET_MS) })
      result = await Promise.race([scraping, tooLong])
    } catch (err) {
      if (err instanceof ReadTooLong) throw err
      throw endingOfThrow(err, session.challengeSeen(), ctx.signal.aborted, s.secrets)
    }
    if (!result.success) throw endingOf(result, session.challengeSeen(), s.secrets)
    return result.accounts ?? []
  } finally {
    clearTimeout(timer)
    await session.close()
  }
}
