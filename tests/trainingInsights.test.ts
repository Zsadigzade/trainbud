import assert from "node:assert/strict";
import { it } from "node:test";
import { stubOfflineGarmin } from "./offlineGarmin.js";

it("counts today as one of the days in a training summary", async (t) => {
  await stubOfflineGarmin();
  const { getGarminClient } = await import("../src/garmin/client.js");
  const { getTrainingInsights } = await import("../src/tools/trainingInsights.js");
  const client = await getGarminClient();
  t.mock.method(client, "getActivities", async () => []);
  t.mock.method(client, "getSleepData", async () => ({}));
  t.mock.method(client, "getHeartRate", async () => ({}));
  t.mock.method(client, "get", async () => ({}));

  const { data: day } = await getTrainingInsights({ days: 1 });

  assert.equal(day.startDate, day.endDate);
});
