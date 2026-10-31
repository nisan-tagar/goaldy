# Quickstart

Goaldy is one container that owns one SQLite file. This page is everything an operator
needs: install, first sign-in, backups, recovery, and what to do before exposing it to the
internet.

## Install

```bash
git clone https://github.com/nisan-tagar/goaldy.git && cd goaldy
docker compose up -d
docker compose logs goaldy | grep -A1 "Setup token"
```

Open http://localhost:3000/setup, enter the token, name the household and create the first
member. There is no default password. The first boot also prints an **API token** for
integrations; rotate it any time in Settings › API & MCP.

Every later member is invited from Settings › Members by a signed-in member.

## Pin a version

`docker-compose.yml` runs `ghcr.io/nisan-tagar/goaldy:latest`. To stay on a version,
replace `latest` with a tag from [Releases](https://github.com/nisan-tagar/goaldy/releases),
for example `v11.0.0`, and run `docker compose pull && docker compose up -d` when you choose
to move.

## Try it without installing

The read-only demo at https://goaldy-latest-1.onrender.com runs the same image with a
hand-written ledger (sign in as `demo@goaldy.app`, password `demo`). It sleeps when idle, so
the first visit takes about 40 seconds.

## Backups

Goaldy writes a daily gzipped backup to a folder inside the container and lists them in
Settings › Backups with download and one-click restore. The simplest off-site copy is the
file itself:

```bash
docker compose cp goaldy:/data/goaldy.db ./goaldy-backup.db
```

The file contains password hashes and the hashed API token; treat it as sensitive. Restore
is byte-identical: Settings › Backups › Restore, or replace the file and restart.

## Two-factor authentication

Set `MFA_ENCRYPTION_KEY` in `docker-compose.yml` (a 32-byte key, base64) before enabling
two-factor authentication for a member; without it enrolment is refused rather than stored
in the clear.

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

1. Change the port mapping to `127.0.0.1:3000:3000`.
2. Point the proxy at it. With [Caddy](https://caddyserver.com/) that is two lines:

   ```
   goaldy.example.com {
       reverse_proxy localhost:3000
   }
   ```

3. Keep `NODE_ENV=production` (the compose file sets it); it makes the session cookie
   HTTPS-only.

Goaldy ships its own security headers; the proxy is the one piece that has to come from
your infrastructure.

## Getting data in

The importer takes CSV, Excel, JSON and QIF with a mapping step that remembers each file
format; the ingest API (`POST /api/transactions`, documented at `/api/docs`) takes rows from
anything you script; everything else is typed in. A plugin runner with bank and valuation
feeds is being built in this repository; see the README.

## Something is wrong

[Open an issue](https://github.com/nisan-tagar/goaldy/issues/new/choose). Keep your ledger
out of it: no account names, balances or transactions. An invented example with the same
shape is enough.
