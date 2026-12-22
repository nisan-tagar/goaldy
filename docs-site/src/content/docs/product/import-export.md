---
title: Import and export
description: The importer, export, backups, restore and the two wipes.
sidebar: { order: 10 }
sources: [closed:docs/areas/import-export/README.md, closed:docs/areas/import-export/import-page.md, closed:docs/areas/import-export/import-pipeline.md, closed:docs/areas/import-export/import-history.md, closed:docs/areas/import-export/export.md, closed:docs/areas/import-export/backups.md, closed:docs/areas/import-export/restore.md, closed:docs/areas/import-export/danger-zone.md]
verified: v13.0.0
---

Your data comes in from files and goes out as files, and the whole ledger can be backed up and restored exactly.

## What you can do

- **Import a file**: CSV, TSV, TXT, Excel, JSON or QIF, up to 20 MB, holding transactions, accounts, tags or budgets. Goaldy recognises a saved mapping or a known export and fills the mapping; it asks only what the rows cannot settle, such as whether dates are day first.
- **See exactly what will happen** before you commit: the preview runs the import on a throwaway copy of the ledger, with New, Already in Goaldy, transfers matched and more.
- **Leave and come back.** The import in progress is saved on the server, so a reload or another device resumes it.
- **Undo an import** from Import history: its rows go, and every row it changed comes back as it was.
- **Export** transactions, accounts, tags, budgets, goals or rules as CSV or JSON, with names, not internal ids.
- **Back up daily** inside Goaldy, download any backup, and restore one in a click. The current ledger is saved first. See [Back up and restore](/goaldy/docs/getting-started/backups/).
- **Wipe, deliberately**, in Settings › Danger zone: reset settings (with Undo), delete financial data, or reset app data. Each takes a backup first, and none signs you out.

## What it does not do

- **No duplicate rows from a re-import.** See [How Goaldy tells rows apart](/goaldy/docs/product/how-goaldy-tells-rows-apart/).
- **No transfer links from the importer.** Transfers are matched after the rows are in.
- **No credentials in a backup**: no passwords, sessions, two-factor secrets, API token or plugin sign-ins.
- **No half restore.** A restore is checked first and runs as one step; a failure leaves the ledger as it was.
- **No undo of a wipe.** Its way back is the backup it took first.

## Where next

- [Get your data in](/goaldy/docs/getting-started/import-data/)
- [Back up and restore](/goaldy/docs/getting-started/backups/)
