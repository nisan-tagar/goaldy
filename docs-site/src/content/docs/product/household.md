---
title: Household
description: Members, sign-in, two-factor, sessions and notifications.
sidebar: { order: 12 }
sources: [closed:docs/areas/platform/auth.md, closed:docs/areas/platform/notifications.md, closed:docs/areas/product/audience.md]
verified: v13.0.0
---

A household is several members who share one ledger, with the same access. Each member has their own sign-in, sessions and notifications.

## What you can do

- **Invite members** in Settings › Members, each with a temporary password they change at first sign-in. Rename, disable, remove or reset another member's password.
- **Sign in** with email and password. A session lasts 30 days by default (1, 7, 30 or 90 in Settings › Sign-in & security) and ends after 7 days idle.
- **Turn on two-factor** with an authenticator app, and keep 10 single-use recovery codes. See how many are left and make new ones.
- **See where you are signed in**: each device, when it signed in and when it was last seen. Sign one out, or every other one.
- **Get a forgotten password back**: another member resets it, an emailed link if mail is set up, or the operator's reset on the server. See [Locked out](/goaldy/docs/getting-started/security/#locked-out).
- **Choose notifications** per type: in the app for the household, by email for yourself. Take a weekly recap by email, off by default.
- **Pick an avatar colour** for yourself.

## What it does not do

- **No roles.** Every member has the same access to the ledger.
- **No separate ledgers** per member, and no tenants.
- **No outside sign-in** (no Google, no Apple), and no default password of any kind.
- **No scoped API token.** The one API token has a member's access. See [Authentication](/goaldy/docs/api/authentication/).

## Where next

- [First boot](/goaldy/docs/getting-started/first-boot/)
- [Security](/goaldy/docs/getting-started/security/)
