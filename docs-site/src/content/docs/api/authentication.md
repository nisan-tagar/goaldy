---
title: Authentication
description: The API token, the Authorization header and the session cookie.
sidebar: { order: 2 }
sources: [closed:docs/areas/platform/auth.md, closed:docs/areas/platform/api.md, public:docs/quickstart.md]
verified: v13.0.0
---

A script or agent sends the API token. The app itself uses a session cookie.

## The API token

- One token for the whole household, for everything outside the app: the REST API, scripts and the [MCP server](/goaldy/docs/api/mcp/).
- The first boot prints it to the server's log, once. See [First boot](/goaldy/docs/getting-started/first-boot/#the-api-token).
- Rotate it in Settings › API & MCP. The new value is shown once, and the old one stops working.
- Settings › API & MCP also shows when the token was last used.
- Goaldy stores only a hash of it.

Send it on every request:

`Authorization: Bearer <your API token>`

A missing or wrong token answers 401.

:::caution
The token has the same access as any member, including every write. There are no scopes and no read-only token. Keep it where you keep passwords.
:::

## What a token caller cannot do

A token has no member behind it, so the routes about a member are not for it:

- `GET /api/users/me` answers `{ user: null }`.
- The sessions list and sign-outs answer 400.
- The in-app assistant needs a member's own sign-in.

## The session cookie

Signing in at `/login` sets an httpOnly `session` cookie. Every route accepts it as well as the token. A session lasts 30 days by default (Settings › Sign-in & security) and ends after 7 days idle.

## Routes without a sign-in

Only sign-in, setup, recovery, health and the API document answer without one: `/api/health`, `/api/setup`, `/api/recovery`, `/api/session` and its children, `/api/openapi.json` and `/api/docs`.

## The demo

The public demo is read-only: every method but `GET` and `HEAD` answers 403, apart from sign-in and two previews that write nothing.
