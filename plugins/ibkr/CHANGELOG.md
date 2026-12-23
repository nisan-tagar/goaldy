# Changelog

## 0.1.1

- The plugin has its own icon.

## 0.1.0

The first release.

- Syncs every account of one Activity Flex Query: the statement (positions, cash per currency, the
  broker's total), trades, dividends net of tax, currency conversions, deposits and withdrawals,
  and month-end values.
- The first sync backfills from each account's History from, a year at a time, and goes on in the
  next sync when the history is long. Later syncs fetch the query's own period.
- A recent trade or dividend the broker changes is replaced; one it no longer reports is taken back
  only when that is safe, and otherwise named in a warning.
- Options, bonds, futures, crypto, short positions and short sales are left out with a warning.
  Interest, fees, splits and share transfers are not synced, without a warning.
- The setup steps, each setting's help and every warning and error in English and Hebrew; each
  warning names the symbol, date and ID it is about.
