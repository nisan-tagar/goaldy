---
title: Onboard a household
description: The skill that guides a household through first use in order, and connects Claude to its Goaldy.
sidebar: { order: 3 }
sources: [public:.claude/skills/goaldy-onboarding/SKILL.md, public:plugins/ibkr/README.md, public:docs/quickstart.md]
verified: v13.1.0
---

Guides your household through first use, in the order each step needs the one before, and connects Claude to your Goaldy if you want it to read your data.

## Start it

In Claude Code, in a clone of this repository, with Goaldy running: say "help us get started with Goaldy". Or name the skill, `goaldy-onboarding`.

## The order

1. **Base currency and time zone.** The base currency is the one every total is in; each account keeps its own.
2. **Accounts.** One per real account, in its own currency; the type decides how its figure is found: [Accounts](/goaldy/docs/product/accounts/).
3. **History in.** Import statements, the Balance check-in for valued accounts, and plugins such as [Interactive Brokers](/goaldy/docs/plugins/ibkr/), with History from set so a feed and an import meet: [Get your data in](/goaldy/docs/getting-started/import-data/), [Using plugins](/goaldy/docs/plugins/using/).
4. **Tags and rules.** Your own tag tree, then rules for what you tag by hand twice: [Transactions](/goaldy/docs/product/transactions/).
5. **Budgets** on the few tags you care about: [Budgets](/goaldy/docs/product/budgets/).
6. **Net worth, then the Plan**: [Overview and reports](/goaldy/docs/product/overview-and-reports/), [Plan](/goaldy/docs/product/plan/).

## Connecting Claude

Over [MCP](/goaldy/docs/api/mcp/) at `/api/mcp`, or the REST API, with your API token: [Authentication](/goaldy/docs/api/authentication/). You enter the token yourself; the skill never asks you to paste it into the chat. The token has a member's full access, and writes over MCP happen at once, so the skill confirms each one first.

## What it never does

- Put your accounts, balances, transactions or names anywhere outside the conversation: no issue, no search, no file in a repository.
- Write to your ledger without saying exactly what will change and getting your yes.
- Ask for a bank or broker sign-in. You type it into Goaldy's connection form.
- Print your API token, or invent a figure where Goaldy shows a dash.
