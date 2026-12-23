/**
 * The Flex Web Service (version 3): the only file that talks to Interactive Brokers. One report is
 * two requests: SendRequest with the token and the query ID answers a reference code;
 * GetStatement with the reference code answers the report, or "not ready" (1019) until it is.
 *
 * The HTTP status is never the signal: the service answers 200 with `Status` `Fail` for a wrong
 * token. Every answer is read by its body. No message thrown here holds the token, and no error
 * carries a `cause` (a fetch failure's cause can name the address, which holds the token).
 */
import { PluginError, type JobError } from '@goaldy/sdk/plugin'
import { XMLParser } from 'fast-xml-parser'

const SERVICE = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService'

/** The code for "Statement generation in progress": collect again after a wait. Seen by the probe. */
const NOT_READY = 1019

/**
 * What each error code means for the job. 1015 (an invalid token) and 1019 (not ready) were seen
 * by the probe of 2026-12-22. Every other code is from IBKR's Flex Web Service documentation as
 * recalled, NOT VERIFIED against the live service or the current page: confirm before relying on
 * one. A code not here is provider-down: the next sync tries again.
 */
const ERRORS: Record<number, JobError> = {
  1015: 'sign-in', // Token is invalid. (seen)
  1010: 'sign-in', // unverified: legacy Flex Queries are no longer supported
  1011: 'sign-in', // unverified: service account is inactive
  1012: 'sign-in', // unverified: token has expired
  1013: 'sign-in', // unverified: IP restriction
  1014: 'sign-in', // unverified: query is invalid
  1016: 'sign-in', // unverified: account is invalid
  1018: 'rate-limit', // unverified: too many requests from this token (one a second, ten a minute)
  1001: 'provider-down', // unverified: statement could not be generated at this time
  1003: 'provider-down', // unverified: statement is not available
  1004: 'provider-down', // unverified: statement is incomplete at this time
  1005: 'provider-down', // unverified: settlement data is not ready
  1006: 'provider-down', // unverified: FIFO P/L data is not ready
  1007: 'provider-down', // unverified: MTM P/L data is not ready
  1008: 'provider-down', // unverified: MTM and FIFO P/L data is not ready
  1009: 'provider-down', // unverified: the server is under heavy load
  1017: 'provider-down', // unverified: reference code is invalid (it may have expired)
  1020: 'plugin-error', // unverified: invalid request or unable to validate request
  1021: 'provider-down', // unverified: statement could not be retrieved at this time
}

/**
 * The waits before each collection, in milliseconds; the last repeats. With SendRequest this is at
 * most nine requests in the first minute and six a minute after: inside the service's pacing of one
 * request a second and ten a minute.
 */
const WAITS = [2000, 3000, 5000, 5000, 10_000]

export type Wait = (ms: number, signal: AbortSignal) => Promise<void>

/** Waits until the next request may go out. */
export type Pace = (signal: AbortSignal) => Promise<void>

/** The service's pacing (documentation): one request a second, ten a minute. */
const MIN_GAP_MS = 1000
const PER_MINUTE = 10

/**
 * A pacer for one job: each request waits until it is at least a second after the last one and
 * the eleventh is a minute after the first of the ten before it. It keeps the times it gave out,
 * so a stand-in `wait` that returns at once (a test) still sees the waits it would have had.
 */
export function makePacer(wait: Wait, now: () => number = Date.now): Pace {
  const given: number[] = []
  return async (signal) => {
    const t = now()
    const last = given.at(-1)
    let at = Math.max(t, last === undefined ? t : last + MIN_GAP_MS)
    if (given.length >= PER_MINUTE) at = Math.max(at, given[given.length - PER_MINUTE]! + 60_000)
    if (at > t) await wait(at - t, signal)
    given.push(at)
    if (given.length > PER_MINUTE) given.shift()
  }
}

export interface FetchReportOptions {
  token: string
  queryId: string
  /** The first day, `YYYY-MM-DD`; with `to`, or neither (the query's own period). */
  from?: string | undefined
  /** The last day, `YYYY-MM-DD`. */
  to?: string | undefined
  signal: AbortSignal
  /** Stands in for the global fetch in tests. */
  fetch?: typeof globalThis.fetch | undefined
  /** Stands in for the timer in tests. */
  wait?: Wait | undefined
  /** The job's pacer, shared by every report of a job; one of its own when left out. */
  pace?: Pace | undefined
}

/** Waits `ms`, or rejects with the signal's reason when it aborts first. */
export const sleep: Wait = (ms, signal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) { reject(signal.reason); return }
  const onAbort = () => { clearTimeout(timer); reject(signal.reason) }
  const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
  signal.addEventListener('abort', onAbort, { once: true })
})

const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false })

/** The name of the document's first element, past the prolog, comments and doctype. */
function rootName(xml: string): string | null {
  const m = /^\uFEFF?\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<([A-Za-z_][\w.-]*)/.exec(xml)
  return m ? m[1]! : null
}

interface ServiceAnswer { status: string; code: number | null; message: string; referenceCode: string }

function readAnswer(xml: string): ServiceAnswer | null {
  if (rootName(xml) !== 'FlexStatementResponse') return null
  let doc: unknown
  try { doc = parser.parse(xml) } catch { return null }
  const r = (doc as { FlexStatementResponse?: unknown }).FlexStatementResponse
  if (typeof r !== 'object' || r === null) return null
  const text = (k: string) => { const v = (r as Record<string, unknown>)[k]; return typeof v === 'string' ? v.trim() : '' }
  const code = /^\d+$/.test(text('ErrorCode')) ? Number(text('ErrorCode')) : null
  return { status: text('Status'), code, message: text('ErrorMessage'), referenceCode: text('ReferenceCode') }
}

/** The two requests of a report: SendRequest (the report request) and GetStatement (the report). */
type Step = 'request' | 'report'

/** The message keys for each request's failures (`locales/<tag>.json`, `messages`). */
const STEP: Record<Step, { refused: string; refusedSaid: string; unreachable: string }> = {
  request: { refused: 'flex_refused_request', refusedSaid: 'flex_refused_request_said', unreachable: 'flex_unreachable_request' },
  report: { refused: 'flex_refused_report', refusedSaid: 'flex_refused_report_said', unreachable: 'flex_unreachable_report' },
}

const yyyymmdd = (iso: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new PluginError('plugin-error', 'not_a_day', { value: iso.slice(0, 20) })
  return iso.replaceAll('-', '')
}

/** Fetches one Activity Flex report and returns its XML text. */
export async function fetchReport(opts: FetchReportOptions): Promise<string> {
  const { token, queryId, signal } = opts
  const fetch = opts.fetch ?? globalThis.fetch
  const wait = opts.wait ?? sleep
  const pace = opts.pace ?? makePacer(wait)
  if ((opts.from === undefined) !== (opts.to === undefined)) {
    throw new PluginError('plugin-error', 'range_needs_both')
  }

  /** The service's own text, safe to show: the token removed, kept to one short line. */
  const safe = (text: string) => (token === '' ? text : text.split(token).join('[token]')).replace(/\s+/g, ' ').trim().slice(0, 200)
  const refused = (step: Step, a: ServiceAnswer): PluginError => {
    const kind = a.code === null ? 'provider-down' : ERRORS[a.code] ?? 'provider-down'
    const code = a.code === null ? safe(a.status) || '?' : a.code
    const said = safe(a.message)
    return said ? new PluginError(kind, STEP[step].refusedSaid, { code, said }) : new PluginError(kind, STEP[step].refused, { code })
  }

  const ask = async (step: Step, path: string, params: Record<string, string>): Promise<{ body: string; status: number }> => {
    signal.throwIfAborted()
    await pace(signal)
    const url = `${SERVICE}/${path}?${new URLSearchParams({ t: token, ...params, v: '3' })}`
    let res: Response
    let body: string
    try {
      res = await fetch(url, { signal })
      body = await res.text()
    } catch {
      signal.throwIfAborted()
      throw new PluginError('provider-down', STEP[step].unreachable)
    }
    return { body, status: res.status }
  }

  const range = opts.from !== undefined && opts.to !== undefined ? { fd: yyyymmdd(opts.from), td: yyyymmdd(opts.to) } : {}
  const sent = await ask('request', 'SendRequest', { q: queryId, ...range })
  const request = readAnswer(sent.body)
  if (!request) throw new PluginError('provider-down', 'flex_request_unreadable', { status: sent.status })
  if (request.status !== 'Success') throw refused('request', request)
  if (!/^\d+$/.test(request.referenceCode)) throw new PluginError('provider-down', 'flex_no_reference_code')

  for (let attempt = 0; ; attempt++) {
    await wait(WAITS[Math.min(attempt, WAITS.length - 1)]!, signal)
    const got = await ask('report', 'GetStatement', { q: request.referenceCode })
    if (rootName(got.body) === 'FlexQueryResponse') return got.body
    const answer = readAnswer(got.body)
    if (!answer) throw new PluginError('provider-down', 'flex_report_unreadable', { status: got.status })
    if (answer.code === NOT_READY) continue
    throw refused('report', answer)
  }
}
