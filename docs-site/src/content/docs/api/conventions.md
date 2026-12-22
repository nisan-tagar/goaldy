---
title: Conventions
description: List and error shapes, status codes, dates, currencies and replays.
sidebar: { order: 3 }
sources: [closed:docs/areas/platform/api.md, closed:docs/areas/transactions/ledger.md, closed:docs/areas/platform/auth.md, closed:docs/areas/platform/recovery.md]
verified: v13.0.0
---

What every route has in common.

## Shapes

- A list answers `{ data, total, limit, offset }`.
- An error answers `{ error, details? }`. Some errors add fields such as `reason`.
- A request that fails validation answers 400 `{ error: "Invalid request", details }`, with what failed in `details`.

## Status codes

| Status | When |
|---|---|
| 200, 201 | Done. An ingest answers 201 when it created anything, else 200. |
| 400 | The request is wrong: a field, a date, a currency, a missing value. |
| 401 | No credential, or a wrong one. |
| 403 | A write to the read-only demo. |
| 404 | No such row. |
| 409 | A valid request that the current state refuses, such as a transaction already on the ledger. |
| 429 | Too many failed sign-ins for one email. |
| 500 | An error Goaldy did not expect. It is logged and raises a notification. |
| 503 | The server is not ready, the database needs [Recovery](/goaldy/docs/getting-started/upgrades/#recovery), or two-factor is asked for without `MFA_ENCRYPTION_KEY` set. |

## Dates

A date is a real `YYYY-MM-DD`. `2026-02-30`, `yesterday` and `2026-1-5` answer 400 naming the parameter.

## Money and currencies

- An amount on a transaction is signed: money out of the account is negative, money in is positive. It is never 0.
- Send the currency with every transaction. When a create or an ingest leaves it out, the row is stored as `ILS`, not in the account's currency.
- A currency you choose, on an account or a transaction, must be a known code or the request answers 400. Bank and feed data is normalised instead: `NIS` is read as `ILS`, `RMB` as `CNY`, and case does not matter.

## Sending transactions, and replays

`POST /api/transactions` takes three forms:

- **An array**, or `{ items, options }`: a batch from a source of record. A replay creates nothing. The answer says what was `created` and `skipped`, and gives the id each item matched.
- **One object**: one row a person entered. When the same row is already on the ledger it answers 409 with `reason: "already-on-ledger"` and the id it found; send `keepDuplicate: true` to store a real second charge.

What counts as "the same row", and what a re-import or a re-sync does, is on [How Goaldy tells rows apart](/goaldy/docs/product/how-goaldy-tells-rows-apart/).

:::note[The ingest never deletes]
A batch that holds fewer copies of a row than the ledger does is treated as incomplete, not as a correction. Delete a row with `DELETE /api/transactions/:id`.
:::
