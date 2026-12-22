---
title: Back up and restore
description: Daily backups inside Goaldy, a copy off the machine, and restore.
sidebar: { order: 4 }
sources: [public:docs/quickstart.md, closed:docs/areas/import-export/backups.md]
verified: v13.0.0
---

A daily backup runs inside Goaldy. Copy one off the machine too.

## Daily backups

Settings › Backups shows the last backup, or "Not protected" when there is none.

- On by default, at 03:00 in the household's time zone. A new install backs up at once; a server that was off at that hour catches up when it starts.
- Keeps the newest 14 (choose 7, 14, 30 or 90).
- **Back up now**, for example before a big import, and **Download** any backup.
- Before a wipe or a restore, Goaldy writes a backup first, and refuses the action if it cannot.

The backups live in `/data/backups`, on the same volume as the ledger. One lost disk loses both.

## Off-site copy

The simplest copy is the file itself:

```bash
docker cp goaldy:/data/goaldy.db ./goaldy-backup.db
```

:::caution
The file holds password hashes and the hashed API token. Keep it where you keep passwords.
:::

A daily backup holds the ledger only: no settings, members, sessions, two-factor codes, API token, chat history or plugin sign-ins. The copied file holds everything.

## Restore

Restore is byte-identical. Either:

- **Settings › Backups › Restore** on any backup. The current ledger is saved first, so restoring the wrong file can be undone. This install's settings and members stay as they are.
- Replace the file and restart.
