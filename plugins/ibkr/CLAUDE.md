# Interactive Brokers: design log

The one place this plugin's design lives between sessions. An agent working in this folder reads it
first and updates it last.

## Rules for working here

- Nothing personal, ever: no account number, name, address, amount or position from a real report.
  The recorded test report is built by a script from invented values, in the real report's shape.
  It is never a real report with values replaced by hand.
- The Flex token is a secret setting. It never reaches a log line, a warning, an error message or
  saved state.
- The plugin writes only to the accounts in `ctx.accounts`, and nothing dated before each one's
  `historyFrom`.
- At the end of a session, add a dated entry under Log and update the sections it changed.

## What it does

A household's Interactive Brokers accounts sync into Goaldy every day from one Activity Flex Query:
a statement (positions, cash per currency, the broker's total), trades, dividends, currency
conversions, deposits and withdrawals, and past month-end values. The plugin fetches one report per
sync from the Flex Web Service with a token and a query ID, parses it with pure functions, and
writes through the five feed routes of `ctx.goaldy`. No browser. A Flex token can only fetch
reports: it cannot trade or move money.

## Provider facts

Learned from the structure of a real two-account report (every value masked), a probe of the live
service that prints structure only, and the provider's documentation.

**The report.** One `FlexQueryResponse` holds one `FlexStatement` per account in the query, each
with its own sections.

| Section | Element and the attributes the plugin reads |
|---|---|
| Account information | `AccountInformation`: `accountId`, `acctAlias`, `currency`, `customerType` |
| Positions | `OpenPosition`: `conid`, `isin`, `symbol`, `description`, `position`, `markPrice`, `positionValue`, `costBasisMoney`, `currency`, `fxRateToBase`, `assetCategory`, `subCategory`, `side`, `reportDate` (`levelOfDetail` `SUMMARY`) |
| Cash | `CashReportCurrency`: `currency` (a code, or `BASE_SUMMARY`), `endingCash` |
| Value by day | `EquitySummaryByReportDateInBase`: `reportDate`, `total`, `cash`, `stock`, `dividendAccruals`, `interestAccruals` |
| Trades | `Trade`: `transactionID`, `tradeID`, `ibExecID`, `dateTime` (`yyyyMMdd;HHmmss`), `tradeDate`, `buySell`, `quantity`, `tradePrice`, `proceeds`, `ibCommission`, `ibCommissionCurrency`, `netCash`, `currency`, `fxRateToBase`, `assetCategory`, `subCategory`, `openCloseIndicator`, `notes` (`levelOfDetail` `EXECUTION`) |
| Cash transactions | `CashTransaction`: `type`, `transactionID`, `actionID` (dividends), `amount`, `currency`, `fxRateToBase`, `dateTime`, `settleDate`, `reportDate`, `conid`, `isin`, `symbol`, `description` |

- CONFIRMED against the structure of a real report (2026-12-22): the section containers are
  `AccountInformation`, `EquitySummaryInBase`, `CashReport`, `OpenPositions`, `Trades`,
  `CashTransactions`; `SecuritiesInfo` and `ConversionRates` also exist and are not read. Every
  trade row carries `ibCommissionCurrency`, `subCategory` (seen: `ETF`, `COMMON`, `REIT`, `ADR`;
  empty on `CASH` rows), `openCloseIndicator` (`O`, `C`; empty on `CASH` rows) and
  `transactionType` (`ExchTrade`). `dateTime` is `yyyyMMdd;HHmmss`.
- A currency conversion is a `Trade` with `assetCategory` `CASH`.
- Cash transaction types seen: `Dividends`, `Deposits/Withdrawals`, `Broker Interest Received`,
  `Broker Interest Paid`. `Withholding Tax` and `Payment In Lieu Of Dividends` exist and were not seen.
- Trade note codes seen: `P` (a partial execution: several rows for one order, each with its own
  `transactionID`) and `R` (a dividend reinvestment buy).
- An account with no alias has only the holder's name as a label, which the plugin never shows:
  the picker shows the alias, or the customer type with the account ID.

**The service** (Flex Web Service, version 3).

| Question | Answer |
|---|---|
| Does a request accept a date range? | Yes: a from date and a to date together (`yyyymmdd`), with no period. Eleven months came back as one report. The documentation gives a 365-day limit |
| How long until a report is ready? | About 3 seconds for 30 days; about 9 seconds for eleven months of two accounts, after one "not ready" |
| "Not ready" | `Status` `Warn`, `ErrorCode` 1019, "Statement generation in progress" |
| A wrong token | HTTP 200 with `Status` `Fail`, `ErrorCode` 1015, "Token is invalid." The HTTP status is never the signal: read `Status` |
| Pacing | One request a second, ten a minute (documentation) |
| Does it report the token's expiry? | No |
| A cheap request for `check` | None found |
| The currency rates section | Thousands of rows a year, and never needed: every row carries `fxRateToBase` |

**Confirmed by the first live run through Goaldy** (2026-12-23, the plugin installed from its folder; no number from it is kept here).
- A wrong token answers code 1015, "Token is invalid.", and the job fails as a sign-in problem.
- `check` took about 3 seconds.
- Discovery found two accounts, each with two currencies.
- The statement is dated the previous business day. A History from of today therefore writes nothing, and the sync says so (`statement_before_history`).
- A first sync with History from one year back wrote 12 month-end value points per account, in about 11 seconds.
- A repeat sync wrote nothing: every row answered `unchanged`.
- On that run value history was on, and the trades and transfers options were off: trades, dividends, conversions and transfers are not yet seen on live data.

**Unconfirmed.**
- How a withholding-tax row names its dividend. No tax row has been seen. `actionID` is the candidate.
- How a cancelled or corrected trade appears. None seen.

## Decisions

- 2026-12-21: one connection covers every account in the query; `discover` returns one account per statement.
- 2026-12-21: `fast-xml-parser`, packed into `main.js`: pure JavaScript, no native code.
- 2026-12-22: the first sync fetches from `historyFrom` in spans of at most 365 days, oldest first, at most one request a second.
- 2026-12-22: `check` sends one request with the query's own period and collects it; its `expires` is the `tokenExpires` setting.
- 2026-12-22: an `R` trade is written as an ordinary `buy` and its dividend as an ordinary `dividend`: the cash came in and went out. It is not written as `reinvest`.
- 2026-12-22: each `P` execution is its own trade row.
- 2026-12-22: a tax row the plugin cannot match to a dividend is a warning, never a guess.
- 2026-12-22: corrections work from fingerprints of what was written, so they do not depend on how the provider marks a correction.
- 2026-12-22: the feed routes take money in major units. The plugin parses each decimal string into an exact integer of 10^-18 (`Exact`: every digit a report gives, a crypto quantity or a weak currency's rate included), does its arithmetic there, rounds money once to the currency's minor unit, and only then makes the number it sends. (Revised: it was millionths, which cut `0.00012345` to `0.000123`.)
- 2026-12-22: **quantities and prices keep every digit to the request.** A price is sent unrounded (a trade's base-currency price is the exact `tradePrice × fxRateToBase`); Goaldy rounds a price to the minor unit itself, with a float (`Math.round(price × 100)`), so 44.485 can store as 44.48. Goaldy refuses a quantity with more than six decimals (`shares`, 400), so such a position or trade is left out with a warning, never cut.
- 2026-12-22: the recorded report is `test/fixtures/report.xml.txt`, not `report.xml`: the plugin check refuses any file it does not read (source, JSON, Markdown, text, the icon). Rewrite it with `node test/fixtures/write-report.ts`.
- 2026-12-22: `exact` rounds digits past the eighteenth half away from zero; `toMajor` rounds half away from zero to the minor unit `Intl` gives the currency (JPY 0, KWD 3). A required field missing from a row fails as `plugin-error` naming the element and the field.
- 2026-12-22: `fetchReport` ignores the `Url` the service answers and always collects from the fixed host, so the one destination stays the only one. It waits 2, 3, 5, 5, then 10 seconds before each collection (inside the pacing).
- 2026-12-22: the setup guide ticks only the fields the plugin reads. For account information: account ID, alias, currency, customer type; never the address, email or date of birth. Currency rates are left off.
- 2026-12-22: `check` and `discover` fail as `sign-in` when the token or query ID is empty, before asking anything. An account's `currencies` are the base currency, then every other currency of its cash and positions. `makeProvider({ fetch, wait })` lets tests stand in for the service; `provider` is `makeProvider()`.
- 2026-12-22: the plugin writes stocks (`STK`; `etf` when the position's sub-category is ETF) and funds (`FUND`, `mutual_fund`); every other asset category is left out with a warning naming the symbol (`securities.ts`). A position of zero is skipped silently.
- 2026-12-22: the statement states every cash currency the report lists, a zero line included; the total is the latest `EquitySummaryByReportDateInBase` day's, whatever order the rows come in.
- 2026-12-22: **commission is the trade's `fees`, never inside an amount.** The trade route has no amount for a buy or sell: it moves price × shares, plus `fees` on a buy and less them on a sale, and `fees` is never negative. So `fees` is the commission's absolute value; a rebate (a positive commission) is not logged, with a warning.
- 2026-12-22: a trade's price and fees are sent in the base currency: the row's value times its `fxRateToBase`; the fees rounded once (`convertSum`), the price exact (`product`, in `money.ts`). The route rounds the price to the minor unit and multiplies, so a trade's cash in Goaldy can differ from the broker's `netCash` by that rounding; the statement is the authority for cash. A new security's quote currency is the trade's currency.
- 2026-12-22: `report.ts` reads `ibCommissionCurrency` (the trade's currency when absent). A commission in the base currency is taken as is; in the trade's currency it is converted at the row's rate; in any third currency the trade is left out with a warning.
- 2026-12-22: a conversion (`CASH`, symbol `A.B`, quantity in A, proceeds in B) is one `fx` row of the base currency's leg, signed, commission included and rounded once: the proceeds when B is the base, the bought or sold quantity when A is. A conversion between two other currencies has no base leg and is left out with a warning. Its note says what it was ("Buy 1000 EUR.USD at 1.085").
- 2026-12-22: a trade whose `buySell` is neither `BUY` nor `SELL` is left out with a warning. A dividend reinvestment buy carries the note "Dividend reinvestment".
- 2026-12-22 (task 10, revisiting the cancelled-trade skip): a cancellation (`BUY (Ca.)`, `SELL (Ca.)`) and the one execution of the same `tradeID`, security and size are both left out, with a warning; the corrections then take back the execution if it was written, since it is no longer planned. A cancellation matching no single execution stays a warning. NOT VERIFIED: no real cancellation has been seen, so how it names its original is a guess kept narrow.
- 2026-12-22 (task 10, revised in the fix round): `planCorrections(prev, now, window)` (`corrections.ts`). The state remembers, per account, each written `externalId` with its date, fingerprint and kind (`t` a Trades-section row, `d` a dividend) for the 45 days before the report's last day. Not remembered: written (a repeat answers `unchanged`). Same fingerprint: nothing sent. Changed: taken back (`deleteTrade`), then written; but when the remembered date is before the report's window (the report holds only part of it) or older than 45 days, a warning and never a rewrite. Trades, dividends and conversions share one map: the ids do not collide.
- 2026-12-22: a dividend payment is the `Dividends` and `Payment In Lieu Of Dividends` rows sharing an `actionID` (rows without one: per security and day), so a reversal and its replacement net into one row. A tax row joins by `actionID`; without one, the one payment of its security on its day; otherwise it is a warning. The id is `div-<actionID>` (fix round; it was the lowest `transactionID`, which a moving window changes), so a tax row arriving later keeps the id and changes the fingerprint. The amount is each row times its own rate, summed and rounded once; the note is in the payment's currency, the code added when it is not the base ("Gross 15.00 EUR, tax withheld 3.96 EUR"). A new security's name is the position's or a trade's description, else its symbol.
- 2026-12-22: **a deposit's description is `IBKR deposit <transactionID>` (`IBKR withdrawal …`).** A cash row's identity in Goaldy is its natural key (account, date, amount, currency, description) plus an ordinal, and `externalId` is for reference only. With the broker's id in the description, two identical deposits on one day have two keys, each the same on every replay and whatever order the report lists them in; an ordinal alone would depend on that order. The broker's own text goes in the note. The row stays in its own currency.
- 2026-12-22 (task 11): `monthEnds(days, from, statementDate, base)`: one point per month, its last day present, never before History from; the statement's own month gives none (it has not ended, and the statement writes its own value). The value is the total less the two accruals, as the statement's, rounded once in the base currency.
- 2026-12-22: a trade's fingerprint is 16 hex digits of SHA-256 over its economic fields only: date, kind, quantity, price, fees, amount, note (`fingerprint.ts`). Never the security's name or kind: they come from whatever the report holds that day, so a position sold out would otherwise look like a correction.
- 2026-12-22: a trade's security kind comes from the trade's own `subCategory` (ETF or stock); a dividend's from its position, else a trade of it, else stock.
- 2026-12-22: a SELL whose `openCloseIndicator` holds `O` (a short sale, `C;O` included) and a BUY whose indicator holds `C` (a buy to cover) are left out with a warning, as a short position is.
- 2026-12-22: `dateTime` must be `yyyyMMdd;HHmmss` (or a bare date); any other separator fails naming that format, and a time past 235959 fails. Every attribute is read trimmed.
- 2026-12-22: dividend rows with neither an `actionID` nor a `conid` are each a payment of their own. Tax rows netting positive read "tax refunded"; netting to zero, no tax in the note. An amount that rounds to nothing (a dividend, a conversion, a deposit) is a warning, never silence.
- 2026-12-22: **a deposit or withdrawal in a currency other than the linked account's is sent in its own currency.** That is the ledger's designed behaviour: currency is stored per row and converted when it reports (`docs/areas/transactions/ledger.md` in the app, "Currency is stored per row"); the transactions route resolves a row's own currency and never refuses it.

- 2026-12-22 (task 12, verified by reading the app's routes): the transactions route takes a row in any currency (ingest resolves the row's own); a statement answers `StatementResult` with `currency`, the Goaldy account's (`recordStatement`), or `NotWritten`; a trade `TradeResult` (`unchanged` on a repeated id) or `NotWritten`; a delete `{ deleted }` or 404; value points `{ created, updated, unchanged, replacedHousehold[], beforeHistory }`, refused (400) in a currency not the account's; cash rows `{ created, unchanged, errors, warnings, beforeHistory, … }`. An `AccountOutcome` with `error` makes the job `partial`; the result's `state` replaces the saved one (`ctx.state` reads it, at most 64 KiB).
- 2026-12-22 (task 12): **the Goaldy account's currency comes from the statement's answer.** The statement is written first; when its `currency` is not the base currency (or the statement is before History from, so the currency is unknown), trades, dividends, conversions and value history are not sent and the outcome says why. Deposits and withdrawals still sync.
- 2026-12-22 (fix round, replaces task 12's): **a backfill resumes.** Each sync first fetches the query's own period and writes every statement from it (its answer gives the currency). An account still backfilling (no state, a History from earlier than the one it backfilled from, or a remembered next span start `n`) then gets one span of at most 365 days at a time, cut from the end, oldest first: fetched, written, and `n` moved on. The state is saved only with the job's result, never at its deadline (the runtime writes the failure at once), so a job stops starting spans after 20 minutes (`BACKFILL_BUDGET_MS`; at least one span a job) and the message says where the next sync goes on. `maxJobMinutes` is 30. An account that caught up in this job skips the query's own period (its last span held it). One pacer per job holds every request to one a second and ten a minute.
- 2026-12-22 (task 12, revised): the sync fails, before writing anything, when the query lacks a section a link needs (the statement's four always; Trades and Cash Transactions for trades; Cash Transactions for transfers), naming it as the Flex Query editor does. A linked account missing from the report, a Goaldy refusal of the account (401, 403, 429, 5xx) or Goaldy out of reach is that account's `error` (`partial`), and it keeps its saved state. When every linked account fails, the job fails with the first one's kind.
- 2026-12-22 (task 12): counts are the routes' answers: `statements`, `trades`, `dividends`, `conversions`, `transfers`, `value_points`, `corrected` (taken back and written again), `removed`, `unchanged`, `before_history`, `replaced_household`. Warnings are de-duplicated and held to 50, the last saying how many more there were.
- 2026-12-22 (fix round): the saved state is `{ v: 2, accounts: { <account ID>: { h: History from backfilled from, n?: next span start, t?: last day synced through, w: { <id>: [date, fingerprint, kind, symbol, amount?] } } } }`; anything unreadable is forgotten. It never holds a setting. Accounts this job was not handed are carried forward unchanged. Over 63 KiB (the SDK caps it at 64 KiB), the oldest remembered rows are dropped first and the message says so once.
- 2026-12-22 (fix round): **a row the report no longer shows is taken back only when it is safe** (`goneIsSafe`): the report holds another row of the same kind for the account inside the window, the row is at least 3 days after the window's first day, and at most 5 rows and at most max(1, 20%) of the remembered rows of that kind in the window would go (review round 2: so one cancelled trade among four goes). Otherwise nothing of that kind is taken back and one warning names each row (date, symbol, Trade or Dividend; five, then "and N more"). "Taken back" is said only once the delete succeeded.
- 2026-12-22 (fix round): only `EXECUTION` trade rows and `SUMMARY` position rows count (`levelOfDetail`; a row without it counts). A Trades or Open Positions section holding rows only at other levels (an unticked level) is a missing section, so the sync fails naming it, and nothing is taken back.
- 2026-12-22 (review round 2): only `DETAIL` cash transaction rows count when the attribute is there (a summary level ticked too would double a dividend or a deposit); rows without it all count; a section holding only other levels is missing.
- 2026-12-22 (review round 2): **a gap is backfilled.** The state keeps per account `t`, the last day synced through (the current report's last day). When the day after it is before the current report's first day (a pause, an unlinked account linked again, a run of failed jobs), the account backfills from that day, in spans, as a first sync does. A paused backfill (`n`) goes on from `n`, which covers it.
- 2026-12-22 (review round 2, round 3): **a span that cannot be fetched pauses the backfill.** A rate limit, the service down, a network failure or a missing section in that span: the spans written are kept, `n` stays at that span, the account's outcome carries the error kind (`partial`) and a warning naming the span, and the state is saved. The account's current period is still written in that job (round 3), so a span that keeps failing never holds back recent data; `t` does not move while `n` is pending, so an unfetched gap is never lost. A sign-in refusal still fails the job. The deadline cannot be handled this way: the runtime writes the failure when it aborts and drops the state, so the next sync writes those spans again (each answered `unchanged`).
- 2026-12-22 (review round 2): a remembered row now holds its symbol, and a dividend its logged amount, so a warning can name it. A reversal or reissue whose original is before the report's window names the original (date, symbol, amount logged) and says the logged amount may be out of date.
- 2026-12-22 (fix round): **a dividend with an `actionID` has the id `div-<actionID>`**, whichever of its rows a report holds (a reversal, a replacement, a late tax row); without one, its lowest `transactionID`. No migration: nothing was released with the earlier ids.
- 2026-12-22 (fix round): a delete answering 404 followed by a post answering `unchanged` means the row is the household's or another connection's: a "could not correct" warning naming date and security, counted as neither corrected nor removed. A 404 then a write is a correction.
- 2026-12-22 (fix round): one refused trade, dividend or conversion (400, 404, 409, 413, 422) is a warning for that row; its id is left out of the next state, so the next sync tries it again, and the account carries on. A refused delete keeps the old entry, so it is tried again.
- 2026-12-22 (task 12): the manifest's permissions stay all five: the sync calls `putPositions`, `postTrade`, `deleteTrade`, `postTransactions` and `putValuations`.
- 2026-12-23 (SDK 13.1): **every warning and error is a key with values** (`src/messages.ts`, `Msg`): the texts are in `locales/en.json` and `he.json` under `messages` (86 of the 100 allowed). The pure modules return `Msg[]`; `syncAll` de-duplicates and caps each account's (`capped`: 49, then `more_warnings`), its problems first (below), then gives each to `ctx.warn` with the account's external ID, and leaves `perAccount[].warnings` empty. A `PluginError` is `(kind, key, values)`. Values are symbols, dates as the plugin has them, IDs, amounts as text, counts as numbers, never a sentence: a word in a value would stay English in Hebrew. An identifier or a code (an ID, a Flex error code, an HTTP status) is text, never a number: Goaldy formats a number by locale ("1,015").
- 2026-12-23: where a sentence varied with a word (one or many rows, a trade or a dividend, Goaldy's reason given or not, the asset category), each variant is its own key: words never go in a value. A variant the household would not act on is merged (review, 2026-12-23): one `flex_refused(_said)` and one `flex_unreachable` for both Flex requests, `not_a_report` for an answer that is not XML too, one `sections_missing` for one section or several. The keys a variant picks from are literal tables (`ROW`, `CATEGORY`, `GONE_KEPT`), so a test finds every key in the source.
- 2026-12-23 (review): **rows the report no longer shows, kept, are several warnings**: a header (`gone_trade(s)_kept`, `gone_dividend(s)_kept`, with `{count}`), one `gone_row` per row with `symbol`, `date` (exactly `YYYY-MM-DD`) and `id` each a value of its own, at most five (`GONE_NAMED`), then `gone_trades_more` / `gone_dividends_more`. It was one message with the rows composed into one value.
- 2026-12-23: a conversion is named by its pair (`EUR.USD`) wherever a warning names a row: `PlannedTrade.symbol`, remembered in the state's entry. Before, a conversion's entry held no symbol.
- 2026-12-23: the job's `message` is one key (`messageValues`): why the sync is partial, else where the history stands, else that the state was full. Any other of those lines is a job warning (`ctx.warn` with no account). They were one joined sentence. A lone linked account that stalls says `account_failed` ("The linked account did not sync in full"), not "1 of 1 linked accounts".
- 2026-12-23: a span that cannot be fetched is two warnings: the span (`span_not_fetched`), then its cause as a message of its own (the plugin's key, or `reason` with the exception's text). Before, the cause was inside the sentence.
- 2026-12-23: a dividend naming no security is checked before its currencies, so every later dividend warning names its symbol.
- 2026-12-23 (review): **why an account failed comes first.** `Run.problems` holds the lines that say why an account failed or syncs only in part: `failed()`, the span not fetched and its cause, the account missing from the report, the currency mismatch, the statement before History from. They go to `ctx.warn` before the warnings about single rows, so the cap never pushes them out (sixty left-out options and a failed span: both lines shown).
- 2026-12-23 (review): a reissue's warning shows the logged dividend amount as text with the base currency (`{amount} {currency}`, `Window.currency`), never a bare number.
- 2026-12-23 (review): **interest, fees, splits and share transfers are not synced, without a warning**, and the README and CHANGELOG say so. Interest rows are in every monthly report: a warning on each would be noise every sync and says nothing to act on. Fees and corporate actions are not in the query. The statement's cash and total include all of them.
- 2026-12-23: the manifest's `keywords`: ibkr, broker, brokerage, stocks, etf, dividends, flex. `README.md` is the Details tab: no relative link (the CLAUDE.md and CHANGELOG.md links went), no HTML. No `README.he.md`: Goaldy shows the English page under a note.

**From the plugin spec, unchanged:**
- A dividend is what reached the account; gross and tax go in the note ("Gross 12.50, tax withheld 1.88"). A payment netting to zero or less is skipped with a warning.
- A deposit or withdrawal is a transfer and is never deleted. A reversal is its own row.
- Trade logging and value history need the Goaldy account's currency to equal the broker's base currency; otherwise only the statement syncs and the outcome says why.
- The broker's total is sent without accrued dividends and interest.
- An option, bond, future or short position is left out with a warning.
- Not logged in the first version: splits, share transfers, interest, fees.
- The saved state holds, for the last 45 days, each written `externalId` with its date and fingerprint. A change to something older is a warning naming the date and security.
- Manifest: `provides: ["sync"]`, `requires: []`, `sync.minInterval: 360`, permissions exactly what the routes used need. Settings: `token` (secret), `queryId` (text), `tokenExpires` (date, optional). Per link: trades and dividends; deposits and withdrawals; value history. The statement is always on.

## Review focus

1. A report with a section missing or empty: the sync fails naming the missing section only when the query lacks it, never when it is present and empty.
2. The same report synced twice: no duplicate trade, dividend, transfer or value point.
3. A dividend whose tax row arrives in a later report: the logged dividend is replaced by the net one, once.
4. An account in the report that is not linked is written nowhere; a linked account missing from the report gets an `error` and the sync is `partial`.
5. Amounts with many decimals, negative zero and a currency with no minor unit: netted and rounded exactly, then sent in major units.

## Plan

Each task is test first, then code, then a commit.

- [x] **1. Probe the service.** Done 2026-12-22: see Provider facts.
- [x] **2. The recorded report and the skeleton.** `plugins/ibkr/` from the template. `test/fixtures/build-report.ts` exports `buildReport(opts?)`: an XML report in the real shape from invented values (two accounts `U0000001` and `U0000002`, one base currency, invented securities, a second cash currency, one conversion, dividends with and without a tax row, a deposit, a withdrawal, interest rows, a month of value points). `report.xml` is its checked-in output; a test asserts they match and that the file holds no email address and no account number but the two invented ones. `destinations.json` names the Flex Web Service host only.
- [x] **3. Parse a report.** `src/report.ts`: `parseReport(xml): FlexReport` with `statements[]`, each holding `accountId`, `alias`, `customerType`, `baseCurrency`, `from`, `to`, `positions`, `cash`, `equity`, `trades`, `cashTransactions`, `missing`. Also `exact(decimal): bigint` (millionths), `toMajor(value, currency): number`, `flexDate(value): string`. Tests: counts per section; a report without `Trades` lists it in `missing`, one with an empty `<Trades/>` does not; `12.50 - 1.88` is exactly `10.62`.
- [x] **4. Fetch a report.** `src/flex.ts`: `fetchReport({ token, queryId, from?, to?, signal, fetch?, wait? }): Promise<string>`. Tests with a fake `fetch`: request then collect; code 1019 is retried until ready or the signal aborts; code 1015 throws `PluginError('sign-in')`; a pacing code throws `PluginError('rate-limit')`; a service fault throws `PluginError('provider-down')`; no thrown message holds the token.
- [x] **5. `check` and `discover`.** One `ProviderAccount` per statement: `externalId` and `number` the account ID, `name` the alias or `"<customerType> account"`, `institution` `"Interactive Brokers"`, `kind` `investment`, `currencies` the base currency first, `offers: ["trades", "transfers", "valueHistory"]`.
- [x] **6. The statement.** `src/statement.ts`: `statementFor(statement)`: dated the statement's last day; one position per `OpenPosition`; cash from `endingCash` per currency, `BASE_SUMMARY` ignored; the total is the last day's `total` minus the two accruals. An unsupported or short position is left out with a warning naming the symbol.
- [x] **7. Trades and conversions.** `src/trades.ts`: `tradesFor(statement, from)` returns planned trades with `externalId` = `transactionID`, the request and a `fingerprint` (a stable hash of the written fields). A `CASH` trade is kind `fx`.
- [x] **8. Dividends, net of tax.** `src/dividends.ts`: the dividend and tax rows of one payment become one row. Interest rows are not logged.
- [x] **9. Deposits and withdrawals.** `src/transfers.ts`: each row on or after `historyFrom` becomes a `transfer` on the linked account, signed as it reached the account.
- [x] **10. Corrections.** `src/corrections.ts`: `planCorrections(prev, now, window)` returns what to write, what to remove, warnings and the next saved state.
- [x] **11. Value history.** `src/history.ts`: `monthEnds(days, from)`: one point per month, the last day present, never before `from`, never the statement's own date.
- [x] **12. `sync`.** Each later sync: per linked account the statement, then trades, dividends and conversions through the corrections, then transfers. The first sync backfills from `historyFrom`. Run twice, it writes nothing new. `ctx.progress` names the step; every `fetch` gets `ctx.signal`.
- [x] **13. The setup guide and the words.** `README.md` as numbered steps: create the Activity Flex Query with every account to sync, XML, last 30 calendar days, dates `yyyyMMdd`, currency rates off; in Cash Transactions tick Dividends, Payment in Lieu, Withholding Tax and Deposits & Withdrawals; create the token and note its expiry; add the connection. Every label, warning and error has a key in `en` and `he`: one short line each.
- [x] **13.1. SDK 13.1.** Done 2026-12-23: `@goaldy/sdk` pinned to `13.1.0`; the setup steps and each setting's help in `locales/en.json` and `he.json`; every warning and error a key with values under `messages`; `keywords` in the manifest; the README checked as the Details tab; the tests on 13.1's stricter fake. The lockfile is regenerated once 13.1.0 is on npm.
- [ ] **14. Against real accounts.** The maintainer installs the plugin from a folder on a copy of a real ledger, links the accounts, and compares each account's total, cash and position count with the broker's own statement; a second sync writes nothing new. Then it is released: the first plugin in the catalogue, which proves the listing end to end.

## Open questions

- Still guesses: the shape of a cancellation (`BUY (Ca.)` sharing the original's `tradeID`); whether a dividend's reversal and replacement share the original's `actionID`; and which day selects a row into a report's window (`reportDate` or `tradeDate`), which the 3-day edge rule allows for.

- The withholding-tax grouping key, until a real tax row is seen.
- The removal cap (5 rows, max(1, 20%)) is per kind per span, so a long backfill can remove more than five rows in total. And a single remembered row can be removed when the report holds an unrelated new row of the same kind. Accepted for now: one row, at least three days inside the window.
- The Flex error codes other than 1015 and 1019 in `src/flex.ts` come from the documentation as recalled, not a probe or the live page (the page refused an automated fetch): confirm 1012 (expired token), 1018 (pacing) and the "try again shortly" codes before the release.
- Not yet seen on live data (the first live run had those options off): trades, dividends, conversions, deposits and withdrawals; and so the commission currency, the tax rows and the dividend grouping on them.
- How long a Flex token lasts, and what an expired one answers.
- The value of `ibCommissionCurrency` on a real conversion (the attribute is confirmed present; the fixture assumes the base). Check on the maintainer's report in task 14.

## Found in Goaldy

For the app's maintainers; the plugin works around each.
- A quantity is held to six decimals: the trades query's `shares` refuses more (400), so a position or trade with more is left out with a warning.
- A price is stored in minor units, rounded with a float (`Math.round(price × 100)`): a sub-cent price is lost, and 44.485 can store as 44.48.
- Fixed in SDK 13.1: the fake `deleteTrade` (`@goaldy/sdk/testing`) deleted any trade of the account under the id, ignoring the link. 13.1's fake answers 404 for a trade the link did not write (`otherTrades`), as the route does.

## Log

- 2026-12-21: read the structure of a real two-account report with every value masked; confirmed the sections and attribute names the plugin spec assumed.
- 2026-12-22: the service was probed (date ranges, error codes, readiness, pacing); the plan was written against the SDK's published contract (13.0.0) and moved here from the app repository.
- 2026-12-22: tasks 2-4. The skeleton (provider still a stub that fails as `plugin-error`), the recorded report, `parseReport`/`exact`/`toMajor`/`flexDate` and `fetchReport`, 30 tests. `fast-xml-parser` 5.12.1 is pinned but not yet in `main.js`: the stub imports neither parser nor fetcher, so the bundle holds only the SDK until task 5 wires them in (a trial bundle with them builds and adds only `char-codes` hits in `anynum`). The icon is still the template's.
- 2026-12-22: tasks 5-9. `check`/`discover` (`provider.ts`, `accounts.ts`), `statementFor`, `tradesFor`, `dividendsFor`, `transfersFor`, with `money.ts` (one rounding of an amount times a rate), `securities.ts` and `fingerprint.ts`; `report.ts` gained `ibCommissionCurrency`; `buildReport` takes `extraCashTransactions`. The commission question is settled (Decisions). 71 tests. `sync` is still the stub that fails as `plugin-error`; the bundle now holds the parser and the fetcher, and the plugin check passes with no warning.
- 2026-12-22: review fixes for tasks 2-9 (exact to 10^-18; quantities and prices unrounded to the request; `flexDate` time and separator checks; trimmed attributes; trades read `subCategory` and `openCloseIndicator`; economic-only fingerprints; dividend grouping and tax wording; rounding-to-nothing warnings), the report structure confirmed, then tasks 10-12: `planCorrections`, `monthEnds`, `sync`, and the pacer. `main.js` is now the real plugin; 124 tests; the plugin check passes with no warning. Found in the app: Goaldy refuses a quantity with more than six decimals and stores a price in minor units (a sub-cent price is lost there, not here).
- 2026-12-22: fix round after the review of tasks 10-12: safe removals (`goneIsSafe`), `levelOfDetail`, dividend ids from `actionID`, the 404-then-unchanged rule, row-level refusals, state carried forward and capped, the job failing when every account fails, and a backfill that resumes span by span within a 20-minute budget (`maxJobMinutes` 30). The reviewer's two probes are tests.
- 2026-12-22: task 13. `README.md` is the setup guide (steps, the sections and fields to tick, what it syncs and leaves out, troubleshooting), `CHANGELOG.md` has 0.1.0, `locales/he.json` joins `en.json`. The setup steps and setting help wait for SDK 13.1 under "Setup help": 13.0's build refuses any other locale key. The Flex Query editor's labels in the README are from the documentation and the real report's attribute names, not checked against the portal.
- 2026-12-22: review round 2: removals in small accounts (max(1, 20%)), each unremoved row named, "taken back" after the delete; the gap after a pause, relink or failed jobs backfilled from the last day synced through; a failed span fetch pauses instead of failing; cash rows by `levelOfDetail`; the partial-payment warning names the original. 149 tests.
- 2026-12-22: review round 3: a stalled backfill span no longer holds back the account's current period; `t` holds while a continue-point is pending; two open questions on the removal cap. Restored the sections of this file after the decisions, which the round 2 commit cut by mistake. 151 tests.
- 2026-12-23: SDK 13.1 (task 13.1). The parked setup help moved into the locale files and its section here went; 90 keyed messages in English and Hebrew; keywords; the README fitted to the Details tab. 13.1's stricter fake failed no existing test: the plugin already left out quantities past six decimals, sent value points only in the account's currency, warned only on linked accounts and handled a 404 delete. New tests use it (a household's dividend that the fake answers 404 and `unchanged`; sixty warnings held to fifty), and `test/text.ts` renders every keyed warning a test sees from `en.json`, failing on a key, placeholder or value out of place. `package.json` pins `13.1.0`; `package-lock.json` still holds 13.0.0 until 13.1.0 is on npm. Two builds are byte-identical. 158 tests.
- 2026-12-23: review fix round. The failure lines first under the cap (`Run.problems`); codes and HTTP statuses as text; the kept-gone rows one warning each, the date its own value; the logged amount with its currency; five near-duplicate keys merged (86 keys); the README and CHANGELOG no longer claim a warning for interest, fees, splits and share transfers; the Hebrew uses the app's "היסטוריה מתאריך" and the reviewer's wording; step 2 names Cash Transactions (Detail). 160 tests.
- 2026-12-23: after the first live run (Provider facts). A progress line and a warning name an account by its discovered name (`accountLabels`), with the masked ID added when two accounts share a name, and the masked ID (`maskId`, all but the last four) for one the report does not show: Goaldy masks account numbers everywhere else. The discovered name's last fallback is `Account ••••1234`. The discovered `number` stays whole: Goaldy masks it itself and matches accounts on it. No warning value holds a whole account ID: `account_not_in_report` and `no_account_information` name the account masked, which is enough to find it in the Flex Query editor. `partial_dividend` says again to check with the broker; `sections_missing` reads for one section or several. The README says the three per-account options start off. 162 tests.
