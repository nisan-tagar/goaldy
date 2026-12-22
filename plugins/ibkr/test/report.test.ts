import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PluginError } from '@goaldy/sdk/plugin'
import { exact, flexDate, parseReport, toMajor } from '../src/report.ts'
import { buildReport } from './fixtures/build-report.ts'

const recorded = readFileSync(new URL('./fixtures/report.xml.txt', import.meta.url), 'utf8')

test('a report holds one statement per account, with its own sections', () => {
  const report = parseReport(recorded)
  assert.deepEqual(report.statements.map((s) => s.accountId), ['U0000001', 'U0000002'])
  const counts = report.statements.map((s) => ({
    positions: s.positions.length, cash: s.cash.length, equity: s.equity.length,
    trades: s.trades.length, cashTransactions: s.cashTransactions.length,
  }))
  assert.deepEqual(counts, [
    { positions: 2, cash: 3, equity: 21, trades: 4, cashTransactions: 7 },
    { positions: 2, cash: 3, equity: 21, trades: 1, cashTransactions: 4 },
  ])
  assert.deepEqual(report.statements.map((s) => s.missing), [[], []])
})

test('a statement names its account, its base currency and its dates', () => {
  const [one, two] = parseReport(recorded).statements
  assert.deepEqual(
    { accountId: one!.accountId, alias: one!.alias, customerType: one!.customerType, baseCurrency: one!.baseCurrency, from: one!.from, to: one!.to },
    { accountId: 'U0000001', alias: 'Family brokerage', customerType: 'Individual', baseCurrency: 'USD', from: '2026-11-01', to: '2026-11-30' },
  )
  assert.equal(two!.alias, null)
})

test('rows carry exact millionths and ISO dates', () => {
  const [one] = parseReport(recorded).statements
  const glbx = one!.positions.find((p) => p.symbol === 'GLBX')!
  assert.equal(glbx.position, 25_500_000n)
  assert.equal(glbx.costBasisMoney, 1_990_123_456n)
  assert.equal(glbx.reportDate, '2026-11-30')
  const trade = one!.trades[0]!
  assert.deepEqual(
    { id: trade.transactionID, date: trade.tradeDate, dateTime: trade.dateTime, proceeds: trade.proceeds, commission: trade.ibCommission, notes: trade.notes },
    { id: '9000000101', date: '2026-11-03', dateTime: '2026-11-03T10:15:00', proceeds: -601_000_000n, commission: -400_000n, notes: ['P'] },
  )
  const tax = one!.cashTransactions.find((c) => c.type === 'Withholding Tax')!
  assert.deepEqual({ amount: tax.amount, actionID: tax.actionID, date: tax.date }, { amount: -1_880_000n, actionID: '7000000001', date: '2026-11-16' })
  const usd = one!.cash.find((c) => c.currency === 'USD')!
  assert.equal(usd.endingCash, 2_084_210_000n)
  const last = one!.equity.at(-1)!
  assert.equal(last.reportDate, '2026-11-30')
  assert.equal(last.total - last.dividendAccruals! - last.interestAccruals!, last.cash! + last.stock!)
})

test('a report without Trades lists it in missing; one with an empty Trades does not', () => {
  const without = parseReport(buildReport({ omit: ['Trades'] }))
  assert.deepEqual(without.statements.map((s) => s.missing), [['Trades'], ['Trades']])
  assert.deepEqual(without.statements.map((s) => s.trades.length), [0, 0])
  const empty = parseReport(buildReport({ empty: ['Trades', 'CashTransactions'] }))
  assert.deepEqual(empty.statements.map((s) => s.missing), [[], []])
  assert.deepEqual(empty.statements.map((s) => s.trades.length + s.cashTransactions.length), [0, 0])
})

test('a report missing several sections names each, in a fixed order', () => {
  const report = parseReport(buildReport({ omit: ['CashTransactions', 'OpenPositions', 'EquitySummaryInBase'] }))
  assert.deepEqual(report.statements[0]!.missing, ['OpenPositions', 'EquitySummaryInBase', 'CashTransactions'])
})

test('an answer that is not a Flex report fails as a plugin error', () => {
  for (const xml of ['<html><body>Down</body></html>', '', 'not xml at all']) {
    assert.throws(() => parseReport(xml), (e) => e instanceof PluginError && e.kind === 'plugin-error', xml)
  }
})

test('a row without an amount the plugin needs names the element and the field', () => {
  const xml = buildReport().replace('endingCash="2084.21"', '')
  assert.throws(() => parseReport(xml), (e) => e instanceof PluginError && /CashReportCurrency/.test(e.message) && /endingCash/.test(e.message))
})

test('exact: 12.50 - 1.88 is exactly 10.62', () => {
  assert.equal(exact('12.50') - exact('1.88'), exact('10.62'))
  assert.equal(exact('10.62'), 10_620_000n)
  assert.equal(toMajor(exact('12.50') - exact('1.88'), 'USD'), 10.62)
})

test('exact reads every decimal form a report uses', () => {
  assert.equal(exact('0'), 0n)
  assert.equal(exact('-0'), 0n)
  assert.equal(exact('-0.00'), 0n)
  assert.equal(exact('1514'), 1_514_000_000n)
  assert.equal(exact('-601.4'), -601_400_000n)
  assert.equal(exact('.5'), 500_000n)
  assert.equal(exact('+3.21'), 3_210_000n)
  assert.equal(exact('1990.123456'), 1_990_123_456n)
  assert.equal(exact(' 7 '), 7_000_000n)
})

test('exact rounds past the sixth decimal, half away from zero', () => {
  assert.equal(exact('0.0000005'), 1n)
  assert.equal(exact('0.00000049999'), 0n)
  assert.equal(exact('-0.0000005'), -1n)
  assert.equal(exact('-0.0000004'), 0n)
  assert.equal(exact('1.23456789'), 1_234_568n)
})

test('exact refuses what is not a decimal', () => {
  for (const bad of ['', '--', 'abc', '1.2.3', '1e5', '1,000', 'NaN']) {
    assert.throws(() => exact(bad), (e) => e instanceof PluginError, bad)
  }
})

test('toMajor rounds once to the currency minor unit, half away from zero', () => {
  assert.equal(toMajor(exact('40.00194'), 'USD'), 40)
  assert.equal(toMajor(exact('0.005'), 'USD'), 0.01)
  assert.equal(toMajor(exact('-0.005'), 'USD'), -0.01)
  assert.equal(toMajor(exact('-0.004'), 'USD'), 0)
  assert.ok(Object.is(toMajor(exact('-0.004'), 'USD'), 0), 'never negative zero')
  assert.ok(Object.is(toMajor(exact('-0'), 'EUR'), 0))
  assert.equal(toMajor(exact('1234.5'), 'JPY'), 1235)
  assert.equal(toMajor(exact('-1234.5'), 'JPY'), -1235)
  assert.equal(toMajor(exact('1.2345'), 'KWD'), 1.235)
  assert.equal(toMajor(exact('0.1') + exact('0.2'), 'USD'), 0.3)
  assert.equal(toMajor(exact('123456789.995'), 'USD'), 123456790)
})

test('flexDate reads a date, or a date and time, as ISO', () => {
  assert.equal(flexDate('20261116'), '2026-11-16')
  assert.equal(flexDate('20261116;202000'), '2026-11-16')
  assert.equal(flexDate('2026-11-16'), '2026-11-16')
  for (const bad of ['', '2026116', '20261332', 'Nov 16, 2026']) {
    assert.throws(() => flexDate(bad), (e) => e instanceof PluginError, bad)
  }
})
