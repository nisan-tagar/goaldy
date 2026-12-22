---
title: The plugin host
description: Switch the plugin host on and off, the plugins folder, and its limits.
sidebar: { order: 7 }
sources: [public:docs/plugins/install.md, public:docker-compose.yml]
verified: v13.0.0
---

Plugins run in a second container, the plugin host, next to Goaldy and never inside it. It is off until you switch it on. It needs the [Compose install](../install/#with-compose).

## Switch it on

In the folder that holds `docker-compose.yml` (a folder of its own, not a clone of the repository):

```bash
openssl rand -hex 32            # prints a key
mkdir plugins && chmod 755 plugins
```

Add two lines to `.env` beside `docker-compose.yml`, the key in the second:

```
COMPOSE_PROFILES=plugins
GOALDY_PLUGIN_HOST_KEY=<the key>
```

Then:

```bash
docker compose up -d
```

Goaldy restarts with the key and the plugin host starts. With the profile in `.env`, every ordinary command (`pull`, `up`, `restart`, `down`) includes the host.

## The plugins folder

It must be yours and writable by you only. The host refuses a folder:

- others can write (a `002` umask makes one);
- it cannot list (`077`);
- root owns, which Docker makes when the folder is missing. As root on the server: `chown 1000:1000 plugins` (any user but root).

:::caution
Rootless Docker, Podman and userns-remap are not supported. The folder appears to the host as root's, and the host refuses it.
:::

The first release with plugins changes the database's format: its first boot opens `/recovery`. Choose Keep everything ([Recovery](../upgrades/#recovery)).

## Limits

The host's container is capped at 1536 MiB and 512 processes, and one job (the plugin and its browser together) at the container's limit less 384 MiB. To change them, in `.env`:

```
GOALDY_PLUGIN_HOST_MEMORY=2g        # a size
GOALDY_PLUGIN_HOST_PIDS=512         # a whole number
GOALDY_PLUGIN_JOB_MEMORY=1600m      # at least 128m, and 128m below the host's
```

Any other kind of value breaks every `docker compose` command.

## Switch it off

1. Remove each plugin in Settings › Plugins, so its scheduled syncs stop.
2. `docker compose rm -sf plugin-host`.
3. In `.env`, empty `GOALDY_PLUGIN_HOST_KEY` and delete `COMPOSE_PROFILES=plugins`.
4. `docker compose up -d`: Goaldy restarts without the key and closes the socket.

Installing plugins and what they can reach: [Plugins](../../plugins/).
