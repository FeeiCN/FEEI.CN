#!/usr/bin/env bash
set -euo pipefail
out=${1:?Expected a fresh staging directory}
[[ "$out" = /* && ! -e "$out" && ! -L "$out" ]] || exit 1
# A cold pair of MDX compilations benefits from separate JS processes.
can_share_compilers() {
  local previous=${FEEI_SSG_PREVIOUS:-}
  local caches=(node_modules/.cache/rspack/*/storage_meta)
  local file exclusions=()
  local list
  list="$(dirname "$0")/build_independent.txt"
  [[ -r "$list" ]] || return 1
  while IFS= read -r file; do
    [[ $file == scripts/*.py ]] && exclusions+=(":(exclude,literal)$file")
  done < "$list"
  [[ ${RESET_RSPACK_CACHE:-false} != true && ${#caches[@]} -ge 2 && ${previous##*/} =~ ^[a-f0-9]{40}$ ]] &&
    git diff --quiet "${previous##*/}" HEAD -- docusaurus.config.ts plugins scripts package.json package-lock.json "${exclusions[@]}"
}
unset FEEI_PAGE_WORKERS
if [[ ${FEEI_PARALLEL_BUILD:-false} == true && -n ${FEEI_SSG_STATE:-} ]]; then
  export FEEI_PAGE_WORKERS=true
fi
if [[ ${FEEI_PAGE_WORKERS:-false} == true ]] && can_share_compilers; then
  export FEEI_SPLIT_BUILD=true
  export NODE_OPTIONS="--require=./scripts/incremental_ssg.cjs"
  unset FEEI_COMPILER DOCUSAURUS_SKIP_BUNDLING DOCUSAURUS_EXIT_AFTER_BUNDLING
  echo "[split-build] combined client + server + render"
  node node_modules/@docusaurus/core/bin/docusaurus.mjs build --out-dir "$out"
  test -s "$out/index.html"
  test ! -e "$out/__server"
  exit 0
fi
server=$(mktemp -d "${out}.server.XXXXXXXX.tmp")
metadata=$(mktemp -d "${out}.metadata.XXXXXXXX.tmp")
trap 'rm -rf -- "$server" "$metadata"' EXIT
export FEEI_BUILD_METADATA="$metadata"
build() {
  local started=$SECONDS
  local cli=(node node_modules/@docusaurus/core/bin/docusaurus.mjs build --out-dir "$1")
  if [[ ${FEEI_COMPILER:-} == server && ${FEEI_PARALLEL_BUILD:-false} == true ]]; then
    # Only the server sees this mount. The renderer needs the client's manifest.
    FEEI_BUILD_METADATA="$metadata/server" unshare --mount --propagation private bash -ec '
      mount --bind "$FEEI_BUILD_METADATA/generated" "$PWD/.docusaurus"
      exec "$@"
    ' _ "${cli[@]}" || return $?
  else
    "${cli[@]}" || return $?
  fi
  echo "[split-timing] ${FEEI_COMPILER:-render} $((SECONDS - started))s"
}
export FEEI_SPLIT_BUILD=true
export NODE_OPTIONS="--require=./scripts/split_compiler.cjs --require=./scripts/incremental_ssg.cjs"
unset DOCUSAURUS_NO_PERSISTENT_CACHE DOCUSAURUS_SKIP_BUNDLING DOCUSAURUS_EXIT_AFTER_BUNDLING FEEI_COMPILER

if [[ ${FEEI_PARALLEL_BUILD:-false} == true ]]; then
  mkdir -p .docusaurus "$metadata/server/generated"
  echo "[split-build] parallel client + server"
  started=$SECONDS
  FEEI_COMPILER=server DOCUSAURUS_EXIT_AFTER_BUNDLING=true build "$server" &
  server_pid=$!
  status=0
  FEEI_COMPILER=client DOCUSAURUS_EXIT_AFTER_BUNDLING=true build "$out" || status=$?
  wait "$server_pid" || status=$?
  if (( status != 0 )); then exit "$status"; fi
  echo "[split-timing] combined $((SECONDS - started))s"
else
  echo "[split-build] client"
  FEEI_COMPILER=client DOCUSAURUS_EXIT_AFTER_BUNDLING=true build "$out"
  echo "[split-build] server"
  FEEI_COMPILER=server DOCUSAURUS_EXIT_AFTER_BUNDLING=true build "$server"
fi
test -s "$server/__server/server.bundle.js"
test -s .docusaurus/client-manifest.json
test -d "$out/assets/js"
test ! -e "$out/__server"
mv "$server/__server" "$out/"
echo "[split-build] render"
DOCUSAURUS_SKIP_BUNDLING=true build "$out"
test -s "$out/index.html"
test ! -e "$out/__server"
