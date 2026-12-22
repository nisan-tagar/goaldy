---
title: How Goaldy tells rows apart
description: What makes two rows the same, what a re-import or a re-sync does, what a plugin may replace, and what happens before History from.
sidebar: { order: 5 }
sources: [closed:docs/areas/transactions/ledger.md, closed:docs/areas/transactions/decisions/identity-is-derived-not-stored.md, closed:docs/areas/import-export/import-pipeline.md, closed:docs/areas/platform/plugins/feed-writes.md, closed:docs/areas/platform/plugins/feed-transactions.md, closed:docs/areas/platform/plugins/links.md, closed:docs/areas/accounts/README.md, closed:docs/areas/accounts/holdings.md, closed:docs/areas/accounts/valuations.md, closed:docs/areas/transfers/reconciliation.md]
verified: v13.0.0
---

The same data often arrives twice: a statement imported again, an API batch sent again, a plugin's sync that overlaps the last one. Goaldy writes it once. What counts as "the same" depends on the kind of row.

| Row | The same when | Sent again |
|---|---|---|
| A transaction | Same account, date, amount, currency and description | Nothing is added |
| A holdings statement | Same account and date | Unchanged if identical; otherwise it replaces that day's |
| A value or a balance owed | Same account and date | It replaces that day's value |
| A plugin's trade | Same provider trade id, on the same account | Nothing is added |
| A trade you record by hand, with no id | Nothing makes it the same | It is added again |

## Bank and card accounts

Checking, savings and credit card accounts are their transactions.

**What makes two rows the same.** The account, the date, the amount, the currency and the description. The description is compared without upper or lower case and without spaces at its ends. Nothing else counts: not tags, notes or the merchant, and not the bank's own transaction id, which Goaldy keeps for reference only.

**Two real charges.** Two coffees on one day, same amount, same description, are two rows. Goaldy numbers the copies, and Review lists them as **Identical transactions**: **Keep all** when both are real, or remove the extra copy. Once you answer, that row is settled: later imports add no further copy of it.

**A re-import, or the same batch sent again.** Goaldy counts. If the file holds a row twice and the ledger holds it once, one copy is added. If the ledger already holds as many copies or more, nothing is added. Nothing is ever deleted: a file with fewer copies than the ledger does not remove any.

**Repeated rows inside one file** are all imported, and Review asks about them, unless you ticked them as real second charges at import.

**A row you typed and the same row from a file or a plugin** are one row. Nothing is added, and your row stays as it is. Adding by hand a row the ledger already holds is refused with a note that it is already there; you can still keep it as a real second charge.

**A wording that differs** in more than case or end spaces makes a different row. When the account, date, amount and currency match, Review may list the two as a **Possible duplicate**.

:::caution[Editing an imported row]
Changing the account, date, amount or description of a row that came from a file or a plugin changes what it matches. The next import of the same statement can bring the original back as a new row. Goaldy locks those fields on such a row until you unlock them, and shows before and after.
:::

**What a plugin's feed may replace:** no transaction. A plugin's rows are matched the same way, by the row itself; its own id for a row is kept for reference. Your rules still run on its rows, and a later sync does not undo what a rule changed.

## Investment accounts

An investment account, or a retirement account that holds securities, is its latest **statement**: the positions, the cash and the reported total on a date. Trades are a log.

**What makes two rows the same.**

- A statement: the account and the date. One per account per day.
- A plugin's trade: the provider's trade id on that account. A plugin must send one; without it the trade is refused.
- A trade recorded with an id, through the API or MCP: the same.
- A trade recorded by hand without an id: nothing. Recording it twice records two trades.
- A deposit or withdrawal is a transaction, the same as on a bank account.

**A re-sync.** The same statement again changes nothing. A different statement for the same day replaces that day's. A trade id the account already holds writes nothing, even after you have matched that trade with another row.

**What a plugin's feed may replace.** From the account's History from on, a plugin's statement for a date replaces the statement or the value you entered for that date. A plugin can delete only trades it wrote itself, on accounts you connected: never a trade you recorded, and never a deposit. Your later edit of one of its trades does not protect it from that delete.

## Loans

A loan is the balance owed the lender reports, as a value on a date.

**What makes two rows the same.** The account and the date: one value per day. Recording that day again replaces the value; the same value again changes nothing.

**Payments** are transfers into the loan from your bank account: transactions, matched as on a bank account.

**What a plugin's feed may replace.** From History from on, a plugin's value for a date replaces the one you entered for that date.

## Pension, property and other valued accounts

A retirement account, a pension or a property is its latest value, as of a date. A retirement account that holds securities can have statements, as an investment account does.

**What makes two rows the same.** The account and the date. Recording that day again replaces the value; the same value again changes nothing. **Same** in the Balance check-in records today's value, equal to the last one.

**What a plugin's feed may replace.** From History from on, a plugin's value or statement for a date replaces yours for that date. If you save that day's figure yourself afterwards, even at the same value, it is yours again.

## Before History from

When you connect a plugin to an account, you choose its **History from** date. Left unset, it is the day after the account's latest entry, so a feed never rewrites what you entered and today's figure is the feed's. For an account with no entries it is a year back. It is never after today.

- **Before History from**, the plugin writes nothing. Statements and trades dated earlier are not written; earlier values and transactions are dropped. The sync says how many rows were not written.
- **Everything already in the account** before that date stays exactly as it was.
- **From History from on**, the feed is the record for the account: its statements and values replace yours on the same dates.

History from applies only to a plugin. Imports, the API and MCP are not held back by it.

## Undo

An import can be undone from Import history: its rows go, and every row it changed comes back. Rows a plugin wrote are marked as the plugin's.

## Where next

- [Transactions](/goaldy/docs/product/transactions/)
- [Accounts](/goaldy/docs/product/accounts/)
- [Conventions](/goaldy/docs/api/conventions/#sending-transactions-and-replays), for the API
