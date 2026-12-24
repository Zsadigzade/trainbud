import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";

// app.db and history.db live beside cache.db, so an inherited path would let
// the suite write into a real database.
it("replaces inherited data paths before any test runs", () => {
  const inherited = path.join(os.tmpdir(), "inherited-trainbud", "cache.db");
  const names = ["TRAINBUD", "GARMIN"].flatMap((prefix) =>
    ["CACHE", "SESSION", "LOG"].map((kind) => `${prefix}_${kind}_PATH`)
  );
  // Preloaded into every node process of the run: print what it was given, then
  // stop before a single test file starts.
  const probe = `data:text/javascript,process.stdout.write(JSON.stringify(process.env)+String.fromCharCode(10));process.exit(0)`;

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...Object.fromEntries(names.map((name) => [name, inherited])),
  };
  // Set by the test runner we are inside; a nested `--test` would skip itself.
  delete env.NODE_TEST_CONTEXT;

  const result = spawnSync(process.execPath, ["scripts/run-tests.mjs", `--import=${probe}`], {
    env,
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  const given = JSON.parse(result.stdout.split("\n")[0]!) as Record<string, string>;
  for (const name of names) {
    assert.notEqual(given[name], inherited, name);
  }
});
