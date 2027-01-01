#!/usr/bin/env bash
# The plugin smoke test: the published Goaldy and plugin host images, run as docs/plugins/install.md
# tells a household to (docker-compose.yml with the `plugins` profile, the keys in .env, the
# browser layer built on the host image), with no way out to the internet, and:
#   1. every plugin the published catalogue lists, at its newest version, its release files
#      downloaded and checked against the catalogue: first on the lean host, where a plugin that
#      requires an ability the host lacks (the browser) must be listed as host_cannot_run and
#      refused, and every other one must install; then on the host with its browser layer, where
#      the rest install. Each installed plugin's main.js must be the released one, and a sign-in
#      with blank credentials must be refused by the plugin itself, in the host: which also proves
#      the host loaded and ran its main.js;
#   2. the sample, from a catalogue this run builds with scripts/build-catalogue.mjs and serves
#      itself, downloaded from the address Goaldy derives, as a published version is;
#   3. the sample again under another id, built into the plugins folder: From a folder.
# Each sample sync must write the sample's trade and value point, and Goaldy must say it completed.
#
# No sign-in ever reaches a bank or a broker: banks lock an account after failed sign-ins. Two
# guards, the first enough on its own: both of the project's networks are `internal`
# (compose.smoke.yml), checked before any sign-in is tried (the run stops otherwise), so nothing
# in the project reaches the internet; and the credentials are blank (a space), which a plugin
# refuses before it makes any call. Only the runner itself downloads: the images, the catalogue
# and the release files, from GitHub.
#
#   bash scripts/e2e/smoke.sh
#
# Environment: SMOKE_APP_IMAGE and SMOKE_HOST_IMAGE (default the :latest published images);
# SMOKE_PULL=0 uses local images as they are; SMOKE_BROWSER=0 skips the browser layer (a plugin
# that needs it is then only checked as refused on the lean host); SMOKE_CATALOGUE_URL the
# catalogue whose plugins are installed (default the published one; `none` installs only the
# sample); SMOKE_FAILURES=<file> appends each failed check's line to that file (the workflow's
# issue); SMOKE_SDK_TARBALL=<path> installs @goaldy/sdk from a packed tarball instead of npm (the
# local override before the SDK is published; never in CI). Needs docker with compose 2.24.4 or
# later, node 22.18 or later, npm and openssl. Publishes no port: every call goes from a client
# container on the project's network. Removes its project, its images and its folder when it ends.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
APP_IMAGE=${SMOKE_APP_IMAGE:-ghcr.io/nisan-tagar/goaldy:latest}
HOST_IMAGE=${SMOKE_HOST_IMAGE:-ghcr.io/nisan-tagar/goaldy-plugin-host:latest}
NODE_IMAGE=${SMOKE_NODE_IMAGE:-node:22-alpine}
CATALOGUE_URL=${SMOKE_CATALOGUE_URL:-https://nisan-tagar.github.io/goaldy/plugins.json}
RELEASES_BASE=https://github.com/nisan-tagar/goaldy/releases/download
P="goaldy-smoke-$$-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')"
BROWSER_IMAGE="goaldy-plugin-host:browser-$P"
T=$(mktemp -d "${TMPDIR:-/tmp}/goaldy-smoke.XXXXXX")
PASSES=0
FAILS=0

say() { printf '\n== %s\n' "$*"; }
pass() { PASSES=$((PASSES + 1)); printf 'PASS %s\n' "$1"; }
report() { if [ -n "${SMOKE_FAILURES:-}" ]; then printf '%s\n' "$1" | mask | head -c 600 >> "$SMOKE_FAILURES"; printf '\n' >> "$SMOKE_FAILURES"; fi; }
fail() {
  FAILS=$((FAILS + 1))
  local line; line="FAIL $1: $(printf '%s' "$2" | mask | head -c 400)"
  printf '%s\n' "$line"; report "$line"
}
# One line, then stop: a prerequisite the run cannot go on without.
stop() { printf '\nSMOKE CANNOT RUN: %s\n' "$*"; report "SMOKE CANNOT RUN: $*"; exit 1; }
expect_eq() { if [ "$2" = "$3" ]; then pass "$1"; else fail "$1" "expected '$3', got '$2'"; fi; }
expect_match() { if [[ "$2" =~ $3 ]]; then pass "$1"; else fail "$1" "expected /$3/, got '$2'"; fi; }
mask() { if [ -s "$T/mask.sed" ]; then sed -f "$T/mask.sed"; else cat; fi; }

for ref in "$APP_IMAGE" "$HOST_IMAGE" "$NODE_IMAGE"; do
  [[ "$ref" =~ ^[a-z0-9][a-z0-9._/:@-]*$ ]] || stop "not an image reference: $ref"
done
for tool in docker node npm openssl; do command -v "$tool" > /dev/null || stop "needs $tool on PATH"; done

DC=(docker compose -p "$P" --project-directory "$T/household" --env-file "$T/household/.env" -f "$T/household/docker-compose.yml")
dc() { timeout -k 10 "${DC_TIMEOUT:-180}" "${DC[@]}" -f "$HERE/compose.smoke.yml" "$@"; }

cleanup() {
  local code=$?
  set +e
  trap - EXIT INT TERM
  if [ -f "$T/household/.env" ]; then
    if [ "$FAILS" -gt 0 ] || [ "$code" -ne 0 ]; then
      printf '\n== Container logs (secrets masked), the last 80 lines\n'
      dc logs --no-color --tail 80 2>&1 | mask
    fi
    dc down -v --remove-orphans --timeout 20 > /dev/null 2>&1
  fi
  docker image rm "$BROWSER_IMAGE" > /dev/null 2>&1
  rm -rf "$T"
  printf '\n== Summary: %d passed, %d failed\n' "$PASSES" "$FAILS"
  if [ "$FAILS" -gt 0 ] || [ "$code" -ne 0 ]; then exit 1; fi
  exit 0
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# jget JSON EXPR: the JS expression EXPR over `d`; `<not json>` when it is not JSON.
jget() { J="$1" node -e 'let d; try { d = JSON.parse(process.env.J ?? "") } catch { process.stdout.write("<not json>"); process.exit(0) }
  try { const v = (0, eval)("(d) => (" + process.argv[1] + ")")(d); process.stdout.write(v == null ? "" : typeof v === "string" ? v : JSON.stringify(v)) } catch { process.stdout.write("<jget threw>") }' "$2"; }
# api METHOD PATH [token|none] [BODY]: sets STATUS and BODY.
api() {
  local out
  out=$(SMOKE_BODY="${4:-}" timeout 90 docker exec -i -e SMOKE_TOKEN -e SMOKE_BODY "$(dc ps -q client)" node /smoke/api.mjs "$1" "$2" "${3:-token}" < /dev/null 2>&1 || true)
  STATUS=${out%%$'\n'*}; BODY=${out#*$'\n'}
}
wait_until() { local until=$(( $(date +%s) + $1 )); shift; until "$@"; do [ "$(date +%s)" -ge "$until" ] && return 1; sleep 1; done; }
job_ended() { api GET "/api/plugin-jobs/$1"; JOB=$BODY; [ "$STATUS" = 200 ] && [[ ! "$(jget "$JOB" d.status)" =~ ^(queued|running)$ ]]; }
wait_job() { JOB='{}'; wait_until "$2" job_ended "$1" || true; }
host_connected() { api GET /api/plugin-host; [ "$STATUS" = 200 ] && [ "$(jget "$BODY" d.connected)" = true ]; }
discovered() { api GET "/api/plugin-connections/$1/accounts"; [[ "$(jget "$BODY" '(d.data ?? d).map((a) => a.externalId).join(",")')" == *"$2"* ]]; }

# ─── 1. The images ─────────────────────────────────────────────────────────────
say "Images (project $P)"
if [ "${SMOKE_PULL:-1}" != 0 ]; then
  for ref in "$APP_IMAGE" "$HOST_IMAGE"; do
    timeout 600 docker pull -q "$ref" > /dev/null 2>&1 || stop "$ref cannot be pulled: it is not published yet, or its package is private (docs/plugins/review.md, Owner prerequisites)."
  done
fi
for ref in "$APP_IMAGE" "$HOST_IMAGE"; do docker image inspect "$ref" > /dev/null 2>&1 || stop "$ref is not here: pull or build it first."; done
docker image inspect "$NODE_IMAGE" > /dev/null 2>&1 || timeout 300 docker pull -q "$NODE_IMAGE" > /dev/null

# ─── 2. The plugins: the sample, built as an author builds it ──────────────────
say "Build the sample"
mkdir -p "$T/src" "$T/build" "$T/releases" "$T/www/release" "$T/www/catalogue" "$T/tls" "$T/household"
cp -R "$ROOT/plugins/sample" "$T/src/sample"
rm -rf "$T/src/sample/node_modules" "$T/src/sample/dist"
PIN=$(jget "$(cat "$T/src/sample/package.json")" 'd.devDependencies["@goaldy/sdk"]')
if [ -n "${SMOKE_SDK_TARBALL:-}" ]; then
  [ -f "$SMOKE_SDK_TARBALL" ] || stop "SMOKE_SDK_TARBALL is not a file: $SMOKE_SDK_TARBALL"
  (cd "$T/src/sample" && npm install --no-save --no-package-lock --ignore-scripts --no-audit --no-fund "$SMOKE_SDK_TARBALL" > /dev/null)
elif [ "$PIN" = "0.0.0-unpublished" ]; then
  stop "@goaldy/sdk is not on npm yet: plugins/sample pins the placeholder (docs/plugins/authoring.md, The SDK on npm)."
else
  (cd "$T/src/sample" && npm ci --ignore-scripts --no-audit --no-fund > /dev/null)
fi
# From inside the folder, as CI builds: the bundle's path comments are relative to where it runs.
build() { (cd "$1" && node node_modules/@goaldy/sdk/bin/goaldy-plugin.js build . --out "$2" > /dev/null); }
build "$T/src/sample" "$T/build/sample" || stop "the sample does not build"
VERSION=$(jget "$(cat "$T/build/sample/manifest.json")" d.version)
PERMS=$(jget "$(cat "$T/build/sample/manifest.json")" 'JSON.stringify(d.permissions)')
# The same plugin under another id, for the From a folder install.
cp -R "$T/src/sample" "$T/src/sample-folder"
node -e 'const f = process.argv[1]; const m = JSON.parse(require("fs").readFileSync(f, "utf8")); m.id = "sample-folder"; m.name = "Sample from a folder"; require("fs").writeFileSync(f, JSON.stringify(m, null, 2))' "$T/src/sample-folder/manifest.json"
echo "built sample $VERSION, asking $PERMS"

# The scripts' one dependency, @goaldy/sdk: the same as the sample's.
if [ -n "${SMOKE_SDK_TARBALL:-}" ]; then
  (cd "$ROOT/scripts" && npm install --no-save --no-package-lock --ignore-scripts --no-audit --no-fund "$SMOKE_SDK_TARBALL" > /dev/null)
else
  (cd "$ROOT/scripts" && rm -f .npmrc && npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/ > /dev/null)
fi

# ─── 3. The published plugins: each one's newest version, as households get it ──
# From the catalogue, not from a list here: every plugin it lists, whatever it is. Each release's
# main.js and manifest.json must be the ones the catalogue lists; the plugin's files are the ones
# its manifest lists, under their release asset names. published.tsv: id, version, requires.
say "The published plugins"
: > "$T/published.tsv"
if [ "$CATALOGUE_URL" != none ]; then
  ROOT="$ROOT" timeout 600 node --input-type=module - "$CATALOGUE_URL" "$RELEASES_BASE" "$T/releases" "$T/published.tsv" <<'JS' || stop "the published plugins cannot be downloaded (above)"
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const { releaseAssetName } = await import(pathToFileURL(join(process.env.ROOT, 'scripts/lib/plugin-files.mjs')).href)
const [url, base, out, list] = process.argv.slice(2)
const sha = (b) => createHash('sha256').update(b).digest('hex')
const get = async (u) => {
  const r = await fetch(u, { signal: AbortSignal.timeout(60_000) })
  if (!r.ok) throw new Error(`${u} answered ${r.status}`)
  return Buffer.from(await r.arrayBuffer())
}
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/, VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, ASSET = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
try {
  const rows = []
  for (const p of JSON.parse((await get(url)).toString('utf8')).plugins ?? []) {
    const v = p.versions?.[0]
    const id = String(p.id ?? '').slice(0, 64), version = String(v?.manifest?.version ?? '')
    if (!ID.test(id) || !VERSION.test(version)) throw new Error(`the catalogue lists an entry that is not a plugin version: ${id}`)
    const tag = `${id}-${version}`, dir = join(out, tag)
    mkdirSync(dir, { recursive: true })
    const main = await get(`${base}/${tag}/main.js`), manifest = await get(`${base}/${tag}/manifest.json`)
    if (sha(main) !== v.sha256Main || sha(manifest) !== v.sha256Manifest) throw new Error(`${tag}: the release's main.js or manifest.json is not the one the catalogue lists`)
    writeFileSync(join(dir, 'main.js'), main)
    writeFileSync(join(dir, 'manifest.json'), manifest)
    const m = JSON.parse(manifest.toString('utf8'))
    for (const path of Object.keys(m.files ?? {})) {
      const asset = releaseAssetName(path)
      if (!ASSET.test(asset)) throw new Error(`${tag}: not an asset name: ${asset.slice(0, 80)}`)
      writeFileSync(join(dir, asset), await get(`${base}/${tag}/${asset}`))
    }
    rows.push(`${id}\t${version}\t${(m.requires ?? []).join(',')}\n`)
  }
  writeFileSync(list, rows.join(''))
} catch (e) {
  process.stderr.write(`${e.message}\n`)
  process.exit(1)
}
JS
  while IFS=$'\t' read -r id version requires; do echo "$id $version, requires: ${requires:-nothing}"; done < "$T/published.tsv"
  [ -s "$T/published.tsv" ] || echo "the catalogue lists no plugin"
fi

# ─── 4. The release and the catalogue, as plugin-publish.yml and pages.yml make them ──
say "Release and catalogue"
node "$ROOT/scripts/release-files.mjs" --built "$T/build/sample" --out "$T/releases/sample-$VERSION" > /dev/null
rm "$T/releases/sample-$VERSION/SHA256SUMS"
for d in "$T/releases"/*/; do
  tag=$(basename "$d")
  mkdir -p "$T/www/release/nisan-tagar/goaldy/releases/download/$tag"
  cp "$d"* "$T/www/release/nisan-tagar/goaldy/releases/download/$tag/"
done
node "$ROOT/scripts/build-catalogue.mjs" --releases "$T/releases" --plugins "$ROOT/plugins" --out "$T/www/catalogue" --origin https://plugins.smoke.test
SHA_MAIN=$(sha256sum < "$T/build/sample/main.js" | cut -d' ' -f1)
expect_eq catalogue.lists_the_built_main "$(jget "$(cat "$T/www/catalogue/plugins.json")" 'd.plugins.find((p) => p.id === "sample")?.versions[0].sha256Main')" "$SHA_MAIN"

(
  cd "$T/tls"
  openssl ecparam -name prime256v1 -genkey -noout -out ca.key
  openssl req -x509 -new -key ca.key -sha256 -days 2 -subj "/CN=goaldy-smoke CA $P" -out ca.pem
  openssl ecparam -name prime256v1 -genkey -noout -out server.key
  openssl req -new -key server.key -subj "/CN=github.com" -out server.csr
  printf 'subjectAltName=DNS:github.com,DNS:release-assets.githubusercontent.com,DNS:plugins.smoke.test\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n' > server.ext
  openssl x509 -req -in server.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 -sha256 -extfile server.ext -out server.pem
  rm -f ca.key server.csr server.ext ca.srl
  chmod 0644 ./*
) > /dev/null 2>&1

# ─── 5. The household's folder: what docs/plugins/install.md says to make ──────
say "The household's folder"
cp "$ROOT/docker-compose.yml" "$T/household/"
if [ "${SMOKE_BROWSER:-1}" != 0 ]; then
  cp "$ROOT/docker-compose.browser.yml" "$T/household/" && cp -R "$ROOT/browser" "$T/household/browser"
fi
mkdir "$T/household/plugins" && chmod 755 "$T/household/plugins"
HOST_KEY=$(openssl rand -hex 32)
# The sign-in key (MFA_ENCRYPTION_KEY) seals a connection's secret settings: without it Goaldy refuses one.
SEAL_KEY=$(openssl rand -base64 32)
(umask 077 && printf 'COMPOSE_PROFILES=plugins\nGOALDY_PLUGIN_HOST_KEY=%s\nGOALDY_PLUGIN_HOST_IMAGE=%s\nMFA_ENCRYPTION_KEY=%s\n' "$HOST_KEY" "$HOST_IMAGE" "$SEAL_KEY" > "$T/household/.env")
(umask 077 && printf 's#%s#[host-key]#g\ns#%s#[seal-key]#g\ns#\\b[0-9a-f]\\{48\\}\\b#[48-hex]#g\n' "$HOST_KEY" "$(printf '%s' "$SEAL_KEY" | sed 's/[#/&.]/\\&/g')" > "$T/mask.sed")
export SMOKE_APP_IMAGE="$APP_IMAGE" SMOKE_DIR="$T" SMOKE_HERE="$HERE" SMOKE_NODE_IMAGE="$NODE_IMAGE"

BROWSER_FILE=()
if [ "${SMOKE_BROWSER:-1}" != 0 ]; then
  # The browser layer, built as a household builds it, under this run's own tag. The run starts
  # on the lean host and switches to this one after (section 7).
  sed -i "s#^    image: goaldy-plugin-host:browser\$#    image: $BROWSER_IMAGE#" "$T/household/docker-compose.browser.yml"
  BROWSER_FILE=(-f "$T/household/docker-compose.browser.yml")
  "${DC[@]}" "${BROWSER_FILE[@]}" build -q plugin-host > /dev/null 2>&1 || stop "the browser layer does not build on $HOST_IMAGE"
  pass browser.layer_built
fi
security() { timeout 60 "${DC[@]}" "$@" -f "$HERE/compose.smoke.yml" config --format json | node -e '
  const s = JSON.parse(require("fs").readFileSync(0, "utf8")).services["plugin-host"]
  process.stdout.write([s.read_only, s.ipc, s.cap_drop.join(","), [...s.cap_add].sort().join(","), s.security_opt.join(","), s.pids_limit, Object.keys(s.networks).join(",")].join(" "))'; }
expect_eq household.host_security_as_published "$(security)" "true none ALL CHOWN,KILL,SETGID,SETUID no-new-privileges:true 512 plugins"
if [ "${#BROWSER_FILE[@]}" -gt 0 ]; then
  expect_eq household.browser_host_security_as_published "$(security "${BROWSER_FILE[@]}")" "true none ALL CHOWN,KILL,SETGID,SETUID no-new-privileges:true 512 plugins"
fi

# ─── 6. Up, with no way out, and a household ───────────────────────────────────
say "Up, the lean host"
dc up -d goaldy plugin-host files client > /dev/null 2>&1 || stop "docker compose up failed"
# The guard every sign-in below relies on: no network of the project reaches the internet. The
# file server is on both; an address, so no name lookup is involved. Else nothing signs in.
for net in default plugins; do
  [ "$(docker network inspect -f '{{.Internal}}' "${P}_$net" 2>/dev/null)" = true ] || stop "the project's $net network is not internal: no sign-in is tried on a network that reaches the internet"
done
OUT=$(timeout 30 docker exec "$(dc ps -q files)" node -e '
  const s = require("net").connect({ host: "1.1.1.1", port: 443, timeout: 5000 })
  s.on("connect", () => { process.stdout.write("reached"); s.destroy() }).on("timeout", () => { process.stdout.write("no route"); s.destroy() }).on("error", () => process.stdout.write("no route"))' 2>&1 || true)
[ "$OUT" = "no route" ] || stop "a container of the project reaches the internet ($OUT): no sign-in is tried"
pass isolation.no_internet
setup_reachable() { api GET /api/setup none; [ "$STATUS" = 200 ]; }
wait_until 180 setup_reachable || stop "Goaldy never answered GET /api/setup"
api GET /api/plugin-host none
[ "$STATUS" = 404 ] && stop "$APP_IMAGE has no plugin layer (GET /api/plugin-host is 404): publish an app release with plugins first."
LOGS=$(dc logs --no-color --no-log-prefix goaldy 2>/dev/null)
SETUP_TOKEN=$(printf '%s\n' "$LOGS" | grep -A1 'Setup token' | tail -1 | tr -d ' \r')
SMOKE_TOKEN=$(printf '%s\n' "$LOGS" | grep -A1 'Generated API token' | tail -1 | tr -d ' \r')
export SMOKE_TOKEN
printf 's#%s#[api-token]#g\n' "$SMOKE_TOKEN" >> "$T/mask.sed"
expect_match household.tokens_printed "${#SETUP_TOKEN}:${#SMOKE_TOKEN}" '^[1-9][0-9]*:[1-9][0-9]*$'
PASSWORD="Smoke-$(openssl rand -hex 12)"
# Goaldy can print a second setup token after the first (each boot of a module that runs
# ensureReady prints one, and only the last works): on 401, read the logs again and retry.
for attempt in 1 2 3 4 5; do
  api POST /api/setup none "$(node -e 'process.stdout.write(JSON.stringify({ setupToken: process.argv[1], workspaceName: "Smoke test", name: "Smoke", email: "smoke@example.test", password: process.argv[2] }))' "$SETUP_TOKEN" "$PASSWORD")"
  [ "$STATUS" = 401 ] || break
  sleep 2
  SETUP_TOKEN=$(dc logs --no-color --no-log-prefix goaldy 2>/dev/null | grep -A1 'Setup token' | tail -1 | tr -d ' \r')
done
expect_eq household.created "$STATUS" 200
api GET /api/accounts
expect_eq household.api_token_works "$STATUS" 200
# The Plugins switch (Settings › Plugins, 13.4 on): a new household starts with it off, and Goaldy
# turns the host away until it is on. An older release has no switch (405).
api PATCH /api/plugin-host token '{"pluginsOn":true}'
expect_match household.plugins_switched_on "$STATUS" '^(200|405)$'
wait_until 90 host_connected && pass host.connected || fail host.connected "the plugin host never connected"
ABILITIES_OF='(d.abilities ?? d.host?.abilities ?? []).join(",")'
api GET /api/plugin-host
ABILITIES=$(jget "$BODY" "$ABILITIES_OF")
expect_eq host.lean_states_no_browser "$([[ ",$ABILITIES," == *,browser,* ]] && echo browser || echo none)" none
api POST /api/plugins/catalog/refresh
expect_eq catalogue.refreshed "$STATUS $(jget "$BODY" 'd.error ?? "ok"')" "200 ok"

# ─── 7. Every published plugin: refused where the host cannot run it, else installed ──
# entry ID EXPR: EXPR over the catalogue's entry for ID (`e`), from GET /api/plugins/catalog.
entry() { api GET /api/plugins/catalog; jget "$BODY" "((e) => ($2))((d.data ?? d).find((p) => p.id === '$1') ?? {})"; }
# Every required setting the plugin shows, blank: a select its first option, a text or secret a
# single space, a date an old one, a toggle off. signIn says whether any text or secret is asked.
BLANK_SIGN_IN='(() => {
  const defs = d.settings ?? [], settings = {}
  const shown = (s) => !s.showWhen || (s.showWhen.in ?? []).includes(settings[s.showWhen.field])
  for (const s of defs) if (s.type === "select" && (s.required || s.fixed)) { const o = (s.options ?? [])[0]; settings[s.id] = typeof o === "string" ? o : o?.value }
  let signIn = false
  for (const s of defs) {
    if (!s.required || !shown(s) || s.type === "select") continue
    if (s.type === "text" || s.type === "secret") { settings[s.id] = " "; signIn = true }
    else if (s.type === "date") settings[s.id] = "2000-01-01"
    else if (s.type === "toggle") settings[s.id] = false
  }
  return JSON.stringify({ signIn, settings })
})()'
PUBLISHED_DONE=" "
install_published() { # install_published ID VERSION
  local id=$1 version=$2 perms blank conn
  expect_eq "$id.available" "$(entry "$id" 'e.state + " " + e.version')" "available $version"
  perms=$(entry "$id" 'JSON.stringify(e.permissions ?? [])')
  api POST "/api/plugins/$id/install" token "{\"version\":\"$version\",\"approved\":$perms}"
  expect_eq "$id.install_queued" "$STATUS" 202
  wait_job "$(jget "$BODY" d.jobId)" 180
  expect_eq "$id.install_done" "$(jget "$JOB" 'd.status + " " + (d.result?.message ?? "")')" "done "
  expect_eq "$id.main_is_the_released_one" "$(sha256sum < "$T/household/plugins/$id/main.js" 2>/dev/null | cut -d' ' -f1)" "$(sha256sum < "$T/releases/$id-$version/main.js" | cut -d' ' -f1)"
  blank=$(jget "$(entry "$id" 'JSON.stringify(e)')" "$BLANK_SIGN_IN")
  if [ "$(jget "$blank" d.signIn)" != true ]; then echo "$id asks no sign-in: nothing to refuse"; return; fi
  api POST "/api/plugins/$id/connections" token "{\"name\":\"Smoke $id\",\"settings\":$(jget "$blank" 'JSON.stringify(d.settings)')}"
  expect_eq "$id.blank_sign_in_saved" "$STATUS" 201
  conn=$(jget "$BODY" d.id)
  # The plugin's own sign-in check, run by the host: its refusal is the proof main.js loaded.
  api POST "/api/plugin-connections/$conn/check"
  wait_job "$(jget "$BODY" d.jobId)" 180
  expect_eq "$id.blank_sign_in_refused" "$(jget "$JOB" 'd.status + " " + (d.result?.error ?? d.error ?? "")')" "failed sign-in"
  wait_until 30 host_connected && pass "$id.host_still_connected" || fail "$id.host_still_connected" "the host did not stay connected"
}
published() { # published PHASE: each published plugin this host can run and no phase has installed
  local id version requires r runnable
  while IFS=$'\t' read -r id version requires <&3; do
    runnable=1
    for r in ${requires//,/ }; do [[ ",$ABILITIES," == *,"$r",* ]] || runnable=0; done
    if [ "$runnable" = 1 ]; then
      [[ "$PUBLISHED_DONE" == *" $id "* ]] && continue
      PUBLISHED_DONE+="$id "
      install_published "$id" "$version"
    elif [ "$1" = lean ]; then
      expect_eq "$id.lean_host_cannot_run" "$(entry "$id" 'e.state')" host_cannot_run
      api POST "/api/plugins/$id/install" token "{\"version\":\"$version\",\"approved\":[]}"
      expect_match "$id.lean_host_refuses_the_install" "$STATUS" '^4[0-9][0-9]$'
    fi
  done 3< "$T/published.tsv"
}
say "The published plugins, on the lean host"
published lean

if [ "${#BROWSER_FILE[@]}" -gt 0 ]; then
  say "The published plugins, on the host with its browser"
  DC+=("${BROWSER_FILE[@]}")
  dc up -d plugin-host > /dev/null 2>&1 || stop "the host with its browser does not start"
  states_the_browser() { api GET /api/plugin-host; [ "$(jget "$BODY" d.connected)" = true ] && [[ ",$(jget "$BODY" "$ABILITIES_OF")," == *,browser,* ]]; }
  wait_until 120 states_the_browser && pass host.states_the_browser || fail host.states_the_browser "the host with its browser never connected stating it"
  api GET /api/plugin-host
  ABILITIES=$(jget "$BODY" "$ABILITIES_OF")
  published browser
fi

# ─── 8. The sample: install from the catalogue, then sync ──────────────────────
HISTORY_FROM=$(node -p 'new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)')
sync_one() { # sync_one NAME PLUGIN_ID ACCOUNT_NAME
  local name=$1 id=$2 conn account
  api POST "/api/plugins/$id/connections" token "{\"name\":\"$3\",\"settings\":{}}"
  expect_eq "$name.connection_created" "$STATUS" 201
  conn=$(jget "$BODY" d.id)
  api POST "/api/plugin-connections/$conn/check"
  wait_job "$(jget "$BODY" d.jobId)" 60
  expect_eq "$name.check_done" "$(jget "$JOB" d.status)" done
  wait_until 60 discovered "$conn" S1 && pass "$name.discovered" || fail "$name.discovered" "no account S1"
  api POST /api/accounts token "{\"name\":\"$3\",\"type\":\"investment\",\"currency\":\"USD\"}"
  account=$(jget "$BODY" d.id)
  api PUT "/api/plugin-connections/$conn/links" token "{\"links\":[{\"externalId\":\"S1\",\"accountId\":\"$account\",\"historyFrom\":\"$HISTORY_FROM\"}]}"
  expect_eq "$name.connected_to_an_account" "$STATUS" 200
  api POST "/api/plugin-connections/$conn/sync"
  wait_job "$(jget "$BODY" d.jobId)" 120
  expect_eq "$name.sync_done" "$(jget "$JOB" 'd.status + " " + d.outcome')" "done synced"
  api GET "/api/transactions?accountId=$account"
  expect_eq "$name.trade_written" "$(jget "$BODY" 'd.transactions.map((t) => t.date + ":" + t.investmentType).join(",")')" "$HISTORY_FROM:buy"
  api GET "/api/accounts/$account/valuations"
  expect_eq "$name.value_point_written" "$(jget "$BODY" '(d.data ?? d).filter((v) => v.asOfDate === "'"$HISTORY_FROM"'").map((v) => v.value + ":" + v.source).join(",")')" "1234.5:plugin"
}

say "The sample, from the catalogue"
api GET /api/plugins/catalog
expect_match catalogue.lists_sample "$(jget "$BODY" '(d.data ?? d).map((p) => p.id + ":" + p.state).join(",")')" '(^|,)sample:available(,|$)'
api POST /api/plugins/sample/install token "{\"version\":\"$VERSION\",\"approved\":$PERMS}"
expect_eq install.queued "$STATUS" 202
wait_job "$(jget "$BODY" d.jobId)" 120
expect_eq install.done "$(jget "$JOB" 'd.status + " " + (d.result?.message ?? "")')" "done "
expect_eq install.main_is_the_built_one "$(sha256sum < "$T/household/plugins/sample/main.js" | cut -d' ' -f1)" "$SHA_MAIN"
expect_match install.downloaded_from_the_derived_address "$(dc logs --no-color --no-log-prefix files 2>/dev/null)" "\"host\":\"release-assets.githubusercontent.com\",\"method\":\"GET\",\"path\":\"/nisan-tagar/goaldy/releases/download/sample-$VERSION/main.js\",\"status\":200"
sync_one catalogue sample "Sample brokerage"

# ─── 9. From a folder, as an author tries a plugin ─────────────────────────────
say "Install from a folder"
build "$T/src/sample-folder" "$T/household/plugins/sample-folder" || fail folder.built "the build into the plugins folder failed"
dc restart plugin-host > /dev/null 2>&1
wait_until 60 host_connected || fail folder.host_back "the host did not come back"
api GET /api/plugins
expect_eq folder.listed_disabled_from_a_folder "$(jget "$BODY" '(() => { const p = (d.data ?? d).find((x) => x.id === "sample-folder"); return p ? p.enabled + " " + p.source : "absent" })()')" "false local"
api POST /api/plugins/sample-folder/install token "{\"version\":\"$VERSION\",\"approved\":$PERMS}"
expect_eq folder.approved "$STATUS" 200
api PATCH /api/plugins/sample-folder token '{"enabled":true}'
expect_eq folder.enabled "$STATUS" 200
sync_one folder sample-folder "Sample from a folder"

api GET '/api/notifications?limit=200'
expect_eq notifications.sync_completed_twice "$(jget "$BODY" '(d.data ?? d.items ?? d).filter((n) => n.type === "plugin.sync_completed").length')" 2
