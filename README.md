# Goaldy

**The private household balance sheet that tells you whether the decision you are about to
make actually works, across every currency, account and asset you own.**

One Docker container, one SQLite file you own, no cloud account.

![The Overview](site/img/overview.webp)

| | |
|---|---|
| **Documentation** | https://nisan-tagar.github.io/goaldy/docs/ |
| **Website** | https://nisan-tagar.github.io/goaldy/ ([בעברית](https://nisan-tagar.github.io/goaldy/he/)) |
| **Live demo** | https://goaldy-latest-1.onrender.com, read-only. Sign in as `demo@goaldy.app`, password `demo`. The host sleeps: the first visit takes about 40 seconds |
| **Releases** | [Release notes](https://github.com/nisan-tagar/goaldy/releases) |
| **Help** | [Report a bug](https://github.com/nisan-tagar/goaldy/issues), [ask or suggest](https://github.com/nisan-tagar/goaldy/discussions) |

## Install

```bash
docker run -d --name goaldy -p 3000:3000 \
  -v goaldy-data:/data --restart unless-stopped \
  ghcr.io/nisan-tagar/goaldy:latest
docker logs goaldy | grep -A1 "Setup token"
```

Open http://localhost:3000/setup and enter the token the second command prints.

Prefer Compose, a pinned version, TLS or a NAS? See
[Getting started](https://nisan-tagar.github.io/goaldy/docs/getting-started/install/).
Or let Claude Code do it with the [`goaldy-install`](.claude/skills/goaldy-install/SKILL.md) skill.

## What you get

- **Net worth from everything you own.** A flat, a pension, a study fund, a foreign brokerage and a mortgage's true balance owed, each valued as of a date.
- **No invented figures.** When the data cannot support a number, Goaldy shows a dash and what would fix it.
- **An Overview of what needs attention.** Stale balances, late bills, transactions to review, goals, the budgets running hottest.
- **A Plan on your real numbers.** Monthly margin, the safety net, retirement and what-if, over the next decades.
- **Reports.** Cash flow, net worth over time, compare periods.
- **Every currency,** one base currency for reporting, and Hebrew with right-to-left layout.
- **Your data stays yours.** Byte-identical backup and restore, daily local backups, import from CSV, Excel, JSON and QIF.

The full tour: [Product](https://nisan-tagar.github.io/goaldy/docs/product/).

## Plugins

Plugins bring bank and broker data in on a schedule. They run in a second container that holds
no credential for Goaldy and writes only what you approve. Every plugin listed is reviewed in
this repository before it is merged.

- [Use plugins](https://nisan-tagar.github.io/goaldy/docs/plugins/): switch the plugin host on, install, connect accounts.
- [Write a plugin](https://nisan-tagar.github.io/goaldy/docs/plugins/writing/): start from [`plugins/_template`](plugins/_template).
- [How plugins are reviewed](https://nisan-tagar.github.io/goaldy/docs/plugins/review/).

## For developers and agents

- **REST API.** Every route is described in OpenAPI: [API reference](https://nisan-tagar.github.io/goaldy/docs/api/). Your own instance serves the same at `/api/docs`.
- **SDK.** [`@goaldy/sdk`](https://www.npmjs.com/package/@goaldy/sdk) on npm: types, the plugin runtime, test helpers and the OpenAPI document. Published with every release.
- **MCP server.** Point an agent at `/api/mcp` on your instance: [MCP](https://nisan-tagar.github.io/goaldy/docs/api/mcp/).
- **Claude skills.** [`.claude/skills/`](.claude/skills) holds one folder per skill. Clone this repository, open Claude Code in the clone, and say what you want or name the skill: [Skills](https://nisan-tagar.github.io/goaldy/docs/skills/).
  - `goaldy-install`: from nothing to a running Goaldy with Docker; upgrades, backups, the plugin host.
  - `goaldy-onboarding`: a household's first use in order, and Claude connected over MCP.
  - `goaldy-issue-report`: a reproducible, redacted issue, opened only after you approve it.
  - `write-a-goaldy-plugin` and `review-a-goaldy-plugin`: a plugin from idea to pull request, and its review.
- **In-app assistant.** Uses a key you supply and never writes without asking.

## Licence

Goaldy is closed-source software, free to self-host for personal and household finances,
provided as is with no warranty and no liability. "Free" means free of charge, not open source.
The terms are in [LICENSE](LICENSE). The code in this repository is MIT
([LICENSE-MIT](LICENSE-MIT)).

## This repository

The app's source is private. This repository holds everything around it, and the app's releases
are published here.

| Path | What it is |
|---|---|
| `plugins/` | Plugin sources and the template. Each plugin is released here as `<id>-<version>` |
| `docs/` | Install, operator and plugin guides |
| `site/` | The website and the plugin catalogue, published to GitHub Pages |
| `docker-compose.yml`, `docker-compose.browser.yml`, `browser/` | Deploy files, and the browser layer for plugins that need one |
| `scripts/` | The privacy scan, the plugin checks, the catalogue build and the smoke test |
| `.claude/skills/` | Agent skills |

**No personal data, ever.** Every screenshot comes from a hand-written demo ledger, every
fixture is invented, and a privacy scan runs on every push. If you report a bug, keep your own
ledger out of it too; the issue template says how.
