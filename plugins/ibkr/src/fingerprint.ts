/**
 * A trade's fingerprint: a stable hash of its economic fields (date, kind, quantity, price, fees,
 * amount, note), so a later report that changes a written trade is seen whatever the provider
 * calls the change (Decisions, 2026-12-22). The security's name and kind are left out: they come
 * from whatever the report holds that day (a position sold out takes its name with it), and a
 * change to them is not a correction.
 */
import { createHash } from 'node:crypto'
import type { TradeRequest } from '@goaldy/sdk'

/** The fields a fingerprint covers, in a fixed order. */
export const ECONOMIC = ['date', 'kind', 'quantity', 'price', 'fees', 'amount', 'note'] as const

/** The economic fields as JSON in a fixed order: the same fields give the same text. */
function canonical(request: TradeRequest): string {
  return JSON.stringify(ECONOMIC.map((k) => [k, request[k] ?? null]))
}

/** Sixteen hex digits of SHA-256 over the request's economic fields. */
export function fingerprint(request: TradeRequest): string {
  return createHash('sha256').update(canonical(request)).digest('hex').slice(0, 16)
}

/** A trade or dividend ready to write: its id, its day, the request and its fingerprint. */
export interface PlannedTrade {
  externalId: string
  date: string
  request: TradeRequest
  fingerprint: string
  /** What a warning names it by: the security's symbol, or a conversion's pair (`EUR.USD`). */
  symbol: string
}

export function planned(request: TradeRequest & { externalId: string }, symbol = request.symbol ?? ''): PlannedTrade {
  return { externalId: request.externalId, date: request.date, request, fingerprint: fingerprint(request), symbol }
}
