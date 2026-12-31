/**
 * Moneyman's mapping, restated as a reference: the natural key Goaldy stored for a library
 * transaction that Moneyman's web-post storage sent. The plugin's rows must give the same key.
 * Every rule cites daniel-hauser/moneyman at e1e538d (the code in production), and Goaldy's
 * Moneyman adapter. This file never imports the plugin's own date or currency code.
 */
import type { Transaction } from 'israeli-bank-scrapers-core/lib/transactions.js'

export interface NaturalKey { date: string; amount: number; currency: string; description: string }

// src/utils/currency.ts lines 1-11: symbolToCurrency and normalizeCurrency.
const symbolToCurrency: Record<string, string> = { $: 'USD', '€': 'EUR', '₪': 'ILS', NIS: 'ILS' }
function normalizeCurrency(currency: string | undefined): string | undefined {
  if (!currency) return undefined
  return (symbolToCurrency[currency] ?? currency).toUpperCase()
}

/**
 * Goaldy's `normalizeCurrencyCode` (packages/schema/currency.ts), which its Moneyman adapter's
 * `currencyFor` applies first (apps/web/lib/server/currency-resolve.ts): trimmed, upper-cased,
 * NIS and RMB mapped, and only a code this runtime knows; anything else is the account's currency.
 */
const ALIASES: Record<string, string> = { NIS: 'ILS', RMB: 'CNY' }
const KNOWN = new Set(Intl.supportedValuesOf('currency'))
export function goaldyCurrency(raw: string | undefined, accountCurrency: string): string {
  const up = (raw ?? '').trim().toUpperCase()
  const code = ALIASES[up] ?? up
  return KNOWN.has(code) ? code : accountCurrency
}

/**
 * src/bot/transactionTableRow.ts line 36: `format(parseISO(tx.date), "dd/MM/yyyy", {})`, in the
 * process zone. Production runs with TZ=Asia/Jerusalem (.github/workflows/scrape.yml), so this
 * formats in that zone explicitly, whatever zone the test runs in.
 */
function tableRowDate(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(iso))
  const part = (type: string) => parts.find((p) => p.type === type)!.value
  return `${part('day')}/${part('month')}/${part('year')}`
}

/**
 * The key Goaldy stored for `tx` as Moneyman sent it, or null when Goaldy refused the row.
 *
 * - The pending drop: `nonPendingTransactions` (src/bot/storage/utils.ts lines 10-12), applied by
 *   `saveResults` (src/bot/storage/index.ts lines 66 and 84): web-post has no
 *   `supportsPendingTransactions`, so it gets the non-pending rows.
 * - web-post sends `tableRow(tx, false, transactionHashType)` (src/bot/storage/web-post.ts lines
 *   37-45). Of that row only date, amount, description and chargedCurrency make Goaldy's key; hash,
 *   memo, identifier, scraped at and the rest play no part in it.
 * - Goaldy's `adaptMoneymanRows` (apps/web/lib/server/integrations/moneyman.ts): the date read as
 *   `dmy`; `description ?? ''`; `currencyFor(chargedCurrency, account)`, which normalises the code
 *   (`goaldyCurrency`) and falls back to the account's currency when none is left. Ingest refuses a null amount ("numeric amount
 *   required") and a zero one (ZERO_AMOUNT_MESSAGE) (apps/web/lib/server/ingest.ts), so those
 *   rows have no key. The description is compared as `lower(trim(description))`
 *   (apps/web/lib/server/sql/natural-key.ts).
 */
export function moneymanKey(tx: Transaction, accountCurrency: string): NaturalKey | null {
  if (tx.status === 'pending') return null
  const row = {
    date: tableRowDate(tx.date), // transactionTableRow.ts line 36
    amount: tx.chargedAmount as number | null, // line 37
    description: tx.description, // line 38
    // lines 48-51
    chargedCurrency: normalizeCurrency(tx.chargedCurrency) || normalizeCurrency(tx.originalCurrency) || '',
  }
  // JSON carries a non-finite number as null, which ingest refuses as it refuses a missing one.
  if (typeof row.amount !== 'number' || !Number.isFinite(row.amount) || row.amount === 0) return null
  const [dd, mm, yyyy] = row.date.split('/')
  return {
    date: `${yyyy}-${mm}-${dd}`,
    amount: row.amount,
    currency: goaldyCurrency(row.chargedCurrency, accountCurrency),
    description: (row.description ?? '').trim().toLowerCase(),
  }
}
