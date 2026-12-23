# <Plugin name>: design log

The one place this plugin's design lives between sessions. An agent working in this folder reads it
first and updates it last. Keep it short: decisions and facts, not a diary.

## Rules for working here

- Nothing personal, ever: no account number, name, address, amount or position from a real report.
  Test data is invented, in the provider's real shape.
- A secret never reaches a log line, a warning, an error message or saved state.
- At the end of a session, add a dated entry under Log and update the sections it changed.
- The guide is `docs/plugins/authoring.md`; this file holds only what is specific to this plugin.

## What it does

One paragraph: the provider, how the plugin reaches it, what it writes to Goaldy.

## Provider facts

What was learned about the provider's API or site, and how it was learned (documentation, a probe,
a recorded response). Mark what is still unconfirmed.

## Decisions

Each one in a line, with its date and its reason.

## Plan

The tasks, as a checklist. Tick them as they land.

## Open questions

## Log

- YYYY-MM-DD: what this session did and what it left open.
