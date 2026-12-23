import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseReport, type FlexStatement } from '../src/report.ts'
import { transfersFor } from '../src/transfers.ts'
import { text } from './text.ts'
import { buildReport } from './fixtures/build-report.ts'

const recorded = readFileSync(new URL('./fixtures/report.xml.txt', import.meta.url), 'utf8')
const [one, two] = parseReport(recorded).statements as [FlexStatement, FlexStatement]
const link = (historyFrom = '2026-01-01') => ({ externalId: 'U0000001', accountId: 'acc-1', sync: {}, historyFrom })

test('each deposit and withdrawal is a transfer on the linked account, signed as it reached the account', () => {
  assert.deepEqual(transfersFor(one, link()).transfers, [
    { accountId: 'acc-1', date: '2026-11-02', amount: 5000, currency: 'USD', type: 'transfer', externalId: '9000000201',
      description: 'IBKR deposit 9000000201', note: 'CASH RECEIPTS / ELECTRONIC FUND TRANSFERS' },
    { accountId: 'acc-1', date: '2026-11-24', amount: -1200, currency: 'USD', type: 'transfer', externalId: '9000000202',
      description: 'IBKR withdrawal 9000000202', note: 'DISBURSEMENT INITIATED BY HOUSEHOLD' },
  ])
})

test('a deposit in another currency is sent in its own currency, signed and scaled as it reached the account', () => {
  // The ledger stores currency per row and converts when it reports (docs/areas/transactions/ledger.md).
  const [eur] = transfersFor(two, { ...link(), externalId: 'U0000002', accountId: 'acc-2' }).transfers
  assert.deepEqual([eur!.amount, eur!.currency, eur!.accountId, eur!.type], [1250, 'EUR', 'acc-2', 'transfer'])
  const out = { type: 'Deposits/Withdrawals', transactionID: '9000000405', dateTime: '20261126', amount: '-310.456', currency: 'EUR', fxRateToBase: '1.085', description: 'DISBURSEMENT' }
  const st = parseReport(buildReport({ extraCashTransactions: { U0000002: [out] } })).statements[1]!
  const sent = transfersFor(st, { ...link(), externalId: 'U0000002', accountId: 'acc-2' }).transfers.find((t) => t.externalId === '9000000405')!
  assert.deepEqual([sent.amount, sent.currency, sent.description], [-310.46, 'EUR', 'IBKR withdrawal 9000000405'])
})

test('a deposit rounding to nothing is a warning, not silence', () => {
  const dust = { type: 'Deposits/Withdrawals', transactionID: '9000000209', dateTime: '20261102', amount: '0.004', description: 'ADJ' }
  const st = parseReport(buildReport({ extraCashTransactions: { U0000001: [dust] } })).statements[0]!
  const { transfers, warnings } = transfersFor(st, link())
  assert.ok(!transfers.some((t) => t.externalId === '9000000209'))
  assert.match(text(warnings[0]!), /9000000209.*2026-11-02/)
})

test('nothing before History from; History from itself is written', () => {
  assert.deepEqual(transfersFor(one, link('2026-11-24')).transfers.map((t) => t.externalId), ['9000000202'])
  assert.deepEqual(transfersFor(one, link('2026-11-25')).transfers, [])
})

test('two identical deposits on one day stay two rows, each with its own description, the same on every replay', () => {
  const twin = { type: 'Deposits/Withdrawals', transactionID: '9000000208', dateTime: '20261102', amount: '5000', description: 'CASH RECEIPTS / ELECTRONIC FUND TRANSFERS' }
  const xml = buildReport({ extraCashTransactions: { U0000001: [twin] } })
  const deposits = transfersFor(parseReport(xml).statements[0]!, link()).transfers.filter((t) => t.amount === 5000)
  assert.equal(deposits.length, 2)
  // The natural key (account, date, amount, currency, description) tells them apart.
  const key = (t: typeof deposits[number]) => [t.accountId, t.date, t.amount, t.currency, t.description].join('|')
  assert.notEqual(key(deposits[0]!), key(deposits[1]!))
  // A replay of the same report gives the same keys: nothing new is written.
  const replay = transfersFor(parseReport(xml).statements[0]!, link()).transfers.filter((t) => t.amount === 5000)
  assert.deepEqual(replay.map(key), deposits.map(key))
  // And the key of a row does not depend on its neighbours: the twin alone keys the same.
  const alone = transfersFor({ ...one, cashTransactions: parseReport(xml).statements[0]!.cashTransactions.filter((c) => c.transactionID === '9000000208') }, link()).transfers
  assert.equal(key(alone[0]!), key(deposits[1]!))
})

test('no other cash row is a transfer', () => {
  const types = new Set(one.cashTransactions.filter((c) => transfersFor(one, link()).transfers.some((t) => t.externalId === c.transactionID)).map((c) => c.type))
  assert.deepEqual([...types], ['Deposits/Withdrawals'])
})
