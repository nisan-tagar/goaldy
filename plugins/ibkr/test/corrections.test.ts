import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KEEP_DAYS, planCorrections, type Written } from '../src/corrections.ts'
import { planned, type PlannedTrade } from '../src/fingerprint.ts'
import { exact, parseReport } from '../src/report.ts'
import { tradesFor } from '../src/trades.ts'
import { buildReport } from './fixtures/build-report.ts'

const trade = (externalId: string, date: string, price = 10): PlannedTrade =>
  planned({ kind: 'buy', date, externalId, symbol: 'ACME', name: 'ACME WIDGETS INC', quantity: 1, price })
const window = { from: '2026-11-01', to: '2026-11-30' }
const ids = (ts: { externalId: string }[]) => ts.map((t) => t.externalId)

test('with no saved state, everything is written and remembered', () => {
  const now = [trade('1', '2026-11-03'), trade('2', '2026-11-20')]
  const c = planCorrections({}, now, window)
  assert.deepEqual(ids(c.write), ['1', '2'])
  assert.deepEqual(c.remove, [])
  assert.deepEqual(c.warnings, [])
  assert.deepEqual(c.next, { 1: ['2026-11-03', now[0]!.fingerprint], 2: ['2026-11-20', now[1]!.fingerprint] })
})

test('the same report again writes nothing and keeps the state', () => {
  const now = [trade('1', '2026-11-03'), trade('2', '2026-11-20')]
  const first = planCorrections({}, now, window)
  const again = planCorrections(first.next, now, window)
  assert.deepEqual([again.write, again.remove, again.warnings], [[], [], []])
  assert.deepEqual(again.next, first.next)
})

test('a changed trade is taken back and written again, once', () => {
  const prev = planCorrections({}, [trade('1', '2026-11-03', 10)], window).next
  const changed = [trade('1', '2026-11-03', 11)]
  const c = planCorrections(prev, changed, window)
  assert.deepEqual(c.remove, [{ externalId: '1', date: '2026-11-03', why: 'changed' }])
  assert.deepEqual(ids(c.write), ['1'])
  assert.equal(c.next['1']![1], changed[0]!.fingerprint)
  const after = planCorrections(c.next, changed, window)
  assert.deepEqual([after.write, after.remove], [[], []])
})

test('a written trade the report no longer holds, inside its window, is taken back with a warning', () => {
  const prev = planCorrections({}, [trade('1', '2026-11-03'), trade('2', '2026-11-20')], window).next
  const c = planCorrections(prev, [trade('2', '2026-11-20')], window)
  assert.deepEqual(c.remove, [{ externalId: '1', date: '2026-11-03', why: 'gone' }])
  assert.deepEqual(c.write, [])
  assert.match(c.warnings[0]!, /1 of 2026-11-03.*no longer/)
  assert.equal(c.next['1'], undefined)
})

test('a written trade outside the report\'s window is left alone', () => {
  const prev: Written = { 9: ['2026-10-25', 'aaaaaaaaaaaaaaaa'] }
  const c = planCorrections(prev, [], window)
  assert.deepEqual([c.remove, c.warnings], [[], []])
  assert.deepEqual(c.next, prev)
})

test(`the state keeps ${KEEP_DAYS} days before the report's last day`, () => {
  const prev: Written = { old: ['2026-10-15', 'aaaaaaaaaaaaaaaa'], kept: ['2026-10-16', 'bbbbbbbbbbbbbbbb'] }
  const c = planCorrections(prev, [], window)
  assert.deepEqual(Object.keys(c.next), ['kept'])
})

test('a change to a trade older than the kept days is a warning naming the date and security, never a rewrite', () => {
  const wide = { from: '2026-09-01', to: '2026-11-30' }
  const prev: Written = { 5: ['2026-10-01', 'aaaaaaaaaaaaaaaa'] }
  const c = planCorrections(prev, [trade('5', '2026-10-01', 12)], wide)
  assert.deepEqual([c.write, c.remove], [[], []])
  assert.match(c.warnings[0]!, /ACME.*2026-10-01/)
})

test('a trade older than the kept days and not remembered is written: the route answers a repeat unchanged', () => {
  const wide = { from: '2026-09-01', to: '2026-11-30' }
  const c = planCorrections({}, [trade('6', '2026-09-10')], wide)
  assert.deepEqual(ids(c.write), ['6'])
  assert.equal(c.next['6'], undefined)
})

test('a trade cancelled in a later report is taken back', () => {
  const [st] = parseReport(buildReport()).statements
  const first = planCorrections({}, tradesFor(st!, '2026-01-01').trades, window)
  const acme = st!.trades[0]!
  const cancel = { ...acme, transactionID: '9000000917', buySell: 'BUY (Ca.)', quantity: exact('-4') }
  const later = tradesFor({ ...st!, trades: [...st!.trades, cancel] }, '2026-01-01')
  const c = planCorrections(first.next, later.trades, window)
  assert.deepEqual(c.remove, [{ externalId: '9000000101', date: '2026-11-03', why: 'gone' }])
  assert.deepEqual(c.write, [])
})
