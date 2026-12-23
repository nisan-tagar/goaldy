import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PluginError } from '@goaldy/sdk/plugin'
import { exact, flexDate, flexDateTime, ONE, parseReport, toMajor } from '../src/report.ts'
import { buildReport } from './fixtures/build-report.ts'
import { errorText } from './text.ts'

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
  assert.equal(glbx.position, 25n * ONE + ONE / 2n)
  assert.equal(glbx.costBasisMoney, exact('1990.123456'))
  assert.equal(glbx.reportDate, '2026-11-30')
  const trade = one!.trades[0]!
  assert.deepEqual(
    { id: trade.transactionID, date: trade.tradeDate, dateTime: trade.dateTime, proceeds: trade.proceeds, commission: trade.ibCommission, notes: trade.notes },
    { id: '9000000101', date: '2026-11-03', dateTime: '2026-11-03T10:15:00', proceeds: -601n * ONE, commission: -4n * ONE / 10n, notes: ['P'] },
  )
  const tax = one!.cashTransactions.find((c) => c.type === 'Withholding Tax')!
  assert.deepEqual({ amount: tax.amount, actionID: tax.actionID, date: tax.date }, { amount: -188n * ONE / 100n, actionID: '7000000001', date: '2026-11-16' })
  const usd = one!.cash.find((c) => c.currency === 'USD')!
  assert.equal(usd.endingCash, 208421n * ONE / 100n)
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
  assert.throws(() => parseReport(xml), (e) => e instanceof PluginError && /CashReportCurrency/.test(errorText(e)) && /endingCash/.test(errorText(e)))
})

test('exact: 12.50 - 1.88 is exactly 10.62', () => {
  assert.equal(exact('12.50') - exact('1.88'), exact('10.62'))
  assert.equal(exact('10.62'), 1062n * ONE / 100n)
  assert.equal(toMajor(exact('12.50') - exact('1.88'), 'USD'), 10.62)
})

test('exact reads every decimal form a report uses', () => {
  assert.equal(exact('0'), 0n)
  assert.equal(exact('-0'), 0n)
  assert.equal(exact('-0.00'), 0n)
  assert.equal(exact('1514'), 1514n * ONE)
  assert.equal(exact('-601.4'), -6014n * ONE / 10n)
  assert.equal(exact('.5'), ONE / 2n)
  assert.equal(exact('+3.21'), 321n * ONE / 100n)
  assert.equal(exact('1990.123456'), 1990123456n * ONE / 1_000_000n)
  assert.equal(exact(' 7 '), 7n * ONE)
})

test('exact keeps every digit a report gives: a crypto quantity, a price, a weak currency\'s rate', () => {
  assert.equal(exact('0.00012345'), 12345n * ONE / 100_000_000n)
  assert.equal(exact('0.0067123456'), 67123456n * ONE / 10_000_000_000n)
  assert.equal(exact('0.000027345678'), 27345678n * ONE / 1_000_000_000_000n)
  assert.notEqual(exact('0.00012345'), exact('0.000123'))
})

test('exact rounds only past the eighteenth decimal, half away from zero', () => {
  assert.equal(exact('0.0000000000000000005'), 1n)
  assert.equal(exact('0.0000000000000000004999'), 0n)
  assert.equal(exact('-0.0000000000000000005'), -1n)
  assert.equal(exact('1.23456789'), 123456789n * ONE / 100_000_000n)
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
  assert.equal(flexDateTime('20261116;235959'), '2026-11-16T23:59:59')
  assert.equal(flexDateTime(' 20261116 '), '2026-11-16')
  for (const bad of ['', '2026116', '20261332', 'Nov 16, 2026']) {
    assert.throws(() => flexDate(bad), (e) => e instanceof PluginError, bad)
  }
})

test('flexDate refuses a time of day that does not exist', () => {
  for (const bad of ['20261116;256199', '20261116;240000', '20261116;236000', '20261116;235960']) {
    assert.throws(() => flexDate(bad), (e) => e instanceof PluginError && /HHmmss/.test(errorText(e)), bad)
  }
})

test('a date and time without the ";" separator fails naming yyyyMMdd;HHmmss', () => {
  for (const bad of ['20261116202000', '20261116 202000', '20261116,202000', '20261116T202000']) {
    assert.throws(() => flexDateTime(bad), (e) => e instanceof PluginError && errorText(e).includes('yyyyMMdd;HHmmss'), bad)
  }
})

test('attribute values are read trimmed', () => {
  const xml = buildReport()
    .replace('accountId="U0000001" acctAlias="Family brokerage" currency="USD"', 'accountId="U0000001" acctAlias="  Family brokerage " currency=" USD "')
    .replace('transactionID="9000000101"', 'transactionID=" 9000000101 "')
    .replace('buySell="BUY" quantity="4"', 'buySell=" BUY" quantity="4 "')
  const [one] = parseReport(xml).statements
  assert.equal(one!.alias, 'Family brokerage')
  assert.equal(one!.baseCurrency, 'USD')
  assert.deepEqual([one!.trades[0]!.transactionID, one!.trades[0]!.buySell, one!.trades[0]!.quantity], ['9000000101', 'BUY', 4n * ONE])
})

test('a trade carries its sub-category and whether it opens or closes', () => {
  const [one] = parseReport(recorded).statements
  assert.deepEqual(one!.trades.map((t) => [t.symbol, t.subCategory, t.openCloseIndicator]), [
    ['ACME', 'COMMON', 'O'], ['ACME', 'COMMON', 'O'], ['GLBX', 'ETF', 'O'], ['EUR.USD', '', ''],
  ])
})

test('only EXECUTION trades and SUMMARY positions count; a section holding only other levels is missing', () => {
  const lots = buildReport().replaceAll('levelOfDetail="EXECUTION"', 'levelOfDetail="ORDER"').replaceAll('levelOfDetail="SUMMARY"', 'levelOfDetail="LOT"')
  const [one] = parseReport(lots).statements
  assert.deepEqual([one!.trades.length, one!.positions.length], [0, 0])
  assert.deepEqual(one!.missing, ['OpenPositions', 'Trades'])
  const mixed = buildReport().replace('notes="P" openCloseIndicator="O" transactionType="ExchTrade" levelOfDetail="EXECUTION"', 'notes="P" openCloseIndicator="O" transactionType="ExchTrade" levelOfDetail="CLOSED_LOT"')
  const [m] = parseReport(mixed).statements
  assert.deepEqual([m!.trades.length, m!.missing], [3, []])
  const orders = buildReport().replace(/<Trades>[\s\S]*?<\/Trades>/, '<Trades>\n<Order accountId="U0000001" levelOfDetail="ORDER" />\n</Trades>')
  assert.deepEqual(parseReport(orders).statements[0]!.missing, ['Trades'])
})

test('only DETAIL cash transactions count, so a query with a summary level also ticked doubles nothing', () => {
  const summary = { levelOfDetail: 'SUMMARY', currency: 'USD', dateTime: '20261116;202000', description: 'SUMMARY' }
  const xml = buildReport({ extraCashTransactions: { U0000001: [
    { ...summary, type: 'Dividends', transactionID: '9000000293', actionID: '7000000001', amount: '12.50', symbol: 'ACME', conid: '100001' },
    { ...summary, type: 'Deposits/Withdrawals', transactionID: '9000000291', dateTime: '20261102', amount: '5000' },
  ] } })
  const [st] = parseReport(xml).statements
  assert.equal(st!.cashTransactions.length, 7)
  assert.ok(!st!.cashTransactions.some((c) => c.transactionID.startsWith('900000029')))
  const onlySummary = buildReport().replaceAll('levelOfDetail="DETAIL"', 'levelOfDetail="SUMMARY"')
  assert.deepEqual(parseReport(onlySummary).statements[0]!.missing, ['CashTransactions'])
})

test('cash transactions without levelOfDetail all count, as before', () => {
  const xml = buildReport().replaceAll(' levelOfDetail="DETAIL"', '')
  assert.ok(!xml.includes('levelOfDetail="DETAIL"'))
  const [st] = parseReport(xml).statements
  assert.equal(st!.cashTransactions.length, 7)
  const more = buildReport({ extraCashTransactions: { U0000001: [{ levelOfDetail: 'none', type: 'Deposits/Withdrawals', transactionID: '9000000299', dateTime: '20261102', amount: '1', description: 'X' }] } })
  assert.equal(parseReport(more).statements[0]!.cashTransactions.length, 8)
})
