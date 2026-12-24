---
name: goaldy-install
description: Use when someone wants Goaldy running on their own machine with Docker, or wants to upgrade, back up, add the plugin host or the browser layer, or fix an install that does not start - takes them from nothing to a healthy Goaldy, secrets generated safely, data volume never touched.
---

# Install Goaldy

You are installing Goaldy, a self-hosted household finance app: one container
(`ghcr.io/nisan-tagar/goaldy`) that owns one SQLite file in the Docker volume `goaldy-data`,
mounted at `/data`. The person's guides are `docs/quickstart.md`, `docs/plugins/install.md` and
the Getting started pages of https://nisan-tagar.github.io/goaldy/docs/. When this skill and
those disagree, those win: say so and follow them.

## Never

- Never delete or recreate a data volume: no `docker volume rm`, no `docker compose down -v`, no
  `docker system prune --volumes`. The ledger lives there. Removing a *container* keeps the
  volume, but ask first anyway.
- Never print, paste or repeat a secret in chat: not `MFA_ENCRYPTION_KEY`, not
  `GOALDY_PLUGIN_HOST_KEY`, not the API token. Generate them straight into `.env`.
- Never commit `.env` or a copy of `goaldy.db`, and never put them in a repository.
- Never run Goaldy from inside a clone of the goaldy repository: its `plugins/` holds plugin
  sources and would collide with the plugins folder. Use a folder of its own.
- Never publish port 3000 to the internet without TLS in front (step 7).
- Ask before stopping, removing or replacing a container, restoring a backup, or choosing on
  `/recovery`.

## 1. Prerequisites

```bash
docker --version
docker compose version
```

Docker must run, with Compose v2 (`docker compose`): the plugin host needs Compose. Ask:

1. Where Goaldy should live (a folder such as `~/goaldy`), and whether this machine is reachable
   from the internet or only from the home network.
2. Plugins (bank and broker sync) now, later or never. They need rootful Docker: rootless
   Docker, Podman and userns-remap are not supported. Ask which they run.
3. `latest` or a pinned version. App releases are tagged `vX.Y.Z`
   (`gh release list --repo nisan-tagar/goaldy`; `<id>-<version>` entries are plugins).

Port 3000 must be free (`docker ps` shows what publishes it). If it is taken, ask before
changing the host side of the mapping (`"3001:3000"`); `localhost:3000` below then changes too.

## 2. The folder and the compose file

```bash
mkdir -p ~/goaldy && cd ~/goaldy          # the folder they chose
curl -fsSLO https://raw.githubusercontent.com/nisan-tagar/goaldy/main/docker-compose.yml
```

The file is the only download (the README's `docker run` command is the same container, but
plugins need Compose). To pin, replace `latest` in its `image:` line with the tag. Reachable
from the internet: change `"3000:3000"` to `"127.0.0.1:3000:3000"` now (step 7).

## 3. Secrets in `.env`

`MFA_ENCRYPTION_KEY` is optional but recommended: without it two-factor is refused, and a plugin
connection that stores a password or token cannot be saved. Generate it into `.env` without it
ever reaching the screen:

```bash
touch .env && chmod 600 .env
printf 'MFA_ENCRYPTION_KEY=%s\n' "$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")" >> .env
grep -c '^MFA_ENCRYPTION_KEY=.\+' .env     # 1 means set; never cat the file
```

The generator needs Node on the host. Without Node, tell the person and let them generate a
32-byte base64 key their own way; do not invent another command for them. Tell them to keep a
copy of `.env` with their passwords: without the same key, what it encrypted cannot be read.

## 4. Start

```bash
docker compose up -d
docker compose ps
curl -fsS -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/health   # 200 when up
```

`/api/health` needs no sign-in; give it a few seconds after `up` before calling it a failure.

## 5. First run: `/setup`

Ask the person to run this in their own terminal, so the one-time token goes to them, not
through chat (with `docker run`: `docker logs goaldy | grep -A1 "Setup token"`):

```bash
docker compose logs goaldy | grep -A1 "Setup token"
```

Then they open `http://localhost:3000/setup`:

1. **Server token**: the setup token.
2. **Household**: a name and the **base currency**, the one every report converts to.
3. **Your account**: name, email, a password that passes its two rules.

The first boot also prints an **API token** to the log, once. Tell them to save it in their
password manager; they can rotate it any time in Settings › API & MCP (the new one is shown
once too). It has the same access as a member.

**Verify**: `/api/health` answers 200, they can sign in at `http://localhost:3000/login`, and
Settings › Backups shows a backup (a new install backs up at once; "Not protected" means none).
Then hand over to the `goaldy-onboarding` skill.

## 6. Backups, and upgrading

Daily backups run at 03:00 in the household's time zone, keep 14 by default, and live in
`/data/backups` on the same volume as the ledger: one lost disk loses both. Before any upgrade,
take a copy off the volume:

- In the app: Settings › Backups › **Back up now**, then **Download**.
- Or the whole file, which also holds password hashes and the hashed API token: keep it like a
  password. The container is `goaldy` with `docker run`; with Compose use the name `docker compose ps` shows:

```bash
docker cp goaldy:/data/goaldy.db ./goaldy-backup.db
```

Upgrade, after the backup and after reading the release notes for the target version:

```bash
docker compose pull && docker compose up -d
```

With `docker run`: ask, then stop and remove the `goaldy` container and run the README's install
command again with the new tag; the volume keeps the ledger. With the browser layer, rebuild it
after every update (step 9).

**Recovery.** When a release changes the database format, the first boot opens `/recovery`
instead of the app. Nothing is converted or deleted. The person reads the token:

```bash
docker compose logs goaldy | grep -A1 "Recovery token"
```

and usually chooses **Keep everything**. Ask before they pick another option. The old file
stays beside the new one as `goaldy.v<old>-incompatible-<timestamp>.db`; the way back is to
stop the container, `mv` that file back to `goaldy.db` in the volume and run the previous tag.

## 7. Before the internet sees it

Map the port to `127.0.0.1:3000:3000` and put a reverse proxy that terminates TLS in front
(Getting started › Security has a two-line Caddy example). Keep `NODE_ENV=production`.

## 8. Optional: the plugin host

Plugins run in a second container, the plugin host, never inside Goaldy. It must run **on the
same machine, in the same Compose project**: it reaches Goaldy only through the shared Docker
volume `goaldy-plugins-socket`, not over the network, and it never mounts `goaldy-data`. In the
folder that holds `docker-compose.yml`:

```bash
mkdir plugins && chmod 755 plugins
printf 'COMPOSE_PROFILES=plugins\nGOALDY_PLUGIN_HOST_KEY=%s\n' "$(openssl rand -hex 32)" >> .env
docker compose up -d
```

Make `plugins/` yourself before the first `up`: Docker would make a missing one as root, and the
host refuses that. Goaldy restarts with the key and the host starts; with the profile in `.env`,
every `pull`, `up`, `restart` and `down` includes it. The first release with plugins changes
the database format: expect `/recovery` (step 6).

Verify: `docker compose ps` shows `plugin-host` running, and Settings › Plugins shows the plugin
host. `docker compose logs plugin-host` says why it is not. Installing a plugin is onboarding.

Limits, only if a job runs out of memory, in `.env`: `GOALDY_PLUGIN_HOST_MEMORY` (a size,
default `1536m`), `GOALDY_PLUGIN_HOST_PIDS` (a whole number, default `512`),
`GOALDY_PLUGIN_JOB_MEMORY` (at least `128m`, `128m` below the host's). Another kind of value
breaks every `docker compose` command.

Switch it off: remove each plugin in Settings › Plugins, `docker compose rm -sf plugin-host`,
empty `GOALDY_PLUGIN_HOST_KEY` and delete `COMPOSE_PROFILES=plugins` in `.env`, `docker compose up -d`.

## 9. Optional: the browser layer

Only for a plugin whose page says it needs a browser (the Interactive Brokers plugin does not).
Beside `docker-compose.yml`:

```bash
curl -fsSLO https://raw.githubusercontent.com/nisan-tagar/goaldy/main/docker-compose.browser.yml
curl -fsSL --create-dirs -o browser/Dockerfile https://raw.githubusercontent.com/nisan-tagar/goaldy/main/browser/Dockerfile
curl -fsSL --create-dirs -o browser/policy.json https://raw.githubusercontent.com/nisan-tagar/goaldy/main/browser/policy.json
echo 'COMPOSE_FILE=docker-compose.yml:docker-compose.browser.yml' >> .env
docker compose -f docker-compose.yml pull plugin-host   # the released host
docker compose build --no-cache plugin-host             # the browser on it
docker compose up -d plugin-host
```

Run the last three again after every update: `docker compose pull` leaves this image as it was.

## Troubleshooting

| Symptom | What to do |
|---|---|
| No "Setup token" line | Open `http://localhost:3000/setup` once (the first request makes the server ready), then read the log again |
| The token is refused | Every start makes a new one: use the newest line |
| No token at all, a member exists | Setup is done: sign in at `/login` |
| Locked out, one member | Set `GOALDY_RESET_PASSWORD=<new password>` in the container's environment (with Compose, under the `goaldy` service's `environment:`: the file passes only what it lists), restart, then remove it (applied once per value). With several members, another resets it in Settings › Members |
| Every page opens `/recovery` | The database is from another version: step 6, **Keep everything** |
| The API answers 503 | Not ready yet, the database needs Recovery, or two-factor was asked for without `MFA_ENCRYPTION_KEY` |
| Two-factor or saving a plugin sign-in is refused | `MFA_ENCRYPTION_KEY` is not set: step 3, then `docker compose up -d` |
| The plugin host exits | `GOALDY_PLUGIN_HOST_KEY` is unset for it: check `.env` with `grep -c`, not `cat` |
| The host refuses its folder | Others can write it (a `002` umask), it cannot list it (`077`), or root owns it: as root, `chown 1000:1000 plugins` (any user but root). Rootless Docker, Podman and userns-remap are not supported |
| Every `docker compose` command fails after editing `.env` | A limit has the wrong kind of value: step 8 |

Anything else: the person's own data stays out of it; use the `goaldy-issue-report` skill.
