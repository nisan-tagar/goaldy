---
title: MCP
description: Point an MCP client at your Goaldy, and the tools it gets.
sidebar: { order: 5 }
sources: [closed:docs/areas/ai/mcp.md, closed:docs/areas/platform/auth.md]
verified: v13.0.0
---

An agent on your machine, such as Claude Code or Claude Desktop, brings its own model and reaches your ledger through Goaldy's MCP server. No AI provider needs to be set up in Goaldy for this.

## Connect a client

- **Address:** `/api/mcp` on your Goaldy, for example `http://localhost:3000/api/mcp`.
- **Transport:** Streamable HTTP.
- **Header:** `Authorization: Bearer <your API token>` ([Authentication](/goaldy/docs/api/authentication/)).

The server keeps no session between requests and sends nothing unasked. With the connection it tells the agent to use `get_metrics` rather than averaging other results, and to quote amounts and currencies as the ledger returns them.

:::caution[Writes happen at once]
Any valid token can call every write tool, and the write is made immediately. There are no scopes and no read-only grant. In-app chat proposes changes for you to apply; MCP does not. The assistant's "what it can see" settings narrow only the in-app chat.
:::

## Read tools

| Tool | Reads |
|---|---|
| `list_accounts`, `get_account_balance_history` | Accounts and their balance over time |
| `list_transactions`, `get_transactions_summary` | Transactions, with totals for the whole filter |
| `list_tags`, `get_tag_flow`, `get_tags_overview`, `get_tag_summary` | Tags and what flowed through them |
| `get_metrics` | The figures for a period |
| `get_overview`, `needs_attention` | The Overview and what needs attention |
| `get_cash_flow_report`, `get_net_worth_report`, `get_compare_report` | The three reports |
| `get_balance_check_in` | The Balance check-in |
| `get_budgets_summary`, `recommend_budget` | Budgets and a recommended amount |
| `preview_rule` | What a rule would change if run now, without writing |
| `list_goals`, `list_plan_members`, `get_plan_projection`, `get_emergency_fund_status` | Goals and the Plan |
| `get_backup_status`, `get_system_health` | Backups and the install's health |
| `list_review_items` | What Review is asking |
| `list_holdings`, `get_allocation_targets` | An investment account's holdings and targets |

## Write tools

| Tool | Writes |
|---|---|
| `add_transaction` | One row a person described |
| `ingest_transactions` | A batch from a source of record, up to 500 rows. A replay writes nothing twice. |
| `update_transaction`, `duplicate_transaction` | An edit, or copies of a row |
| `record_balance` | A balance on a date, for any account. Takes an account id or number, never a name. |
| `record_valuations` | A series of values for a valued account |
| `set_budget`, `create_goal`, `update_goal` | Budgets and goals |
| `set_exchange_rate` | An exchange rate |
| `resolve_review_item` | An answer to a Review question |
| `set_positions`, `record_trade`, `set_allocation_targets` | A statement, a trade, allocation targets |
| `create_account` | A new account |

Rules are not written over MCP; `preview_rule` only shows what one would do.

## The demo

The public demo refuses every MCP request with 403, reads included: an MCP call is a `POST`, and the demo refuses every method but `GET` and `HEAD` outside a short list that writes nothing.
