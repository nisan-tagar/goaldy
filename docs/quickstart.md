# Quickstart

Goaldy is one container that owns one SQLite file. This page is everything an operator
needs: install, first sign-in, backups, recovery, and what to do before exposing it to the
internet.

## Install

One command pulls the released image and starts it. The ledger lives in the named
volume `goaldy-data`, so the container can be removed and recreated without losing it.

```bash
docker run -d --name goaldy -p 3000:3000 \
  -v goaldy-data:/data --restart unless-stopped \
  ghcr.io/nisan-tagar/goaldy:latest
docker logs goaldy | grep -A1 "Setup token"
```

Open http://localhost:3000/setup, enter the token, name the household and create the first
member. There is no default password. The first boot also prints an **API token** for
integrations; rotate it any time in Settings › API & MCP.

Every later member is invited from Settings › Members by a signed-in member.

### With Compose instead

[`docker-compose.yml`](../docker-compose.yml) is the same container with the port, the
volume and the optional two-factor key written down, which is easier to keep in a NAS or a
server's config folder. Save it next to a `.env` if you use one, then:

```bash
docker compose up -d
docker compose logs goaldy | grep -A1 "Setup token"
```

Nothing here needs the repository cloned; the file is the only thing to download. Keep it in a
folder of its own: plugins use a `plugins/` folder beside it.

## Pin a version

Both commands above run `ghcr.io/nisan-tagar/goaldy:latest`. To stay on a version,
replace `latest` with a tag from [Releases](https://github.com/nisan-tagar/goaldy/releases),
for example `v12.0.0`. To move later, pull the new tag and recreate the container: with
`docker run`, stop and remove `goaldy` and run the same command again (the volume keeps
the ledger); with Compose, `docker compose pull && docker compose up -d`.

## When a release changes the database

A release that changes the database's format says so in its notes. Its first boot opens
`/recovery` instead of the app; nothing is converted in place and nothing is deleted. The
screen asks for a recovery token, printed to the log once:

```bash
docker compose logs goaldy | grep -A1 "Recovery token"
```

With `docker run`, read `docker logs goaldy` the same way. Choose **Keep everything** to carry
members, settings and the whole ledger. The old file is kept beside the new one as
`goaldy.v<old>-incompatible-<timestamp>.db`. The way back: stop the container, `mv` that file
back to `goaldy.db` in the volume, and run the previous image tag.

## Try it without installing

The read-only demo at https://goaldy-latest-1.onrender.com runs the same image with a
hand-written ledger (sign in as `demo@goaldy.app`, password `demo`). It sleeps when idle, so
the first visit takes about 40 seconds.

## Backups

Goaldy writes a daily gzipped backup to a folder inside the container and lists them in
Settings › Backups with download and one-click restore. The simplest off-site copy is the
file itself:

```bash
docker cp goaldy:/data/goaldy.db ./goaldy-backup.db
```

The file contains password hashes and the hashed API token; treat it as sensitive. Restore
is byte-identical: Settings › Backups › Restore, or replace the file and restart.

## Two-factor authentication

Set the `MFA_ENCRYPTION_KEY` environment variable (a 32-byte key, base64) before enabling
two-factor authentication for a member; without it enrolment is refused rather than stored
in the clear. With `docker run` that is `-e MFA_ENCRYPTION_KEY=...` on the command above;
with Compose it is the line already in `docker-compose.yml`.

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## Locked out

Ask another signed-in member to reset your password from Settings › Members. With one
member only, set `GOALDY_RESET_PASSWORD=<new password>` in the environment and restart; it
is applied once per value. Remove it afterwards.

## Putting it on the internet

Do not publish port 3000 directly. Plaintext HTTP sends your password, session cookie and
two-factor codes in the clear. Put a reverse proxy that terminates TLS in front of it:

1. Change the port mapping to `127.0.0.1:3000:3000` (`-p 127.0.0.1:3000:3000` with `docker run`).
2. Point the proxy at it. With [Caddy](https://caddyserver.com/) that is two lines:

   ```
   goaldy.example.com {
       reverse_proxy localhost:3000
   }
   ```

3. Keep `NODE_ENV=production`, which the image sets; it makes the session cookie
   HTTPS-only.

Goaldy ships its own security headers; the proxy is the one piece that has to come from
your infrastructure.

## Getting data in

The importer takes CSV, Excel, JSON and QIF with a mapping step that remembers each file
format; the ingest API (`POST /api/transactions`, documented at `/api/docs`) takes rows from
anything you script; everything else is typed in. Plugins sync bank and broker data on a
schedule, in a second container that is off until you switch it on:
[Plugins in your Goaldy](plugins/install.md).

## Something is wrong

[Open an issue](https://github.com/nisan-tagar/goaldy/issues/new/choose). Keep your ledger
out of it: no account names, balances or transactions. An invented example with the same
shape is enough.
