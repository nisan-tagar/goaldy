# Changelog

## 0.1.1

- A bank is read once a day at most: Goaldy refuses a schedule closer than a day and asks before
  a second sync within a day (it was 12 hours).

## 0.1.0

The first release.

- Syncs settled transactions from 17 Israeli banks and card companies, through
  `israeli-bank-scrapers-core` 6.13.3, with one sign-in per sync for every linked account.
- The first sync of an empty account reads as far back as the institution keeps; later syncs
  re-read Goaldy's read-back window, 14 days by default.
- Card instalments are one row each; pending rows are counted and wait until they settle.
- A bank account reports its balance for Goaldy's balance check; card balances are left out.
- Bank safety: at most three sign-ins a day per connection, five minutes apart; a refused or
  blocked sign-in stops automatic syncs until you act; no captcha solving; no one-time codes.
- Asks for `transactions:write` and the `browser` ability. It opens each institution's own site,
  and calls `api.cal-online.co.il` for Visa Cal.
- The setup steps, each field's help and every warning and error in English and Hebrew.
