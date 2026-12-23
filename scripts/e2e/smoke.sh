#!/usr/bin/env bash
# The plugin smoke test: the published Goaldy and plugin host images, run as docs/plugins/install.md
# tells a household to (docker-compose.yml with the `plugins` profile, the key in .env, the
# browser layer built on the host image), and one plugin installed two ways and synced:
#   1. the sample, from a catalogue this run builds with scripts/build-catalogue.mjs and serves
#      itself, downloaded from the address Goaldy derives, as a published version is;
#   2. the sample again under another id, built into the plugins folder: From a folder.
# Each sync must write the sample's trade and value point, and Goaldy must say the sync completed.
#
#   bash scripts/e2e/smoke.sh
#
# Environment: SMOKE_APP_IMAGE and SMOKE_HOST_IMAGE (default the :latest published images);
# SMOKE_PULL=0 uses local images as they are; SMOKE_BROWSER=0 skips the browser layer;
# SMOKE_SDK_TARBALL=<path> installs @goaldy/sdk from a packed tarball instead of npm (the local
# override before the SDK is published; never in CI). Needs docker with compose 2.24.4 or later,
# node 22.18 or later, npm and openssl. Publishes no port: every call goes from a client container
# on the project's network. Removes its project, its images and its folder when it ends.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
APP_IMAGE=${SMOKE_APP_IMAGE:-ghcr.io/nisan-tagar/goaldy:latest}
HOST_IMAGE=${SMOKE_HOST_IMAGE:-ghcr.io/nisan-tagar/goaldy-plugin-host:latest}
NODE_IMAGE=${SMOKE_NODE_IMAGE:-node:22-alpine}
P="goaldy-smoke-$$-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')"
BROWSER_IMAGE="goaldy-plugin-host:browser-$P"
T=$(mktemp -d "${TMPDIR:-/tmp}/goaldy-smoke.XXXXXX")
PASSES=0
FAILS=0

say() { printf '\n== %s\n' "$*"; }
pass() { PASSES=$((PASSES + 1)); printf 'PASS %s\n' "$1"; }
fail() { FAILS=$((FAILS + 1)); printf 'FAIL %s: %s\n' "$1" "$(printf '%s' "$2" | mask | head -c 400)"; }
# One line, then stop: a prerequisite the run cannot go on without.
stop() { printf '\nSMOKE CANNOT RUN: %s\n' "$*"; exit 1; }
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

# ─── 3. The release and the catalogue, as plugin-publish.yml and pages.yml make them ──
say "Release and catalogue"
# The scripts' one dependency, @goaldy/sdk: the same as the sample's.
if [ -n "${SMOKE_SDK_TARBALL:-}" ]; then
  (cd "$ROOT/scripts" && npm install --no-save --no-package-lock --ignore-scripts --no-audit --no-fund "$SMOKE_SDK_TARBALL" > /dev/null)
else
  (cd "$ROOT/scripts" && rm -f .npmrc && npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/ > /dev/null)
fi
mkdir -p "$T/www/release/nisan-tagar/goaldy/releases/download/sample-$VERSION"
node "$ROOT/scripts/release-files.mjs" --built "$T/build/sample" --out "$T/releases/sample-$VERSION" > /dev/null
rm "$T/releases/sample-$VERSION/SHA256SUMS"
cp "$T/releases/sample-$VERSION/"* "$T/www/release/nisan-tagar/goaldy/releases/download/sample-$VERSION/"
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

# ─── 4. The household's folder: what docs/plugins/install.md says to make ──────
say "The household's folder"
cp "$ROOT/docker-compose.yml" "$T/household/"
if [ "${SMOKE_BROWSER:-1}" != 0 ]; then
  cp "$ROOT/docker-compose.browser.yml" "$T/household/" && cp -R "$ROOT/browser" "$T/household/browser"
fi
mkdir "$T/household/plugins" && chmod 755 "$T/household/plugins"
HOST_KEY=$(openssl rand -hex 32)
(umask 077 && printf 'COMPOSE_PROFILES=plugins\nGOALDY_PLUGIN_HOST_KEY=%s\nGOALDY_PLUGIN_HOST_IMAGE=%s\n' "$HOST_KEY" "$HOST_IMAGE" > "$T/household/.env")
(umask 077 && printf 's#%s#[host-key]#g\ns#\\b[0-9a-f]\\{48\\}\\b#[48-hex]#g\n' "$HOST_KEY" > "$T/mask.sed")
export SMOKE_APP_IMAGE="$APP_IMAGE" SMOKE_DIR="$T" SMOKE_HERE="$HERE" SMOKE_NODE_IMAGE="$NODE_IMAGE"

if [ "${SMOKE_BROWSER:-1}" != 0 ]; then
  # The browser layer, built as a household builds it, under this run's own tag.
  sed -i "s#^    image: goaldy-plugin-host:browser\$#    image: $BROWSER_IMAGE#" "$T/household/docker-compose.browser.yml"
  "${DC[@]}" -f "$T/household/docker-compose.browser.yml" build -q plugin-host > /dev/null 2>&1 || stop "the browser layer does not build on $HOST_IMAGE"
  DC+=(-f "$T/household/docker-compose.browser.yml")
  pass browser.layer_built
fi
expect_eq household.host_security_as_published "$(dc config --format json | node -e '
  const s = JSON.parse(require("fs").readFileSync(0, "utf8")).services["plugin-host"]
  process.stdout.write([s.read_only, s.ipc, s.cap_drop.join(","), [...s.cap_add].sort().join(","), s.security_opt.join(","), s.pids_limit, Object.keys(s.networks).join(",")].join(" "))')" \
  "true none ALL CHOWN,KILL,SETGID,SETUID no-new-privileges:true 512 plugins"

# ─── 5. Up, and a household ────────────────────────────────────────────────────
say "Up"
dc up -d goaldy plugin-host files client > /dev/null 2>&1 || stop "docker compose up failed"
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
wait_until 90 host_connected && pass host.connected || fail host.connected "the plugin host never connected"
if [ "${SMOKE_BROWSER:-1}" != 0 ]; then
  api GET /api/plugin-host
  expect_match host.states_the_browser "$(jget "$BODY" 'JSON.stringify(d.abilities ?? d.host?.abilities ?? null)')" 'browser'
fi

# ─── 6. Install from the catalogue, then sync ──────────────────────────────────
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

say "Install from the catalogue"
api POST /api/plugins/catalog/refresh
expect_eq catalogue.refreshed "$STATUS $(jget "$BODY" 'd.error ?? "ok"')" "200 ok"
api GET /api/plugins/catalog
expect_match catalogue.lists_sample "$(jget "$BODY" '(d.data ?? d).map((p) => p.id + ":" + p.state).join(",")')" '(^|,)sample:available(,|$)'
api POST /api/plugins/sample/install token "{\"version\":\"$VERSION\",\"approved\":$PERMS}"
expect_eq install.queued "$STATUS" 202
wait_job "$(jget "$BODY" d.jobId)" 120
expect_eq install.done "$(jget "$JOB" 'd.status + " " + (d.result?.message ?? "")')" "done "
expect_eq install.main_is_the_built_one "$(sha256sum < "$T/household/plugins/sample/main.js" | cut -d' ' -f1)" "$SHA_MAIN"
expect_match install.downloaded_from_the_derived_address "$(dc logs --no-color --no-log-prefix files 2>/dev/null)" "\"host\":\"release-assets.githubusercontent.com\",\"method\":\"GET\",\"path\":\"/nisan-tagar/goaldy/releases/download/sample-$VERSION/main.js\",\"status\":200"
sync_one catalogue sample "Sample brokerage"

# ─── 7. From a folder, as an author tries a plugin ─────────────────────────────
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
