import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { exact, parseReport, type FlexStatement, type Trade } from '../src/report.ts'
import { tradesFor } from '../src/trades.ts'
import { text } from './text.ts'

const recorded = readFileSync(new URL('./fixtures/report.xml.txt', import.meta.url), 'utf8')
const [one, two] = parseReport(recorded).statements as [FlexStatement, FlexStatement]
const FROM = '2026-01-01'

const acme = { symbol: 'ACME', isin: 'US0000000101', securityExternalId: '100000001', name: 'ACME WIDGETS INC', currency: 'USD', securityKind: 'stock' }

test('each execution is its own trade, under its transactionID; the commission is the fees', () => {
  const { trades, warnings } = tradesFor(one, FROM)
  assert.deepEqual(warnings, [])
  assert.deepEqual(trades.map((t) => [t.externalId, t.date, t.request]), [
    ['9000000101', '2026-11-03', { kind: 'buy', date: '2026-11-03', externalId: '9000000101', ...acme, quantity: 4, price: 150.25, fees: 0.4 }],
    ['9000000102', '2026-11-03', { kind: 'buy', date: '2026-11-03', externalId: '9000000102', ...acme, quantity: 6, price: 150.25, fees: 0.6 }],
    ['9000000103', '2026-11-20', {
      kind: 'buy', date: '2026-11-20', externalId: '9000000103', symbol: 'GLBX', isin: 'US0000000202', securityExternalId: '100000002',
      name: 'GLOBEX WORLD EQUITY ETF', currency: 'USD', securityKind: 'etf', quantity: 0.4994, price: 80.1, fees: 0, note: 'Dividend reinvestment',
    }],
    // A currency conversion: the base currency's leg, the commission in it.
    ['9000000104', '2026-11-10', { kind: 'fx', date: '2026-11-10', externalId: '9000000104', amount: -1087, note: 'Buy 1000 EUR.USD at 1.085' }],
  ])
})

test('a trade in another currency is priced in the base currency at its rate, rounded once', () => {
  const [init] = tradesFor(two, FROM).trades
  assert.deepEqual(init!.request, {
    kind: 'buy', date: '2026-11-05', externalId: '9000000301', symbol: 'INIT', isin: 'DE0000000303', securityExternalId: '100000003',
    name: 'INITECH AG', currency: 'EUR', securityKind: 'stock', quantity: 30,
    price: 44.485, // 41 × 1.085, every digit kept: Goaldy rounds a price itself
    fees: 1.36, // 1.25 × 1.085 = 1.35625
  })
})

test('nothing dated before the first day is planned', () => {
  assert.deepEqual(tradesFor(one, '2026-11-04').trades.map((t) => t.externalId), ['9000000103', '9000000104'])
  assert.deepEqual(tradesFor(one, '2026-11-03').trades.length, 4)
})

const base = (one.trades[0]!)
const with_ = (...trades: Trade[]): FlexStatement => ({ ...one, trades })

test('a sale is a sell of the shares, never a negative quantity', () => {
  const sale = { ...base, transactionID: '9000000901', buySell: 'SELL', openCloseIndicator: 'C', quantity: exact('-4'), proceeds: exact('601'), netCash: exact('600.6') }
  const [t] = tradesFor(with_(sale), FROM).trades
  assert.equal(t!.request.kind, 'sell')
  assert.equal(t!.request.quantity, 4)
  assert.equal(t!.request.fees, 0.4)
})

test('an option, a cancelled trade and a commission in a third currency are left out with a warning naming them', () => {
  const option = { ...base, transactionID: '9000000902', symbol: 'ACME  261218C00200000', assetCategory: 'OPT' }
  const cancelled = { ...base, transactionID: '9000000903', buySell: 'BUY (Ca.)' }
  const third = { ...base, transactionID: '9000000904', ibCommissionCurrency: 'GBP' }
  const { trades, warnings } = tradesFor(with_(option, cancelled, third), FROM)
  assert.equal(trades.length, 0)
  assert.equal(warnings.length, 3)
  assert.match(text(warnings[0]!), /ACME {2}261218C00200000 is an option/)
  assert.match(text(warnings[1]!), /ACME.*9000000903/)
  assert.match(text(warnings[2]!), /ACME.*GBP, neither the trade's currency \(USD\) nor USD/)
})

test('a security first seen in a trade takes its kind from the trade\'s sub-category', () => {
  const etf = { ...base, transactionID: '9000000907', symbol: 'NEWE', conid: '100000077', subCategory: 'ETF' }
  const [t] = tradesFor({ ...one, positions: [], trades: [etf] }, FROM).trades
  assert.equal(t!.request.securityKind, 'etf')
})

test('a short sale and a buy to cover are left out with a warning', () => {
  const short = { ...base, transactionID: '9000000908', buySell: 'SELL', quantity: exact('-4'), openCloseIndicator: 'O' }
  const both = { ...base, transactionID: '9000000909', buySell: 'SELL', quantity: exact('-4'), openCloseIndicator: 'C;O' }
  const cover = { ...base, transactionID: '9000000910', buySell: 'BUY', openCloseIndicator: 'C' }
  const close = { ...base, transactionID: '9000000911', buySell: 'SELL', quantity: exact('-4'), openCloseIndicator: 'C' }
  const { trades, warnings } = tradesFor(with_(short, both, cover, close), FROM)
  assert.deepEqual(trades.map((t) => t.externalId), ['9000000911'])
  assert.match(text(warnings[0]!), /9000000908.*short sale/)
  assert.match(text(warnings[1]!), /9000000909.*short sale/)
  assert.match(text(warnings[2]!), /9000000910.*covers a short sale/)
})

test('a quantity and price keep every digit; more decimals than Goaldy holds is left out with a warning', () => {
  const fine = { ...base, transactionID: '9000000912', quantity: exact('0.1234'), tradePrice: exact('0.0067123456') }
  const tiny = { ...base, transactionID: '9000000913', quantity: exact('0.00012345'), tradePrice: exact('0.0067123456') }
  const { trades, warnings } = tradesFor(with_(fine, tiny), FROM)
  assert.deepEqual(trades.map((t) => [t.request.quantity, t.request.price]), [[0.1234, 0.0067123456]])
  assert.match(text(warnings[0]!), /9000000913.*0\.00012345 shares has more than the 6 decimals/)
})

test('a conversion that rounds to nothing is a warning, not silence', () => {
  const fx = one.trades[3]!
  const dust = { ...fx, transactionID: '9000000914', quantity: exact('0.001'), proceeds: exact('-0.001085'), ibCommission: exact('0') }
  const { trades, warnings } = tradesFor(with_(dust), FROM)
  assert.equal(trades.length, 0)
  assert.match(text(warnings[0]!), /9000000914.*less than one minor unit/)
})

test('a conversion whose base currency is the first of the pair is that leg, signed', () => {
  const fx = one.trades[3]!
  const sellUsd = { ...fx, transactionID: '9000000905', symbol: 'USD.ILS', description: 'USD.ILS', currency: 'ILS', fxRateToBase: exact('0.274'),
    buySell: 'SELL', quantity: exact('-1000'), tradePrice: exact('3.65'), proceeds: exact('3650'), ibCommission: exact('-2'), ibCommissionCurrency: 'USD' }
  const [t] = tradesFor(with_(sellUsd), FROM).trades
  assert.deepEqual(t!.request, { kind: 'fx', date: '2026-11-10', externalId: '9000000905', amount: -1002, note: 'Sell 1000 USD.ILS at 3.65' })
})

test('a conversion between two other currencies is left out with a warning', () => {
  const fx = one.trades[3]!
  const cross = { ...fx, transactionID: '9000000906', symbol: 'EUR.GBP', description: 'EUR.GBP', currency: 'GBP', fxRateToBase: exact('1.27') }
  const { trades, warnings } = tradesFor(with_(cross), FROM)
  assert.equal(trades.length, 0)
  assert.match(text(warnings[0]!), /EUR\.GBP/)
})

test('a fingerprint covers the economic fields only, never the security\'s name or kind', () => {
  const [a] = tradesFor(with_(base), FROM).trades
  const [b] = tradesFor(with_({ ...base, description: 'ACME RENAMED', subCategory: 'ADR' }), FROM).trades
  assert.notDeepEqual(a!.request, b!.request)
  assert.equal(a!.fingerprint, b!.fingerprint)
})

test('a fingerprint is stable across parses and changes with any economic field', () => {
  const again = parseReport(recorded).statements[0]!
  assert.deepEqual(tradesFor(again, FROM).trades.map((t) => t.fingerprint), tradesFor(one, FROM).trades.map((t) => t.fingerprint))
  const [a] = tradesFor(with_(base), FROM).trades
  const [b] = tradesFor(with_({ ...base, tradePrice: exact('150.26') }), FROM).trades
  assert.match(a!.fingerprint, /^[0-9a-f]{16}$/)
  assert.notEqual(a!.fingerprint, b!.fingerprint)
})

test('a cancellation and the one execution it matches are both left out, with a warning', () => {
  const cancel = { ...base, transactionID: '9000000915', buySell: 'BUY (Ca.)', quantity: exact('-4'), openCloseIndicator: 'C' }
  const other = one.trades[1]!
  const { trades, warnings } = tradesFor(with_(base, other, cancel), FROM)
  assert.deepEqual(trades.map((t) => t.externalId), ['9000000102'])
  assert.deepEqual(warnings.length, 1)
  assert.match(text(warnings[0]!), /9000000101 .*cancelled by 9000000915/)
})

test('a cancellation matching no single execution stays a warning', () => {
  const cancel = { ...base, transactionID: '9000000916', tradeID: '8000000999', buySell: 'SELL (Ca.)' }
  const { trades, warnings } = tradesFor(with_(base, cancel), FROM)
  assert.deepEqual(trades.map((t) => t.externalId), ['9000000101'])
  assert.match(text(warnings[0]!), /9000000916.*"SELL \(Ca\.\)"/)
})
