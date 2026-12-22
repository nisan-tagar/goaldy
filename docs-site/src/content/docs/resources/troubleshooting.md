---
title: Troubleshooting
description: The setup token not shown, Recovery on boot, a refused plugins folder, the sleeping demo.
sidebar: { order: 2 }
sources: [public:docs/quickstart.md, public:docs/plugins/install.md, closed:docs/areas/platform/auth.md, closed:docs/areas/platform/recovery.md]
verified: v13.0.0
---

## The setup token is not shown

The token is printed when the server first gets ready, once per start, and only while no member exists. Read it again:

```bash
docker logs goaldy | grep -A1 "Setup token"
```

```bash
docker compose logs goaldy | grep -A1 "Setup token"
```

- **Nothing printed yet:** open `http://localhost:3000/setup` once, then read the log again. The first request is what makes the server ready.
- **An older token is refused:** every start makes a new one. Use the newest line.
- **A member already exists:** there is no setup token any more. Sign in at `/login`. Locked out: [Locked out](/goaldy/docs/getting-started/security/#locked-out).

## Every page opens /recovery

The database was written by another version of Goaldy, usually after an upgrade to a release that changed its format. Nothing has been changed or deleted. Read the recovery token:

```bash
docker compose logs goaldy | grep -A1 "Recovery token"
```

With `docker run`, read `docker logs goaldy` the same way. Then choose **Keep everything**. The whole flow, and the way back, is on [Upgrades](/goaldy/docs/getting-started/upgrades/#recovery).

:::note[A card is greyed out]
An option that cannot carry your data says why, naming what does not fit. The first option that can is chosen for you.
:::

## The plugin host refuses its folder

The plugins folder must be yours and writable by you only. The host refuses a folder:

- others can write (a `002` umask makes one);
- it cannot list (`077`);
- that root owns, which Docker makes when the folder is missing. As root on the server, give it to your user: `chown 1000:1000 plugins` (any user but root).

Rootless Docker, Podman and userns-remap are not supported: the folder looks like root's to the host, and the host refuses it. See [The plugin host](/goaldy/docs/getting-started/plugin-host/).

## The demo takes long to open

The [public demo](https://goaldy-latest-1.onrender.com) sleeps when nobody uses it. The first visit takes about 40 seconds. It is read-only: sign in as `demo@goaldy.app` with the password `demo`.

## Something else

[Report an issue](/goaldy/docs/resources/report-an-issue/).
