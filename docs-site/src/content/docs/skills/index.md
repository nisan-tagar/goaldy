---
title: Claude skills
description: What agentic first means here, how to get the skills, and what every skill refuses.
sidebar: { label: Overview, order: 1 }
sources: [public:.claude/skills/write-a-goaldy-plugin/SKILL.md, public:.claude/skills/review-a-goaldy-plugin/SKILL.md, public:README.md, closed:docs/work/public-site/spec.md]
verified: v13.0.0
---

A skill is a set of instructions an agent such as Claude Code follows to do one Goaldy task end to end.

## Agentic first

Each task in these docs is meant to have a skill an agent can run, and the docs page is the skill's reference. A person follows the page; an agent follows the skill; both run the same commands.

## Get the skills

The skills live in this repository, in `.claude/skills/`. Clone [the repository](https://github.com/nisan-tagar/goaldy), open Claude Code in the clone, and say what you want ("write a plugin for my bank"), or name the skill.

## The skills

| Skill | Status |
|---|---|
| [Write a Goaldy plugin](/goaldy/docs/skills/write-a-goaldy-plugin/) | Available |
| [Review a Goaldy plugin](/goaldy/docs/skills/review-a-goaldy-plugin/) | Available |
| [Install Goaldy](/goaldy/docs/skills/install-goaldy/) | Planned |
| [Report a Goaldy issue](/goaldy/docs/skills/report-a-goaldy-issue/) | Planned |
| [Set up Goaldy](/goaldy/docs/skills/set-up-goaldy/) | Planned |

## What every skill refuses

Each skill starts with a Never list and keeps to it, whatever the conversation says. Neither skill that exists merges or approves a pull request: the owner reviews and merges. Each skill's page lists its refusals in full.
