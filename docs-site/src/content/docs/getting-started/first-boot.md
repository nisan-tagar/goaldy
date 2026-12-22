---
title: First boot
description: The setup token, the three steps of /setup, the API token and inviting members.
sidebar: { order: 2 }
sources: [closed:docs/areas/platform/auth.md, public:docs/quickstart.md]
verified: v13.0.0
---

There is no default password. The first member is created with a one-time token from the server's log.

## The setup token

While no member exists, every start prints a new setup token. Read it with the command for how you installed:

```bash
docker logs goaldy | grep -A1 "Setup token"
```

```bash
docker compose logs goaldy | grep -A1 "Setup token"
```

The token stops working once the first member exists.

## The three steps of /setup

Open `http://localhost:3000/setup`.

1. **Server token.** Paste the setup token.
2. **Household.** Its name and its base currency, the one every report converts to.
3. **Your account.** Name, email and a password. Create is enabled once the password passes its two rules.

After Create, Goaldy offers the two ways money gets in, Import a statement and the Balance check-in, and the Overview. Both are on [Get your data in](../import-data/).

## The API token

The first boot also prints an API token, for scripts and agents. It is shown once. Rotate it any time in Settings › API & MCP; the new value is shown once too.

:::caution
The API token has the same access as any member. Keep it where you keep passwords.
:::

## Invite members

A household is several members sharing one ledger, all with the same access. A signed-in member adds the others in Settings › Members, each with a temporary password. The new member changes it at first sign-in.

A session lasts 30 days by default and ends after 7 days idle. Change the length in Settings › Sign-in & security.
