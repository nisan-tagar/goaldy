---
title: Claude skills
description: What agentic first means here, how to get the skills, and what every skill refuses.
sidebar: { label: Overview, order: 1 }
sources: [public:.claude/skills/goaldy-install/SKILL.md, public:.claude/skills/goaldy-onboarding/SKILL.md, public:.claude/skills/goaldy-issue-report/SKILL.md, public:.claude/skills/write-a-goaldy-plugin/SKILL.md, public:.claude/skills/review-a-goaldy-plugin/SKILL.md, public:README.md]
verified: v13.1.0
---

A skill is a set of instructions an agent such as Claude Code follows to do one Goaldy task end to end.

## Agentic first

Each task in these docs is meant to have a skill an agent can run, and the docs page is the skill's reference. A person follows the page; an agent follows the skill; both run the same commands.

## Get the skills

The skills live in this repository, in `.claude/skills/`, one folder per skill with its `SKILL.md`. Clone [the repository](https://github.com/nisan-tagar/goaldy), open Claude Code in the clone, and say what you want ("install Goaldy on this machine", "write a plugin for my bank"), or name the skill.

The clone is only where the skills come from. Goaldy itself runs from a folder of its own: the install skill makes one.

## The skills

- [Install Goaldy](/goaldy/docs/skills/goaldy-install/): from nothing to a running Goaldy with Docker, then upgrades, backups and the plugin host.
- [Onboard a household](/goaldy/docs/skills/goaldy-onboarding/): first use in order, and Claude connected to your Goaldy.
- [Report an issue](/goaldy/docs/skills/goaldy-issue-report/): a reproducible, redacted issue, opened only after you approve its text.
- [Write a Goaldy plugin](/goaldy/docs/skills/write-a-goaldy-plugin/): from "I want my provider in Goaldy" to a pull request.
- [Review a Goaldy plugin](/goaldy/docs/skills/review-a-goaldy-plugin/): the security review of a plugin pull request.

## What every skill refuses

Each skill starts with a Never list and keeps to it, whatever the conversation says. No skill deletes your data volume, prints a secret, or writes to your ledger or GitHub without your yes. No skill merges or approves a pull request: the owner reviews and merges. Each skill's page lists its refusals in full.
