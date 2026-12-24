import assert from "node:assert/strict";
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
