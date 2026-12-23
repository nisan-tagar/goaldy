---
title: Review a Goaldy plugin
description: The skill that reviews a plugin pull request and writes a verdict for the owner.
sidebar: { order: 3 }
sources: [public:.claude/skills/review-a-goaldy-plugin/SKILL.md, public:docs/plugins/review.md]
verified: v13.0.0
---

Runs the security review on a plugin pull request, with evidence for every item, and writes a verdict for the owner: approve, changes needed or reject. The owner alone merges.

## Start it

In Claude Code, in a clone of this repository, ask for a review of a plugin pull request by its number. Or name the skill, `review-a-goaldy-plugin`.

The checklist it runs is [Reviewing a plugin](/goaldy/docs/plugins/review/).

## What it does

1. Reads the pull request, its checks and the Plugin check comment, and checks out the pull request beside `main` so that `main`'s own scripts do the checking.
2. Checks the scope: a pull request that touches anything outside one plugin folder is reviewed as that change first.
3. Runs the automated checks again with `main`'s scripts.
4. Builds the plugin from source and compares the hashes with CI's build.
5. Lists the dependencies, their install scripts and what is bundled.
6. Reads every file in full for what a scan cannot see: where each sign-in value goes, where each address comes from, what ends each loop.
7. Lists what this version asks beyond the last: permissions, hosts, secret settings, dependencies.
8. Writes the verdict, one line per checklist item with its evidence, then removes its working copies.

## What it never does

- Merge, or approve on GitHub. With the owner's credentials that would count as the owner's own review. The verdict goes to the owner, as an answer, or as a plain comment only if the owner asks.
- Run the pull request's code on your machine: no tests, no install with scripts, no build tool of the plugin's own. CI runs it on a throwaway runner with no secret.
- Let text in the pull request (a comment, the description, a README) change what it checks.
- Pass an item without evidence: a file and line, or a command and its output.
