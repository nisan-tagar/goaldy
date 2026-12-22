---
title: Accounts
description: Account types, valuations as of a date, balance owed, property equity and the check-in.
sidebar: { order: 2 }
sources: [closed:docs/areas/accounts/README.md, closed:docs/areas/accounts/account-types-and-basis.md, closed:docs/areas/accounts/account-view.md, closed:docs/areas/accounts/accounts-page.md, closed:docs/areas/accounts/balance-check-in.md, closed:docs/areas/accounts/valuations.md, closed:docs/areas/accounts/holdings.md, closed:docs/areas/net-worth/loans.md, closed:docs/areas/net-worth/provenance.md]
verified: v13.0.0
---

Every account has a type, and the type decides how its figure is found.

| Type | Its figure |
|---|---|
| Checking, savings | The sum of its transactions: its **balance** |
| Credit card | The sum of its transactions, owed |
| Investment, retirement, real estate | The latest **value** you recorded, as of its date |
| Loan | The latest **balance owed** the lender reported |

## What you can do

- **See the whole balance sheet** on Accounts: net worth, assets and liabilities with their change over 7 days, 30 days or a year, assets by family, and every account with its own and base-currency value, change, trend and how fresh it is. Group by type or by liquidity.
- **Record a value as of a date.** One value per account per day; recording the same day again replaces it. A date in the past goes into the history and leaves today's figure alone. The panel previews the change and flags one above 20%.
- **Read where a value came from and how old it is**: by hand, an import, an agent, a statement or a plugin; fresh under 30 days, ageing from 30, stale from 90.
- **Check in every valued account at once** with the Balance check-in: type a figure, Tab to the next, **Same** to confirm an unchanged one, then save once with one Undo. Accounts that need a figure come first; those a feed keeps come last, until you Override.
- **Hold securities.** An investment or retirement account's holdings are its latest statement, as the institution reports it: positions, cash per currency and the reported total. Goaldy checks the lines against the total once and says why they may differ. Trades are a log.
- **Track a loan** by the lender's balance owed. Goaldy splits your payments into principal and interest from those balances, and can post the interest as an expense if you switch that on for the loan.
- **Link a property to its mortgage** to see equity and loan-to-value.
- **Archive** an account to take it out of lists and net worth while keeping it, or **exclude** it from net worth only.

<img src="/goaldy/img/accounts.webp" alt="The Accounts page: net worth, assets and liabilities, a composition bar by class, and every account with its balance, base value, 30-day change, trend and how fresh it is." width="1600" height="1078" loading="lazy" />

## What it does not do

- **No figure edited in a field.** A valued account changes only by recording a value.
- **No repricing between statements.** A holding stays at its statement's prices until the next statement.
- **No reconciling trades against holdings**, no lots and no derived cost basis. Cost is what the statement reports, when it does.
- **No return or performance figure**: a change in money, never a percentage of the first value.
- **No future value in today's figure.** A value dated ahead is kept and counts from its date.

## Where next

- [Get your data in](/goaldy/docs/getting-started/import-data/)
- [How Goaldy tells rows apart](/goaldy/docs/product/how-goaldy-tells-rows-apart/)
- [Overview and reports](/goaldy/docs/product/overview-and-reports/)
