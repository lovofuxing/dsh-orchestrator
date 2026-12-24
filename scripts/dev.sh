#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"

command -v node >/dev/null 2>&1 || { echo "Node 24 required: node not found" >&2; exit 127; }
command -v npm >/dev/null 2>&1 || { echo "npm not found" >&2; exit 127; }
node_version=$(node --version)
case "$node_version" in
  v24.*) ;;
  *) echo "Node 24 required (found $node_version)" >&2; exit 1 ;;
esac

[ -f package.json ] || { echo "missing package.json" >&2; exit 1; }
[ -f scripts/check.sh ] || { echo "missing scripts/check.sh" >&2; exit 1; }
[ -f tests/toolchain/fixture.ts ] || { echo "missing tests/toolchain/fixture.ts" >&2; exit 1; }
[ -d node_modules ] && [ -x node_modules/.bin/biome ] && [ -x node_modules/.bin/tsc ] || {
  echo "missing local Biome/TypeScript; offline dependencies must already be installed" >&2
  exit 127
}

umask 077
tmp=$(mktemp -d "${TMPDIR:-/tmp}/dsh-dev.XXXXXX")
cleanup() { rm -rf "$tmp"; }
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
mkdir -p "$tmp/home" "$tmp/npm-cache" "$tmp/npm-logs" "$tmp/tmp"

echo "Environment OK: Node $node_version, local Biome/TypeScript present. Running scripts/check.sh once."
HOME="$tmp/home" npm_config_cache="$tmp/npm-cache" npm_config_logs_dir="$tmp/npm-logs" \
  npm_config_userconfig="$tmp/npmrc" npm_config_offline=true npm_config_update_notifier=false \
  NO_UPDATE_NOTIFIER=1 TMPDIR="$tmp/tmp" sh scripts/check.sh
