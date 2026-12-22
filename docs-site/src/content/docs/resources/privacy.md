---
title: Privacy
description: What leaves your machine, and when.
sidebar: { order: 3 }
sources: [closed:apps/web/lib/server/fx.ts, closed:apps/web/lib/server/plugins/catalogue.ts, closed:apps/web/lib/server/ai/models.ts, closed:apps/web/lib/server/mailer.ts, closed:apps/web/lib/server/notifications/channels.ts, closed:apps/web/lib/server/recap/runner.ts, closed:packages/plugin-host/src/installer.ts, closed:docs/areas/platform/plugins/catalogue.md, public:docs/plugins/install.md, public:docs/plugins/review.md, public:LICENSE]
verified: v13.0.0
---

Your ledger is one file on your machine. Nobody else receives it. These are the only connections Goaldy makes on its own, and when.

| To | When | What is sent |
|---|---|---|
| `api.frankfurter.dev` | A figure needs a rate for a currency other than your base currency. Rates are kept for an hour. | Your base currency and the currency codes it needs. No amount. |
| The AI vendor whose key you saved (Anthropic, OpenAI or Google) | You use the in-app assistant, or Settings › AI assistant lists the vendor's models. | Your question and what you allowed the assistant to see, with your key. Off until you save a key. |
| The plugin catalogue, `nisan-tagar.github.io/goaldy/plugins.json`, and its icons | You open Browse in Settings › Plugins, press Check for updates, and once a day while a published plugin is installed. | An ordinary request for the file. Nothing about you. |
| GitHub releases of this repository | The plugin host installs or updates a published plugin. | An ordinary download. The file is checked against the checksum Goaldy expects before it is used. |
| The mail server you configure | Goaldy sends an email: a password reset, or a recap or notification set to arrive by email. Off until you set it up in Settings › Email delivery. | That email. |
| What a plugin calls | Each sync of a plugin you installed and connected. | What the plugin sends. See below. |

:::caution[Plugins]
A plugin is reviewed before it is listed, and its hosts are listed in its pull request. The plugin host does not stop a plugin from opening a connection to anywhere: only the review does. See [the review table](/goaldy/docs/plugins/review/). A plugin from a folder you added yourself has had no review.
:::

## What Goaldy does not do

- No telemetry, no analytics, no update check. This release contacts nothing beyond the table.
- No account with anyone: Goaldy needs no sign-up and has no server of its own that you sign in to.

An MCP client you connect, or a script with your API token, reads what the token allows, which is everything. What it does with the data is up to that client and its model provider.
