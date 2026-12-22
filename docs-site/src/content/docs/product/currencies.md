---
title: Currencies
description: Each account's own currency, the base currency, and exchange rates.
sidebar: { order: 6 }
sources: [closed:docs/areas/money/README.md, closed:docs/areas/money/base-currency.md, closed:docs/areas/money/fx-rates.md, closed:docs/areas/money/decisions/missing-rate-refuses.md, closed:docs/areas/product/audience.md]
verified: v13.0.0
---

Every account, transaction and value keeps its own currency. One **base currency**, set at setup, is the unit for totals.

## What you can do

- **Hold accounts in any currency** side by side. Each shows its own figure and its value in the base currency.
- **Read totals in the base currency.** Rates come from a public exchange-rate service when a figure needs one, and are kept.
- **Set your own rate** for a currency; yours is used ahead of the fetched one.
- **See when a rate is missing.** A figure without a rate is shown unconverted and says so, and Needs attention lists the currency.
- **Change the base currency.** Your accounts and transactions keep their own currencies and are converted for display. The change is refused when there is no rate to convert the Plan's savings target.

## What it does not do

- **No silent 1:1.** A write that would fix a conversion into the ledger, such as a transfer between currencies, is refused when no rate exists.
- **No rewriting your rows** when the base changes.
- **No guessing a currency** for a transaction you send through the API without one: it is stored as `ILS`. Send the currency. See [Conventions](/goaldy/docs/api/conventions/#money-and-currencies).

## Where next

- [Privacy](/goaldy/docs/resources/privacy/): what the rate service is sent.
- [Overview and reports](/goaldy/docs/product/overview-and-reports/)
