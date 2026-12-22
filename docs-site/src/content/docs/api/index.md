---
title: API
description: Tokens, conventions, the reference and MCP.
sidebar: { label: Overview, order: 1 }
sources: [closed:docs/areas/platform/api.md, closed:docs/areas/ai/mcp.md]
verified: v13.0.0
---

The app and your scripts call the same REST API. Every route is under `/api` on your own Goaldy.

- [Authentication](/goaldy/docs/api/authentication/): the API token and how to send it.
- [Conventions](/goaldy/docs/api/conventions/): list and error shapes, status codes, dates, currencies, replays.
- [Reference](/goaldy/docs/api/reference/): every route, generated from the API document of the release.
- [MCP](/goaldy/docs/api/mcp/): point an agent at your Goaldy.

Your own Goaldy also serves the document at `/api/openapi.json` and a browsable reference at `/api/docs`. Neither needs a sign-in.

:::note[What can change]
Only the plugin contract is kept stable between releases. The rest of the API can change at any release; each release's notes say what changed.
:::
