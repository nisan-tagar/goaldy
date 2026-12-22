---
title: Product
description: What Goaldy is, the rule that it shows a dash rather than invent a figure, and what it does not do.
sidebar: { label: Overview, order: 1 }
sources: [closed:docs/areas/product/README.md, closed:docs/areas/product/principles.md, closed:docs/areas/product/non-goals.md, closed:docs/areas/product/vocabulary.md, closed:docs/areas/product/audience.md]
verified: v13.0.0
---

Goaldy is household finance you run yourself: one container, one SQLite file that you own, no cloud and no outside sign-in. A household of several members shares one ledger.

## What it is built around

- **Tags are the one way to categorize.** One tag tree that you build, no fixed list of categories and no budgeting method imposed on you.
- **Every figure can say where it comes from** and how fresh it is: a feed, an import, an agent or your own hand.
- **Everything you own counts**, including what no bank shows: property, a pension, a loan's balance owed. Each has a value as of a date.
- **More than one currency.** Every account, transaction and value keeps its own currency; one base currency is used for totals.
- **English and Hebrew**, right to left, on a desktop or in a phone's browser.

## A dash, never a guess

When the data cannot support a figure, Goaldy shows the figure's name, a dash and what would fix it. Never a plausible number and never a blank. It reports and defines figures; it does not grade the household. A verdict appears only against a target you set, such as the months of spending your safety net should cover.

## How data gets in

The importer (CSV, Excel, JSON, QIF), the Balance check-in, the [REST API](/goaldy/docs/api/) and its ingest route, an agent over [MCP](/goaldy/docs/api/mcp/), [plugins](/goaldy/docs/plugins/) that sync banks and brokers, or by hand. A re-import or a re-sync writes nothing twice: [How Goaldy tells rows apart](/goaldy/docs/product/how-goaldy-tells-rows-apart/).

## What it does not do

- **No moving money.** Goaldy makes no payment and no transfer.
- **No native mobile app.** It works in any phone's browser.
- **No outside sign-in.** Members sign in with email and password, with optional two-factor.
- **No envelope budgeting** and no imposed method.
- **No social or comparison features.**
- **No account types tied to one country.** A pension or study fund is a retirement account like any other.
- **No return or performance figure.** A valued account says what it is worth and how much it changed, in money, never a rate.
- **No AI categorization.** Rules tag transactions. The assistant or an agent can set a tag for you, as your own edit would.
- **Goaldy never bills you.** The assistant uses your own key, billed by that vendor.

## The tour

- [Accounts](/goaldy/docs/product/accounts/)
- [Transactions](/goaldy/docs/product/transactions/)
- [Transfers](/goaldy/docs/product/transfers/)
- [How Goaldy tells rows apart](/goaldy/docs/product/how-goaldy-tells-rows-apart/)
- [Currencies](/goaldy/docs/product/currencies/)
- [Overview and reports](/goaldy/docs/product/overview-and-reports/)
- [Budgets](/goaldy/docs/product/budgets/)
- [Plan](/goaldy/docs/product/plan/)
- [Import and export](/goaldy/docs/product/import-export/)
- [Assistant](/goaldy/docs/product/assistant/)
- [Household](/goaldy/docs/product/household/)
- [Languages and mobile](/goaldy/docs/product/languages-and-mobile/)
