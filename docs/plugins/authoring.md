# Writing a plugin

A plugin brings data from one provider (a bank, a broker, a pension fund) into a household's
Goaldy. It is one JavaScript file, `main.js`, that Goaldy's plugin host runs once per job: to
check a sign-in, to list the provider's accounts, or to sync. You write it in TypeScript against
one npm package, `@goaldy/sdk`, in a folder under `plugins/` in this repository.

An agent can do all of this with
[the write-a-goaldy-plugin skill](../../.claude/skills/write-a-goaldy-plugin/SKILL.md). Every
plugin is reviewed before it is merged: [review.md](review.md) is the checklist.

## Start

```bash
cp -R plugins/_template plugins/my-bank      # the id: lowercase letters, digits, dashes
cd plugins/my-bank
npm install                                  # the SDK, at the version package.json pins
npm test
```

Then, in `plugins/my-bank/`:

| File | What to do |
|---|---|
| `manifest.json` | `id` (the folder's name), `name`, `version`, `author`, `keywords`, permissions, settings |
| `locales/en.json` | the description, the setup steps, every setting's label and help, the messages; add `he.json` and others if you can |
| `README.md` | the plugin's page in Goaldy: what it syncs, how to set it up, what it leaves out ([below](#the-plugins-page)) |
| `CHANGELOG.md` | one `## <version>` section per release, this one's included |
| `destinations.json` | every host the code calls, and every site its browser opens |
| `src/api.ts` | the provider's own API, and nothing else |
| `src/provider.ts` | `check`, `discover`, `sync` |
| `test/` | tests against the SDK's fake Goaldy |
| `icon.png` | a PNG, at most 256 px a side and 64 kB |
| `package.json` | `name`; leave the rest. Every dependency is pinned to one exact version |

Every plugin folder holds one `CLAUDE.md`, its design log: what the plugin does, what was learned
about the provider, the decisions and their reasons, the plan and the open questions. It carries the
context from one working session to the next, for a person or an agent. Nothing personal goes in it.

## The manifest

```json
{
  "id": "my-bank",
  "name": "My Bank",
  "version": "1.0.0",
  "author": "Your name or handle",
  "keywords": ["bank", "savings"],
  "icon": "icon.png",
  "provides": ["sync"],
  "permissions": ["valuations:write", "transactions:write"],
  "requires": [],
  "settings": [
    { "id": "username", "type": "text", "required": true },
    { "id": "password", "type": "secret", "required": true }
  ],
  "sync": { "refreshes": ["valuations", "transactions"], "minInterval": 720 }
}
```

- **`permissions`**: the fewest that work. Each opens one route to a sync job, and the household
  approves each one at install:

  | Permission | Lets a sync |
  |---|---|
  | `valuations:write` | write an account's value on a date |
  | `transactions:write` | write cash rows: spending, income, transfers |
  | `trades:write` | write a buy, sell or dividend |
  | `trades:delete` | delete a trade this plugin wrote, to correct it |
  | `positions:write` | write a statement of holdings |

- **`settings`**: what the household types in for a connection. `text`, `secret`, `select`
  (with `options`), `toggle`, `date`. A sign-in value is always `secret`: Goaldy keeps it only
  encrypted and redacts it from everything the plugin reports. The labels live in
  `locales/<lang>.json`, never in the manifest.
- **`keywords`**: up to 8 words the plugin search matches besides the name and description. Lower
  case, 24 characters each.
- **`requires`**: `["browser"]` only if the provider has no API and you drive its web pages (below).
- **`sync.minInterval`**: the tightest schedule, in minutes. **`maxJobMinutes`**: more than the
  default 15 minutes a job, up to 60; say why in the pull request.
- **`version`**: raise it in every pull request that changes the folder, and add its section to
  `CHANGELOG.md`. Leave out `minAppVersion` and `files`: the build writes both. A plugin built
  with `@goaldy/sdk` 13.1.0 needs Goaldy 13.1.0 or later.

## destinations.json

```json
{ "network": ["api.my-bank.example"], "browser": [] }
```

Every host the code calls goes in `network`; every site a browser plugin opens goes in `browser`
(`*.my-bank.example` covers its subdomains). The check refuses a host in the source that is not
listed, and a reviewer reads both lists against what the code does. Never this machine, the LAN,
or Goaldy.

## check, discover, sync

| Function | Answers |
|---|---|
| `check(ctx)` | Do the sign-in details work? `{ ok, expires? }` |
| `discover(ctx)` | Which accounts the sign-in sees: `externalId`, `name`, `institution`, `kind`, `currencies`, `offers` |
| `sync(ctx)` | Pull one window, overlapping the last, write it through `ctx.goaldy`, return `{ perAccount, accounts, state? }` |

- Throw `new PluginError(kind, message)` to fail with a kind: `sign-in` pauses the schedule until
  the household fixes it; `rate-limit` and `provider-down` retry later. Anything else is
  `plugin-error`.
- **Warnings and errors by key.** `ctx.warn('no_balance', { account: 'A1' }, { account: 'A1' })`
  adds a warning; `new PluginError('sign-in', 'token_expired')` fails with one. The key names a text
  in `locales/<lang>.json` under `messages`, such as `"no_balance": "No balance for {account}."`.
  Goaldy shows it in the household's language, else in English, else the key itself. So a plain
  sentence still works.
- **Write only to `ctx.accounts`**, the accounts the household connected, and **nothing dated
  before each one's `historyFrom`**. Goaldy refuses both anyway; a plugin should not try.
- **Every write is safe to repeat.** A value point is keyed on its account and date, a cash row on
  its account, date, amount, currency and description, a trade on its `externalId` (required).
  The next sync is the retry: nothing is retried for you.
- **`state`**: what the next sync needs (a cursor, the last date), at most 64 KiB. Never a sign-in
  value.
- **A discovered account**: `kind` is one of `checking`, `savings`, `credit`, `investment`,
  `retirement`, `loan`; `currencies` holds ISO 4217 codes, at least one; `externalId` is stable
  and holds no sign-in value; `number` is optional. `offers` names the options the household can
  switch on or off for that account when connecting it (each 1 to 40 characters, such as
  `"trades"` or `"cash"`); each choice reaches a sync in `ctx.accounts[].sync`. `[]` when there
  is nothing to choose.
- **`counts`** in each `perAccount` entry are what the sync sent, by kind (`{ trades: 3 }`), not
  what was new: a repeat is sent and counted, and Goaldy keeps it once.

## ctx

| Field | What it is |
|---|---|
| `settings` | The connection's settings, secrets included, for this job only |
| `state` | What the last `sync` returned as `state`; null before the first |
| `accounts` | The connected accounts: `{ externalId, accountId, sync, historyFrom }` |
| `goaldy` | The client: a sync's only way to write to Goaldy |
| `progress(message, counts?)` | Tells the household what the job is doing |
| `warn(key, values?, { account? })` | A warning, by a key from `messages` (above) |
| `signal` | Aborts at the job's deadline: pass it to every `fetch` |
| `tmpDir` | A folder for this job only, removed when it ends: the only place to write a file |
| `browser` | The browser, only when the manifest requires it |

`console.log` goes to the job's log, never to Goaldy's protocol; never log a setting.

## Writing to Goaldy

`ctx.goaldy` has five calls, one per permission: `putValuations`, `postTransactions`,
`postTrade`, `deleteTrade`, `putPositions`. A plugin has no address for Goaldy and no credential:
each call goes to the plugin host, which checks it and sends it on. There is nothing to configure
and nothing to look for. A `check` or `discover` job cannot write.

**Money is in major units, as a decimal**: twelve and a half is `12.50`, never `1250`. Rows are
camelCase (`accountId`, `externalId`, `note`); a key the SDK does not know fails before anything is
sent. Dates are `YYYY-MM-DD`. The SDK's types are the source of truth
(`node_modules/@goaldy/sdk/dist/*.d.ts`); in short:

| Call | Takes |
|---|---|
| `putValuations(accountId, rows)` | each `{ asOfDate, value, currency?, note? }`; keyed on account and date |
| `postTransactions(rows)` | each `{ accountId, date, amount, currency?, description?, note?, type?, externalId? }`; `amount` signed, money out negative; `type` is `transfer`, `income` or `expense` |
| `postTrade(accountId, trade)` | `{ kind, date, externalId, symbol?, exchange?, isin?, name?, currency?, securityKind?, quantity?, price?, fees?, amount?, from?, to?, costPerShare?, description?, note?, source?, securityExternalId? }` |
| `deleteTrade(accountId, externalId)` | a trade this plugin wrote |
| `putPositions(accountId, statement)` | a holdings statement: see the types |

A trade's `kind` is `buy`, `sell`, `dividend`, `reinvest`, `split`, `transfer_shares_in`,
`transfer_shares_out` or `fx`. `quantity`, `price` and `fees` are never negative; `amount` is a
dividend's or reinvestment's sum (an `fx` leg's is signed); a split gives `from` and `to`. A
security Goaldy does not know is created from `symbol` and `name` (and `currency`,
`securityKind`: `stock`, `etf`, `mutual_fund`, `crypto`).

## Limits of one job

| Limit | Value | Past it |
|---|---|---|
| Time | 15 minutes, or `maxJobMinutes` up to 60 | `ctx.signal` aborts; the job fails |
| Requests to Goaldy | 20,000 a job, 4 at once (the SDK queues the rest) | refused with 429 |
| One request | 8 MiB; the SDK splits rows and value points into batches by bytes, 5,000 rows at most | one row too big is a `RangeError` before sending |
| One answer from Goaldy | 4 MiB, within 2 minutes | refused with 502 or 504 |
| Memory | the plugin and its browser together: by default 1152 MiB (the household can change it) | the job ends `out-of-memory` |
| Saved state | 64 KiB | not saved; the old state stays |
| Accounts, warnings | 200 accounts; 50 warnings an account | the job fails |
| `main.js` | 5 MB | the host refuses to install it |

## What a plugin never does

- Read anything of the household's: it gets the connected accounts' ids, nothing of the ledger.
- Log, store or send a sign-in value anywhere but the provider. State is not a vault.
- Write before an account's History from, or to an account not connected.
- Start a program, a worker or a shell; build code at run time (`eval`, `new Function`); load
  code from an address; ship native code, WebAssembly, minified or encoded source.
- Call any host not in `destinations.json`; reach this machine, the LAN or Goaldy.
- Read or write a file outside `ctx.tmpDir`.
- Need an install script, or a dependency that has one.

## The browser

Some providers have no API. For a manifest with `"requires": ["browser"]` the plugin host starts a
headless Chromium for each job and hands the plugin `ctx.browser`: the DevTools Protocol over a
private pipe, with no port and no flag of the plugin's. The household builds this browser layer
itself ([install.md](install.md#a-plugin-that-needs-a-browser)); on a host without it the plugin
cannot be installed.

Drive it with `puppeteer-core` (an exact pin in `package.json`; it is bundled, and never launches
a browser of its own) through a transport over `ctx.browser`:

```ts
import puppeteer, { type ConnectionTransport } from 'puppeteer-core'
import { BrowserProtocolError, type PluginBrowser } from '@goaldy/sdk/plugin'

/** Puppeteer's transport over the host's browser: each call sent with the SDK's own id, answered with Puppeteer's. */
export function transportOver(browser: PluginBrowser): ConnectionTransport {
  const transport: ConnectionTransport = {
    send(message) {
      const { id, method, params, sessionId } = JSON.parse(message) as { id: number; method: string; params?: Record<string, unknown>; sessionId?: string }
      const answer = (body: object) => transport.onmessage?.(JSON.stringify({ id, ...body, ...(sessionId ? { sessionId } : {}) }))
      browser.send(method, params ?? {}, sessionId).then(
        (result) => answer({ result }),
        (err: unknown) => answer({ error: err instanceof BrowserProtocolError ? { code: err.code, message: err.message } : { code: -32000, message: String(err) } }),
      )
    },
    close() { browser.close() },
  }
  browser.on((event) => transport.onmessage?.(JSON.stringify(event)))
  browser.onClose(() => transport.onclose?.())
  return transport
}

// In sync(ctx): one page; the host ends the browser with the job.
const pptr = await puppeteer.connect({ transport: transportOver(ctx.browser!), defaultViewport: null })
const page = await pptr.newPage()
await page.goto('https://www.my-bank.example/login')
```

The browser reaches public addresses only, and no local file. A file the page downloads is read
through the protocol (`Fetch.getResponseBody`), never from disk. In tests, `testContext({ browser:
fakeBrowser({...}) })` stands in for it.

## The plugin's page

Goaldy gives every plugin a page, before and after it is installed. The page comes from files in
the plugin's folder. The build packs them beside `main.js` and writes each one's SHA-256 into the
built `manifest.json`, under `files`. When the plugin is published, they go to this repository's
Pages site. Goaldy fetches them from there and checks each one against its SHA-256.

| In the folder | In Goaldy | Limit |
|---|---|---|
| `README.md` | The plugin's page: what it syncs, how to set it up, what it leaves out. Required | 64 kB |
| `README.<ll>.md` | The page in another language, such as `README.he.md`. Two lower-case letters. Never `README.en.md`: English is `README.md` | 64 kB each |
| `CHANGELOG.md` | The Changelog tab, and "What changed" when an update is offered. Required | 64 kB |
| `destinations.json` | The hosts the plugin calls and the sites it opens, shown with its permissions | 64 kB |
| `doc-assets/<name>.png` | A picture a README shows. `<name>`: lower-case letters, digits and dashes | 8 pictures, 200 kB each |
| `setup.steps` in `locales/<lang>.json` | The steps above the connection form | 8 steps, 200 characters each |
| `settings.<id>.help` in `locales/<lang>.json` | One line under a field | 200 characters |
| `messages.<key>` in `locales/<lang>.json` | A warning or an error in the household's language | 100 keys, 200 characters each |
| `keywords` in `manifest.json` | Words the plugin search matches | 8 words, 24 characters each |

A version ships at most 16 of these files. A household whose language has no README sees
`README.md`. Markdown files are UTF-8 plain text. A picture must be a real PNG. Every rule is the
SDK's own: see its README, "Plugin files".

What Goaldy shows of the Markdown:

- Headings, paragraphs, lists, tables, code, quotes, bold, italic and links. Goaldy picks the sizes:
  `#` and `##` look the same.
- Raw HTML is shown as text. It never runs and is never drawn.
- A link must be `https:`. A relative link, such as `src/api.ts`, points into the plugin's folder in
  this repository. Any other link is shown as its text.
- A picture is shown only from the plugin's own `doc-assets/`: `![The token page](doc-assets/token.png)`.
  A picture from elsewhere becomes a link; anything else shows its alt text.

The changelog:

- Each release is a `## <version>` heading: `## 1.2.0`, `## v1.2.0`, `## [1.2.0] - 2026-12-12` or
  `## 1.3.0-beta.1`. The text under it, up to the next `##`, is that release's.
- A `##` heading with no version, such as `## Unreleased`, starts no section. A second section for
  the same version is ignored. A heading inside a code block is code.
- The check refuses a `CHANGELOG.md` with no section for the manifest's `version`. Write it in the
  same pull request that raises the version.
- An update shows each section newer than the installed version, up to the new one. Say what
  changes for the household, and say every new permission or destination.

## Tests

`npm test` runs `test/*.test.ts` with Node's own test runner (Node 22.18 or newer runs TypeScript
as it is) against `testContext()` from
`@goaldy/sdk/testing`: a whole `ctx` around a fake Goaldy that refuses what Goaldy refuses (an
account not connected, a permission the manifest does not ask, a date before History from, an
amount not in major units, a trade without `externalId`). Pass `permissions: manifest.permissions`
so a missing permission fails the test, as the template does. Never call the real provider in a
test: put its answers in the test. The fake keeps a repeat once, as Goaldy does, so "a second
sync writes nothing new" is:

```ts
const ctx = testContext({ permissions, accounts: [linked] })
await provider.sync(ctx)
await provider.sync(ctx)
assert.equal(ctx.goaldy.trades.length, 1)
assert.equal(ctx.goaldy.valuations.length, 1)
```

The build (esbuild) strips types without reading them, so the tests are what catch a wrong field.
The SDK compatibility run below type-checks each catalogue plugin, but counts only the errors a new
SDK adds.

## Try it in your own Goaldy

```bash
cd plugins/my-bank
npx goaldy-plugin build . --out <your plugins folder>/my-bank
docker compose restart plugin-host     # the host reports a new folder when it starts
```

Run the build from inside the plugin folder (the bundle records paths relative to where the
build runs). The plugin appears as From a folder, disabled: approve its permissions, enable it,
add a connection. Later rebuilds are picked up by the next job; `--watch` rebuilds on every save.
A plugin from a folder is trusted by the household that installs it: no review stands behind it.

## Publish

1. Open a pull request that changes only `plugins/<id>/`, with `version` raised and its section
   in `CHANGELOG.md`. Say what the plugin does, which provider and why each permission and
   destination.
2. **Plugin check** runs: a scan of every file in the folder for the plain forms of what a plugin
   never does, imports from outside the folder, pins, lockfile and install scripts, the plugin's
   page files against their limits, a build reproduced twice with what it bundles and the files
   it lists, the tests. A comment lists what this version asks beyond
   the last one. The scan cannot see computed property access, indirect eval or anything
   obfuscated: the reviewer reads the source and the dependency list.
3. The owner reviews it against [review.md](review.md) and merges, or asks for changes.
4. **Plugin publish** builds the merged source, releases `<id>-<version>` with `main.js`,
   `manifest.json` and the page's files, and rebuilds the catalogue. Nobody uploads a file or
   types a checksum.

## How a plugin reaches a household

Goaldy fetches `plugins.json` from this repository's Pages site
(`https://nisan-tagar.github.io/goaldy/plugins.json`). For each version it lists the manifest
and the SHA-256 of both files; the files themselves are always at
`https://github.com/nisan-tagar/goaldy/releases/download/<id>-<version>/`, an address Goaldy
derives and never reads from the catalogue. The host checks both hashes before anything is
installed. The page's files are on the Pages site, at
`https://nisan-tagar.github.io/goaldy/plugins/files/<id>/<version>/<path>`; the manifest's
`files` holds their SHA-256s, so the manifest's hash covers them too. Goaldy keeps the first hashes it sees for a version for good, and, once the owner
enables immutable releases here, a release's files cannot change either: a version cannot change
after a household has seen it. The catalogue holds about 1,000 versions in all
([review.md](review.md#how-big-the-catalogue-can-be)). An update that asks a new
permission always waits for the household's approval.

## The SDK on npm

`@goaldy/sdk` is on npm, published with every Goaldy release. The template and the sample pin an
exact version and commit their lockfile; a new plugin does the same. A plugin still on the old
placeholder `0.0.0-unpublished` stops the checks with one line: pin a published version and commit
the lockfile `npm install` writes.

A plugin keeps its pin until you move it. The pin is part of the version the owner reviewed and
released, so a new SDK reaches a plugin only in a new plugin version: raise `version`, pin the
SDK, commit the lockfile, and the pull request is checked and reviewed like any other. No bot
opens that pull request for you. Dependabot keeps only this repository's own copies current, the
checks in `scripts/` and the docs site, in one pull request a week that the owner merges. The
template and the sample are moved by hand, with their version.

So that a plugin learns early when it is behind, `sdk-compat.yml` tries every catalogue plugin on
each new SDK, in the runner's copy only: its locked dependencies, the SDK swapped to the new
version, then its tests (with no network), a type check, two builds and the plugin check
(`scripts/sdk-compat.sh`, which you can run on your own folder). It runs after each app release,
once npm has that release's SDK, weekly, and by hand for any version. A plugin that already pins
the version is skipped, and so is a week in which neither the SDK nor the plugin changed. A failure
opens an issue named for the SDK version, with each plugin and the step that failed, or comments
on the open one.

The sample plugin is never released or listed in the catalogue: it writes invented figures and
exists for the checks and the smoke test.
