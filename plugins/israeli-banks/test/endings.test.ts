import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PluginError, SiteBlockedError } from '@goaldy/sdk/plugin'
import { BLOCK_PATTERNS, endingOf, endingOfThrow, isBlockText, scrub } from '../src/endings.ts'
import { errorText } from './text.ts'

const SECRETS = ['someone', 'p@ss w0rd!']

function assertEnding(e: Error, kind: string, key: string) {
  assert.ok(e instanceof PluginError, String(e))
  assert.ok(!(e instanceof SiteBlockedError), 'not a block')
  assert.equal(e.kind, kind)
  assert.equal(e.message, key)
  errorText(e) // the locale has it, every placeholder filled
}
const failed = (errorType: string, errorMessage = 'x') => ({ errorType, errorMessage })

test('INVALID_PASSWORD is a refused sign-in', () => assertEnding(endingOf(failed('INVALID_PASSWORD'), false, SECRETS), 'sign-in', 'sign_in_refused'))
test('CHANGE_PASSWORD asks for a new password', () => assertEnding(endingOf(failed('CHANGE_PASSWORD'), false, SECRETS), 'sign-in', 'change_password'))
// The library's handleLoginResult has no case for these: its default throws, and scrape() turns
// the throw into GENERIC with this message (base-scraper-with-browser.js, base-scraper.js).
const unexpected = (r: string) => failed('GENERIC', `unexpected login result "${r}"`)
test('a locked account, as the library reports it, is a locked account', () => assertEnding(endingOf(unexpected('ACCOUNT_BLOCKED'), false, SECRETS), 'sign-in', 'account_locked'))
test('a code request, as the library reports it, needs a code', () => assertEnding(endingOf(unexpected('TWO_FACTOR_RETRIEVER_MISSING'), false, SECRETS), 'sign-in', 'needs_code'))
test('an unrecognised answer to the sign-in is a sign-in ending', () => {
  assertEnding(endingOf(failed('GENERAL_ERROR', 'Login failed with UNKNOWN_ERROR error'), false, SECRETS), 'sign-in', 'sign_in_unrecognised')
})
test('TIMEOUT is the site down', () => assertEnding(endingOf(failed('TIMEOUT'), false, SECRETS), 'provider-down', 'site_timeout'))
test('TIMEOUT after a challenge is a block', () => {
  assert.ok(endingOf(failed('TIMEOUT', 'waiting for selector failed'), true, SECRETS) instanceof SiteBlockedError)
})
test('refusals and challenges the library words as errors are blocks', () => {
  const texts = [
    'Failed to navigate to url the login page, status code: 403',
    'Failed to navigate to url the login page, status code: 429',
    'sending a request to the institute server returned with status code 403',
    'Max API login bootstrap is unavailable or blocked',
    'Max API login returned a non-JSON response or challenge',
    'Max API login request failed (403)',
    'Max API login request failed (429)',
  ]
  for (const t of texts) assert.ok(endingOf(failed('GENERIC', t), false, SECRETS) instanceof SiteBlockedError, t)
  assertEnding(endingOf(failed('GENERIC', 'Failed to navigate to url the login page, status code: 500'), false, SECRETS), 'provider-down', 'site_error')
  assertEnding(endingOf(failed('GENERIC', 'Max API login request failed (500)'), false, SECRETS), 'provider-down', 'site_error')
})
test('another type with block text is a block', () => {
  assert.ok(endingOf(failed('GENERIC', 'Sorry, you have been blocked'), false, SECRETS) instanceof SiteBlockedError)
})
test('another type after a challenge is a block', () => {
  assert.ok(endingOf(failed('GENERAL_ERROR', 'element not found'), true, SECRETS) instanceof SiteBlockedError)
})
test('another type otherwise is a site error with its reason', () => {
  const e = endingOf(failed('GENERAL_ERROR', 'element not found'), false, SECRETS)
  assertEnding(e, 'provider-down', 'site_error')
  assert.deepEqual((e as PluginError).values, { reason: 'element not found' })
})
test('a throw with block text is a block', () => {
  assert.ok(endingOfThrow(new Error('Automation detected and blocked by server. Status: 403'), false, false, SECRETS) instanceof SiteBlockedError)
})
test('a throw after a challenge is a block', () => {
  assert.ok(endingOfThrow(new Error('Navigation timeout of 30000 ms exceeded'), true, false, SECRETS) instanceof SiteBlockedError)
})
test('a throw after the abort is rethrown as it is', () => {
  const err = new Error('Target closed')
  assert.equal(endingOfThrow(err, false, true, SECRETS), err)
})
test('any other throw is a site error', () => {
  const e = endingOfThrow(new Error('net::ERR_CONNECTION_RESET'), false, false, SECRETS)
  assertEnding(e, 'provider-down', 'site_error')
  assert.deepEqual((e as PluginError).values, { reason: 'Error: net::ERR_CONNECTION_RESET' })
})

test('a locked account is not a block', () => {
  const e = endingOf(unexpected('ACCOUNT_BLOCKED'), true, SECRETS)
  assert.ok(!(e instanceof SiteBlockedError))
  assertEnding(e, 'sign-in', 'account_locked')
})

test('each Moneyman pattern blocks', () => {
  const texts = [
    '<title>Attention Required! | Cloudflare</title>',
    'Sorry, you have been blocked',
    'Please enable cookies. This site uses Cloudflare',
    'Ray ID: 0000000000000000',
    'Cloudflare is checking your security',
    '<div id="cf-error-details">',
    'Automation detected and blocked by server. Status: 403',
  ]
  BLOCK_PATTERNS.slice(0, texts.length).forEach((re, i) => assert.match(texts[i]!, re))
  for (const t of texts) assert.ok(isBlockText(t), t)
  assert.ok(!isBlockText('The password is wrong'))
})

test('a scrape cut by the deadline is not a block', () => {
  const err = new Error('Sorry, you have been blocked')
  const e = endingOfThrow(err, true, true, SECRETS)
  assert.ok(!(e instanceof SiteBlockedError))
  assert.ok(!(e instanceof PluginError))
  assert.equal(e, err)
})

test('credentials never reach an ending', () => {
  const [user, pass] = SECRETS as [string, string]
  const message = `sign-in with ${user} and ${pass} failed at /login?u=${encodeURIComponent(user)}&p=${encodeURIComponent(pass)}`
  for (const e of [endingOf(failed('GENERAL_ERROR', message), false, SECRETS), endingOfThrow(new Error(message), false, false, SECRETS)]) {
    const shown = JSON.stringify({ message: e.message, values: (e as PluginError).values, text: errorText(e) })
    for (const s of [user, pass, encodeURIComponent(pass)]) assert.ok(!shown.includes(s), `${s} in ${shown}`)
    assert.ok(shown.includes('[redacted]'))
  }
  assert.ok(scrub('x'.repeat(500), SECRETS).length <= 200)
  assert.ok(!scrub(JSON.stringify({ p: 'a"b\\c' }), ['a"b\\c']).includes('b\\\\c'))
})
