---
title: Write a Goaldy plugin
description: The skill that writes a plugin with you, from "I want my provider in Goaldy" to a pull request.
sidebar: { order: 5 }
sources: [public:.claude/skills/write-a-goaldy-plugin/SKILL.md, public:docs/plugins/authoring.md]
verified: v13.0.0
---

Takes you from "I want my bank, broker or pension in Goaldy" to a tested plugin in `plugins/<id>/`, tried in your own Goaldy, and a pull request ready for review.

## Start it

In Claude Code, in a clone of this repository, say what you want: "I want my broker in Goaldy". Or name the skill, `write-a-goaldy-plugin`.

The skill's reference is [Writing a plugin](/goaldy/docs/plugins/writing/); the review the plugin must pass is [Reviewing a plugin](/goaldy/docs/plugins/review/).

## What it asks you first

1. Which provider, and its name as you know it.
2. What Goaldy should get: balances, spending and income, trades, holdings statements. It asks for the fewest permissions; balances alone is a good first version.
3. How the provider is reached: an API, or only its web pages (then the plugin needs the browser layer). Which hosts, exactly.
4. What the sign-in is: a token, a username and password, a one-time code.
5. The plugin's id.

## What it does

1. Copies the plugin template and installs the SDK, always with `--ignore-scripts`.
2. Writes the manifest, the texts, the list of hosts the plugin may call, and a short README.
3. Writes the code that talks to the provider, and the sync: only the accounts you connected, nothing dated before an account's History from, each trade with a stable id.
4. Writes tests against a fake Goaldy, with invented data only. A second sync with the same data must write nothing new.
5. Runs the same plugin check CI runs, and builds the plugin.
6. If you run Goaldy with plugins on, builds it into your plugins folder and asks you to try it. You type your sign-in into Goaldy, never to the agent.
7. Commits only `plugins/<id>/` on a branch of its own, and opens the pull request only when you say so.

## What it never does

- Read, copy or ask for your ledger, balances or real account numbers. Tests use invented data only. The repository is public.
- Put a real sign-in value anywhere: not in a file, a test, a commit, a log line, the plugin's saved state.
- Call a host it has not listed in the plugin's destinations; never your machine, your network or Goaldy.
- Write before an account's History from, or to an account you did not connect.
- Use `eval`, `new Function`, `child_process`, workers, native addons, WebAssembly, code from an address, minified or encoded source, or an install script.
- Commit `node_modules/`, `dist/` or a built `main.js`. CI builds what households get.
- Push to `main`, merge, or approve a pull request. The owner reviews and merges.
