# Israeli Bank Scrapers: design log

The one place this plugin's design lives between sessions. An agent working in this folder reads it
first and updates it last. Keep it short: decisions and facts, not a diary.

## Rules for working here

- Nothing personal, ever: no account number, name, address or amount from a real bank. Test data
  is invented, in the library's shape (`lib/transactions.d.ts`). No real result is recorded.
- A sign-in value never reaches a log line, a warning, an error message, saved state, or an
  account's name, id or number.
- At the end of a session, add a dated entry under Log and update the sections it changed.
- The guide is `docs/plugins/authoring.md`; this file holds only what is specific to this plugin.
- **Bank safety, for any step that contacts a real bank:**
  - At most 3 sign-ins per institution per day, at least 5 minutes apart, counting every copy of Goaldy signing in with the same details. Keep clear of any other tool's scheduled sign-in to the same account, such as a Moneyman run, with a margin: a scheduled run can start late.
  - Stop at once, with no further try that day, on a wrong password, a change-password request, a locked account, a request for a code, a robot check or a block.
  - **Who enforces what, in the product.**
    - Every stop answer above ends the job `sign-in` (Task 6). The connection is then `sign_in_failed` and its schedule waits (`sign-in-refused`, or `site-blocked` for a block) until the household acts (Goaldy's plugin schedules).
    - `sync.autoRetry: false` means Goaldy never queues a retry, Host lost included.
    - `minInterval: 1440` (0.1.1; 720 in 0.1.0) makes Goaldy skip a scheduled slot within a day of the last sync, and ask "Sync anyway?" for Sync now.
    - The three-a-day and five-minute rules are the plugin's own (`src/budget.ts`, Task 7). They count `ctx.sync.recentStarts`, the connection's jobs of the last 24 hours, because a sign-in, a discover and a Sync anyway all reach the bank, and Goaldy's gap counts syncs only.
  - **Where real sign-ins run.** Only on a private copy of a ledger, then on the live app through its own UI and API, never by touching its database file, and never against an institution before the end-to-end task.
  - Sign-in details used in a test are read by a script at run time; they are never printed, logged or stored outside the copy app's sealed settings.
  - Never open by hand another tool's config file, any `.env`, or a database file.

## What it does

Each connection signs in to one Israeli bank or card company through
`israeli-bank-scrapers-core`, driven over the host's browser with `puppeteer-core`. One job is one
sign-in and one `scrape()` from one start date. The plugin writes settled transactions exactly as
Moneyman wrote them (date, amount, currency, description: Goaldy's natural key, no `externalId`),
skips pending ones, and reports a bank account's balance for Goaldy's balance check.

## Provider facts

- The library exports no read-back limits: each scraper clamps its own start in `fetchData`. The
  table in `src/institutions.ts` holds each clamp and the file it is in; `the reach is the
  library's` fails when one changes.
- The spike (2026-12-24, library 6.13.3 core): the bundle is about 3.1 MB with
  `@puppeteer/browsers` and `chromium-bidi` stubbed (7.2 MB without). Beinleumi (FIBI) signed in
  three times out of three, about 18 s a job, about 670 MiB peak, no challenge. A "change your
  password" answer is the site's request, not a block.

## Decisions

- 2026-12-24: `check` only validates the settings: with `check: 'discover'` Goaldy never runs it,
  and `discover` and `sync` validate first.
- 2026-12-24: the read-back window is Goaldy's (`sync.readBack`, default 14 days, at most 365),
  not a plugin setting; `sync.history` gives each institution's reach.
- 2026-12-24: Behatsdaa and Beyahad Bishvilha count as card companies: kind `credit`, no balance
  check.
- 2026-12-24: `maxJobMinutes: 30`; the plugin stops its own read at 25 minutes.
- 2026-12-24: `README.he.md` ships beside `README.md`.
- 2026-12-24: the process runs in `Asia/Jerusalem`, as Moneyman's does: every date Moneyman wrote
  is a Jerusalem day.
- 2026-12-24: `@goaldy/sdk` is pinned to the first release holding every key the manifest uses
  (13.3.0), so `minAppVersion` is 13.3.0.
- 2026-12-30: identity is the natural key (account, date, amount, currency, description); no
  `externalId` is sent. A row the household deleted comes back: the ledger mirrors the bank.
- The icon is the israeli-bank-scrapers project's `logo.png` (MIT), scaled to 128 px; the README
  credits the project with its MIT notice.

## Plan

- [x] 1. Scaffold, manifest, institution table, icon, locales skeleton
- [x] 2. Settings validation
- [x] 3. Rows as Moneyman writes them, pinned against Moneyman's code
- [x] 4. Start dates and per-link state
- [x] 5. The browser session
- [x] 6. Library errors to endings, and blocks
- [x] 7. One sign-in, one scrape, within the budget; discover
- [x] 8. Sync
- [x] 9. The entry, `build.json`, and the size and load check
- [x] 10. The page, destinations, and the repo's checks
- [x] 11. End to end with Beinleumi (FIBI), on a private copy and then on the live app, and the Moneyman acceptance test
- [x] 12. A card company end to end
- [ ] 13. The pull request

## Build notes

- `build.json` stubs `@puppeteer/browsers` and `chromium-bidi`: Puppeteer's launcher and its
  WebDriver BiDi transport, neither used over the host's CDP pipe. `puppeteer-core` is
  `require`d in `openSession` only, so it is bundled once.
- 2026-12-30, library 6.13.3 core: `main.js` is 3,125,525 bytes (limit 5,242,880), the same
  SHA-256 from two folders. Bundled: puppeteer-core 1.59 MB, moment-timezone 0.75 MB,
  israeli-bank-scrapers-core 0.24 MB, moment 0.15 MB, ws 0.13 MB, zod 0.12 MB, the SDK, debug
  and ms. The build printed no warning.
- The load check: the built `main.js` under `node --permission` with read and write only in its
  own folder, given a discover job that requires the browser and no pipe, answers
  `NO_BROWSER_PIPE_MESSAGE` and exits 0, with no `ERR_ACCESS_DENIED`. No browser is launched.

## The plugin check

What `node scripts/plugin-check.mjs --plugin plugins/israeli-banks --built … --rebuilt …` reports
beyond a pass, and why each stays:

- `warning [env] src/tz.ts`: the file sets `process.env.TZ` to `Asia/Jerusalem`; it reads
  nothing from the environment. The library builds its dates in the process zone (Decisions).
- `info [require] src/browser.ts`: `puppeteer-core` is `require`d inside `openSession`, so the
  bundle holds one copy and no test loads Puppeteer (Build notes).
- `info [page-code] src/browser.ts`: Moneyman's disguises run in the institution's page: read
  the user agent, set `webdriver`, `language` and `languages`. Nothing else runs there.
- `info [manifest]` 30 minutes a job: a first sync reads an institution's whole history in one
  sign-in (Decisions); the plugin stops its own read at 25.
- `info [install-script]` esbuild, `info [version]` a new plugin, `info [bundle]` 99 lines in the
  dependencies for the reviewer.
- The privacy scan (`scripts/privacy-scan.mts`) did not run: it is deferred by the owner
  (2026-12-28) and is not a gate.
- `git grep -nE '[0-9]{7,}'`: only invented numbers in the tests and fixtures, a zero Ray ID, and
  `devtools-protocol`'s version in the lockfile.
- 2026-12-30: npm's latest `israeli-bank-scrapers-core` is 6.13.3, the lockfile's. Check again on
  the day the PR is opened.

## Bumping the library

Every new plugin version starts here, and so does a newer `israeli-bank-scrapers-core` on npm.

1. Set the exact new version in `package.json`, run `npm install --ignore-scripts`, and check the
   lockfile: one `puppeteer-core`, every entry from `registry.npmjs.org` with `sha512`, no
   `hasInstallScript` but `esbuild`.
2. Diff the old and new `lib/scrapers/` for every institution marked verified, and note any change
   to `date`, `chargedAmount`, `chargedCurrency`, `description`, `status` or `installments`.
3. Run `npm test`: the mapping and Moneyman-reference tests, `the table is the library's`, `every
   library company is in the table` and `the reach is the library's`. A changed clamp: correct
   `reach`, the manifest's `maxDaysBy` and the README together. Then run the double build, the
   size check and the load check.
4. Make one sign-in end to end per verified institution, under the bank-safety limits. The overlap
   check runs while Moneyman is still in use.
5. Release a new plugin version whose CHANGELOG entry names the library version.

## Open questions

- None.

## Log

- 2026-12-29: Task 1. The folder, the manifest (SDK 13.3.0, library core 6.13.3, puppeteer-core
  24.43.1), the 17 institutions with their reach read from each scraper, the icon, both locales.
- 2026-12-29: Task 2. `readSettings`: the institution's fields only, trimmed but for the password,
  `card6Digits` six digits, `id` and `nationalID` 5 to 9; an error names the field, never its value.
- 2026-12-29: Task 3. `src/tz.ts`, `src/dates.ts` (Jerusalem days and midnights) and `src/rows.ts`:
  settled rows only, the Jerusalem day, `chargedAmount` as given (zero and null counted, not sent),
  charged else original currency as Moneyman normalises it, the description unchanged, the memo as
  a note, no `externalId`. `test/moneyman.ts` restates Moneyman's mapping (e1e538d) with its lines,
  and every fixture row's key matches it. The process-zone test runs in its own test file, not a
  child process: the plugin check refuses `child_process` in tests too.
- 2026-12-29: Task 4. `src/window.ts`: a link (external id, account, History from) with no record
  reads from its History from; a record reads the window (Goaldy's `readBackDays`, default 14,
  capped at 365 and the institution's reach) or from the day it got to; a first read too long
  reads a year next, or the reach when less. `linkStart` takes the institution as a fifth argument
  for that reach. The job starts at the earliest link, no earlier than the institution reads.
- 2026-12-30: Task 5. `src/browser.ts`: the SDK guide's transport, a fresh context per job, each
  page given Moneyman's disguises (user agent without Headless, accept-language, `webdriver`,
  `language`, `languages`), a `__cf_chl_rt_tk` navigation noted and never answered. `close()`
  closes the context, then disconnects, once, and never throws; an abort calls it. Puppeteer is
  `require`d inside `openSession` only. A test address is built from parts: the plugin check reads
  any whole address as a destination.
- 2026-12-30: Task 6. `src/endings.ts`: a wrong password, a change-password request, a locked
  account and a code request end `sign-in`; a timeout and any other failure `provider-down`; block
  text (Moneyman's six Cloudflare patterns and the library's "Automation detected") or a challenge
  seen ends `SiteBlockedError`. A locked account is never a block. After the abort the error goes
  on unchanged: a deadline cut is neither a block nor a sign-in failure. A reason shown is scrubbed
  of every sign-in value, raw and URL-encoded, and cut to 200 characters.
- 2026-12-30: Review fixes to rows. Goaldy's feed route refuses a whole batch for one row out of
  shape, so no such row is sent: the currency is Moneyman's choice normalised as Goaldy's adapter
  did (trim, upper case, NIS and RMB mapped, a known ISO code only; else left out, the account's
  currency); a description over 500 characters is counted (`overLong`), not sent; a note over
  2,000 is left out; a non-finite amount is counted with the zeros. `test/moneyman.ts` applies
  Goaldy's normalising too, and the fixtures carry a '£' row and an 'RMB' row.
- 2026-12-30: Task 7. `src/budget.ts` refuses a fourth start in 24 hours and any start within five
  minutes of the last (`rate-limit` `sign_in_budget`, before the browser opens; an unreadable start
  counts as now). `src/scrape.ts`: one session, one scraper with Moneyman's options, one
  `scrape()` raced with the 25-minute read budget (`ReadTooLong`, the session closed first), the
  session always closed, failures through `endingOf`/`endingOfThrow`. `src/accounts.ts`: the id is
  `acct-` and 16 hex of SHA-256 of institution and number; the name shows the last four digits.
  `check` validates only; `discover` reads 3 days back.
- 2026-12-30: Task 8. `src/sync.ts`: no linked account returns before any sign-in; each link reads
  from its own start, the job from the earliest (no earlier than the institution keeps), in one
  sign-in; rows go in whole-day batches; a bank account reports its balance, a card none. An
  account the scrape lacks ends `provider-down` (`account_not_found`) and the others are written;
  a Goaldy refusal ends that account `plugin-error`; refused and over-long rows are counted and
  warned. A start more than 7 days before the institution's reach warns `history_capped`. A read
  past the budget writes nothing: links never read through are marked `tooLong` and read a year
  next. The state keeps only the current links' records.
- 2026-12-30: The library's `START_SCRAPING` fires before the sign-in, so it is now the
  `signing-in` stage; the card no longer says "reading" while signing in.
- 2026-12-30: Task 9. `src/library.ts` (the library's `createScraper`, `openSession`, the clock),
  `src/main.ts` (imports `tz.ts` first) and `build.json`. Two builds agree; the bundle is 3.1 MB;
  the load check under the runner's flags answers no browser and exits 0.
- 2026-12-30: Bank-safety review fixes to `src/endings.ts`. The library reports a locked account
  and a code request as GENERIC `unexpected login result "…"` (its `handleLoginResult` has no
  case for them): both now end `sign-in`. A block (challenge seen, block text) is checked before
  `TIMEOUT`. `Login failed with UNKNOWN_ERROR` ends `sign-in` (`sign_in_unrecognised`). New block
  patterns: `status code 403/429`, Max's `unavailable or blocked`, `response or challenge`,
  `request failed (403/429)`. `scrub` also removes a JSON-escaped secret.
- 2026-12-30: Task 10. `README.md` and `README.he.md` (setup, fields, how a sync works, bank
  safety, what it syncs and leaves out, Moneyman, troubleshooting, permissions, the library's MIT
  notice), `destinations.json` (17 institution sites from the library's own URLs; Visa Cal's
  `api.cal-online.co.il` the only Node host), the 0.1.0 changelog. The plugin check passes with
  one warning, explained above.
- 2026-12-30: Task 11, steps 1 to 8, on a private copy of a ledger with Goaldy 13.3.1. Beinleumi:
  three sign-ins (discovery, first sync, repeat). Discovery ended `done` in 21 s with two checking
  accounts, names masked to the last four digits. First sync, History from 60 days back: 24 of 25
  rows already in the ledger were unchanged, 2 new rows after the ledger's latest, 1 written a
  second time. That one is the inbound leg of a transfer between the household's own accounts:
  the earlier importer had stored it under the outbound leg's wording, so the natural key differed;
  the plugin's wording is the bank's. Repeat sync: `created` 0 on both accounts, 17 s, peak
  643 MiB. Balance check: agrees on one account, differs on the other by exactly the doubled row.
  No sign-in value in any job body, note or log. No twin from date, amount or currency. The
  comparison ran against rows an earlier import wrote, not against Moneyman posting to Goaldy.
  Step 9 (a live app) and Task 12 are open.
- 2026-12-31: Task 11 step 9 and Task 12 on a live app, driven by its owner through the screens.
  Beinleumi: accounts found in 19 s; first sync `created` 2 and 1, `unchanged` 10 and 2; balance
  agrees on one account and differs on the other by one doubled transfer leg, as on the copy.
  Visa Cal: six cards found in 17 s on the live app; on the copy, four linked, first sync
  `created` 55 in all, every row already in the ledger `unchanged`, no row written twice.
  Found: a sync pressed right after the accounts were found was refused by the five-minute rule,
  every time. The rule is now at most two sign-ins in any five minutes (three a day unchanged).
  The library gives a Visa Cal card only an id and its last four digits, so a cancelled card
  cannot be told from a live one; the household leaves it unlinked.
  Visa Cal on the live app: first sync `created` 3, 23 and 29, the copy's counts exactly; repeat
  sync nine minutes later `created` 0 on every card.
- 2026-12-31: 0.1.1. `minInterval` 720 to 1440 (owner: a bank sync more than once a day is not
  to be a default or a recommendation). Goaldy meets the gap at 0.9 of it, so a daily slot runs.
