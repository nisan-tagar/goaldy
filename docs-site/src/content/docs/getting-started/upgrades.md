---
title: Upgrades
description: Pin a version, move to a new one, and what Recovery is when a release changes the database format.
sidebar: { order: 5 }
sources: [public:docs/quickstart.md, public:docs/plugins/install.md, closed:docs/areas/platform/deploy.md, closed:docs/areas/platform/recovery.md]
verified: v13.0.0
---

Take a backup first: [Off-site copy](../backups/#off-site-copy).

## Pin a version

`ghcr.io/nisan-tagar/goaldy:latest` follows every release. To stay on one, replace `latest` with a tag from [Releases](https://github.com/nisan-tagar/goaldy/releases). Each release's notes say what changed.

## Move to a new version

With Compose:

```bash
docker compose pull && docker compose up -d
```

With `docker run`: stop and remove the `goaldy` container, then run the [install command](../install/#one-command) again with the new tag. The volume keeps the ledger.

## Recovery

When a release changes the database's format, its first boot opens `/recovery` instead of the app. Nothing is converted in place and nothing is deleted.

1. The screen names the file and both versions.
2. Enter the recovery token. The server prints it to its log once, as it prints the setup token:

   ```bash
   docker compose logs goaldy | grep -A1 "Recovery token"
   ```

   With `docker run`, read `docker logs goaldy` the same way.
3. Choose one:
   - **Keep everything**: members, settings and the whole ledger. The usual choice.
   - **Keep members and settings**: the same without the ledger; restore a backup or import afterwards.
   - **Start fresh**: nothing; next comes `/setup`.

The old file stays beside the new one, renamed `goaldy.v<old>-incompatible-<timestamp>.db`. Everyone signs in again. Undo history and import history are not carried.

:::note[Going back]
Stop the container, `mv` the renamed file back to `goaldy.db` in the volume, and run the previous image tag.
:::

## With plugins or the browser layer

`docker compose pull` updates the plugin host with Goaldy. The browser layer is built on your machine, so rebuild it after every update: [The browser layer](../browser-layer/).
