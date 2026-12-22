---
title: Get your data in
description: The importer, the Balance check-in, the ingest API and plugins.
sidebar: { order: 3 }
sources: [closed:docs/areas/import-export/README.md, closed:docs/areas/import-export/import-page.md, closed:docs/areas/accounts/balance-check-in.md, closed:docs/areas/transactions/ledger.md, public:docs/quickstart.md]
verified: v13.0.0
---

Four ways in. Use as many as you need; anything else is typed in.

## Import a statement

Open Import from the Add menu (Import statement) or from Settings › Import & export. It takes CSV, TSV, TXT, Excel (XLSX), JSON and QIF files of up to 20 MB.

1. Choose what the file holds, then drop it.
2. Map its columns. A file Goaldy recognises is mapped for you.
3. Answer only what the rows cannot settle: day or month first, and whether positive amounts are money out.
4. Review exactly what the import will do: new rows, rows already in Goaldy, transfers matched, rows tagged by rules, rows that need a tag.
5. Import. Save this mapping to skip step 2 next time.

An import in progress survives a reload. Every import can be taken back with Undo import, from the page's Import history.

## Balance check-in

For accounts whose figure is a value, not a sum of transactions: investments, retirement, property and loans. Open it from the Accounts page.

- Type each new figure and press Tab to reach the next account.
- **Same** confirms a figure that has not changed.
- **As of** backdates a figure into the history.
- One save writes them all, with one Undo.

## The ingest API

Scripts send rows to `POST /api/transactions` with the API token from [First boot](../first-boot/). Your own Goaldy describes the API at `/api/docs`. Sending the same batch again creates nothing.

## Plugins

Plugins bring bank and broker data in on a schedule. They run in a second container that is off until you switch it on: [The plugin host](../plugin-host/).
