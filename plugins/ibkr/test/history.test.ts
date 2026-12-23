import assert from 'node:assert/strict'
import { test } from 'node:test'
import { monthEnds } from '../src/history.ts'
import { exact, type EquityDay } from '../src/report.ts'

const day = (reportDate: string, total: string, accruals = '0'): EquityDay =>
  ({ reportDate, total: exact(total), cash: null, stock: null, dividendAccruals: exact(accruals), interestAccruals: exact('0') })

test('one point per month: its last day present, without the accruals, in the base currency', () => {
  const days = [day('2026-09-29', '100'), day('2026-09-30', '101.255', '0.25'), day('2026-10-30', '110'), day('2026-10-15', '105'), day('2026-11-03', '120')]
  assert.deepEqual(monthEnds(days, '2026-01-01', '2026-11-03', 'USD'), [
    { asOfDate: '2026-09-30', value: 101.01, currency: 'USD' },
    { asOfDate: '2026-10-30', value: 110, currency: 'USD' },
  ])
})

test('never before History from, and a month whose last day is before it gives nothing', () => {
  const days = [day('2026-09-30', '100'), day('2026-10-01', '101'), day('2026-10-31', '102'), day('2026-11-30', '103')]
  assert.deepEqual(monthEnds(days, '2026-10-01', '2026-12-01', 'USD').map((p) => p.asOfDate), ['2026-10-31', '2026-11-30'])
  assert.deepEqual(monthEnds(days, '2026-11-01', '2026-12-01', 'USD').map((p) => p.asOfDate), ['2026-11-30'])
})

test('never the statement\'s own date, nor a day of the statement\'s month', () => {
  const days = [day('2026-10-30', '100'), day('2026-11-27', '101'), day('2026-11-30', '102')]
  assert.deepEqual(monthEnds(days, '2026-01-01', '2026-11-30', 'USD').map((p) => p.asOfDate), ['2026-10-30'])
})

test('a currency with no minor unit; no negative zero', () => {
  const days = [day('2026-09-30', '1234.5'), day('2026-10-30', '-0.4')]
  const points = monthEnds(days, '2026-01-01', '2026-11-30', 'JPY')
  assert.deepEqual(points.map((p) => p.value), [1235, 0])
  assert.ok(Object.is(points[1]!.value, 0))
})

test('no days, no points', () => {
  assert.deepEqual(monthEnds([], '2026-01-01', '2026-11-30', 'USD'), [])
})
