import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import {
  appendRawPayload,
  closeHistoryDb,
  getActivitiesBetween,
  getIngestCheckpoint,
  getMetricSeries,
  getMetricsOn,
  latestRawPayloads,
  pruneRawPayloads,
  historyStats,
  markIngested,
  openHistoryDb,
  putActivities,
  putMetrics,
  rawPayloadRevisions,
} from "../src/history/store.js";
import type { ActivitySummary } from "../src/garmin/types.js";

describe("history store", () => {
  let directory: string;

  before(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "trainbud-history-"));
    openHistoryDb(path.join(directory, "history.db"));
  });

  after(() => {
    closeHistoryDb();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("round-trips a metric", () => {
    putMetrics("2026-08-19", [{ kind: "resting_hr", value: 52 }]);

    assert.deepEqual(getMetricSeries("resting_hr", "2026-08-01", "2026-08-31"), [
      { date: "2026-08-19", value: 52 },
    ]);
  });

  // Garmin restates data: a sleep score finalizes hours after waking, VO2 max is
  // recomputed after a qualifying activity. The normalized row is the current
  // truth, so it is overwritten rather than duplicated.
  it("upserts a metric rather than accumulating rows", () => {
    putMetrics("2026-08-18", [{ kind: "sleep_score", value: 71 }], 1000);
    putMetrics("2026-08-18", [{ kind: "sleep_score", value: 78 }], 2000);

    const series = getMetricSeries("sleep_score", "2026-08-18", "2026-08-18");
    assert.equal(series.length, 1);
    assert.equal(series[0]?.value, 78);
  });

  it("returns a series in ascending date order and clips to the range", () => {
    putMetrics("2026-07-01", [{ kind: "vo2max", value: 44 }]);
    putMetrics("2026-08-01", [{ kind: "vo2max", value: 45 }]);
    putMetrics("2026-08-19", [{ kind: "vo2max", value: 46 }]);

    assert.deepEqual(getMetricSeries("vo2max", "2026-08-01", "2026-08-19"), [
      { date: "2026-08-01", value: 45 },
      { date: "2026-08-19", value: 46 },
    ]);
  });

  it("writes several metrics for one date in a single call", () => {
    putMetrics("2026-08-17", [
      { kind: "stress_avg", value: 34 },
      { kind: "stress_max", value: 88 },
    ]);

    assert.equal(getMetricSeries("stress_avg", "2026-08-17", "2026-08-17").length, 1);
    assert.equal(getMetricSeries("stress_max", "2026-08-17", "2026-08-17").length, 1);
  });

  // The archive is append-only on purpose: keeping every fetch is what makes a
  // restatement visible instead of silently replacing what came before.
  it("keeps every raw payload revision", () => {
    appendRawPayload("2026-08-19", "sleep", { sleepScore: 71 }, 1000);
    appendRawPayload("2026-08-19", "sleep", { sleepScore: 78 }, 2000);

    const revisions = rawPayloadRevisions("2026-08-19", "sleep");
    assert.equal(revisions.length, 2);
    assert.equal(revisions[0]?.fetchedAt, 1000);
    assert.equal(JSON.parse(revisions[1]?.json ?? "{}").sleepScore, 78);
  });

  it("upserts the ingest checkpoint", () => {
    markIngested("2026-08-19", "stress", "empty", 1000);
    assert.equal(getIngestCheckpoint("2026-08-19", "stress")?.outcome, "empty");

    markIngested("2026-08-19", "stress", "data", 2000);
    const checkpoint = getIngestCheckpoint("2026-08-19", "stress");
    assert.equal(checkpoint?.outcome, "data");
    assert.equal(checkpoint?.fetchedAt, 2000);
  });

  it("reports no checkpoint for a date never fetched", () => {
    assert.equal(getIngestCheckpoint("2025-01-01", "sleep"), null);
  });

  it("keys activities on their Garmin id so re-ingesting does not duplicate", () => {
    const activity: ActivitySummary = {
      activityId: 991,
      name: "Morning Run",
      type: "running",
      startTimeLocal: "2026-08-19 07:30:00",
      distanceMeters: 5200,
      durationSeconds: 1920,
      averageHeartRate: 148,
      maxHeartRate: 171,
      elevationGainMeters: 42,
      calories: 310,
      averageSpeedMps: 2.7,
    };

    putActivities([activity]);
    putActivities([{ ...activity, name: "Morning Run (renamed)" }]);

    const stored = getActivitiesBetween("2026-08-19", "2026-08-19");
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.name, "Morning Run (renamed)");
    assert.equal(stored[0]?.date, "2026-08-19");
    assert.equal(stored[0]?.avgHr, 148);
  });

  it("keeps an activity with no distance", () => {
    putActivities([
      {
        activityId: 992,
        name: "Strength",
        type: "strength_training",
        startTimeLocal: "2026-08-18 18:00:00",
        distanceMeters: null,
        durationSeconds: 2700,
        averageHeartRate: 112,
        maxHeartRate: 150,
        elevationGainMeters: null,
        calories: 260,
        averageSpeedMps: null,
      },
    ]);

    const stored = getActivitiesBetween("2026-08-18", "2026-08-18");
    assert.equal(stored[0]?.distanceMeters, null);
    assert.equal(stored[0]?.durationSeconds, 2700);
  });

  it("reports the span the store covers", () => {
    const stats = historyStats();

    assert.ok(stats.metricRows > 0);
    assert.ok(stats.rawRows > 0);
    assert.equal(stats.activityRows, 2);
    assert.equal(stats.oldestDate, "2026-07-01");
    assert.equal(stats.newestDate, "2026-08-19");
    // The only day checkpointed empty above was then re-checkpointed as data,
    // which is the upsert working.
    assert.equal(stats.emptyDays, 0);
  });

  // The planner reads failed_at for every source, so a database that lacked it
  // would stop syncing altogether.
  it("adds failed_at to a checkpoint table created before it existed", () => {
    const file = path.join(directory, "old.db");
    const old = new Database(file);
    old.exec(`CREATE TABLE ingest_day (
      date       TEXT    NOT NULL,
      source     TEXT    NOT NULL,
      fetched_at INTEGER NOT NULL,
      outcome    TEXT    NOT NULL,
      PRIMARY KEY (date, source)
    );
    INSERT INTO ingest_day VALUES ('2026-08-19', 'sleep', 1000, 'data');`);
    old.close();

    closeHistoryDb();
    openHistoryDb(file);
    try {
      markIngested("2026-08-19", "sleep", "error", 2000);
      assert.deepEqual(
        { ...getIngestCheckpoint("2026-08-19", "sleep") },
        { fetchedAt: 1000, outcome: "data", failedAt: 2000, settled: null, coveredFrom: null }
      );
    } finally {
      closeHistoryDb();
      openHistoryDb(path.join(directory, "history.db"));
    }
  });

  // The server and `trainbud backfill` can both be the first to open an old file.
  it("rechecks the column under a write lock after another process adds it", () => {
    const file = path.join(directory, "old-race.db");
    const other = new Database(file, { timeout: 0 });
    other.exec("CREATE TABLE ingest_day (date TEXT, source TEXT, fetched_at INTEGER, outcome TEXT)");
    closeHistoryDb();

    const prepare = Database.prototype.prepare;
    const transaction = Database.prototype.transaction;
    const checks: boolean[] = [];
    let added = false;
    Database.prototype.prepare = function (this: Database.Database, sql: string) {
      // Typed by hand: .call drops prepare's default type argument, and the
      // statement became a union whose all() demands a parameter.
      const statement: Database.Statement = prepare.call(this, sql);
      if (sql !== "PRAGMA table_info(ingest_day)") {
        return statement;
      }
      return {
        all: () => {
          checks.push(this.inTransaction);
          if (checks.length === 2) {
            // A deferred transaction would let the other writer in here.
            assert.throws(() => other.exec("BEGIN IMMEDIATE"), { code: "SQLITE_BUSY" });
          }
          return statement.all();
        },
      } as unknown as typeof statement;
    } as typeof prepare;

    Database.prototype.transaction = function (
      this: Database.Database, fn: Parameters<typeof transaction>[0]
    ) {
      // The first real PRAGMA result has reached the caller. Let the other
      // connection win before this connection takes its write lock.
      if (checks.length === 1 && !added) {
        other.exec("ALTER TABLE ingest_day ADD COLUMN failed_at INTEGER");
        added = true;
      }
      return transaction.call(this, fn);
    } as typeof transaction;

    try {
      openHistoryDb(file);
      assert.equal(added, true);
      assert.deepEqual(checks, [false, true]);
    } finally {
      Database.prototype.transaction = transaction;
      Database.prototype.prepare = prepare;
      other.close();
      closeHistoryDb();
      openHistoryDb(path.join(directory, "history.db"));
    }
  });

  // Builds up to 0.9.0 stored Garmin's grams under these names, and rows this
  // old are never fetched again.
  it("repairs body masses stored in grams, once", () => {
    const file = path.join(directory, "history.db");
    putMetrics("2025-12-01", [
      { kind: "weight_kg", value: 74200 },
      { kind: "muscle_mass_kg", value: 60400 },
      { kind: "sleep_seconds", value: 27000 },
    ]);
    putMetrics("2025-12-02", [{ kind: "weight_kg", value: 74.2 }]);
    const values = (kind: "weight_kg" | "muscle_mass_kg" | "sleep_seconds") =>
      getMetricSeries(kind, "2025-12-01", "2025-12-02").map((point) => point.value);

    for (let open = 0; open < 2; open += 1) {
      closeHistoryDb();
      openHistoryDb(file);
      assert.deepEqual(values("weight_kg"), [74.2, 74.2]);
      assert.deepEqual(values("muscle_mass_kg"), [60.4]);
      assert.deepEqual(values("sleep_seconds"), [27000]);
    }
  });

  // The old build stored whichever weigh-in Connect listed last.
  it("repairs grams with the day's latest weigh-in when the archive still has it", () => {
    const file = path.join(directory, "history.db");
    const weighIn = (weight: number, timestampGMT: number) => ({
      calendarDate: "2024-11-05", weight, bodyFat: null, muscleMass: null, bmi: null, timestampGMT,
    });
    appendRawPayload("2024-11-05", "body_composition", {
      dateWeightList: [weighIn(75000, 2000), weighIn(74000, 1000)],
    });
    putMetrics("2024-11-05", [{ kind: "weight_kg", value: 74000 }]);

    closeHistoryDb();
    openHistoryDb(file);

    assert.deepEqual(getMetricSeries("weight_kg", "2024-11-05", "2024-11-05"), [
      { date: "2024-11-05", value: 75 },
    ]);
  });

  it("takes all three measurements from the archive, each from the latest entry that has it", () => {
    const file = path.join(directory, "history.db");
    const day = (date: string, entries: object[]) => {
      appendRawPayload(date, "body_composition", { dateWeightList: entries });
      putMetrics(date, [
        { kind: "weight_kg", value: 74000 },
        { kind: "muscle_mass_kg", value: 60000 },
      ]);
      markIngested(date, "body_composition", "data");
    };
    const of = { calendarDate: "2024-11-06" };
    day("2024-11-06", [
      { ...of, weight: 75000, bodyFat: 19, muscleMass: null, timestampGMT: 2000 },
      { ...of, weight: 74000, bodyFat: null, muscleMass: 60000, timestampGMT: 1000 },
    ]);
    day("2024-11-07", []);
    day("2024-11-08", [{ calendarDate: "2024-11-01", weight: 70000, timestampGMT: 1 }]);

    closeHistoryDb();
    openHistoryDb(file);

    const rows = (date: string) => Object.fromEntries(getMetricsOn(date));
    assert.deepEqual(rows("2024-11-06"), { weight_kg: 75, body_fat_pct: 19, muscle_mass_kg: 60 });
    assert.ok(getIngestCheckpoint("2024-11-06", "body_composition"));
    // One empty answer must not destroy a measurement: the rows stay, and the
    // day is asked again, so Connect decides through the normal replace rule.
    for (const date of ["2024-11-07", "2024-11-08"]) {
      assert.deepEqual(rows(date), { weight_kg: 74, muscle_mass_kg: 60 });
      assert.equal(getIngestCheckpoint(date, "body_composition"), null);
    }
  });

  // A clock that ran ahead and was set back must not decide which answer is newest.
  it("orders and prunes archived answers by when they were stored", () => {
    const now = 1_800_000_000;
    const keep = (date: string, stamps: number[]) =>
      stamps.forEach((stamp, i) => appendRawPayload(date, "body_composition", { i }, stamp));
    const stored = () =>
      rawPayloadRevisions("2024-12-01", "body_composition").map((r) => JSON.parse(r.json).i);

    keep("2024-12-01", [now + 300, now + 200, now + 100, now]);
    assert.equal(stored().at(-1), 3);
    assert.equal(latestRawPayloads("body_composition").at(-1)?.fetchedAt, now);

    pruneRawPayloads(now);
    assert.deepEqual(stored(), [1, 2, 3]);

    // Once the newest answer ages out, one stored before it must not come back.
    pruneRawPayloads(now + 180 * 86_400 + 50);
    assert.deepEqual(stored(), []);
  });

  // `trainbud backfill` and the server share this file, so an open that always
  // wrote would fail whenever the other one was busy writing.
  it("opens while another process is writing, when there is nothing to repair", () => {
    const file = path.join(directory, "history.db");
    closeHistoryDb();
    const other = new Database(file);
    other.exec("BEGIN IMMEDIATE");

    try {
      openHistoryDb(file);
      assert.equal(getMetricSeries("weight_kg", "2025-12-01", "2025-12-01")[0]?.value, 74.2);
    } finally {
      other.exec("ROLLBACK");
      other.close();
    }
  });

  // The trigger stands in for a write lock held past SQLite's five second wait.
  it("does not hand out the database when the repair failed", () => {
    const file = path.join(directory, "history.db");
    putMetrics("2025-12-03", [{ kind: "weight_kg", value: 74300 }]);
    closeHistoryDb();
    const other = new Database(file);
    other.exec(
      "CREATE TRIGGER refuse BEFORE UPDATE ON daily_metric BEGIN SELECT RAISE(ABORT, 'busy'); END"
    );

    try {
      assert.throws(() => openHistoryDb(file), /busy/);
      assert.throws(() => openHistoryDb(file), /busy/);
      other.exec("DROP TRIGGER refuse");
      openHistoryDb(file);
      assert.equal(getMetricSeries("weight_kg", "2025-12-03", "2025-12-03")[0]?.value, 74.3);
    } finally {
      other.close();
    }
  });
});
