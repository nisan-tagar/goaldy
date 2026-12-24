---
name: goaldy-onboarding
description: Use when a household has a running Goaldy and wants to start using it, or wants Claude connected to their Goaldy - walks them through base currency and time zone, accounts, getting history in (import, the Balance check-in, plugins such as Interactive Brokers), tags and rules, budgets, then net worth and the plan, and connects Claude over MCP or the API token, treating their data as private and confirming before every write.
---

# Onboard a household to Goaldy

Goaldy is running (if not, use the `goaldy-install` skill first). You now guide a household
through first use, in order: each step builds on the one before. The reference for every
step is https://nisan-tagar.github.io/goaldy/docs/ (Getting started, Product, Plugins, API);
when it and this skill disagree, it wins.

## The household's data is private

- Their accounts, balances, transactions and names are theirs. Never paste them into an
  issue, a web search, a commit, a file in a repository or any other service. Summarise only
  for them, in this conversation.
- **Confirm before every write.** Say exactly what will change (the account, the rows, the
  amounts, the setting) and wait for a yes. Over MCP and the API a write happens at once:
  there is no proposal card and no read-only token. Prefer the person doing it in the app
  when a page exists for it; Import and the Balance check-in have one Undo each.
- Never ask for a bank or broker sign-in. The person types it into Goaldy's connection form,
  never to you.
- Never print the API token. Quote amounts and currencies as Goaldy returns them; for a
  period's figures use `get_metrics`, do not average other results yourself. When Goaldy
  shows a dash, say what would fix it; never fill in a figure.

## 0. Connect Claude to their Goaldy (optional, any time)

Reading their data needs the **API token**, which has the same access as a member, every
write included. It was printed once at first boot; the person can rotate it in
Settings › API & MCP (the new value is shown once, the old one stops working). Ask them to keep
it in their password manager and set it themselves, never in chat:

```bash
read -rs GOALDY_TOKEN && export GOALDY_TOKEN
curl -fsS -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $GOALDY_TOKEN" http://localhost:3000/api/version   # 200
```

**MCP** (the tools below): the address is `/api/mcp` on their Goaldy, for example
`http://localhost:3000/api/mcp`; the transport is Streamable HTTP; every request carries the
header `Authorization: Bearer <API token>`. Add it with your client's own way of adding an HTTP
MCP server with a header (in Claude Code, read `claude mcp add --help`), with the person
entering the token. Keep the configuration out of any repository. The public demo refuses MCP.

**REST**: the same token as `Authorization: Bearer …`; their Goaldy describes every route at
`/api/docs` and `/api/openapi.json`. Over MCP, rules are not written; `preview_rule` only
shows what one would do.

Without MCP or the token, guide them through the app and read nothing yourself.

## 1. Base currency and time zone

The base currency was chosen at `/setup`; every total is in it. Each account, transaction and
value keeps its own currency. Read both settings:

```bash
curl -fsS -H "Authorization: Bearer $GOALDY_TOKEN" http://localhost:3000/api/settings
```

`base_currency` and `timezone` are there (with `week_starts_on` and `month_starts_on`). The time
zone decides when the daily backup runs. If either is wrong, find the setting in Settings with
the person; the API's `PATCH /api/settings` also takes them, after a yes. Changing the base later
keeps every row's own currency and is refused when there is no rate for the Plan's savings
target. Language: Settings › Appearance › Language (English or Hebrew).

Other members: Settings › Members, each with a temporary password. Every member has the same
access.

## 2. Accounts

List what they own and owe, then create one Goaldy account per real one, each in its own
currency. The type decides how its figure is found:

| Type | Its figure |
|---|---|
| Checking, savings | The sum of its transactions |
| Credit card | The sum of its transactions, owed |
| Investment, retirement, real estate | The latest value recorded, as of its date |
| Loan | The latest balance owed the lender reported |

A pension or study fund is a retirement account. A property can be linked to its mortgage for
equity. Over MCP: `list_accounts` to read, `create_account` to add (confirm each).

## 3. History in

Pick per account; use as many ways as needed:

- **Import a statement** (bank and card accounts): the Add menu's Import statement, or
  Settings › Import & export. CSV, TSV, TXT, XLSX, JSON or QIF, up to 20 MB. The person maps the
  columns, answers what the rows cannot settle, and reviews the preview before Import. A
  re-import adds nothing already there; every import can be undone from Import history.
- **Balance check-in** (valued accounts: investments, retirement, property, loans): from the
  Accounts page. A figure per account, **As of** to backdate, one save, one Undo. Over MCP:
  `record_balance` (an account id or number, never a name) or `record_valuations`, after a yes.
- **Plugins** (a bank or broker on a schedule): need the plugin host on (`goaldy-install`,
  step 8) and `MFA_ENCRYPTION_KEY` set, since a sign-in is stored encrypted. In
  Settings › Plugins: Browse, open the plugin's page (Details, Permissions, Changelog), install
  and approve, add a connection, Check connection, then for each provider account choose the
  Goaldy account it fills, **History from**, and what it syncs. Saving starts nothing: the first
  sync is **Sync now**.
  - History from defaults to the day after the account's latest row. Before it the plugin
    writes nothing; from it on, the feed's statements and values replace hand-entered ones on
    the same dates. If they imported history by file, leave the default so the two meet.
  - **Interactive Brokers** (`ibkr`): an Activity Flex Query and a Flex token from the IBKR
    Client Portal, which can only fetch reports. The plugin's Details tab, and
    https://nisan-tagar.github.io/goaldy/docs/plugins/ibkr/, list the sections and fields to tick
    and the delivery options. Trades and dividends, deposits and withdrawals, and value history
    start off per account; the statement always syncs. Trades, dividends and value history need
    the Goaldy account in the broker's base currency. The first sync may take more than one run.
- **The ingest API**: `POST /api/transactions` (or `ingest_transactions` over MCP, up to 500
  rows), with the currency on every row: without it a row is stored as `ILS`. A replay creates
  nothing. Confirm before sending.

Then open Review with them: identical transactions, possible duplicates and suggested transfer
pairs between their own accounts (Match or Not a transfer).

## 4. Tags and rules

A new household has no tag tree: tags are the one way to categorise, and they build their own.
Start with a few top-level tags for spending and income, deeper only where they want detail.
Tag from the row on Transactions; split one row across tags by share. Untagged rows show an
amber **Untagged** chip and are listed in Review, with suggestions from their own history.

Rules tag repeat rows: conditions (description, merchant, amount, account, date) and actions
(tag, type, merchant, notes). The app previews a rule's matches before it is saved; over MCP
`preview_rule` shows what one would change, writing nothing. Suggest rules from what they tag by
hand twice; let them save each.

## 5. Budgets

A budget is on a tag, for a period, in one currency. On Budgets, a tag's recommendation shows
its history, a typical amount and a suggested amount, period and kind (flexible or fixed bill);
"Use this" fills the form, nothing is saved until they save. Over MCP: `recommend_budget`, then
`set_budget` after a yes. Budget the few tags they care about first.

## 6. Net worth, then the plan

- **Net worth**: the Accounts page (the whole balance sheet, how fresh each figure is: ageing
  from 30 days, stale from 90) and Reports › Net worth. Fix what the Overview's Needs attention
  lists: a currency with no rate, a stale valued account, rows to review. Over MCP:
  `get_net_worth_report`, `needs_attention`, `get_overview`.
- **The Plan**, once the ledger has a few months: set the safety net (accounts set aside, a
  target of 1 to 12 months of spending), retirement accounts and age, goals and life events. It
  is arithmetic on their assumptions, not financial advice: say so. Over MCP:
  `get_plan_projection`, `get_emergency_fund_status`, `list_goals`, `create_goal` after a yes.

## Done when

They can sign in, every account they own exists with a current figure, history is in for the
bank accounts, Review is worked through, the main spending has tags (and rules for the repeats),
a few budgets are set, and the Overview reads true to them. Point them at Settings › Backups,
and the `goaldy-issue-report` skill if anything misbehaves.
