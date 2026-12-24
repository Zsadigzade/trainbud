import assert from "node:assert/strict";
import { it } from "node:test";
import { createCliProgram } from "../src/cli.js";

// Parse only the options, so no command can run.
function parseBackfillDays(value: string): unknown {
  const backfill = createCliProgram().commands.find((item) => item.name() === "backfill");
  assert.ok(backfill);
  backfill.exitOverride().configureOutput({ writeErr: () => {} });
  backfill.parseOptions(["--days", value]);
  return backfill.opts().days;
}

it("refuses a backfill window over 365 days", () => {
  assert.equal(parseBackfillDays("365"), 365);
  assert.throws(() => parseBackfillDays("366"), /--days.*at most 365.*366/);
});
