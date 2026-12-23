---
title: Claude skills
description: What agentic first means here, how to get the skills, and what every skill refuses.
sidebar: { label: Overview, order: 1 }
sources: [public:.claude/skills/write-a-goaldy-plugin/SKILL.md, public:.claude/skills/review-a-goaldy-plugin/SKILL.md, public:README.md]
verified: v13.0.0
---

A skill is a set of instructions an agent such as Claude Code follows to do one Goaldy task end to end.

## Agentic first

Each task in these docs is meant to have a skill an agent can run, and the docs page is the skill's reference. A person follows the page; an agent follows the skill; both run the same commands.

## Get the skills

The skills live in this repository, in `.claude/skills/`. Clone [the repository](https://github.com/nisan-tagar/goaldy), open Claude Code in the clone, and say what you want ("write a plugin for my bank"), or name the skill.

## The skills

- [Write a Goaldy plugin](/goaldy/docs/skills/write-a-goaldy-plugin/)
- [Review a Goaldy plugin](/goaldy/docs/skills/review-a-goaldy-plugin/)

Until there is a skill for it, a person and an agent alike follow [Install](/goaldy/docs/getting-started/install/), [Get your data in](/goaldy/docs/getting-started/import-data/) and [Report an issue](/goaldy/docs/resources/report-an-issue/).

## What every skill refuses

Each skill starts with a Never list and keeps to it, whatever the conversation says. Neither skill merges or approves a pull request: the owner reviews and merges. Each skill's page lists its refusals in full.
