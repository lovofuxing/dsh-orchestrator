#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"
[ -x node_modules/.bin/biome ] && [ -x node_modules/.bin/tsc ] || { echo "missing local Biome/TypeScript" >&2; exit 127; }
case "$(node --version)" in v24.*) ;; *) echo "Node 24 required" >&2; exit 1 ;; esac
stage() {
  node -e 'const s=require("./package.json").scripts||{};process.exit(Object.hasOwn(s,process.argv[1])?0:1)' "$1" || { echo "missing required script: $1" >&2; exit 1; }
  npm run "$1"
}
verify() {
  script=$1
  shift
  node -e 'const s=require("./package.json").scripts||{};process.exit(Object.hasOwn(s,process.argv[1])?0:1)' "$script" || { echo "missing required script: $script" >&2; exit 1; }
  if ! out=$(npm run "$script" 2>&1); then printf '%s\n' "$out"; exit 1; fi
  printf '%s\n' "$out"
  printf '%s\n' "$out" | node -e '
const fs = require("node:fs");
const tap = fs.readFileSync(0, "utf8");
const got = tap.split("\n").flatMap((line) => {
  const m = /^[ \t]*ok \d+ - (.+)$/.exec(line);
  return m && !m[1].includes("#") ? [m[1]] : [];
}).sort();
const want = process.argv.slice(1).sort();
const bad = [
  /^not ok /m.test(tap) && "failing test",
  !/^# fail 0$/m.test(tap) && "fail count",
  !/^# cancelled 0$/m.test(tap) && "cancelled count",
  !/^# skipped 0$/m.test(tap) && "skipped count",
  !/^# todo 0$/m.test(tap) && "todo count",
  JSON.stringify(got) !== JSON.stringify(want) && `expected cases ${want.join(", ")}; got ${got.join(", ") || "none"}`,
].filter(Boolean);
if (bad.length) { console.error(`FAIL test contract: ${bad.join("; ")}`); process.exit(1); }
console.log(`verified ${got.length} named cases: ${got.join(", ")}`);
' "$@" || exit 1
}
stage lint
stage typecheck
stage build
verify test "adds numbers" "exports fixture marker"
verify test:integration "compiled fixture is fresh and works"
