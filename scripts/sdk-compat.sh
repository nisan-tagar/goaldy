#!/usr/bin/env bash
# One plugin against one @goaldy/sdk version, in a copy of its folder: the plugin's own files in
# the repository are never changed, and nothing is committed (.github/workflows/sdk-compat.yml).
#
#   bash scripts/sdk-compat.sh plugins/<id> <sdk version> <work dir>
#
# In the copy, in order, each step a line:
#   install     its locked dependencies (npm ci, no install script, npm's registry only)
#   typecheck   at its own pin first, as the baseline (scripts/compat's tsc, strict)
#   swap        @goaldy/sdk to the version under test, exact, in the same field of package.json
#   test        npm test, with no network when the machine allows it (unshare; else a warning)
#   typecheck   again on the new SDK; counted only when the baseline passed
#   build       goaldy-plugin build twice, in two folders
#   check       scripts/plugin-check.mjs on the copy and the two builds
# Prints `<id>: compatible with @goaldy/sdk <version>` and exits 0, or
# `<id>: NOT compatible with @goaldy/sdk <version>: <step> fails` and exits 1; the step's log
# follows, cut to its last lines. Needs node, npm and scripts/compat installed (npm ci there).
set -uo pipefail

dir=${1:?usage: sdk-compat.sh plugins/<id> <sdk version> <work dir>}
version=${2:?usage: sdk-compat.sh plugins/<id> <sdk version> <work dir>}
work=${3:?usage: sdk-compat.sh plugins/<id> <sdk version> <work dir>}
here=$(cd "$(dirname "$0")" && pwd)
id=$(basename "$dir")
[[ "$id" =~ ^[a-z0-9][a-z0-9-]{0,63}$ ]] || { echo "not a plugin id: $id"; exit 2; }
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || { echo "not a version: $version"; exit 2; }
tsc="$here/compat/node_modules/.bin/tsc"
[ -x "$tsc" ] || { echo "scripts/compat is not installed: (cd scripts/compat && npm ci --ignore-scripts)"; exit 2; }
registry=--registry=https://registry.npmjs.org/
quiet=(--ignore-scripts --no-audit --no-fund "$registry")

mkdir -p "$work/logs" "$work/a" "$work/b" "$work/built"
a="$work/a/$id"; b="$work/b/$id"; logs="$work/logs"
rm -rf "$a" "$b" "$work/built/a-$id" "$work/built/b-$id"
cp -a "$dir" "$a"
rm -rf "$a/node_modules" "$a/.npmrc"

fail() {
  echo "$id: NOT compatible with @goaldy/sdk $version: $1 fails"
  [ -f "$logs/$id.$2.log" ] && { echo "--- last lines of $2:"; tail -n 40 "$logs/$id.$2.log"; }
  exit 1
}
ok() { echo "  $id $1: ok"; }

# The plugin's own files and tests; the config lives outside the copy, so the check below sees
# only the plugin's files.
cat > "$work/$id.tsconfig.json" <<EOF
{
  "compilerOptions": {
    "target": "ES2023", "module": "NodeNext", "moduleResolution": "NodeNext",
    "strict": true, "noEmit": true, "skipLibCheck": true,
    "allowImportingTsExtensions": true, "verbatimModuleSyntax": true,
    "exactOptionalPropertyTypes": true, "noUncheckedIndexedAccess": true,
    "types": ["node"], "typeRoots": ["$here/compat/node_modules/@types"]
  },
  "include": ["$a/src/**/*.ts", "$a/test/**/*.ts"]
}
EOF
typecheck() { (cd "$a" && "$tsc" -p "$work/$id.tsconfig.json"); }

# Plugin tests must never reach a provider. Without a network of their own they cannot: a user
# namespace where the kernel allows one, else root's with the tests run as this user again.
offline() {
  if unshare -rn true 2> /dev/null; then
    unshare -rn "$@"
  elif sudo -n true 2> /dev/null && sudo -n unshare -n true 2> /dev/null; then
    sudo -n unshare -n -- sudo -n -u "$(id -un)" env PATH="$PATH" HOME="$HOME" "$@"
  else
    echo "::warning::$id: no network namespace here; the tests run with the network"
    "$@"
  fi
}

(cd "$a" && npm ci "${quiet[@]}") > "$logs/$id.install.log" 2>&1 || fail install install
ok install

baseline=pass
if typecheck > "$logs/$id.typecheck-pin.log" 2>&1; then ok "typecheck at its pin"
else baseline=fail; echo "  $id typecheck at its pin: fails, so the one on the new SDK is not counted"; fi

field=$(node -e 'const p = require(process.argv[1]); for (const f of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) if (p[f]?.["@goaldy/sdk"]) { console.log(f); process.exit(0) } process.exit(1)' "$a/package.json") \
  || { echo "$id: @goaldy/sdk is not a dependency"; exit 1; }
pin=$(node -p "require(process.argv[1])['$field']['@goaldy/sdk']" "$a/package.json")
save=--save-prod; [ "$field" = devDependencies ] && save=--save-dev
{ (cd "$a" && npm install "${quiet[@]}" --save-exact "$save" "@goaldy/sdk@$version") \
  && [ "$(node -p 'require(process.argv[1]).version' "$a/node_modules/@goaldy/sdk/package.json")" = "$version" ]; } > "$logs/$id.swap.log" 2>&1 || fail swap swap
ok "swap ($pin to $version)"

(cd "$a" && offline npm test) > "$logs/$id.test.log" 2>&1 || fail test test
ok test

if typecheck > "$logs/$id.typecheck.log" 2>&1; then ok typecheck
elif [ "$baseline" = pass ]; then fail typecheck typecheck
else echo "  $id typecheck: fails, as at its pin (not counted)"; fi

cp -a "$a" "$b"
bin=node_modules/@goaldy/sdk/bin/goaldy-plugin.js
{ (cd "$a" && node "$bin" build . --out "$work/built/a-$id") && (cd "$b" && node "$bin" build . --out "$work/built/b-$id"); } > "$logs/$id.build.log" 2>&1 || fail build build
ok build

node "$here/plugin-check.mjs" --plugin "$a" --built "$work/built/a-$id" --rebuilt "$work/built/b-$id" --out "$work/$id.check.json" > "$logs/$id.check.log" 2>&1 || fail check check
ok check

echo "$id: compatible with @goaldy/sdk $version"
