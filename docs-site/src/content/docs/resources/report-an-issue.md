---
title: Report an issue
description: Where to report, and what to leave out.
sidebar: { order: 5 }
sources: [public:.github/ISSUE_TEMPLATE/bug.yml, public:.github/ISSUE_TEMPLATE/config.yml, public:docs/quickstart.md]
verified: v13.0.0
---

[Open an issue](https://github.com/nisan-tagar/goaldy/issues/new/choose). Questions and ideas go to [Discussions](https://github.com/nisan-tagar/goaldy/discussions).

:::danger[No personal data]
No account names, balances, transactions, bank names tied to you, or anything from your ledger. A made-up example with the same shape is enough. A screenshot of a real ledger is personal data.
:::

## What the form asks

- **Goaldy version.** In Settings › About & health, or in the first lines of the log (`docker compose logs goaldy | head`).
- **What happened.** What you did, what you expected, what you got.
- **Steps to reproduce.** Numbered, as short as you can make them. Try them on the [public demo](https://goaldy-latest-1.onrender.com) if you can.
- **Logs or screenshots.** The lines around the error from `docker compose logs goaldy`. Remove anything personal first.
- **Where it runs.** Docker on a server or NAS, Docker on a laptop, the public demo, or somewhere else.
- **Privacy.** A box you tick to say the report holds no personal or financial data.

## A security problem

Do not open a public issue. [Report it privately](https://github.com/nisan-tagar/goaldy/security/advisories/new).
