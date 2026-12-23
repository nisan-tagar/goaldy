---
title: Using plugins
description: Browse, install and approve a plugin, connect accounts, sync, update and remove.
sidebar: { order: 3 }
sources: [public:docs/plugins/install.md]
verified: v13.1.0
---

Everything happens in **Settings › Plugins**. It shows the plugin host, lists the plugins you have installed, and is where you browse the catalogue. Plugins stay off until [the plugin host](/goaldy/docs/getting-started/plugin-host/) is switched on.

## Browse

Browse lists the plugins published in this repository. Search matches every word you type, in any order, across a plugin's name, author, description and keywords.

Each plugin opens as a page with three tabs:

- **Details**: the plugin's own guide, in Hebrew when the plugin ships one.
- **Permissions**: in plain words, what the plugin can do and what it never can, with the sites it calls.
- **Changelog**: each version, with its date.

## Install and approve

Installing shows what the plugin may write, its settings and whether it needs [the browser layer](/goaldy/docs/getting-started/browser-layer/). You approve that before it installs. A plugin you put in `plugins/` yourself shows as From a folder, disabled until you approve it: no review stands behind it.

## Connect

A connection is one sign-in at the provider. Its form opens with the plugin's "Before you connect" steps, and each field has a line of help. A sign-in (a password or a token) is stored only encrypted, so saving one needs `MFA_ENCRYPTION_KEY` set: see [Security](/goaldy/docs/getting-started/security/#two-factor-authentication).

Check connection tests the sign-in, then lists the provider's accounts. For each one, choose:

- the Goaldy account it fills, or leave it out;
- History from, the first day it syncs (by default, the day after the account's latest row);
- what it syncs, where the plugin offers a choice.

One Goaldy account is filled by one provider account at most. Saving starts no sync.

## Sync

The first sync of an account is the one you start, with **Sync now**. After that, a connection syncs on its schedule: daily unless you change it, never more often than the plugin allows, or only by hand.

Each sync ends as Synced, Synced with warnings, or Failed. Warnings and errors are shown in the household's language and name the rows they are about. A connection can be paused: no sync is scheduled and Sync now is refused until you resume it.

## Update

Updates install only when you say so, unless you switch on Update automatically for that plugin. The update prompt lists any new permission first, then what changed since your version. An update that asks for something new always waits for you.

## Remove

Removing a plugin removes its connections, sign-ins and links at once. The rows it wrote stay in your ledger.
