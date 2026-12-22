---
title: Security
description: TLS with a reverse proxy, two-factor authentication and its key, and what to do when locked out.
sidebar: { order: 6 }
sources: [public:docs/quickstart.md, public:docker-compose.yml, closed:docs/areas/platform/auth.md]
verified: v13.0.0
---

## Putting it on the internet

Never publish port 3000 directly. Plain HTTP sends passwords, the session cookie and two-factor codes in the clear. Put a reverse proxy that terminates TLS in front:

1. Change the port mapping to `127.0.0.1:3000:3000` (`-p 127.0.0.1:3000:3000` with `docker run`).
2. Point the proxy at it. With [Caddy](https://caddyserver.com/) that is two lines:

   ```
   goaldy.example.com {
       reverse_proxy localhost:3000
   }
   ```

3. Keep `NODE_ENV=production`, which the image sets. It makes the session cookie HTTPS-only.

Goaldy sends its own security headers. The proxy is the one piece that comes from you.

## Two-factor authentication

Two-factor needs a key that encrypts its secrets at rest. Without it, turning two-factor on is refused rather than stored in the clear. Make a 32-byte key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

- With `docker run`: add `-e MFA_ENCRYPTION_KEY=...` to the install command.
- With Compose: set `MFA_ENCRYPTION_KEY` in `.env`; `docker-compose.yml` already passes it.

Then each member turns it on in Settings › Sign-in & security: scan the code, confirm one code, and keep the 10 recovery codes, shown once.

## Locked out

- Ask another signed-in member to reset your password from Settings › Members.
- With only one member, set `GOALDY_RESET_PASSWORD=<new password>` in the environment and restart. It is applied once per value. Remove it afterwards.
- With email delivery set up (Settings › Email delivery), the sign-in page offers Forgot password.
