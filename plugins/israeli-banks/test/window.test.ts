import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { JobAccount } from '@goaldy/sdk'
import { institutionOf } from '../src/institutions.ts'
import {
  FALLBACK_DAYS, READ_BACK_DEFAULT, READ_BACK_MAX, earliestReadable, jobStart, linkKey, linkStart, nextState, readBackDays, readState,
  type SavedSync,
} from '../src/window.ts'

const beinleumi = institutionOf('beinleumi')!
const yahav = institutionOf('yahav')!
const hapoalim = institutionOf('hapoalim')!
const visaCal = institutionOf('visaCal')!
const link = (historyFrom: string, accountId = 'acc-1', externalId = '000111222333'): JobAccount => ({ externalId, accountId, sync: {}, historyFrom })
const empty = (): SavedSync => ({ v: 1, links: {} })
const through = (a: JobAccount, day: string): SavedSync => ({ v: 1, links: { [linkKey(a)]: { through: day } } })

test('first sync reads from History from', () => {
  assert.equal(linkStart(link('2023-12-29'), empty(), '2026-12-28', 14, beinleumi), '2023-12-29')
})

test('a capped institution\'s first sync', () => {
  const a = link('2025-01-01')
  const start = linkStart(a, empty(), '2026-12-28', 14, yahav)
  assert.equal(start, '2025-01-01')
  assert.equal(earliestReadable(yahav, '2026-12-28'), '2026-09-29')
  assert.equal(jobStart([start], yahav, '2026-12-28'), '2026-09-29')
})

test('a first read too long reads a year next', () => {
  assert.equal(FALLBACK_DAYS, 365)
  const a = link('2023-12-29')
  const saved = nextState([], '2026-12-27', [a])
  assert.deepEqual(saved.links[linkKey(a)], { tooLong: true })
  assert.equal(linkStart(a, saved, '2026-12-28', 14, beinleumi), '2025-12-28')
  const y = link('2026-10-01', 'acc-2')
  assert.equal(linkStart(y, nextState([], '2026-12-27', [y]), '2026-12-28', 14, yahav), '2026-10-01')
  const y2 = link('2025-01-01', 'acc-3')
  assert.equal(linkStart(y2, nextState([], '2026-12-27', [y2]), '2026-12-28', 14, yahav), '2026-10-01') // today less Yahav's 88 days
  const later = nextState([a], '2026-12-28', [], saved)
  assert.deepEqual(later.links[linkKey(a)], { through: '2026-12-28' })
})

test('later syncs read the window', () => {
  const a = link('2023-12-29')
  assert.equal(linkStart(a, through(a, '2026-12-23'), '2026-12-24', 14, beinleumi), '2026-12-10')
})

test('the window is Goaldy\'s', () => {
  assert.equal(readBackDays({ readBackDays: 30 }, beinleumi), 30)
  assert.equal(readBackDays({}, beinleumi), 14)
  assert.equal(readBackDays({ readBackDays: 0 }, beinleumi), 14)
  assert.equal(readBackDays({ readBackDays: 2.5 }, beinleumi), 14)
  assert.equal(readBackDays({ readBackDays: -3 }, beinleumi), 14)
  assert.equal(readBackDays({ readBackDays: 400 }, beinleumi), 365)
  assert.equal(readBackDays({ readBackDays: 200 }, yahav), 88)
  assert.equal(readBackDays({ readBackDays: 365 }, hapoalim), 364)
})

test('the manifest agrees with the constants', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8')) as { sync: { readBack: { defaultDays: number; maxDays: number } } }
  assert.equal(manifest.sync.readBack.defaultDays, READ_BACK_DEFAULT)
  assert.equal(manifest.sync.readBack.maxDays, READ_BACK_MAX)
})

test('a long pause leaves no hole', () => {
  const a = link('2023-12-29')
  assert.equal(linkStart(a, through(a, '2026-10-01'), '2026-12-24', 14, beinleumi), '2026-10-01')
})

test('a moved link reads again', () => {
  const a = link('2023-12-29')
  const saved = through(a, '2026-12-23')
  assert.equal(linkStart(link('2023-12-29', 'acc-other'), saved, '2026-12-24', 14, beinleumi), '2023-12-29')
})

test('an earlier History from reads again', () => {
  const saved = through(link('2026-10-01'), '2026-12-27')
  assert.equal(linkStart(link('2025-01-01'), saved, '2026-12-28', 14, beinleumi), '2025-01-01')
})

test('never before History from', () => {
  const a = link('2026-12-20')
  assert.equal(linkStart(a, through(a, '2026-12-23'), '2026-12-24', 14, beinleumi), '2026-12-20')
  const b = link('2026-12-20', 'acc-2')
  assert.equal(linkStart(b, nextState([], '2026-12-23', [b]), '2026-12-24', 14, beinleumi), '2026-12-20')
})

test('the job starts at the earliest link, capped', () => {
  const starts = ['2026-12-10', '2025-01-01']
  assert.equal(jobStart(starts, hapoalim, '2026-12-24'), '2025-12-25')
  assert.equal(jobStart(starts, yahav, '2026-12-24'), '2026-09-25')
  assert.equal(jobStart(starts, visaCal, '2026-12-24'), '2025-06-25')
  assert.equal(jobStart(starts, beinleumi, '2026-12-24'), '2025-01-01')
  assert.equal(earliestReadable(beinleumi, '2026-12-24'), null)
})

test('state keeps only finished links', () => {
  const done = link('2025-01-01', 'acc-1')
  const failed = link('2025-01-01', 'acc-2')
  const fresh = nextState([done], '2026-12-28')
  assert.deepEqual(Object.keys(fresh.links), [linkKey(done)])
  // A link that did not finish keeps the record it had, so it reads from there next time.
  const kept = through(failed, '2026-12-20')
  const next = nextState([done], '2026-12-28', [], kept)
  assert.deepEqual(next.links[linkKey(done)], { through: '2026-12-28' })
  assert.deepEqual(next.links[linkKey(failed)], { through: '2026-12-20' })
  assert.equal(next.v, 1)
  assert.equal(linkKey(done), '000111222333|acc-1|2025-01-01')
})

test('readState takes only its own shape', () => {
  for (const bad of [null, undefined, { v: 2 }, [], 'x', { v: 1, links: [] }, { v: 1 }]) assert.deepEqual(readState(bad), empty())
  assert.deepEqual(readState({ v: 1, links: { k: { through: '2026-12-01' }, j: { tooLong: true }, bad: { through: 5 }, worse: 'x' } }), { v: 1, links: { k: { through: '2026-12-01' }, j: { tooLong: true } } })
  const a = link('2025-01-01')
  const round = readState(JSON.parse(JSON.stringify(nextState([a], '2026-12-28'))))
  assert.deepEqual(round.links[linkKey(a)], { through: '2026-12-28' })
})

test('200 links\' state is under 64 KiB', () => {
  const links = Array.from({ length: 200 }, (_, i) => link('2023-12-29', `acc-${'x'.repeat(30)}-${i}`, `${'9'.repeat(40)}${i}`))
  const size = Buffer.byteLength(JSON.stringify(nextState(links.slice(0, 100), '2026-12-28', links.slice(100))))
  assert.ok(size < 64 * 1024, `${size} bytes`)
})
