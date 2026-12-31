/** The real dependencies: the library, the browser session and the clock. Only `main.ts` imports this. */
import { createScraper, type ScraperOptions } from 'israeli-bank-scrapers-core'
import { openSession } from './browser.ts'
import type { Deps } from './scrape.ts'

export function realDeps(): Deps {
  return {
    // readSettings gives the institution's own fields, the credentials shape the library wants.
    createScraper: (o) => createScraper(o as ScraperOptions) as unknown as ReturnType<Deps['createScraper']>,
    openSession,
    now: () => new Date(),
  }
}
