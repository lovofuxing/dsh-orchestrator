import assert from "node:assert/strict";
import { test } from "node:test";
import { add, toolchainFixture } from "./fixture.ts";
test("adds numbers", () => {
  assert.equal(add(2, 3), 5);
});
test("exports fixture marker", () => {
  assert.equal(toolchainFixture, "dsh-toolchain-fixture");
});
