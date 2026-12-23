---
title: Plugins
description: What a plugin is, where it runs, and the two kinds you can install.
sidebar: { label: Overview, order: 1 }
sources: [public:README.md, public:docs/plugins/install.md, public:docs/plugins/authoring.md]
verified: v13.1.0
---

A plugin brings data from one provider, such as a bank, a broker or a pension fund, into Goaldy on a schedule. It is one JavaScript file that the plugin host runs once per job: to check a sign-in, to list the provider's accounts, or to sync.

## Where it runs

In a second container, the plugin host, next to Goaldy and never inside it. The host is off until you switch it on: [The plugin host](../getting-started/plugin-host/).

- Each plugin runs as its own user, on a network without Goaldy.
- It holds no credential for Goaldy. Its writes go through the host, only to the accounts you connected, only with the permissions you approved.
- It can reach the internet and, like any program on your machine, a port Goaldy publishes, where it has no credential.

What the host stops on its own, and what only review stops: [Reviewing a plugin](review/#what-the-host-stops-anyway-and-what-only-review-stops).

Goaldy itself connects to no bank, broker or aggregator. Each plugin is how one provider is synced, and only once you install and connect it.

## Two kinds

- **Official.** Settings › Plugins lists the plugins published in this repository. Each is reviewed before it is merged: [Reviewing a plugin](review/). Published so far: [Interactive Brokers](ibkr/).
- **From a folder.** A folder you put in `plugins/` yourself shows as From a folder, disabled until you approve it. No review stands behind it: install one only if you trust whoever wrote it.

## Install one

Installing shows what the plugin may write, its settings and whether it needs a browser. You approve that, then add a connection with your sign-in and choose which Goaldy account each provider account fills, and from which date. A plugin that needs a browser needs [the browser layer](../getting-started/browser-layer/).

Updates install only when you say so, unless you switch on Update automatically for that plugin. An update that asks for something new always waits for you. Step by step: [Using plugins](using/).

## Write one

Start from [`plugins/_template`](https://github.com/nisan-tagar/goaldy/tree/main/plugins/_template): [Writing a plugin](writing/).
