# Israeli Bank Scrapers

Syncs settled transactions from Israeli banks and card companies into Goaldy, and a bank
account's balance for Goaldy's balance check. It signs in through the open-source
[israeli-bank-scrapers](https://github.com/eshaham/israeli-bank-scrapers) library, the one
Moneyman uses, in a browser that Goaldy's plugin host runs, so it needs the browser layer. Each
connection is one sign-in to one institution, and a sync signs in once.

## Before you connect

1. **Add the browser layer** to your Goaldy: [A plugin that needs a browser](https://github.com/nisan-tagar/goaldy/blob/main/docs/plugins/install.md#a-plugin-that-needs-a-browser).
2. **Sign in once on the institution's own site**, in an ordinary browser. Finish any "change your
   password" it asks for: the plugin cannot do it for you.
3. **Note the fields your institution asks for** (table below).
4. **Choose each account's History from**, the first day to sync. For an account with no entries,
   Goaldy suggests as far back as the institution keeps. An account that already has entries is
   read 14 days back.

## Sign-in fields

| Institution | Fields |
|---|---|
| Bank Hapoalim | User code, Password |
| Bank Leumi, Mizrahi Tefahot, Bank Otsar Hahayal, Beinleumi (FIBI), Bank Massad, Bank Pagi, Union Bank, Visa Cal, Max | Username, Password |
| Discount Bank, Mercantile Bank | ID number, Password, Identification code |
| Bank Yahav | Username, National ID, Password |
| Isracard, American Express | ID number, Card's last 6 digits, Password |
| Behatsdaa, Beyahad Bishvilha | ID number, Password |

| Field | What it is |
|---|---|
| User code | The user code you sign in with on the bank's site. |
| Username | The username you sign in with on the site. |
| ID number | Your Israeli ID number (teudat zehut), as you type it on the site. |
| Identification code | The identification code the site asks for besides your ID and password. |
| National ID | Your Israeli ID number (teudat zehut). |
| Card's last 6 digits | The last six digits of one of your cards. |
| Password | The password you sign in with on the site. It is sealed in Goaldy. |

You enter these in the connection form only.

## How a sync works

- **One sign-in reads every linked account.** An account you leave out is not written.
- **The first sync** of an account with no entries reads its whole history from History from, in
  one sign-in, at most as far back as the institution keeps: Bank Yahav 3 months, Visa Cal 18
  months, Bank Leumi 3 years, Max 4 years, the rest a year. Beinleumi, Otsar Hahayal, Massad, Pagi
  and Behatsdaa have no limit and default to 3 years. A first read too long for one sync reads a
  year, and says so. An account that already has entries is read 14 days back on its first sync.
- **Later syncs** read the last 14 days again (Goaldy's read-back window), so a pause leaves no
  hole. Change it per connection with Change on the card's Reads back row: up to 365 days, or less
  where the institution keeps less (Bank Yahav 88). A longer window catches late postings and makes
  each sync slower.
- **A row is its date, amount, currency and description.** A row already in Goaldy is not written
  again. A row you edit or delete inside the window comes back on the next sync: Goaldy mirrors
  the bank.
- **Once a day, no more.** A new connection syncs once a day, in the morning. Change the
  time with Edit schedule on the connection, or on Settings › System › Schedules. Goaldy refuses a
  schedule closer than a day, and asks before a second sync within a day.

### Keeping the sign-in safe

- One sign-in per sync.
- At most three sign-ins a day per connection, and no more than two within five minutes.
- A refused or blocked sign-in stops automatic syncs until you act. Goaldy never retries it on its
  own, nor a sync the plugin host lost.
- No captcha solving.
- No institution that asks for a one-time code.

## What it syncs

- Settled rows, dated by the Jerusalem day.
- Card instalments, one row each, including settled ones up to a month ahead.
- The bank's balance, compared with the ledger and never set (bank accounts only).

## What it leaves out

- Pending rows: they are counted, and synced once they settle.
- One-time codes: One Zero is not listed, and a bank that starts asking for a code ends the
  sign-in.
- Captchas.
- Card balances.

## Switching from Moneyman

The same library writes the same rows, so an overlap writes nothing twice. Stop Moneyman for an
institution once its first sync agrees.

## Institutions

Bank Hapoalim, Bank Leumi, Mizrahi Tefahot, Discount Bank, Mercantile Bank, Bank Otsar Hahayal,
Beinleumi (FIBI), Bank Massad, Bank Pagi, Union Bank, Bank Yahav, Visa Cal, Max, Isracard,
American Express, Behatsdaa and Beyahad Bishvilha.

- Verified with Goaldy: Beinleumi and Visa Cal (2026-12).
- The rest work as the library does.

## Troubleshooting

| What you see | What to do |
|---|---|
| "The bank refused the sign-in" | Check the details on the institution's site, fix them here, then Sign in again. |
| "The site asks for a new password" | Change it on the site, then update it here. |
| "The bank locked this sign-in" | Unlock it with the bank, then Sign in again. |
| "The site asks for a one-time code" | This plugin cannot give one. Turn the code off on the site if it lets you. |
| "The site answered the sign-in with a page Goaldy does not recognise" | Sign in on the site in an ordinary browser and finish what it asks, then Sign in again. |
| "The site took too long to answer" | Nothing to do: the next sync tries again. |
| "The site failed: …" | If it repeats, check the site in an ordinary browser. |
| "The site blocked the sign-in" | Automatic syncs stop. Wait a day, sign in once on the site in an ordinary browser, then Sign in again. |
| "Three sign-ins a day, two in five minutes" | Wait until the time it names. |

Goaldy shows each warning and error in the household's language: English or Hebrew.

## Permissions and destinations

- `transactions:write`: to write the rows and report a bank account's balance.
- `browser`: the institutions have no public API, so the library signs in on their own sites.
- The browser opens each institution's own site (`destinations.json`). The only host called from
  outside the browser is Visa Cal's `api.cal-online.co.il`. What a page loads by itself, such as
  analytics or a CDN, is not a destination.

## Credits and licences

`main.js` bundles the israeli-bank-scrapers project's code (`israeli-bank-scrapers-core`). The
icon is the project's `logo.png`, scaled. Both are under the project's licence:

```
MIT License

Copyright (c) 2017 Elad Shaham

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Also bundled: `puppeteer-core` (Apache-2.0); `moment`, `moment-timezone`, `debug`, `ms`, `ws`,
`zod` and `@goaldy/sdk` (MIT).
