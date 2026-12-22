---
title: Transactions
description: The ledger, tags and splits, rules and Review.
sidebar: { order: 3 }
sources: [closed:docs/areas/transactions/README.md, closed:docs/areas/transactions/ledger.md, closed:docs/areas/transactions/transactions-view.md, closed:docs/areas/transactions/tags-and-splits.md, closed:docs/areas/transactions/categorization.md, closed:docs/areas/transactions/rules-engine.md, closed:docs/areas/transactions/review.md, closed:docs/areas/transactions/bulk-edit.md]
verified: v13.0.0
---

A transaction is one signed row in one account: money out is negative, money in is positive, and it is never 0.

## What you can do

- **Read the ledger** on Transactions, grouped by day, with a totals bar of in, out and net over everything the filter matches. Filters are always on screen, as chips.
- **Tag from the row.** One tag tree that you build, any depth. An untagged expense or income shows an amber **Untagged** chip.
- **Split a transaction** across several tags by share; the shares always add up to the amount.
- **Write rules**: conditions on the description, merchant, amount, account, date and more, and actions that set a tag, a type, a merchant, notes or a label. Rules run on imports, on new transactions if you choose, and when you run them. A rule's matches are previewed before you save.
- **Work through Review**: rows to tag, with suggested tags from your own history and why; suggested transfer pairs; identical transactions to keep or remove. Each is done at once, with Undo.
- **Open one transaction** in the inspector beside the list: its tags, its identical charges on the day, its history, and every field.
- **Act on many**: set a tag, move to an account, delete, or duplicate, each with one Undo.

## What it does not do

- **No AI categorization.** Rules are the only automatic tagging.
- **No starter tag tree.** A new household starts with none.
- **No silent change to a row's identity.** On an imported row the account, date, amount and description are locked until you unlock them, because the next import of the same statement could bring the original back as a new row. See [How Goaldy tells rows apart](/goaldy/docs/product/how-goaldy-tells-rows-apart/).
- **No labels in the list.** A rule or the API can add one; the table does not show or filter them.

## Where next

- [Transfers](/goaldy/docs/product/transfers/)
- [Budgets](/goaldy/docs/product/budgets/)
- [Import and export](/goaldy/docs/product/import-export/)
