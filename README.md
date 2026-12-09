# Goaldy

**The private household balance sheet that tells you whether the decision you are about to
make actually works, across every currency, account and asset you own.**

> **The terms, in one sentence.** Goaldy is closed-source software, free to self-host for
> personal and household finances, provided as is with no warranty and no liability.
> "Free" means free of charge, not open source. The full text is [LICENSE](LICENSE); the
> code in this repository (the landing page, the deploy files, the scripts) is MIT
> ([LICENSE-MIT](LICENSE-MIT)).

- **Landing page:** https://nisan-tagar.github.io/goaldy/ · [בעברית](https://nisan-tagar.github.io/goaldy/he/)
- **Live demo, read-only:** https://goaldy-latest-1.onrender.com (a free host that sleeps; the first visit takes about 40 seconds to wake). Sign in as `demo@goaldy.app` with password `demo`.
- **Releases and release notes:** [Releases](https://github.com/nisan-tagar/goaldy/releases)
- **Bugs:** [Issues](https://github.com/nisan-tagar/goaldy/issues) · **questions and ideas:** [Discussions](https://github.com/nisan-tagar/goaldy/discussions)

## Install

One command, then open http://localhost:3000/setup with the one-time token the first boot prints.

```bash
docker run -d --name goaldy -p 3000:3000 \
  -v goaldy-data:/data --restart unless-stopped \
  ghcr.io/nisan-tagar/goaldy:latest
docker logs goaldy | grep -A1 "Setup token"
```

No clone needed. [`docker-compose.yml`](docker-compose.yml) is the same container written
down for a NAS or a server. The whole guide, including pinning a version, putting it behind
TLS, backups and recovery: [docs/quickstart.md](docs/quickstart.md).
The image is `ghcr.io/nisan-tagar/goaldy`; every release is tagged `vX.Y.Z` and `latest`.

## What it is

One Docker container, one SQLite file the household owns, no cloud dependency and no
third-party identity provider.

- **Net worth from what you own, not only what a bank feed can see.** A flat, a pension, a study fund, a foreign brokerage and a mortgage's true balance owed, each valued as of a date, with the change over any period broken down by what moved.
- **A figure the data cannot support is not printed.** It shows its name, a dash and what would fix it. Never a plausible number, never a blank.
- **An Overview that says what needs attention**: stale balances, a bill that is late, transactions to review, goals by schedule, the budgets running hottest, where the month's money went.
- **A Plan that runs the next decades on your real numbers**: monthly margin, the safety net, retirement, the what-if slider. Growth is an assumption you set, labelled as one.
- **Reports**: cash flow, net worth over time, compare periods.
- **Every currency**, one base currency for reporting, Hebrew with right-to-left layout.
- **Your data stays yours**: byte-identical backup and restore, daily local backups, a REST API with OpenAPI docs at `/api/docs`, an MCP server at `/api/mcp`, and an in-app assistant that uses a key you supply and never writes without asking.

![The Overview](site/img/overview.webp)

## What is coming

An open plugin platform in this repository: a plugin runner, an SDK, a starter template and
official plugins for bank feeds and valuation feeds, under MIT, so that the integrations a
country or an institution needs can be written outside Goaldy's release cycle. No date.
Until then, data comes in through the importer (CSV, Excel, JSON, QIF), the ingest API or by
hand.

## This repository

| Path | What it is | Licence |
|---|---|---|
| `site/` | The landing page, published to GitHub Pages | MIT |
| `docker-compose.yml`, `docs/` | Install and operator guides | MIT |
| `scripts/` | The privacy scan that runs on every commit here | MIT |
| `LICENSE` | The terms the app image ships under | — |

The app's source lives in a private repository. Releases are created here by its release
workflow, so the release history is public even though the code is not.

**No personal data, ever.** Every screenshot comes from a hand-written demo ledger, every
fixture is invented, and a privacy scan runs in CI on every push. If you report a bug, keep
your own ledger out of it too; the issue template says how.
