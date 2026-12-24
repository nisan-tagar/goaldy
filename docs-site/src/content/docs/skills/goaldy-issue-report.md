---
title: Report an issue
description: The skill that turns a problem into a reproducible, redacted issue, opened only after you approve its text.
sidebar: { order: 4 }
sources: [public:.claude/skills/goaldy-issue-report/SKILL.md, public:.github/ISSUE_TEMPLATE/bug.yml, public:.github/ISSUE_TEMPLATE/config.yml]
verified: v13.1.0
---

Helps you file an issue the maintainers can act on, with nothing of your ledger in it. The rules it follows are [Report an issue](/goaldy/docs/resources/report-an-issue/).

## Start it

In Claude Code, in a clone of this repository: say "I want to report a Goaldy problem". Or name the skill, `goaldy-issue-report`.

## What it does

1. Sorts the problem. A security problem goes to [the private report](https://github.com/nisan-tagar/goaldy/security/advisories/new), never a public issue. A question or an idea goes to [Discussions](https://github.com/nisan-tagar/goaldy/discussions). A plugin problem names the plugin's id and version and the plugin host's version.
2. Checks the documented answers first: [Troubleshooting](/goaldy/docs/resources/troubleshooting/) and the plugin's own page.
3. Reproduces it with you, on the public demo when it can.
4. Collects the Goaldy version, where it runs and the Docker versions.
5. Collects the log lines around the error and redacts them: emails, tokens, account numbers, amounts, then account, person and merchant names by hand. You confirm nothing in them is yours.
6. Searches existing issues, with Goaldy's words, never your data.
7. Drafts the issue in the Bug form's fields and shows you the exact title, labels and text.
8. Opens it with `gh` only after your yes, and gives you the link.

## What it never does

- Post anything you have not approved word for word.
- Put a security problem in a public issue or discussion.
- Paste raw logs, or attach your database, a backup, `.env` or a screenshot of your ledger.
- Include a token or a key, even shortened.
