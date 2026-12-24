import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { stubOfflineGarmin } from "./offlineGarmin.js";

// Scratch paths before anything reads the configuration.
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "trainbud-review-"));
process.env.TRAINBUD_CACHE_PATH = path.join(directory, "cache.db");
process.env.TRAINBUD_SESSION_PATH = path.join(directory, "session.json");
process.env.TRAINBUD_LOG_PATH = path.join(directory, "test.log");
process.env.GARMIN_EMAIL ??= "test@example.com";
process.env.GARMIN_PASSWORD ??= "test-password";

after(async () => {
  (await import("../src/history/store.js")).closeHistoryDb();
  (await import("../src/garmin/cache.js")).closeCache();
});

it("keeps a day that has only a maximum heart rate", async () => {
  const { mapHeartRateData } = await import("../src/garmin/daily.js");
  const day = mapHeartRateData(new Date(2026, 7, 19), {
    maxHeartRate: 165,
    heartRateValues: [],
  } as never);
  assert.equal(day?.maxHeartRate, 165);
});

it("counts unreachable days against the days asked about, not the values", async () => {
  const { partialFetchNote } = await import("../src/garmin/partial.js");
  const note = partialFetchNote({ values: [], unreachableDays: 1, requestedDays: 2 }, "nights");
  assert.match(note, /1 of 2 nights/);
});

it("keeps the days that answered when one weight request fails", async (t) => {
  await stubOfflineGarmin();
  const { getGarminClient } = await import("../src/garmin/client.js");
  const { getBodyComposition } = await import("../src/tools/bodyComposition.js");
  const { putMetrics } = await import("../src/history/store.js");
  const { formatIsoDate, getDateRange } = await import("../src/utils/helpers.js");
  const [today, yesterday, third] = getDateRange(3).map(formatIsoDate);
  putMetrics(yesterday!, [{ kind: "weight_kg", value: 80 }]);
  t.mock.method(await getGarminClient(), "getDailyWeightData", async (date: Date) => {
    if (formatIsoDate(date) === third) {
      throw new Error("socket hang up");
    }
    return {
      dateWeightList:
        formatIsoDate(date) === today ? [{ weight: 75000, timestampGMT: 1 }] : [],
    };
  });

  const { data } = await getBodyComposition({ days: 3 });

  assert.deepEqual(data.entries.map((entry) => [entry.date, entry.weightKg]), [[today, 75]]);
  assert.equal(data.unreachableDays, 1);
});

// A test file run on its own has neither the runner's scratch paths nor its network guard.
it("makes a standalone test safe before it can touch live data or spend money", async () => {
  const stub = new URL("./offlineGarmin.ts", import.meta.url).href;
  const script = `
    const net = await import("node:net");
    const { stubOfflineGarmin } = await import(${JSON.stringify(stub)});
    await stubOfflineGarmin();
    let blocked = false;
    // 192.0.2.1 is reserved for documentation: nothing is there to reach.
    try { net.connect(9, "192.0.2.1").on("error", () => {}).destroy(); } catch { blocked = true; }
    console.log(JSON.stringify({ blocked, cache: process.env.TRAINBUD_CACHE_PATH,
      session: process.env.TRAINBUD_SESSION_PATH, ai: process.env.ANTHROPIC_API_KEY,
      speech: process.env.GROQ_API_KEY }));
    process.exit(0);
  `;
  const live = path.resolve("never-created", "cache.db");
  const out = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
    encoding: "utf8",
    env: {
      ...process.env,
      NODE_OPTIONS: "",
      TRAINBUD_CACHE_PATH: live,
      TRAINBUD_SESSION_PATH: live,
      ANTHROPIC_API_KEY: "not-a-real-key",
      GROQ_API_KEY: "not-a-real-key",
    },
  });
  const seen = JSON.parse(out.trim().split("\n").at(-1) ?? "{}");

  assert.equal(seen.blocked, true);
  assert.ok(seen.cache.startsWith(os.tmpdir()), seen.cache);
  assert.ok(seen.session.startsWith(os.tmpdir()), seen.session);
  assert.equal(seen.ai, "");
  assert.equal(seen.speech, "");
});

it("does not serve a cached answer stamped later than now", async (t) => {
  const { getCache } = await import("../src/garmin/cache.js");
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 7, 19, 17).getTime() });
  getCache().set("tool:rollback", 1, 7200);
  t.mock.timers.setTime(new Date(2026, 7, 19, 14).getTime());
  assert.equal(getCache().get("tool:rollback"), null);
});

it("dates an answer by when it was asked for, across midnight", async (t) => {
  await stubOfflineGarmin();
  const { getGarminClient } = await import("../src/garmin/client.js");
  const { getCache, withCache } = await import("../src/garmin/cache.js");
  const { getRecoveryStatus } = await import("../src/tools/recovery.js");
  const before = new Date(2026, 7, 19, 23, 59, 59).getTime();
  const later = new Date(2026, 7, 20, 0, 0, 1).getTime();
  t.mock.timers.enable({ apis: ["Date"], now: before });

  await withCache("tool:midnight", 3600, async () => {
    t.mock.timers.setTime(later);
    return 1;
  });
  assert.equal(getCache().get("tool:midnight"), null);

  t.mock.timers.setTime(before);
  t.mock.method(await getGarminClient(), "getHeartRate", async () => ({}));
  t.mock.method(await getGarminClient(), "getSleepData", async () => {
    t.mock.timers.setTime(later);
    return {};
  });
  const { data } = await getRecoveryStatus({});
  assert.equal(data.date, "2026-08-19");
});

it("does not score recovery from a maintenance page", async (t) => {
  await stubOfflineGarmin();
  const { getGarminClient } = await import("../src/garmin/client.js");
  const { getRecoveryStatus } = await import("../src/tools/recovery.js");
  const { openHistoryDb, putMetrics } = await import("../src/history/store.js");
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 8, 10, 12).getTime() });
  openHistoryDb();
  putMetrics("2026-09-09", [{ kind: "sleep_seconds", value: 27000 }]);

  const page = (async () => "<html>Scheduled maintenance</html>") as never;
  t.mock.method(await getGarminClient(), "getSleepData", page);
  t.mock.method(await getGarminClient(), "getHeartRate", page);
  const { data } = await getRecoveryStatus({});

  assert.equal(data.storedThrough, "2026-09-09");
});
