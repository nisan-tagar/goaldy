/**
 * How a job ends when the library fails: a refused sign-in, a site down, or a block. A block (a
 * robot check, a Cloudflare page) ends as `SiteBlockedError`, so nothing signs in again until the
 * household asks. A cut at the deadline is neither: the error goes on as it is. Any text shown is
 * scrubbed of the sign-in values first.
 */
import { PluginError, SiteBlockedError } from '@goaldy/sdk/plugin'

/**
 * Moneyman's `isCloudflareBlock` (src/scraper/cloudflareSolver.ts lines 15 to 30 at e1e538d), and
 * the library's own `assertAutomationNotBlocked` (lib/helpers/fetch.js).
 */
export const BLOCK_PATTERNS: readonly RegExp[] = [
  /Attention Required[\s\S]*Cloudflare/i,
  /Sorry, you have been blocked/i,
  /Please enable cookies[\s\S]*cloudflare/i,
  /Ray ID:/i,
  /cloudflare[\s\S]*security/i,
  /cf-error-details/i,
  /Automation detected and blocked by server/i,
  // A refusal or challenge the library words as an error: a navigation or Node request answered
  // 403 or 429 (base-scraper-with-browser.js, helpers/fetch.js), and Max's (scrapers/max.js).
  /status code:? (403|429)\b/i,
  /unavailable or blocked/i,
  /response or challenge/i,
  /request failed \((403|429)\)/i,
]

export function isBlockText(text: string): boolean {
  return typeof text === 'string' && BLOCK_PATTERNS.some((re) => re.test(text))
}

const REASON_MAX = 200

/** Each secret, raw and URL-encoded, becomes [redacted]; the text is cut to 200 characters. */
export function scrub(text: string, secrets: readonly string[]): string {
  const forms = new Set<string>()
  for (const s of secrets) {
    if (s === '') continue
    forms.add(s)
    forms.add(encodeURIComponent(s))
    forms.add(JSON.stringify(s).slice(1, -1))
  }
  let out = text
  for (const f of [...forms].sort((a, b) => b.length - a.length)) out = out.split(f).join('[redacted]')
  return out.slice(0, REASON_MAX)
}

/**
 * The library's handleLoginResult has no case for a locked account or a code request: its default
 * throws `unexpected login result "<result>"`, which scrape() returns as GENERIC with that message.
 */
const UNEXPECTED_LOGIN = /unexpected login result "(ACCOUNT_BLOCKED|TWO_FACTOR_RETRIEVER_MISSING)"/

/**
 * A failed result's ending. The bank's own answers come first (a locked account is never a block),
 * then a block, then a timeout: an unanswered challenge usually ends as the library's timeout.
 */
export function endingOf(result: { errorType?: string; errorMessage?: string }, challengeSeen: boolean, secrets: readonly string[]): Error {
  const message = result.errorMessage ?? ''
  const login = UNEXPECTED_LOGIN.exec(message)?.[1]
  const type = login ?? result.errorType
  switch (type) {
    case 'INVALID_PASSWORD': return new PluginError('sign-in', 'sign_in_refused')
    case 'CHANGE_PASSWORD': return new PluginError('sign-in', 'change_password')
    case 'ACCOUNT_BLOCKED': return new PluginError('sign-in', 'account_locked')
    case 'TWO_FACTOR_RETRIEVER_MISSING': return new PluginError('sign-in', 'needs_code')
  }
  if (challengeSeen || isBlockText(message)) return new SiteBlockedError()
  if (type === 'TIMEOUT') return new PluginError('provider-down', 'site_timeout')
  // The details were sent and the site answered with a page the library does not know.
  if (message.includes('Login failed with UNKNOWN_ERROR')) return new PluginError('sign-in', 'sign_in_unrecognised')
  return new PluginError('provider-down', 'site_error', { reason: scrub(message, secrets) })
}

/** A throw's ending. After the abort it goes on as it is: the SDK ends the job at the deadline. */
export function endingOfThrow(err: unknown, challengeSeen: boolean, aborted: boolean, secrets: readonly string[]): Error {
  if (aborted) return err instanceof Error ? err : new Error(scrub(String(err), secrets))
  const text = String(err)
  if (challengeSeen || isBlockText(text)) return new SiteBlockedError()
  return new PluginError('provider-down', 'site_error', { reason: scrub(text, secrets) })
}
