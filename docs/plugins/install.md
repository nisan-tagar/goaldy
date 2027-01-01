# Plugins in your Goaldy

Plugins bring data from banks and brokers into Goaldy. They run in a second container, the
plugin host, next to Goaldy, never inside it. It is off until you switch it on.

## Switch it on

In the folder that holds `docker-compose.yml` (a folder of its own: not a clone of this
repository, whose `plugins/` holds plugin sources):

```bash
openssl rand -hex 32            # prints a key
mkdir plugins && chmod 755 plugins
```

Add two lines to `.env` beside `docker-compose.yml`, the key in the second:

```
COMPOSE_PROFILES=plugins
GOALDY_PLUGIN_HOST_KEY=<the key>
```

Then `docker compose up -d`. Goaldy restarts with the key and the plugin host starts. With the
profile in `.env`, every ordinary command (`pull`, `up`, `restart`, `down`) includes the host.
Last, turn on the Plugins switch in Settings › Plugins: until you do, Goaldy turns the host away.

- **The plugins folder** must be yours and writable by you only. The host refuses a folder others
  can write (a `002` umask makes one), one it cannot list (`077`), and one root owns, which Docker
  makes when the folder is missing. As root on the server: `chown 1000:1000 plugins` (any user but
  root).
- **Rootless Docker, Podman and userns-remap are not supported**: the folder appears to the host
  as root's, and the host refuses it.
- **The first release with plugins** changes the database's format: its first boot opens
  `/recovery`. Choose Keep everything; the release notes say how to go back.

## Install a plugin

Settings › Plugins lists the plugins published here. Installing shows what the plugin may write,
its settings and whether it needs a browser; you approve that, then add a connection with your
sign-in and choose which Goaldy account each provider account fills, and from which date.
Updates install only when you say so, unless you switch on Update automatically for that plugin;
an update that asks for something new always waits for you.

## A plugin that needs a browser

Some providers have no API, so their plugin drives a browser. Goaldy publishes no image with a
browser: you build a layer with Chromium on the released host image. Download
[`docker-compose.browser.yml`](../../docker-compose.browser.yml) and the
[`browser/`](../../browser) folder (`Dockerfile`, `policy.json`) beside `docker-compose.yml`,
add one line to `.env`:

```
COMPOSE_FILE=docker-compose.yml:docker-compose.browser.yml
```

and build and start it:

```bash
docker compose -f docker-compose.yml pull plugin-host   # the released host
docker compose build --no-cache plugin-host             # the browser on it
docker compose up -d plugin-host
```

Run the same three after every update: `docker compose pull` leaves this local image as it was,
and `--no-cache` takes Debian's newest Chromium. The host's security settings stay those of
`docker-compose.yml`.

## Limits

The host's container is capped at 1536 MiB and 512 processes, and one job (the plugin and its
browser together) at the container's limit less 384 MiB. To change them, in `.env`:

```
GOALDY_PLUGIN_HOST_MEMORY=2g        # a size
GOALDY_PLUGIN_HOST_PIDS=512         # a whole number
GOALDY_PLUGIN_JOB_MEMORY=1600m      # at least 128m, and 128m below the host's
```

Any other kind of value breaks every `docker compose` command.

## A plugin from a folder

A folder you put in `plugins/` yourself (`goaldy-plugin build --out plugins/<id>`, then
`docker compose restart plugin-host`) shows as From a folder, disabled until you approve it. No
review stands behind it: install one only if you trust whoever wrote it.

## Switch it off

1. Remove each plugin in Settings › Plugins, so its scheduled syncs stop.
2. `docker compose rm -sf plugin-host`.
3. In `.env`, empty `GOALDY_PLUGIN_HOST_KEY` and delete `COMPOSE_PROFILES=plugins`.
4. `docker compose up -d`: Goaldy restarts without the key and closes the socket.

## What a plugin can reach

Its own user in its own container, on a network without Goaldy. It holds no credential for
Goaldy: its writes go through the host, only to the accounts you connected, only with the
permissions you approved. It can reach the internet, and, like any program on your machine, a
port Goaldy publishes, where it has no credential. Every published plugin is reviewed before it
is listed: [review.md](review.md).
