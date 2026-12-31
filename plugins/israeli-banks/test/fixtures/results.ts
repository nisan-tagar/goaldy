/**
 * Invented library results, in the shapes the scrapers build them, as a process in
 * Asia/Jerusalem builds them (the plugin's and Moneyman's zone). No value is from a real bank.
 *
 * - Beinleumi group: `convertTransactions` in `lib/scrapers/base-beinleumi-group.js`. The date is
 *   `moment(txn.date, 'DD/MM/YYYY').toISOString()`: a Jerusalem midnight. No `chargedCurrency`;
 *   `originalCurrency` is 'ILS'.
 * - Visa Cal: `convertParsedDataToTransactions` in `lib/scrapers/visa-cal.js`. The date is
 *   `moment(trnPurchaseDate)`, an offset-free local time, moved by `installments.number - 1`
 *   months; `chargedCurrency` is `debCrdCurrencySymbol` (absent on a pending row); `memo` is
 *   `transTypeCommentDetails.toString()`.
 */
import type { Transaction } from 'israeli-bank-scrapers-core/lib/transactions.js'
import type { ScraperScrapingResult } from 'israeli-bank-scrapers-core/lib/scrapers/interface.js'
import { addMonths, jerusalemDay, jerusalemMidnight } from '../../src/dates.ts'

export const BEINLEUMI_ACCOUNT = '000111222333'
export const VISA_CAL_CARD = '4321'

/** The 23:30 purchase's time as Visa Cal sends it, with no offset. */
export const LATE_PURCHASE_LOCAL = '2026-12-23T23:30:00'

type Tx = Transaction
/** The library sets absent fields to undefined, as here. */
type Extra = { [K in keyof Tx]?: Tx[K] | undefined }
const bein = (date: string, amount: number | null, description: string, extra: Extra = {}): Tx => ({
  type: 'normal' as Tx['type'],
  identifier: 12345,
  date,
  processedDate: date,
  originalAmount: amount as number,
  originalCurrency: 'ILS',
  chargedAmount: amount as number,
  status: 'completed' as Tx['status'],
  description,
  memo: 'העברה',
  ...extra,
}) as Tx

export function beinleumiResult(): ScraperScrapingResult {
  return {
    success: true,
    accounts: [{
      accountNumber: BEINLEUMI_ACCOUNT,
      balance: 1234.5,
      txns: [
        bein('2026-12-23T22:00:00.000Z', -120.4, 'סופר שכונתי'),          // a winter Jerusalem midnight: 2026-12-24
        bein('2026-07-01T21:00:00.000Z', 5000, 'משכורת'),                 // a summer Jerusalem midnight: 2026-07-02
        bein('2026-12-26T22:00:00.000Z', 0, 'עמלה מבוטלת'),              // a zero amount
        bein('2026-12-26T22:00:00.000Z', null, 'שורה ללא סכום'),         // null, as Moneyman's library patch allows
        bein('2026-12-25T22:00:00.000Z', -18, 'קפה', { memo: '' }),       // two identical coffees on one day, empty memo
        bein('2026-12-25T22:00:00.000Z', -18, 'קפה', { memo: '' }),
        bein('2026-12-24T22:00:00.000Z', -7.5, ''),                       // an empty description
        bein('2026-12-27T22:00:00.000Z', -300, 'הוראת קבע ממתינה', { status: 'pending' as Tx['status'], identifier: undefined }),
      ],
    }],
  }
}

const cal = (purchaseIso: string, amount: number, description: string, extra: Extra = {}): Tx => ({
  identifier: 'TRN-0001',
  type: 'normal' as Tx['type'],
  status: 'completed' as Tx['status'],
  date: purchaseIso,
  processedDate: '2027-01-02T00:00:00.000Z',
  originalAmount: amount,
  originalCurrency: '₪',
  chargedAmount: amount,
  chargedCurrency: '₪',
  description,
  memo: '',
  category: 'מזון',
  ...extra,
}) as Tx

export function visaCalResult(): ScraperScrapingResult {
  // A settled instalment of a future month: two months after the day the test runs.
  const future = jerusalemMidnight(addMonths(jerusalemDay(new Date()), 2)).toISOString()
  return {
    success: true,
    accounts: [{
      accountNumber: VISA_CAL_CARD,
      txns: [
        // LATE_PURCHASE_LOCAL read in Jerusalem: 21:30 UTC, still 2026-12-23 in Jerusalem.
        cal('2026-12-23T21:30:00.000Z', -42.9, 'מסעדה בעיר'),
        // A USD purchase with no charged currency.
        cal('2026-12-20T10:15:00.000Z', -61.2, 'ONLINE STORE', { originalAmount: -16.5, originalCurrency: 'USD', chargedCurrency: undefined }),
        // A row in neither currency.
        cal('2026-12-19T08:00:00.000Z', -10, 'חנות', { originalCurrency: '', chargedCurrency: undefined }),
        // A symbol neither Moneyman nor Goaldy maps, and a spelling Goaldy maps.
        cal('2026-12-18T08:00:00.000Z', -30, 'LONDON SHOP', { originalCurrency: '£', chargedCurrency: '£' }),
        cal('2026-12-17T08:00:00.000Z', -40, 'BEIJING SHOP', { originalCurrency: 'RMB', chargedCurrency: 'RMB' }),
        // Payment 2 of 3: its date is already one month after the purchase.
        cal('2027-01-15T12:00:00.000Z', -100, 'רהיטים', { type: 'installments' as Tx['type'], originalAmount: -300, installments: { number: 2, total: 3 } }),
        cal(future, -100, 'מחשב', { type: 'installments' as Tx['type'], originalAmount: -300, installments: { number: 3, total: 3 } }),
        cal('2026-12-21T09:00:00.000Z', -25, 'דלק', { memo: 'הוראת קבע' }),
        cal('2026-12-28T09:00:00.000Z', -55, 'ספר', { status: 'pending' as Tx['status'], identifier: undefined, chargedCurrency: undefined }),
      ],
    }],
  }
}
