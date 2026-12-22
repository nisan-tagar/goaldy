# Interactive Brokers

Syncs a household's Interactive Brokers accounts into Goaldy once a day from one Activity Flex
Query: positions, cash per currency and the broker's total, trades, dividends net of tax, currency
conversions, deposits and withdrawals, and past month-end values.

The plugin reads reports from the Flex Web Service (`ndcdyn.interactivebrokers.com`) with a Flex
token and a query ID. A Flex token can only fetch reports: it cannot trade or move money.

Not ready to install yet: the step-by-step setup guide comes with the first release. The design and
the plan are in [CLAUDE.md](CLAUDE.md).
