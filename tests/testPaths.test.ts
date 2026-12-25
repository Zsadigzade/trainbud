import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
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
  // Preloaded into every node process of the run: note the paths it was given,
  // then stop before a single test file starts. In a file, because the test
  // runner of Node 22 writes its own lines to stdout.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trainbud-paths-"));
  const out = path.join(dir, "given.json");
  const probe = `data:text/javascript,import{writeFileSync}from"node:fs";writeFileSync(process.env.PROBE_OUT,JSON.stringify(${JSON.stringify(names)}.map((n)=>process.env[n]??null)));process.exit(0)`;

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...Object.fromEntries(names.map((name) => [name, inherited])),
    PROBE_OUT: out,
  };
  // Set by the test runner we are inside; a nested `--test` would skip itself.
  delete env.NODE_TEST_CONTEXT;

  const result = spawnSync(process.execPath, ["scripts/run-tests.mjs", `--import=${probe}`], {
    env,
    encoding: "utf8",
  });

  try {
    assert.equal(result.status, 0, result.stderr);
    const given = JSON.parse(fs.readFileSync(out, "utf8")) as (string | null)[];
    assert.equal(given.length, names.length);
    given.forEach((value, i) => assert.notEqual(value, inherited, names[i]!));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
