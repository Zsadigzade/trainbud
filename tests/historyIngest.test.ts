import { describe, it, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DateTime } from "luxon";
import Database from "better-sqlite3";
import { pendingWork, runIngest } from "../src/history/ingest.js";
import {
  closeHistoryDb,
  getActivitiesBetween,
  getHistoryDb,
  getIngestCheckpoint,
  getMetricSeries,
  markIngested,
  openHistoryDb,
  rawPayloadRevisions,
} from "../src/history/store.js";
import type { GarminConnectInstance } from "../src/garmin/garminConnect.js";

const NOW = DateTime.fromISO("2026-08-19T12:00:00", { zone: "utc" });

let directory: string;
let dbIndex = 0;

function freshDb(): void {
  closeHistoryDb();
  directory ??= fs.mkdtempSync(path.join(os.tmpdir(), "trainbud-ingest-"));
  dbIndex += 1;
  openHistoryDb(path.join(directory, `ingest-${dbIndex}.db`));
}

interface FakeCounts {
  sleep: number;
  heartRate: number;
  weight: number;
  get: number;
}

function fakeClient(
  counts: FakeCounts,
  overrides: { failSleep?: boolean; stressLevel?: number } = {}
): GarminConnectInstance {
  return {
    getSleepData: async () => {
      counts.sleep += 1;
      if (overrides.failSleep) {
        throw new Error("Connect said no");
      }
      return {
        avgOvernightHrv: 44,
        hrvStatus: "BALANCED",
        dailySleepDTO: {
          sleepTimeSeconds: 22680,
          deepSleepSeconds: 4800,
          lightSleepSeconds: 13080,
          remSleepSeconds: 4800,
          awakeCount: 2,
          avgSleepStress: 21,
          sleepScores: { overall: { value: 78 } },
        },
      };
    },
    getHeartRate: async () => {
      counts.heartRate += 1;
      return { restingHeartRate: 52, maxHeartRate: 171, heartRateValues: [] };
    },
    getDailyWeightData: async () => {
      counts.weight += 1;
      return { dateWeightList: [] };
    },
    get: async (url: string) => {
      counts.get += 1;
      if (url.includes("dailyStress")) {
        // -1 is what Connect reports for a day the watch was not worn, and
        // it reports it for every field, not just the average.
        const level = overrides.stressLevel ?? 34;
        return { avgStressLevel: level, maxStressLevel: level < 0 ? level : 88 };
      }
      return { generic: { vo2MaxValue: 46 } };
    },
  } as unknown as GarminConnectInstance;
}

function newCounts(): FakeCounts {
  return { sleep: 0, heartRate: 0, weight: 0, get: 0 };
}

describe("ingest planning", () => {
  beforeEach(() => {
    freshDb();
  });

  after(() => {
    closeHistoryDb();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("plans every day of every source on an empty store", () => {
    const work = pendingWork({ days: 3, sources: ["sleep", "stress"], now: NOW });

    assert.equal(work.length, 6);
  });

  // A backfill that is killed halfway should leave the most recent history
  // behind, not the oldest.
  it("plans the newest date first", () => {
    const work = pendingWork({ days: 3, sources: ["sleep"], now: NOW });

    assert.deepEqual(
      work.map((item) => item.date),
      ["2026-08-19", "2026-08-18", "2026-08-17"]
    );
  });

  // Otherwise every run re-fetches the same year of days the watch was not worn.
  it("never revisits an old day that came back empty", () => {
    markIngested("2026-06-01", "sleep", "empty", NOW.toUnixInteger() - 7200);
    const work = pendingWork({ days: 120, sources: ["sleep"], now: NOW });

    assert.ok(!work.some((item) => item.date === "2026-06-01"));
  });

  it("retries an old day that errored", () => {
    markIngested("2026-06-01", "sleep", "error", 1);
    const work = pendingWork({ days: 120, sources: ["sleep"], now: NOW });

    assert.ok(work.some((item) => item.date === "2026-06-01"));
  });

  // A sleep score finalizes hours after waking and Connect reports -2 for a day
  // still in progress, so a recent day is never a final answer.
  it("re-fetches the last three days even when they are already checkpointed", () => {
    const stale = NOW.toUnixInteger() - 7200;
    for (const date of ["2026-08-19", "2026-08-18", "2026-08-17", "2026-08-16"]) {
      markIngested(date, "sleep", "data", stale);
    }

    const work = pendingWork({ days: 10, sources: ["sleep"], now: NOW });

    assert.deepEqual(
      work.map((item) => item.date),
      ["2026-08-19", "2026-08-18", "2026-08-17", "2026-08-15", "2026-08-14", "2026-08-13", "2026-08-12", "2026-08-11", "2026-08-10"]
    );
  });

  // Read at 08:00 on the day itself, then the computer was off for five days.
  it("re-reads once a day that was still unfinished when it was fetched", async () => {
    const morning = DateTime.fromISO("2026-08-14T08:00:00", { zone: "utc" }).toUnixInteger();
    markIngested("2026-08-14", "sleep", "data", morning);
    const options = { days: 6, sources: ["sleep" as const], now: NOW };
    const planned = () => pendingWork(options).some((item) => item.date === "2026-08-14");

    assert.ok(planned());
    await runIngest(fakeClient(newCounts()), { ...options, delayMs: 0 });
    assert.ok(!planned());
  });

  // The re-read above can fail. The reading it was meant to replace is still
  // good, so one bad day must not cost a request on every hourly run.
  it("keeps a good checkpoint when the re-read fails, and tries again a day later", async () => {
    const morning = DateTime.fromISO("2026-08-14T08:00:00", { zone: "utc" }).toUnixInteger();
    markIngested("2026-08-14", "sleep", "data", morning);
    const asked: string[] = [];
    const failing = {
      getSleepData: async (date: Date) => {
        asked.push(DateTime.fromJSDate(date).toISODate() ?? "");
        throw new Error("Connect said no");
      },
    } as unknown as GarminConnectInstance;

    for (let hour = 0; hour < 48; hour += 1) {
      await runIngest(failing, {
        days: 8,
        delayMs: 0,
        sources: ["sleep"],
        now: NOW.plus({ hours: hour }),
      });
    }

    assert.equal(getIngestCheckpoint("2026-08-14", "sleep")?.outcome, "data");
    assert.equal(asked.filter((date) => date === "2026-08-14").length, 2);
  });

  // A daily sync last reads a day two to three days after it began; asking
  // again would add a request per source per day, forever.
  it("accepts a reading taken a full day after the date ended", () => {
    const nextDay = DateTime.fromISO("2026-08-16T00:00:00", { zone: "utc" }).toUnixInteger();
    markIngested("2026-08-14", "sleep", "data", nextDay);
    const work = pendingWork({ days: 6, sources: ["sleep"], now: NOW });

    assert.ok(!work.some((item) => item.date === "2026-08-14"));
  });

  it("leaves a recent day alone when it was checkpointed moments ago", () => {
    markIngested("2026-08-19", "sleep", "data", NOW.toUnixInteger() - 60);
    const work = pendingWork({ days: 1, sources: ["sleep"], now: NOW });

    assert.equal(work.length, 0);
  });

  // The clock ran a week ahead while these were read, then it was set right.
  // A stamp from the future says nothing about the day.
  it("does not trust a checkpoint stamped later than now", () => {
    const ahead = NOW.plus({ days: 7 }).toUnixInteger();
    const morning = DateTime.fromISO("2026-08-13T08:00:00", { zone: "utc" }).toUnixInteger();
    markIngested("2026-08-18", "sleep", "data", ahead);
    markIngested("2026-08-14", "sleep", "data", ahead);
    markIngested("2026-08-13", "sleep", "data", morning);
    markIngested("2026-08-13", "sleep", "error", ahead);

    const work = pendingWork({ days: 7, sources: ["sleep"], now: NOW }).map((item) => item.date);

    assert.ok(work.includes("2026-08-18"), "a recent day waits a week for its re-read");
    assert.ok(work.includes("2026-08-14"), "an old day counts as settled for ever");
    assert.ok(work.includes("2026-08-13"), "a failed re-read waits a week for its retry");
  });
});

describe("ingest execution", () => {
  beforeEach(() => {
    freshDb();
  });

  it("writes both metric rows and the raw archive", async () => {
    const counts = newCounts();
    const result = await runIngest(fakeClient(counts), {
      days: 2,
      delayMs: 0,
      sources: ["sleep", "stress"],
      now: NOW,
    });

    assert.equal(result.fetched, 4);
    assert.equal(result.errors, 0);
    assert.equal(counts.sleep, 2);

    assert.deepEqual(getMetricSeries("sleep_score", "2026-08-18", "2026-08-19"), [
      { date: "2026-08-18", value: 78 },
      { date: "2026-08-19", value: 78 },
    ]);
    assert.equal(getMetricSeries("hrv_overnight", "2026-08-19", "2026-08-19")[0]?.value, 44);
    assert.equal(getMetricSeries("stress_avg", "2026-08-19", "2026-08-19")[0]?.value, 34);
    assert.equal(rawPayloadRevisions("2026-08-19", "sleep").length, 1);
  });

  // The run's clock, not the computer's: they differ here by more than the retention window.
  it("does not prune what the run itself just archived", async () => {
    await runIngest(fakeClient(newCounts()), {
      days: 1,
      delayMs: 0,
      sources: ["sleep"],
      now: NOW.minus({ years: 1 }),
    });

    assert.equal(rawPayloadRevisions("2025-08-19", "sleep").length, 1);
  });

  it("does no work the second time except inside the stale window", async () => {
    const first = newCounts();
    await runIngest(fakeClient(first), { days: 10, delayMs: 0, sources: ["sleep"], now: NOW });
    assert.equal(first.sleep, 10);

    const second = newCounts();
    const result = await runIngest(fakeClient(second), {
      days: 10,
      delayMs: 0,
      sources: ["sleep"],
      now: NOW.plus({ hours: 2 }),
    });

    assert.equal(second.sleep, 3);
    assert.equal(result.fetched, 3);
  });

  // Connect reports -1 for a day the watch was not worn. Averaging that in
  // pulls a weekly figure below anything the scale can produce.
  it("records a sentinel day as ingested but stores no measurement", async () => {
    const counts = newCounts();
    await runIngest(fakeClient(counts, { stressLevel: -1 }), {
      days: 1,
      delayMs: 0,
      sources: ["stress"],
      now: NOW,
    });

    assert.equal(getMetricSeries("stress_avg", "2026-08-19", "2026-08-19").length, 0);
    assert.equal(getIngestCheckpoint("2026-08-19", "stress")?.outcome, "empty");
  });

  it("keeps going when one day fails and records the failure", async () => {
    const counts = newCounts();
    const result = await runIngest(fakeClient(counts, { failSleep: true }), {
      days: 3,
      delayMs: 0,
      sources: ["sleep"],
      now: NOW,
    });

    assert.equal(counts.sleep, 3);
    assert.equal(result.errors, 3);
    assert.equal(getIngestCheckpoint("2026-08-19", "sleep")?.outcome, "error");
  });

  // The archive, the numbers and the checkpoint of a day go together. Here the
  // checkpoint write fails, which is where a crash would leave half a day.
  it("writes nothing for a day whose checkpoint cannot be written", async () => {
    getHistoryDb().exec(
      `CREATE TRIGGER no_checkpoint BEFORE INSERT ON ingest_day
       BEGIN SELECT RAISE(ABORT, 'disk gone'); END`
    );

    await assert.rejects(
      runIngest(fakeClient(newCounts()), { days: 1, delayMs: 0, sources: ["sleep"], now: NOW })
    );

    assert.equal(rawPayloadRevisions("2026-08-19", "sleep").length, 0);
    assert.deepEqual(getMetricSeries("sleep_score", "2026-08-19", "2026-08-19"), []);
  });

  // A fixture is a copy for tests; failing to write one says nothing about the day.
  it("keeps a good day when its capture file cannot be written", async () => {
    const notADirectory = path.join(directory, `capture-${dbIndex}`);
    fs.writeFileSync(notADirectory, "");

    const result = await runIngest(fakeClient(newCounts()), {
      days: 1,
      delayMs: 0,
      sources: ["sleep"],
      now: NOW,
      captureDir: notADirectory,
    });

    assert.equal(result.errors, 0);
    assert.equal(getIngestCheckpoint("2026-08-19", "sleep")?.outcome, "data");
  });

  it("makes no request at all when the signal is already aborted", async () => {
    const counts = newCounts();
    const controller = new AbortController();
    controller.abort();

    const result = await runIngest(fakeClient(counts), {
      days: 5,
      delayMs: 0,
      sources: ["sleep"],
      now: NOW,
      signal: controller.signal,
    });

    assert.equal(counts.sleep, 0);
    assert.equal(result.fetched, 0);
  });

  it("reports progress for every date it touches", async () => {
    const seen: string[] = [];
    await runIngest(newCountsClient(), {
      days: 2,
      delayMs: 0,
      sources: ["heart_rate"],
      now: NOW,
      onProgress: (progress) => seen.push(`${progress.source}:${progress.date}:${progress.outcome}`),
    });

    assert.deepEqual(seen, ["heart_rate:2026-08-19:data", "heart_rate:2026-08-18:data"]);
  });

  function newCountsClient(): GarminConnectInstance {
    return fakeClient(newCounts());
  }

  after(() => {
    closeHistoryDb();
  });
});

// Connect answers a day with no weigh-in with an empty list, and a request it
// could not serve with an error. Only the first says the old reading is gone.
describe("a re-read replaces what the day held", () => {
  beforeEach(() => {
    freshDb();
  });

  after(() => {
    closeHistoryDb();
  });

  const weighIn = {
    calendarDate: "2026-08-19",
    weight: 81200,
    bodyFat: 18.5,
    muscleMass: 38100,
    bmi: 24.1,
    timestampGMT: 1,
  };

  async function readScale(answer: () => unknown, hoursLater: number): Promise<void> {
    const client = { getDailyWeightData: async () => answer() } as unknown as GarminConnectInstance;
    await runIngest(client, {
      days: 1,
      delayMs: 0,
      sources: ["body_composition"],
      now: NOW.plus({ hours: hoursLater }),
    });
  }

  it("drops a weigh-in that was deleted in Connect", async () => {
    await readScale(() => ({ dateWeightList: [weighIn] }), 0);
    await readScale(() => ({ dateWeightList: [] }), 2);

    assert.deepEqual(getMetricSeries("weight_kg", "2026-08-19", "2026-08-19"), []);
  });

  it("drops the muscle mass a replacement weigh-in does not have", async () => {
    await readScale(() => ({ dateWeightList: [weighIn] }), 0);
    await readScale(
      () => ({ dateWeightList: [{ ...weighIn, weight: 80900, muscleMass: null, timestampGMT: 2 }] }),
      2
    );

    assert.deepEqual(getMetricSeries("muscle_mass_kg", "2026-08-19", "2026-08-19"), []);
    assert.deepEqual(getMetricSeries("weight_kg", "2026-08-19", "2026-08-19"), [
      { date: "2026-08-19", value: 80.9 },
    ]);
  });

  it("keeps the weigh-in when the re-read fails", async () => {
    await readScale(() => ({ dateWeightList: [weighIn] }), 0);
    await readScale(() => {
      throw new Error("Error in getDailyWeightData: socket hang up");
    }, 2);

    assert.deepEqual(getMetricSeries("weight_kg", "2026-08-19", "2026-08-19"), [
      { date: "2026-08-19", value: 81.2 },
    ]);
  });
});

// The server's hourly run and `trainbud backfill` can read the same day at once.
describe("two writers on one day", () => {
  beforeEach(() => {
    freshDb();
  });

  after(() => {
    closeHistoryDb();
  });

  const scale = (weight: number, meanwhile?: () => Promise<void>) =>
    ({
      getDailyWeightData: async () => {
        await meanwhile?.();
        return { dateWeightList: [{ calendarDate: "2026-08-19", weight, timestampGMT: 1 }] };
      },
    }) as unknown as GarminConnectInstance;

  const options = (minutesLater: number) => ({
    days: 1,
    delayMs: 0,
    sources: ["body_composition" as const],
    now: NOW.plus({ minutes: minutesLater }),
  });

  it("keeps the newer answer when an older request returns last", async () => {
    // Asked first, answered last: the second run starts and ends in between.
    const slow = scale(74000, async () => {
      await runIngest(scale(75000), options(1));
    });

    await runIngest(slow, options(0));

    assert.deepEqual(getMetricSeries("weight_kg", "2026-08-19", "2026-08-19"), [
      { date: "2026-08-19", value: 75 },
    ]);
  });
});

// Two requests can start within one second, or after the clock was set back.
describe("requests are ordered by when they were made, not by the clock", () => {
  beforeEach(() => {
    freshDb();
  });

  after(() => {
    closeHistoryDb();
  });

  it("keeps a weigh-in when an earlier request with the same stamp returns empty", async () => {
    const run = (answer: () => Promise<unknown>) =>
      runIngest({ getDailyWeightData: answer } as unknown as GarminConnectInstance, {
        days: 1,
        delayMs: 0,
        sources: ["body_composition"],
        now: NOW,
      });

    await run(async () => {
      await run(async () => ({ dateWeightList: [{ weight: 75000, timestampGMT: 1 }] }));
      return { dateWeightList: [] };
    });

    assert.deepEqual(getMetricSeries("weight_kg", "2026-08-19", "2026-08-19"), [
      { date: "2026-08-19", value: 75 },
    ]);
  });

  it("protects the day a VO2 max reading was measured on", async () => {
    const vo2 = (value: number, meanwhile?: () => Promise<unknown>) =>
      ({
        get: async () => {
          await meanwhile?.();
          return { generic: { calendarDate: "2026-08-19", vo2MaxValue: value } };
        },
      }) as unknown as GarminConnectInstance;
    const run = (client: GarminConnectInstance, now: DateTime) =>
      runIngest(client, { days: 1, delayMs: 0, sources: ["vo2max"], now });

    // Asked about the 18th first; the 19th is asked and answered in between.
    await run(
      vo2(42, () => run(vo2(46), NOW)),
      NOW.minus({ days: 1 })
    );

    assert.equal(getMetricSeries("vo2max", "2026-08-19", "2026-08-19")[0]?.value, 46);
  });

  it("does not let a late activity page undo a newer one", async () => {
    const client = (name: string, meanwhile?: () => Promise<unknown>) =>
      ({
        getActivities: async () => {
          await meanwhile?.();
          return [
            {
              activityId: 1,
              activityName: name,
              startTimeLocal: "2026-08-19 07:30:00",
              activityType: { typeKey: "running" },
            },
          ];
        },
      }) as unknown as GarminConnectInstance;
    const run = (value: GarminConnectInstance) =>
      runIngest(value, { days: 1, delayMs: 0, sources: ["activities"], now: NOW });

    await run(client("Old name", () => run(client("New name"))));

    assert.equal(getActivitiesBetween("2026-08-19", "2026-08-19")[0]?.name, "New name");
  });
});

describe("what a checkpoint remembers about its request", () => {
  beforeEach(() => {
    freshDb();
  });

  after(() => {
    closeHistoryDb();
  });

  it("still rereads a day read unfinished after the time zone moved", async () => {
    await runIngest(fakeClient(newCounts()), {
      days: 2,
      delayMs: 0,
      sources: ["sleep"],
      now: DateTime.fromISO("2026-08-15T23:00:00", { zone: "UTC-7" }),
    });

    const later = DateTime.fromISO("2026-08-25T12:00:00", { zone: "UTC+2" });
    const planned = pendingWork({ days: 12, sources: ["sleep"], now: later });

    assert.ok(planned.some((unit) => unit.date === "2026-08-14"));
  });

  it("does not let a short activity request stand in for a longer one", async () => {
    const client = { getActivities: async () => [] } as unknown as GarminConnectInstance;
    const plan = (days: number) =>
      pendingWork({ days, sources: ["activities"], now: NOW.plus({ minutes: 5 }) }).length;

    await runIngest(client, { days: 1, delayMs: 0, sources: ["activities"], now: NOW });
    assert.equal(plan(30), 1);

    await runIngest(client, { days: 30, delayMs: 0, sources: ["activities"], now: NOW });
    assert.equal(plan(30), 0);
    assert.equal(plan(1), 0);
  });

  it("adds its columns to a database made before them", () => {
    const file = path.join(directory, "old-checkpoints.db");
    closeHistoryDb();
    const old = new Database(file);
    old.exec(`CREATE TABLE ingest_day (date TEXT NOT NULL, source TEXT NOT NULL,
      fetched_at INTEGER NOT NULL, outcome TEXT NOT NULL, PRIMARY KEY (date, source));
      INSERT INTO ingest_day VALUES ('2026-08-01', 'sleep', ${NOW.toUnixInteger()}, 'data'),
        ('2026-08-19', 'activities', ${NOW.toUnixInteger()}, 'data');`);
    old.close();

    openHistoryDb(file);

    // No stored fact: the day is judged as before, the activity list is asked once more.
    const planned = (source: "sleep" | "activities") =>
      pendingWork({ days: 19, sources: [source], now: NOW }).map((unit) => unit.date);
    assert.ok(!planned("sleep").includes("2026-08-01"));
    assert.deepEqual(planned("activities"), ["2026-08-19"]);
    markIngested("2026-08-19", "activities", "data", NOW.toUnixInteger(), {
      coveredFrom: "2026-08-01",
    });
    assert.deepEqual(planned("activities"), []);
  });
});

// The watch has a purchase date. Walking newest-first, a long unbroken run of
// empty days means the device did not exist yet, and every older request is
// spent against an account for nothing.
describe("early stop past the start of the record", () => {
  beforeEach(() => {
    freshDb();
  });

  after(() => {
    closeHistoryDb();
  });

  function emptyClient(counts: FakeCounts, dataUntilOffset: number): GarminConnectInstance {
    return {
      getSleepData: async (date?: Date) => {
        counts.sleep += 1;
        const offset = Math.round(
          (NOW.startOf("day").toMillis() - (date?.getTime() ?? 0)) / 86_400_000
        );
        if (offset > dataUntilOffset) {
          return { avgOvernightHrv: null };
        }
        return {
          avgOvernightHrv: 44,
          dailySleepDTO: {
            sleepTimeSeconds: 22680,
            deepSleepSeconds: 4800,
            lightSleepSeconds: 13080,
            remSleepSeconds: 4800,
            awakeCount: 2,
          },
        };
      },
    } as unknown as GarminConnectInstance;
  }

  it("stops a source after a long unbroken run of empty days", async () => {
    const counts = newCounts();
    const result = await runIngest(emptyClient(counts, 4), {
      days: 200,
      delayMs: 0,
      sources: ["sleep"],
      now: NOW,
      stopAfterEmptyDays: 10,
    });

    // 5 days of data, then 10 empties, then it gives up.
    assert.equal(counts.sleep, 15);
    assert.ok(result.skipped > 0);
  });

  // Skipping is not the same claim as "we asked and there was nothing", so the
  // abandoned days keep no checkpoint and a later run can still reach them.
  it("leaves the abandoned days uncheckpointed", async () => {
    await runIngest(emptyClient(newCounts(), 4), {
      days: 200,
      delayMs: 0,
      sources: ["sleep"],
      now: NOW,
      stopAfterEmptyDays: 10,
    });

    const oldDate = NOW.startOf("day").minus({ days: 150 }).toISODate() ?? "";
    assert.equal(getIngestCheckpoint(oldDate, "sleep"), null);
  });

  it("keeps going when the empty run is broken by real data", async () => {
    const counts = newCounts();
    await runIngest(emptyClient(counts, 400), {
      days: 30,
      delayMs: 0,
      sources: ["sleep"],
      now: NOW,
      stopAfterEmptyDays: 10,
    });

    assert.equal(counts.sleep, 30);
  });

  it("does not stop at all when the limit is zero", async () => {
    const counts = newCounts();
    await runIngest(emptyClient(counts, 2), {
      days: 40,
      delayMs: 0,
      sources: ["sleep"],
      now: NOW,
      stopAfterEmptyDays: 0,
    });

    assert.equal(counts.sleep, 40);
  });
});

// Activities are paged, not fetched per date, so they need their own path.
// Without it getActivitiesBetween is always empty and the load-ratio detector
// can never fire, which is how this shipped unnoticed the first time.
describe("activity ingest", () => {
  beforeEach(() => {
    freshDb();
  });

  after(() => {
    closeHistoryDb();
  });

  function pagingClient(pages: number[][], calls: Array<[number, number]>): GarminConnectInstance {
    return {
      getActivities: async (start = 0, limit = 100) => {
        calls.push([start, limit]);
        const page = pages[Math.floor(start / limit)] ?? [];
        return page.map((offset, index) => ({
          activityId: start + index + 1,
          activityName: "Run",
          startTimeLocal:
            (NOW.startOf("day").minus({ days: offset }).toISODate() ?? "") + " 07:30:00",
          distance: 8000,
          duration: 2700,
          averageHR: 145,
          maxHR: 165,
          elevationGain: 20,
          calories: 400,
          averageSpeed: 3,
          activityType: { typeKey: "running" },
        }));
      },
    } as unknown as GarminConnectInstance;
  }

  it("stores the activities it pages through", async () => {
    const calls: Array<[number, number]> = [];
    await runIngest(pagingClient([[0, 1, 2]], calls), {
      days: 30,
      delayMs: 0,
      sources: ["activities"],
      now: NOW,
    });

    const stored = getActivitiesBetween(
      NOW.startOf("day").minus({ days: 30 }).toISODate() ?? "",
      NOW.startOf("day").toISODate() ?? ""
    );
    assert.equal(stored.length, 3);
    assert.equal(stored[0]?.avgHr, 145);
  });

  // The pool is ordered newest first, so the first activity older than the
  // window means every remaining page is older still.
  it("stops paging once it passes the start of the window", async () => {
    const calls: Array<[number, number]> = [];
    await runIngest(pagingClient([[1, 2, 200], [400, 500]], calls), {
      days: 30,
      delayMs: 0,
      sources: ["activities"],
      now: NOW,
    });

    assert.equal(calls.length, 1, "should not have asked for a second page");
  });

  // 30 days are today and the 29 before it, the same dates the other sources get.
  it("stores nothing older than the window", async () => {
    await runIngest(pagingClient([[1, 29, 30, 200]], []), {
      days: 30,
      delayMs: 0,
      sources: ["activities"],
      now: NOW,
    });

    const stored = getActivitiesBetween("2000-01-01", "2100-01-01").map((item) => item.date);
    assert.deepEqual(
      stored.sort(),
      [29, 1].map((days) => NOW.startOf("day").minus({ days }).toISODate())
    );
  });

  // A page shorter than the page size is already the end of the list.
  it("does not ask for another page after a short one", async () => {
    const calls: Array<[number, number]> = [];
    await runIngest(pagingClient([[1, 2], [3]], calls), {
      days: 30,
      delayMs: 0,
      sources: ["activities"],
      now: NOW,
    });

    assert.equal(calls.length, 1);
  });

  it("stops on an empty page after a full one", async () => {
    const calls: Array<[number, number]> = [];
    const fullPage = Array.from({ length: 100 }, () => 1);

    await runIngest(pagingClient([fullPage, []], calls), {
      days: 30,
      delayMs: 0,
      sources: ["activities"],
      now: NOW,
    });

    assert.equal(calls.length, 2);
  });

  it("counts as one unit of work rather than one per day", async () => {
    const calls: Array<[number, number]> = [];
    const result = await runIngest(pagingClient([[1, 2]], calls), {
      days: 365,
      delayMs: 0,
      sources: ["activities"],
      now: NOW,
    });

    assert.equal(result.fetched, 1);
  });
});

// The VO2 max endpoint ignores the date it is asked about and answers with the
// current reading. Recording that under the requested date wrote one real
// measurement across every day in the range as invented history.
describe("VO2 max lands on the day it was measured", () => {
  beforeEach(() => {
    freshDb();
  });

  after(() => {
    closeHistoryDb();
  });

  function latestOnlyClient(): GarminConnectInstance {
    return {
      get: async (url: string) => {
        if (url.includes("maxmet")) {
          return { generic: { calendarDate: "2026-08-12", vo2MaxValue: 46 } };
        }
        return {};
      },
    } as unknown as GarminConnectInstance;
  }

  it("writes one row on the measured date, not one per day asked about", async () => {
    await runIngest(latestOnlyClient(), {
      days: 30,
      delayMs: 0,
      sources: ["vo2max"],
      now: NOW,
      stopAfterEmptyDays: 0,
    });

    const rows = getMetricSeries("vo2max", "2026-01-01", "2026-12-31");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.date, "2026-08-12");
    assert.equal(rows[0]?.value, 46);
  });

  // Otherwise every pre-purchase day answers "data" forever and the empty-run
  // stop can never trip on this source.
  it("marks a day whose reading belongs elsewhere as empty", async () => {
    await runIngest(latestOnlyClient(), {
      days: 5,
      delayMs: 0,
      sources: ["vo2max"],
      now: NOW,
      stopAfterEmptyDays: 0,
    });

    assert.equal(getIngestCheckpoint("2026-08-19", "vo2max")?.outcome, "empty");
    assert.equal(getIngestCheckpoint("2026-08-17", "vo2max")?.outcome, "empty");
  });
});

describe("a maintenance page instead of data", () => {
  beforeEach(() => {
    freshDb();
  });

  after(() => {
    closeHistoryDb();
  });

  it("keeps the numbers and asks the day again", async () => {
    const sources = ["sleep", "heart_rate", "stress", "vo2max", "activities"] as const;
    const run = (client: GarminConnectInstance, hoursLater: number) =>
      runIngest(client, {
        days: 1,
        delayMs: 0,
        sources: [...sources],
        now: NOW.plus({ hours: hoursLater }),
      });
    const rows = () =>
      getHistoryDb().prepare("SELECT date, kind, value FROM daily_metric ORDER BY date, kind").all();

    const working = { ...fakeClient(newCounts()), getActivities: async () => [] };
    await run(working, 0);
    const before = rows();
    assert.ok(before.length > 0);

    const page = async () => "<html>Scheduled maintenance</html>";
    const result = await run(
      { getSleepData: page, getHeartRate: page, get: page, getActivities: page } as unknown as GarminConnectInstance,
      // Two days on: the day is over, so an answer now would settle it.
      48
    );

    assert.deepEqual(rows(), before);
    assert.equal(result.fetched, 0);
    assert.equal(rawPayloadRevisions("2026-08-19", "heart_rate").length, 1);
    assert.equal(getIngestCheckpoint("2026-08-19", "heart_rate")?.settled, 0);
  });
});
