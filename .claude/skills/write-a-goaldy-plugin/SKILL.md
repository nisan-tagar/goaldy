---
name: write-a-goaldy-plugin
description: Use when someone wants their bank, broker, pension or other provider in Goaldy - takes them from "I want my provider in Goaldy" to a tested plugin in plugins/<id>/, tried in their own Goaldy, and a pull request ready for review.
---

# Write a Goaldy plugin

You are building a plugin in this repository: a folder `plugins/<id>/` that becomes one
`main.js` Goaldy's plugin host runs once per job. The full reference is
`docs/plugins/authoring.md`; the review it must pass is `docs/plugins/review.md`. Read both
once before you start.

## The design log

`plugins/<id>/CLAUDE.md` is the plugin's design log. Read it before anything else in the folder.
When you finish a session, add a dated line under Log and update the sections you changed: what was
learned about the provider, the decisions and why, the plan, the open questions. Nothing personal
goes in it.

## Never

- Never read, copy or ask for the person's ledger, balances or real account numbers. Tests use
  invented data only. This repository is public.
- Never put a real sign-in value anywhere: not in a file, a test, a commit, a log line, `state`.
- Never call a host you have not put in `destinations.json`; never this machine, the LAN or Goaldy.
- Never write before an account's `historyFrom`, or to an account not in `ctx.accounts`.
- Never use `eval`, `new Function`, `child_process`, workers, native addons, WebAssembly, code
  from an address, minified or encoded source, or an install script.
- Never commit `node_modules/`, `dist/` or a built `main.js`. CI builds what households get.
- Never push to `main`, merge, or approve a pull request. The owner reviews and merges.

## 1. Find out what the plugin must do

Ask, and write down the answers:

1. Which provider, and its name as the household knows it.
2. What Goaldy should get: balances (value points), cash rows (spending and income), trades,
   holdings statements. This decides the permissions:

   | Data | Permission | Call |
   |---|---|---|
   | an account's value on a date | `valuations:write` | `ctx.goaldy.putValuations(accountId, rows)` |
   | spending, income, transfers | `transactions:write` | `ctx.goaldy.postTransactions(rows)` |
   | buys, sells, dividends | `trades:write` | `ctx.goaldy.postTrade(accountId, trade)` |
   | correcting its own trades | `trades:delete` | `ctx.goaldy.deleteTrade(accountId, externalId)` |
   | holdings statements | `positions:write` | `ctx.goaldy.putPositions(accountId, statement)` |

   Ask for the fewest. A first version with balances only is a good first version.
3. How the provider is reached: an API (preferred) or only its web pages (then the plugin
   requires the browser: authoring.md, "The browser"). Which hosts, exactly.
4. What the sign-in is: a token, a username and password, a one-time code. Each becomes a
   `secret` setting; a non-secret choice (a region) is `text` or `select`.
5. The plugin's id: lowercase letters, digits and dashes, unique under `plugins/`.

## 2. Copy the template

```bash
cp -R plugins/_template plugins/<id>
cd plugins/<id>
rm -rf node_modules dist
```

In `package.json`, set `"name": "goaldy-plugin-<id>"`. Leave the rest.

Node 22.18 or newer is needed (`node --version`): the tests run TypeScript as it is.

Install the SDK. If `package.json` pins `"@goaldy/sdk": "0.0.0-unpublished"`, the SDK is not on
npm yet: ask the person for an SDK tarball (a `goaldy-sdk-<version>.tgz` they were given; there is
no public one) and run
`npm install --no-save --no-package-lock --ignore-scripts <path to the .tgz>` (never commit what
that changes; if they have none, stop here and say so). Otherwise run
`npm install --ignore-scripts`, which also writes `package-lock.json`: commit that. Never install
without `--ignore-scripts`: a dependency's install script would run on this machine. npm's audit
lines ("N vulnerabilities") come from the SDK's own bundler and are expected.

## 3. The manifest, the texts, the destinations

`manifest.json`:

- `id` (the folder's name), `name` (the provider's), `version` `1.0.0` for a new plugin,
  `author` (the person's handle, not their real name unless they want it public).
- `permissions`: from step 1, nothing more. `requires`: `[]`, or `["browser"]`.
- `settings`: one per value the household types, `{ "id", "type", "required" }`; a `select` adds
  `"options": [{ "value": "eu" }]`. No labels here.
- `sync.refreshes`: what a sync brings (`valuations`, `transactions`, `trades`, `positions`);
  `sync.minInterval`: the tightest schedule in minutes (360 or more is kind to the provider).
- `keywords`: up to 8 lower-case words a household might search for (`["bank", "savings"]`).
- Do not add `minAppVersion`, `files` or any other key: the build refuses keys it does not know and
  writes `minAppVersion` and `files` itself.

`locales/en.json`: `description` (one line: "Balances and transactions from My Bank.") and
`settings.<id>.label` for every setting (and `settings.<id>.options.<value>` for a select).
Delete the label and help of every setting you removed (the template's `token`): the build fails
on a label that names no setting. `setup.steps` are the steps above the connection form;
`messages` hold the texts of the keys the code passes to `ctx.warn` or `PluginError`. Make the
template's examples true for this plugin, or remove them. With no settings, steps or messages,
the file holds `description` alone.

`destinations.json`: every host from step 1 in `network`; for a browser plugin every site it
opens in `browser`. Replace the template's `api.example.com` (the check refuses it); a plugin
that calls nothing leaves both lists empty.

`README.md`: the plugin's page in Goaldy. Replace every line of the template's skeleton: what it
syncs, how to set it up, what it leaves out, true of this plugin. The check refuses the template's
text. `CHANGELOG.md`: a `## <version>` section for the manifest's version (the check requires it).
The rules for both, and for pictures in `doc-assets/`: docs/plugins/authoring.md, "The plugin's page".

Replace `icon.png` with an icon the person has the right to use, or keep the template's: a PNG
of at most 256 px a side and 64 kB.

## 4. The code

`src/api.ts` is the only file that talks to the provider. Replace the template's example data:

- `fetch` with `ctx.signal` on every call, HTTPS only, to the hosts in `destinations.json`.
- Map provider failures to `PluginError` from `@goaldy/sdk/plugin`: a refused sign-in is
  `sign-in`, 429 is `rate-limit`, 5xx or a timeout `provider-down`.
- Return plain data: amounts as decimal numbers in major units (`12.50`), dates `YYYY-MM-DD`.

`src/provider.ts` (keep the template's shape):

- `check`: try the sign-in; return `{ ok: true, expires? }`, or throw `PluginError('sign-in', …)`.
- `discover`: the accounts the sign-in sees, each `{ externalId, name, institution, kind,
  currencies, offers }`; `kind` is one of `checking`, `savings`, `credit`, `investment`,
  `retirement`, `loan`; `currencies` ISO codes such as `['USD']`. `externalId` must be stable and
  must not contain a sign-in value. `offers` names the options the household may switch on or off
  for that account (such as `'trades'`, `'cash'`; each reaches `sync` in `ctx.accounts[].sync`):
  `[]` when there is nothing to choose, which is the usual case.
- `sync`: for each account in `ctx.accounts` only, fetch from the last sync (or `historyFrom`) to
  today, overlapping a few days; drop anything dated before `historyFrom`; write it; return
  `{ perAccount: [{ externalId, counts, warnings: [] }], accounts, state }`. `counts` are the rows
  sent, by kind (`{ trades: 1, valuations: 1 }`), repeats included. Trades carry a stable
  `externalId`. `state` holds only what the next sync needs (a date), never a sign-in value.
- `ctx.progress('…')` between steps; `console.log` only for things that are not settings.

`src/main.ts`: rename the class if you like; leave the rest.

What each call takes. Every field, and every trade `kind` (`buy`, `sell`, `dividend`, `reinvest`,
`split`, `transfer_shares_in`, `transfer_shares_out`, `fx`): `docs/plugins/authoring.md`,
"Writing to Goaldy"; the SDK's types (`node_modules/@goaldy/sdk/dist/*.d.ts`) are the source of
truth.

```ts
await ctx.goaldy.putValuations(link.accountId, [{ asOfDate: '2026-12-01', value: 1520.75 }])
await ctx.goaldy.postTransactions([{ accountId: link.accountId, date: '2026-12-01', amount: -12.5, currency: 'USD', description: 'Grocer', externalId: 'tx-881' }])
await ctx.goaldy.postTrade(link.accountId, { kind: 'buy', date: '2026-12-01', symbol: 'ABC', name: 'ABC Fund', quantity: 2, price: 250, externalId: 'tr-17' })
```

A provider with no sign-in: `settings` is `[]`, `locales/en.json` holds `description` alone,
`check` returns `{ ok: true }`, and the template's `tokenOf` and its sign-in test go. With no
provider to call, `destinations.json` is `{ "network": [], "browser": [] }`.

Import only the plugin's own files (`./api.ts`), Node's modules (`node:...`) and packages
declared in `package.json`: the check refuses anything else, a path outside the folder included.
A new dependency: `npm install --ignore-scripts --save-exact <name>@<version>` (an exact pin; the
check refuses a range).

For a browser plugin, add `puppeteer-core` the same way (`npm install --ignore-scripts
--save-exact puppeteer-core@<version>`) and copy the transport from authoring.md, "The browser".

## 5. Tests

In `test/provider.test.ts`, against `testContext({ settings, accounts, permissions:
manifest.permissions })` from `@goaldy/sdk/testing`. Never call the real provider: make
`src/api.ts`'s functions take their answers from the test (the template's do: fixed data), or pass
a fake `fetch`. Cover at least:

- `check` without the sign-in fails as `sign-in`, with it works (with no sign-in: it works);
- `discover` lists the accounts;
- `sync` writes what it should to a connected account (`ctx.goaldy.valuations`, `.transactions`,
  `.trades`);
- nothing is written for an account whose `historyFrom` is after the data;
- a second `sync` with the same data writes nothing new: the fake keeps a repeat once, as Goaldy
  does, so

  ```ts
  const ctx = testContext({ permissions, accounts: [linked] })
  await provider.sync(ctx)
  await provider.sync(ctx)
  assert.equal(ctx.goaldy.trades.length, 1)   // and .valuations, .transactions
  ```

```bash
npm test
```

Nothing type-checks the plugin (the build strips types without reading them): the tests are what
catch a wrong field, so give every write a test.

## 6. Check and build

From the repository root, the same checks CI runs first:

```bash
node scripts/plugin-check.mjs --plugin plugins/<id>
```

It prints one finding a line (`error`, `warning`, `info`) and the verdict last:
`<id>: passes`, `<id>: FAILS, N errors`, or, until the SDK is on npm,
`<id>: FAILS only on the unpublished SDK pin`: expected, nothing to fix (the exit code is 1 then
too). Fix every `error`; answer every `warning` in the pull request. `--json` prints the full
report. Then build, from inside the plugin folder (the bundle records paths relative to where the
build runs), into a folder of its own:

```bash
cd plugins/<id>
out=$(mktemp -d)
npx goaldy-plugin build . --out "$out"
```

A failure names the field. Delete `$out` afterwards.

## 7. Try it in the person's Goaldy

Only if they run Goaldy with plugins switched on (docs/plugins/install.md). Ask for the path of
their plugins folder (beside their `docker-compose.yml`), then:

```bash
cd plugins/<id>
npx goaldy-plugin build . --out <their plugins folder>/<id>
```

and ask them to run `docker compose restart plugin-host` in their Goaldy folder. The plugin shows
as From a folder, disabled; they approve its permissions, enable it, add a connection with their
own sign-in (they type it into Goaldy, never to you), connect an account and sync. Ask what they
see; fix and rebuild (`--watch` rebuilds on save; the next job runs the new file).

## 8. The pull request

```bash
git switch -c plugin/<id>
git status                      # only plugins/<id>/ may appear
git add plugins/<id>
git commit -m "plugin: <id> <version>"
```

Never `git add -A`. Push the branch and open the pull request only when the person says so. The
title says, in plain words, what this version does and anything it asks beyond the last version
(households read it in the update prompt). The description:

- the provider, and what the plugin brings;
- each permission and why;
- each host in `destinations.json` and what it is;
- each dependency beyond the SDK, and why;
- how it was tried (the tests; a real sync, if there was one, described without any figure).

Then the Plugin check comment appears; fix what it lists. The owner reviews against
`docs/plugins/review.md` and merges; publishing is automatic after that.

## A new version of an existing plugin

Same steps from 3. Raise `version` (a fix `1.0.1`, a feature `1.1.0`). Anything new it asks (a
permission, a host, a secret setting, a dependency) goes in the title and the description.
