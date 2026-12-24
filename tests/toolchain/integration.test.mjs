import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
const source = new URL("./fixture.ts", import.meta.url);
const artifact = new URL("../../dist/toolchain/fixture.js", import.meta.url);
const stamp = new URL("../../dist/toolchain/build-stamp.json", import.meta.url);
test("compiled fixture is fresh and works", async () => {
  const [src, built, stamped] = await Promise.all([readFile(source), readFile(artifact, "utf8"), readFile(stamp, "utf8")]);
  assert.equal(JSON.parse(stamped).source, createHash("sha256").update(src).digest("hex"), "stale build artifact");
  assert.match(built, /function add\(left, right\)/);
  const mod = await import(artifact.href);
  assert.equal(mod.add(4, 5), 9);
  assert.equal(mod.toolchainFixture, "dsh-toolchain-fixture");
});
