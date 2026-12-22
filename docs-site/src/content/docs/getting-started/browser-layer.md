---
title: The browser layer
description: Build the browser layer for a plugin that needs a browser.
sidebar: { order: 8 }
sources: [public:docs/plugins/install.md, public:docker-compose.browser.yml, public:browser/Dockerfile]
verified: v13.0.0
---

Some providers have no API, so their plugin drives a browser. Goaldy publishes no image with a browser: you build a layer with Chromium on the released host image. It needs [the plugin host](../plugin-host/) switched on.

## Build it

Download [`docker-compose.browser.yml`](https://github.com/nisan-tagar/goaldy/blob/main/docker-compose.browser.yml) and the [`browser/`](https://github.com/nisan-tagar/goaldy/tree/main/browser) folder (`Dockerfile`, `policy.json`) beside `docker-compose.yml`. Add one line to `.env`:

```
COMPOSE_FILE=docker-compose.yml:docker-compose.browser.yml
```

Build and start it:

```bash
docker compose -f docker-compose.yml pull plugin-host   # the released host
docker compose build --no-cache plugin-host             # the browser on it
docker compose up -d plugin-host
```

## After every update

Run the same three commands. `docker compose pull` leaves this local image as it was, and `--no-cache` takes Debian's newest Chromium. The host's security settings stay those of `docker-compose.yml`.
