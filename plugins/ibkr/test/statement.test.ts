import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { exact, parseReport, type FlexStatement } from '../src/report.ts'
import { statementFor } from '../src/statement.ts'
import { text } from './text.ts'

const recorded = readFileSync(new URL('./fixtures/report.xml.txt', import.meta.url), 'utf8')
const [one, two] = parseReport(recorded).statements as [FlexStatement, FlexStatement]

test('a statement is dated its last day, with each position, the cash per currency and the total', () => {
  assert.deepEqual(statementFor(one), {
    request: {
      date: '2026-11-30',
      positions: [
        { symbol: 'ACME', isin: 'US0000000101', externalId: '100000001', quantity: 10, price: 151.4, cost: 1503, name: 'ACME WIDGETS INC', currency: 'USD', kind: 'stock' },
        { symbol: 'GLBX', isin: 'US0000000202', externalId: '100000002', quantity: 25.5, price: 80.1, cost: 1990.12, name: 'GLOBEX WORLD EQUITY ETF', currency: 'USD', kind: 'etf' },
      ],
      cash: [{ currency: 'USD', amount: 2084.21 }, { currency: 'EUR', amount: 1000 }],
      // The last day's total, 6920.18, less 3.75 of dividends and 0.42 of interest accrued.
      reportedTotal: { amount: 6916.01, currency: 'USD' },
    },
    warnings: [],
  })
})

test('a position is stated in its own currency; an option is left out with a warning naming it', () => {
  const { request, warnings } = statementFor(two)
  assert.deepEqual(request.positions, [
    { symbol: 'INIT', isin: 'DE0000000303', externalId: '100000003', quantity: 30, price: 42.15, cost: 1230, name: 'INITECH AG', currency: 'EUR', kind: 'stock' },
  ])
  assert.deepEqual(request.cash, [{ currency: 'USD', amount: 850 }, { currency: 'EUR', amount: 0 }])
  assert.deepEqual(request.reportedTotal, { amount: 2385.8, currency: 'USD' })
  assert.equal(warnings.length, 1)
  assert.match(text(warnings[0]!), /ACME {2}261218C00200000/)
})

test('a short position, a bond and a future are each left out with a warning naming the symbol', () => {
  const acme = one.positions[0]!
  const statement: FlexStatement = {
    ...one,
    positions: [
      { ...acme, symbol: 'SHRT', side: 'Short', position: exact('-5'), positionValue: exact('-757') },
      { ...acme, symbol: 'BND1', assetCategory: 'BOND' },
      { ...acme, symbol: 'FUT1', assetCategory: 'FUT' },
      { ...acme, symbol: 'MUTF', assetCategory: 'FUND', subCategory: '' },
    ],
  }
  const { request, warnings } = statementFor(statement)
  assert.deepEqual(request.positions.map((p) => [p.symbol, p.kind]), [['MUTF', 'mutual_fund']])
  assert.deepEqual(warnings.map((w) => text(w).split(' ')[0]), ['SHRT', 'BND1', 'FUT1'])
})

test('without value points there is no reported total; without cost there is no cost', () => {
  const { request } = statementFor({ ...one, equity: [], positions: [{ ...one.positions[0]!, costBasisMoney: null }] })
  assert.equal(request.reportedTotal, undefined)
  assert.equal('cost' in request.positions[0]!, false)
})

test('the total is the latest day\'s, whatever order the rows come in', () => {
  const { request } = statementFor({ ...one, equity: [...one.equity].reverse() })
  assert.deepEqual(request.reportedTotal, { amount: 6916.01, currency: 'USD' })
})

test('a quantity and a price keep every digit the report gave', () => {
  const acme = one.positions[0]!
  const { request, warnings } = statementFor({ ...one, positions: [{ ...acme, symbol: 'PNNY', position: exact('1.5'), markPrice: exact('0.0067123456') }] })
  assert.deepEqual(warnings, [])
  assert.deepEqual([request.positions[0]!.quantity, request.positions[0]!.price], [1.5, 0.0067123456])
})

test('a quantity with more decimals than Goaldy holds is left out with a warning, never cut', () => {
  const acme = one.positions[0]!
  const { request, warnings } = statementFor({ ...one, positions: [{ ...acme, symbol: 'TINY', position: exact('0.00012345'), markPrice: exact('0.0067123456') }] })
  assert.deepEqual(request.positions, [])
  assert.match(text(warnings[0]!), /TINY: 0\.00012345 shares has more than the 6 decimals Goaldy holds/)
})
