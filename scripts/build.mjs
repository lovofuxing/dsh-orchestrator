import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const outDir = "dist/toolchain";
for (const path of ["dist", outDir]) {
  try {
    if (lstatSync(path).isSymbolicLink()) {
      process.stderr.write(`refusing symlink build path: ${path}\n`);
      process.exit(1);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

rmSync(outDir, { recursive: true, force: true });
execFileSync("node_modules/.bin/tsc", { stdio: "inherit" });
const source = readFileSync("tests/toolchain/fixture.ts");
const digest = createHash("sha256").update(source).digest("hex");
writeFileSync(`${outDir}/build-stamp.json`, JSON.stringify({ source: digest }));
