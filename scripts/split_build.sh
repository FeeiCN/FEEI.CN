#!/usr/bin/env bash
set -euo pipefail
out=${1:?Expected a fresh staging directory}
[[ "$out" = /* && ! -e "$out" && ! -L "$out" ]] || exit 1
server=$(mktemp -d "${out}.server.XXXXXXXX.tmp")
metadata=$(mktemp -d "${out}.metadata.XXXXXXXX.tmp")
trap 'rm -rf -- "$server" "$metadata"' EXIT
export FEEI_BUILD_METADATA="$metadata"
build() {
  local started=$SECONDS
  node node_modules/@docusaurus/core/bin/docusaurus.mjs build --out-dir "$1"
  echo "[split-timing] ${FEEI_COMPILER:-render} $((SECONDS - started))s"
}
export FEEI_SPLIT_BUILD=true
export NODE_OPTIONS="--require=./scripts/split_compiler.cjs --require=./scripts/incremental_ssg.cjs"
unset DOCUSAURUS_NO_PERSISTENT_CACHE DOCUSAURUS_SKIP_BUNDLING DOCUSAURUS_EXIT_AFTER_BUNDLING FEEI_COMPILER

for part in client server; do
  target=$out
  if [[ $part = server ]]; then target=$server; fi
  echo "[split-build] $part"
  FEEI_COMPILER=$part DOCUSAURUS_EXIT_AFTER_BUNDLING=true build "$target"
done
test -s "$server/__server/server.bundle.js"
test -s .docusaurus/client-manifest.json
test -d "$out/assets/js"
test ! -e "$out/__server"
mv "$server/__server" "$out/"
echo "[split-build] render"
DOCUSAURUS_SKIP_BUNDLING=true build "$out"
test -s "$out/index.html"
test ! -e "$out/__server"
