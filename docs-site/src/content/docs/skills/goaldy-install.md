---
title: Install Goaldy
description: The skill that takes you from nothing to a running Goaldy with Docker, and keeps it upgraded and backed up.
sidebar: { order: 2 }
sources: [public:.claude/skills/goaldy-install/SKILL.md, public:docs/quickstart.md, public:docs/plugins/install.md, public:docker-compose.yml]
verified: v13.1.0
---

Takes you from nothing to a running Goaldy on your machine with Docker, then upgrades, backups, the plugin host and the browser layer when you want them.

## Start it

In Claude Code, in a clone of this repository, say "install Goaldy on this machine". Or name the skill, `goaldy-install`.

The skill's reference is [Install](/goaldy/docs/getting-started/install/) and the pages after it in Getting started.

## What it asks you first

1. Where Goaldy should live: a folder of its own, never the clone.
2. Whether the machine is reachable from the internet, or only from your home network.
3. Whether you want plugins now, later or never, and whether your Docker is rootless, Podman or userns-remap (plugins do not run there).
4. `latest`, or a pinned version from [Releases](https://github.com/nisan-tagar/goaldy/releases).

## What it does

1. Checks Docker and Compose, and that port 3000 is free.
2. Downloads `docker-compose.yml` into the folder; nothing else is needed.
3. Generates `MFA_ENCRYPTION_KEY` straight into `.env`, readable by you only, never shown in the chat.
4. Starts Goaldy and checks `/api/health`.
5. Has you read the setup token in your own terminal, and walks you through `/setup`: the server token, the household and its base currency, your account. Reminds you to keep the API token the first boot prints.
6. Before an upgrade, has you take a backup and copy it off the machine, then upgrades, and walks you through Recovery when a release changes the database's format.
7. On request, switches on the plugin host, with its key generated into `.env`, and the browser layer.
8. Fixes what the docs describe: a missing or refused setup token, Recovery on boot, a refused plugins folder, a missing two-factor key, being locked out.

## Why the plugin host must be on the same machine

The plugin host reaches Goaldy only through a Docker volume the two containers share, not over the network, and it never mounts Goaldy's data. So it runs beside Goaldy, in the same Compose project: [The plugin host](/goaldy/docs/getting-started/plugin-host/).

## What it never does

- Delete or recreate a data volume. Removing a container keeps the volume, and it asks before that too.
- Print, paste or repeat a secret: the two-factor key, the plugin host key, the API token.
- Commit `.env` or a copy of the database, or put them in a repository.
- Run Goaldy from inside a clone of this repository.
- Publish port 3000 to the internet without TLS in front.
- Stop, remove or replace a container, restore a backup, or choose on `/recovery` without asking.
