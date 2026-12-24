import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import "../scripts/no-network.mjs";
import type { GarminConnectInstance } from "../src/garmin/garminConnect.js";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "trainbud-renewal-"));
for (const prefix of ["TRAINBUD", "GARMIN"]) {
  process.env[`${prefix}_CACHE_PATH`] = path.join(tempDir, "cache.db");
  process.env[`${prefix}_SESSION_PATH`] = path.join(tempDir, "session.json");
  process.env[`${prefix}_LOG_PATH`] = path.join(tempDir, "trainbud.log");
}
process.env.GARMIN_EMAIL = "nobody@example.invalid";
process.env.GARMIN_PASSWORD = "not-a-password";

const { GarminConnect } = await import("../src/garmin/garminConnect.js");
const { getGarminClient, resetGarminClient } = await import("../src/garmin/client.js");
const { closeCache, getCache } = await import("../src/garmin/cache.js");
const { closeAppDb } = await import("../src/appDb.js");
const { closeHistoryDb } = await import("../src/history/store.js");
const { getBodyComposition } = await import("../src/tools/bodyComposition.js");
const { getSleepDataTool } = await import("../src/tools/sleep.js");

const REFUSED = "ERROR: (401), Unauthorized";
let signIns = 0;
let refused = 0;
let answered = 0;
let refuse: string | null = null; // what a signed-in client still answers with
let badDay: { date: Date; error: string } | null = null;

/** 401 until this very client has signed in. */
async function answer(client: { signedIn?: boolean }, body: unknown, date: Date): Promise<never> {
  let error = client.signedIn ? refuse : REFUSED;
  if (date.toDateString() === badDay?.date.toDateString()) {
    error = badDay.error;
  }
  if (error) {
    refused += 1;
    throw new Error(error);
  }
  answered += 1;
  return body as never;
}

Object.assign(GarminConnect.prototype, {
  async login(this: { signedIn?: boolean }) {
    signIns += 1;
    this.signedIn = true;
    return this;
  },
  exportToken: () => ({ oauth1: {}, oauth2: {} }),
  getDailyWeightData(this: { signedIn?: boolean }, date: Date) {
    return answer(this, { dateWeightList: [{ weight: 70000, timestampGMT: 1 }] }, date);
  },
  getSleepData(this: { signedIn?: boolean }, date: Date) {
    return answer(this, { dailySleepDTO: { sleepTimeSeconds: 25000 } }, date);
  },
});

/** The saved session: a client that was never signed in again. */
async function installExpiredClient(): Promise<void> {
  const expired = new GarminConnect({ username: "x", password: "x" });
  await getGarminClient(false, async (): Promise<GarminConnectInstance> => expired);
}

describe("a refused session is signed in again by the per-day tools", () => {
  beforeEach(async () => {
    resetGarminClient();
    getCache().clear();
    signIns = refused = answered = 0;
    refuse = null;
    badDay = null;
    await installExpiredClient();
  });

  after(() => {
    closeCache();
    closeAppDb();
    closeHistoryDb();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("body composition signs in once and answers in full", async () => {
    const result = await getBodyComposition({ days: 10 });

    assert.equal(signIns, 1);
    assert.equal(result.data?.recordedDays, 10);
    assert.equal(result.data?.unreachableDays, 0);
    assert.ok(refused <= 6, `the dead session was asked for ${refused} days`);
    assert.equal(answered, 10);
  });

  it("sleep signs in once and answers in full", async () => {
    const result = await getSleepDataTool({ nights: 7 });

    assert.equal(signIns, 1);
    assert.equal(result.data?.recordedNights, 7);
    assert.equal(result.data?.unreachableNights, 0);
  });

  it("tools that fail together share one sign-in", async () => {
    const [body, sleep] = await Promise.all([
      getBodyComposition({ days: 7 }),
      getSleepDataTool({ nights: 7 }),
    ]);

    assert.equal(signIns, 1);
    assert.equal(body.data?.recordedDays, 7);
    assert.equal(sleep.data?.recordedNights, 7);
  });

  it("says Garmin could not be reached when the new session is refused too", async () => {
    refuse = REFUSED;
    const result = await getBodyComposition({ days: 7 });

    assert.equal(signIns, 1);
    assert.equal(
      result.text,
      "Could not reach Garmin for any of the last 7 days. This is not the same as having no days recorded — try again shortly."
    );
  });

  it("keeps a day that failed for another reason as one failed day", async () => {
    await getBodyComposition({ days: 1 });
    // An error page that happens to hold "403" or "token" is still a rate limit or a server error.
    const page = "ERROR: (503), Service Unavailable, <script>token 8f403a</script>";
    for (const error of ["ERROR: (500), Server Error", "ERROR: (429), ray 8f403a", page]) {
      getCache().clear();
      signIns = 0;
      badDay = { date: new Date(), error };
      const result = await getBodyComposition({ days: 7 });

      assert.equal(signIns, 0, error);
      assert.equal(result.data?.recordedDays, 6, error);
      assert.equal(result.data?.unreachableDays, 1, error);
    }
  });
});
