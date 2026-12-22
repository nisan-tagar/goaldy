/**
 * Dividends of one account, net of tax: the dividend and withholding-tax rows of one payment
 * become one `dividend` trade of what reached the account. Pure.
 *
 * - A payment is the dividend rows (`Dividends`, `Payment In Lieu Of Dividends`) sharing an
 *   `actionID`; rows without one are a payment per security and day, and a row naming neither is
 *   a payment of its own.
 * - A tax row joins the payment with its `actionID`. Without one, it joins the one payment of its
 *   security on its day. Otherwise it is a warning, never a guess.
 * - The id is `div-<actionID>` (the prefix keeps it apart from every `transactionID`), so a tax
 *   row, a reversal or a replacement arriving in a later report keeps the id and changes the
 *   fingerprint, whichever of the payment's rows the report still holds. Without an `actionID`,
 *   the payment's lowest `transactionID`.
 * - The amount is in the base currency: each row times its own `fxRateToBase`, summed and rounded
 *   once. Gross and tax go in the note, in the payment's currency: tax withheld, or tax refunded
 *   when the tax rows net positive (a reversal). A payment netting to zero or
 *   less is skipped with a warning. Interest rows are not logged.
 */
import type { TradeRequest } from '@goaldy/sdk'
import { baseCurrencyOf } from './accounts.ts'
import { planned, type PlannedTrade } from './fingerprint.ts'
import { amountText, convertSum } from './money.ts'
import type { CashTransaction, FlexStatement, Exact } from './report.ts'
import { securityKind } from './securities.ts'

/** A dividend's id from its corporate action: never a `transactionID`, which is digits only. */
export const ACTION_ID_PREFIX = 'div-'

const PAYMENT = new Set(['Dividends', 'Payment In Lieu Of Dividends'])
const TAX = 'Withholding Tax'

export interface PlannedDividends {
  dividends: PlannedTrade[]
  warnings: string[]
}

interface Payment {
  rows: CashTransaction[]
  taxes: CashTransaction[]
}

/** The lower of two transaction IDs: by number when both are digits. */
const lowerId = (a: string, b: string): string =>
  (/^\d+$/.test(a) && /^\d+$/.test(b) ? (BigInt(a) <= BigInt(b) ? a : b) : (a <= b ? a : b))

const sum = (rows: CashTransaction[]): Exact => rows.reduce((s, r) => s + r.amount, 0n)

export function dividendsFor(statement: FlexStatement, from: string): PlannedDividends {
  const base = baseCurrencyOf(statement)
  const warnings: string[] = []
  const payments = new Map<string, Payment>()
  const keyOf = (r: CashTransaction) => (r.actionID ? `action:${r.actionID}` : r.conid ? `day:${r.conid}:${r.date}` : `row:${r.transactionID}`)

  for (const r of statement.cashTransactions) {
    if (!PAYMENT.has(r.type)) continue
    const key = keyOf(r)
    const p = payments.get(key) ?? { rows: [], taxes: [] }
    p.rows.push(r)
    payments.set(key, p)
  }

  for (const t of statement.cashTransactions) {
    if (t.type !== TAX) continue
    let payment: Payment | undefined
    if (t.actionID) {
      payment = payments.get(`action:${t.actionID}`)
    } else {
      const sameDay = [...payments.values()].filter((p) => p.rows.some((r) => r.conid !== '' && r.conid === t.conid && r.date === t.date))
      payment = sameDay.length === 1 ? sameDay[0] : undefined
    }
    if (payment) payment.taxes.push(t)
    else if (t.date >= from) warnings.push(`A tax row of ${t.amount < 0n ? '' : '+'}${amountText(t.amount, t.currency)} ${t.currency} on ${t.symbol || 'a security'} on ${t.date} matches no dividend in the report: not logged.`)
  }

  const dividends: PlannedTrade[] = []
  for (const { rows, taxes } of payments.values()) {
    const first = rows.reduce((a, b) => (b.date < a.date ? b : a))
    const date = first.date
    if (date < from) continue
    const what = `The ${first.symbol || 'dividend'} dividend of ${date}`
    const currency = first.currency
    if ([...rows, ...taxes].some((r) => r.currency !== currency)) { warnings.push(`${what} is paid in more than one currency: not logged.`); continue }
    if (!first.symbol) { warnings.push(`${what} names no security: not logged.`); continue }
    const gross = sum(rows), tax = sum(taxes)
    const amount = convertSum([...rows, ...taxes].map((r) => [r.amount, r.fxRateToBase] as const), base)
    if (gross <= 0n || amount <= 0) { warnings.push(`${what} nets to ${amountText(gross + tax, currency)} ${currency}: not logged.`); continue }

    const held = statement.positions.find((p) => p.conid !== '' && p.conid === first.conid)
    const traded = statement.trades.find((t) => t.conid !== '' && t.conid === first.conid)
    const suffix = currency === base ? '' : ` ${currency}`
    const request: TradeRequest & { externalId: string } = {
      kind: 'dividend', date,
      externalId: first.actionID ? `${ACTION_ID_PREFIX}${first.actionID}` : rows.map((r) => r.transactionID).reduce(lowerId),
      amount,
      symbol: first.symbol,
      ...(first.isin ? { isin: first.isin } : {}),
      ...(first.conid ? { securityExternalId: first.conid } : {}),
      name: held?.description || traded?.description || first.symbol,
      currency,
      securityKind: (held ? securityKind(held.assetCategory, held.subCategory) : traded ? securityKind(traded.assetCategory, traded.subCategory) : null) ?? 'stock',
      ...(tax !== 0n ? { note: `Gross ${amountText(gross, currency)}${suffix}, tax ${tax < 0n ? 'withheld' : 'refunded'} ${amountText(tax < 0n ? -tax : tax, currency)}${suffix}` } : {}),
    }
    dividends.push(planned(request))
  }
  dividends.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return { dividends, warnings }
}
