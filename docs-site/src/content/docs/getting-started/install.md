---
title: Install
description: Run Goaldy with one docker run command, or with Compose, and find where its data lives.
sidebar: { order: 1 }
sources: [public:docs/quickstart.md, public:docker-compose.yml, public:README.md]
verified: v13.0.0
---

Goaldy is one container that owns one SQLite file. You need Docker on a laptop, a NAS or a small server.

## One command

```bash
docker run -d --name goaldy -p 3000:3000 \
  -v goaldy-data:/data --restart unless-stopped \
  ghcr.io/nisan-tagar/goaldy:latest
docker logs goaldy | grep -A1 "Setup token"
```

Open `http://localhost:3000/setup` and enter the token the second command prints. Then [First boot](../first-boot/).

## With Compose

[`docker-compose.yml`](https://github.com/nisan-tagar/goaldy/blob/main/docker-compose.yml) is the same container with the port, the volume and the optional two-factor key written down. Save it in a folder of its own, next to a `.env` if you use one, then:

```bash
docker compose up -d
docker compose logs goaldy | grep -A1 "Setup token"
```

Nothing here needs the repository cloned; the file is the only download. Plugins later use a `plugins/` folder beside it.

## Where the data lives

The ledger lives in the named volume `goaldy-data`, mounted at `/data`. Remove and recreate the container as often as you like: the volume keeps the ledger. Daily backups go to the same volume, so copy one off the machine too: [Backups](../backups/).

## Pin a version

Both commands run `ghcr.io/nisan-tagar/goaldy:latest`. To stay on one version, replace `latest` with a tag from [Releases](https://github.com/nisan-tagar/goaldy/releases). Moving later: [Upgrades](../upgrades/).

## Before the internet sees it

`3000:3000` is right for a laptop or a home network. If the machine is reachable from the internet, put TLS in front first: [Security](../security/).

:::note[Try it without installing]
The read-only demo at [goaldy-latest-1.onrender.com](https://goaldy-latest-1.onrender.com) runs the same image with an invented ledger. Sign in as `demo@goaldy.app`, password `demo`. It sleeps when idle, so the first visit takes about 40 seconds.
:::
