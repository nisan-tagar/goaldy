# Interactive Brokers

Syncs a household's Interactive Brokers accounts into Goaldy from one Activity Flex Query:
positions, cash per currency and the broker's total, trades, dividends net of tax, currency
conversions, deposits and withdrawals, and past month-end values.

The plugin reads reports from the Flex Web Service (`ndcdyn.interactivebrokers.com`) with a Flex
token and a query ID. A Flex token can only fetch reports: it cannot trade or move money.

## Setup

You do steps 1 to 4 once, in the Interactive Brokers Client Portal. The labels below are the Flex
Query editor's; they may differ slightly in your portal. Goaldy also shows these steps, in short,
above the connection form.

1. **Create the query.** Performance & Reports, then Flex Queries, then create an **Activity Flex
   Query**. Name it anything ("Goaldy").
2. **Tick the sections and fields** in the table below. Leave everything else off: the plugin never
   reads your name, address, email or date of birth, so do not tick them.
3. **Set the delivery options:** accounts: every account you want in Goaldy; format **XML**;
   period **Last 30 Calendar Days**; date format **yyyyMMdd**; time format **HHmmss**; date and time
   separator **`;` (semicolon)**. Save, and note the **Query ID** the list shows.
4. **Create the token.** Performance & Reports, then Flex Queries, then Flex Web Service
   Configuration: turn the service on and generate a token. Note the date it expires.
5. **Add the connection in Goaldy.** Settings, Plugins, Interactive Brokers: paste the token and
   the Query ID, and set "Token expires on" so Goaldy reminds you before it stops working.
6. **Link each account.** Goaldy lists the accounts the query holds. Pick the Goaldy account for
   each, its History from (the first day to sync), and what to sync: trades and dividends, deposits
   and withdrawals, value history. These three start off: switch on the ones you want. The
   statement always syncs.
7. **Sync.** The first sync fetches everything from History from, a year at a time; a long
   history may take more than one sync. After that, each sync fetches the last 30 days. A sync may
   run up to 30 minutes, not Goaldy's default 15: the service answers one request a second and ten
   a minute, and builds a year's report in seconds to minutes.

### What to tick

| Section | Options | Fields |
|---|---|---|
| Account Information | | Account ID, Account Alias, Currency, Customer Type |
| Net Asset Value (NAV) in Base | | Report Date, Cash, Stock, Dividend Accruals, Interest Accruals, Total |
| Cash Report | Currency breakout | Currency, Ending Cash |
| Open Positions | Summary | Symbol, Description, Conid, ISIN, Asset Class, Sub Category, Currency, FX Rate To Base, Quantity (Position), Mark Price, Position Value, Cost Basis Money, Side, Report Date, Level Of Detail |
| Trades | Executions | Transaction ID, Trade ID, IB Execution ID, Date/Time, Trade Date, Buy/Sell, Quantity, Trade Price, Proceeds, IB Commission, IB Commission Currency, Net Cash, Currency, FX Rate To Base, Asset Class, Sub Category, Open/Close Indicator, Notes/Codes, Symbol, Description, Conid, ISIN, Transaction Type, Level Of Detail |
| Cash Transactions | Dividends, Payment in Lieu of Dividends, Withholding Tax, Deposits & Withdrawals; level Detail | Type, Transaction ID, Action ID, Amount, Currency, FX Rate To Base, Date/Time, Settle Date, Report Date, Conid, ISIN, Symbol, Description, Level Of Detail |

Do not tick currency conversion rates: every row already carries its rate to the base currency.

## What it syncs

- **The statement**, dated the report's last day: each position (quantity, price, cost), cash in
  each currency, and the broker's total less accrued dividends and interest.
- **Trades**: each execution is its own trade, its commission as fees, priced in the base currency.
- **Dividends**, net of withholding tax, with the gross and the tax in the note. A dividend
  reinvestment is a dividend and a buy.
- **Currency conversions**, as the base currency's side of the exchange.
- **Deposits and withdrawals**, each in its own currency, as transfers.
- **Value history**: the account's value on the last day of each past month.

A sync can be run again safely: what is already in Goaldy is left as it is. When the broker changes
a recent trade or dividend (a late tax row, say), the next sync replaces it when it is safe to;
otherwise the sync warns and names it, for you to fix in Goaldy. A sync after a pause fetches the
days it missed.

## What it leaves out

Left out with a warning on the sync, never guessed: options, bonds, bills, futures, warrants, CFDs,
crypto, commodities and structured products; short positions, short sales and buys to cover; a
quantity with more than six decimals (Goaldy holds six); a conversion between two currencies
neither of which is the base; a tax row the plugin cannot match to its dividend.

Not synced at all, without a warning: interest, fees, splits and share transfers. The broker's
total and cash on the statement still include them.

Trades, dividends, conversions and value history also need the Goaldy account to be in the
broker's base currency (see below).

## Troubleshooting

| What you see | What to do |
|---|---|
| "Token is invalid" | The token was mistyped, replaced or has expired. Generate a new one (step 4) and paste it into the connection. |
| "The Flex Query has no … section" | Tick that section in the query (step 2). For Trades, tick the **Executions** option; for Open Positions, **Summary**. |
| "The Goaldy account is in … and the broker's base currency is …" | Link the account to a Goaldy account in the broker's base currency, or keep only the statement and cash movements syncing. |
| "… is not in the Flex Query's report" | Add the account to the query (step 3), or unlink it in Goaldy. |
| "… is not a date in yyyyMMdd" or "… yyyyMMdd;HHmmss" | Set the query's date and time formats and separator (step 3). |
| "History is synced up to …" | Nothing to do: the next sync goes on from there. |

Goaldy shows each warning and error in the household's language: English or Hebrew.
