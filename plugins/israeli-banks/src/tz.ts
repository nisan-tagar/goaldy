/**
 * The process runs in Asia/Jerusalem, as Moneyman's does in production. The library reads the
 * process zone wherever it builds a date (a Beinleumi day's midnight, a Visa Cal purchase time
 * with no offset, its own "today"), so a UTC process would move a late purchase to the next day.
 * Node applies the change at once. `main.ts` imports this first, before the library.
 */
process.env.TZ = 'Asia/Jerusalem'
