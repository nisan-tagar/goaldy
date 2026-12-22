/**
 * A trade's fingerprint: a stable hash of every field it writes, so a later report that changes a
 * written trade is seen whatever the provider calls the change (Decisions, 2026-12-22).
 */
import { createHash } from 'node:crypto'
import type { TradeRequest } from '@goaldy/sdk'

/** The request as JSON with its keys sorted: the same fields give the same text. */
function canonical(request: TradeRequest): string {
  const entries = Object.entries(request).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return JSON.stringify(entries)
}

/** Sixteen hex digits of SHA-256 over the request's fields. */
export function fingerprint(request: TradeRequest): string {
  return createHash('sha256').update(canonical(request)).digest('hex').slice(0, 16)
}

/** A trade or dividend ready to write: its id, its day, the request and its fingerprint. */
export interface PlannedTrade {
  externalId: string
  date: string
  request: TradeRequest
  fingerprint: string
}

export function planned(request: TradeRequest & { externalId: string }): PlannedTrade {
  return { externalId: request.externalId, date: request.date, request, fingerprint: fingerprint(request) }
}
