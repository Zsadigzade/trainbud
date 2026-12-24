import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { appConfig } from "../config.js";
import { mapWeightData } from "../garmin/daily.js";
import type { WeightDataResponse } from "../garmin/garminApiTypes.js";
import type { ActivitySummary } from "../garmin/types.js";
import { parseActivityLocalDateTime, parseIsoDate } from "../utils/helpers.js";
import { restrictExistingFile } from "../utils/secretFile.js";
import {
  HISTORY_SCHEMA,
  type IngestOutcome,
  type IngestSource,
  type MetricKind,
} from "./schema.js";

// SECTION: History store
//
// Kept in its own database rather than in app.db. app.db holds settings, pair
// tokens and prompt jobs -- small, operational, and safe to delete. This one
// grows to a year of measurements plus every raw response behind them, and
// wanting to drop or back up one without the other is the normal case.

export interface MetricPoint {
  date: string;
  value: number;
}

export interface StoredActivity {
  activityId: number;
  date: string;
  startTimeLocal: string;
  name: string;
  type: string;
  distanceMeters: number | null;
  durationSeconds: number | null;
  avgHr: number | null;
  maxHr: number | null;
  elevationGainMeters: number | null;
  calories: number | null;
  averageSpeedMps: number | null;
}

export interface HistoryStats {
  metricRows: number;
  rawRows: number;
  activityRows: number;
  oldestDate: string | null;
  newestDate: string | null;
  /** Days asked about that Garmin had nothing for -- usually pre-purchase. */
  emptyDays: number;
}

let db: Database.Database | null = null;

function defaultHistoryPath(): string {
  return path.resolve(path.dirname(appConfig.cachePath), "history.db");
}

export function openHistoryDb(databasePath = defaultHistoryPath()): Database.Database {
  if (db) {
    return db;
  }

  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const database = new Database(databasePath);

  try {
    // A year of the user's sleep, heart rate and HRV, plus every raw Connect
    // response behind it. `app.db` was hardened for holding an API key and this
    // was left at better-sqlite3's default 0644 -- readable by every account on
    // the machine. It is the most personal file the app writes.
    restrictExistingFile(databasePath);
    database.exec(HISTORY_SCHEMA);
    addMissingColumns(database);
    repairGramWeights(database);
  } catch (error) {
    // Kept out of `db`, so the next call prepares it again instead of using it half prepared.
    database.close();
    throw error;
  }

  db = database;
  return db;
}

/**
 * Rows written before Garmin's grams were converted. Safe on every open: no
 * body reaches 1000 kg. It looks first because an UPDATE takes the write lock
 * even when it matches nothing, and an open must not wait for another writer.
 */
function repairGramWeights(database: Database.Database): void {
  const inGrams = "kind IN ('weight_kg', 'muscle_mass_kg') AND value >= 1000";

  const affected = database.prepare(`SELECT DISTINCT date FROM daily_metric WHERE ${inGrams}`);
  if (affected.all().length === 0) {
    return;
  }

  // The old build kept whichever weigh-in Connect listed last, and kept rows a
  // later answer no longer had. Where the archive still has a weigh-in for the day,
  // all three measurements are taken from it again; other days are divided.
  const archived = database.prepare(
    `SELECT json, fetched_at AS fetchedAt FROM raw_payload
     WHERE date = ? AND source = 'body_composition'
     ORDER BY id DESC LIMIT 1`
  );
  const remove = database.prepare(
    `DELETE FROM daily_metric
     WHERE date = ? AND kind IN ('weight_kg', 'muscle_mass_kg', 'body_fat_pct')`
  );
  const insert = database.prepare(
    "INSERT INTO daily_metric (date, kind, value, fetched_at) VALUES (?, ?, ?, ?)"
  );
  const askAgain = database.prepare(
    "DELETE FROM ingest_day WHERE date = ? AND source = 'body_composition'"
  );

  database
    .transaction(() => {
      for (const { date } of affected.all() as Array<{ date: string }>) {
        const row = archived.get(date) as { json: string; fetchedAt: number } | undefined;
        const answer = row ? archivedWeighIns(date, row.json) : null;
        if (!row || !answer) {
          continue;
        }

        const entry = answer[0];
        // One empty answer must not destroy a measurement. Connect decides on the
        // next run: a real deletion removes the rows then, a bad answer is healed.
        if (!entry) {
          askAgain.run(date);
          continue;
        }

        remove.run(date);
        for (const [kind, value] of [
          ["weight_kg", entry.weightKg],
          ["muscle_mass_kg", entry.muscleMassKg],
          ["body_fat_pct", entry.bodyFatPercent],
        ] as const) {
          if (value != null) insert.run(date, kind, value, row.fetchedAt);
        }
      }
      database.exec(`UPDATE daily_metric SET value = value / 1000 WHERE ${inGrams}`);
    })
    .immediate();
}

/** The day's weigh-in in an archived response, possibly none. Null when it cannot be read. */
function archivedWeighIns(date: string, json: string) {
  try {
    return mapWeightData(parseIsoDate(date), JSON.parse(json) as WeightDataResponse);
  } catch {
    // An unreadable archive row leaves the day to the plain division.
    return null;
  }
}

/**
 * The columns that `CREATE TABLE IF NOT EXISTS` cannot deliver.
 *
 * There is no migration framework here and this is the first thing that needed
 * one. `IF NOT EXISTS` skips the whole statement for a table that already
 * exists, so a column added to the schema above reaches a fresh install and
 * never reaches the database that has been collecting this user's history for
 * months -- which is the only one that matters.
 *
 * `PRAGMA table_info` then `ALTER TABLE ADD COLUMN` is idempotent, does not
 * rewrite the table, and costs nothing on every open after the first. Adding
 * the next one means adding a line here, not writing a framework.
 */
function addMissingColumns(database: Database.Database): void {
  const wanted: Array<{ table: string; column: string; definition: string }> = [
    { table: "context_entry", column: "mutes", definition: "TEXT" },
    { table: "ingest_day", column: "failed_at", definition: "INTEGER" },
    { table: "ingest_day", column: "settled", definition: "INTEGER" },
    { table: "ingest_day", column: "covered_from", definition: "TEXT" },
  ];

  const missing = () => {
    const existing = new Map<string, string[]>();
    for (const { table } of wanted) {
      if (!existing.has(table)) {
        const columns = database.prepare(`PRAGMA table_info(${table})`).all() as Array<{
          name: string;
        }>;
        existing.set(table, columns.map((column) => column.name));
      }
    }
    return wanted.filter(({ table, column }) => {
      const columns = existing.get(table) ?? [];
      return columns.length > 0 && !columns.includes(column);
    });
  };

  if (missing().length === 0) {
    return;
  }

  // Looked at again under the write lock: the server and a backfill can both
  // be the first to open an old file, and the second ALTER would throw.
  database
    .transaction(() => {
      for (const { table, column, definition } of missing()) {
        database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      }
    })
    .immediate();
}

function getDb(): Database.Database {
  return db ?? openHistoryDb();
}

/** The same handle, for the sibling modules that share this database. */
export function getHistoryDb(): Database.Database {
  return getDb();
}

export function closeHistoryDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

// SECTION: Metrics

/**
 * `replacing` names the kinds this answer speaks for. A row of one of them that
 * the answer leaves out is removed: Connect no longer has it, so neither do we.
 */
export function putMetrics(
  date: string,
  metrics: Array<{ kind: MetricKind; value: number }>,
  fetchedAt = nowSeconds(),
  replacing: readonly MetricKind[] = []
): void {
  if (metrics.length === 0 && replacing.length === 0) {
    return;
  }

  const statement = getDb().prepare(
    `INSERT INTO daily_metric (date, kind, value, fetched_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(date, kind) DO UPDATE SET
       value = excluded.value,
       fetched_at = excluded.fetched_at`
  );
  const remove = getDb().prepare("DELETE FROM daily_metric WHERE date = ? AND kind = ?");

  const writeAll = getDb().transaction(
    (rows: Array<{ kind: MetricKind; value: number }>) => {
      for (const kind of replacing) {
        remove.run(date, kind);
      }
      for (const row of rows) {
        // A non-finite value is not a measurement. NaN reaching a store is how
        // the recovery score spent months rendering as "null/100" -- guard at
        // the boundary rather than discovering it three layers up.
        if (Number.isFinite(row.value)) {
          statement.run(date, row.kind, row.value, fetchedAt);
        }
      }
    }
  );

  writeAll(metrics);
}

/**
 * Every measurement recorded for one day, by kind.
 *
 * The thin half of the store fallback: `raw_payload` is bounded to 180 days,
 * these rows are never pruned, so this is what can still answer for a day
 * older than the archive. It carries the numbers the detectors need and none of
 * the detail behind them, which is the honest trade -- the alternative was
 * having nothing to say at all.
 */
export function getMetricsOn(date: string): Map<MetricKind, number> {
  const rows = getDb()
    .prepare("SELECT kind, value FROM daily_metric WHERE date = ?")
    .all(date) as Array<{ kind: MetricKind; value: number }>;

  return new Map(rows.map((row) => [row.kind, row.value]));
}

/**
 * The most recent dates the store holds anything for, newest first.
 *
 * Needed because every tool's window is anchored to today. With the record
 * ending 2026-08-21 and Garmin unreachable on 2026-09-03, "the last 7 nights"
 * selects seven days the store has never had a row for, and the answer comes
 * back empty while seventy nights sit in the table. The window has to be able
 * to move to where the data is, and then say that it did.
 *
 * Union of both halves of the store: `raw_payload` is per-source and bounded to
 * 180 days, `daily_metric` is shared and never pruned. A date that turns out to
 * hold nothing for the source asked about is dropped by the caller's mapper.
 */
export function newestStoredDates(source: IngestSource, limit: number): string[] {
  const rows = getDb()
    .prepare(
      `SELECT date FROM (
         SELECT DISTINCT date FROM raw_payload WHERE source = ?
         UNION
         SELECT DISTINCT date FROM daily_metric
       )
       ORDER BY date DESC
       LIMIT ?`
    )
    .all(source, limit) as Array<{ date: string }>;

  return rows.map((row) => row.date);
}

/** Whether any row of this kind has ever been stored. */
export function hasMetricKind(kind: MetricKind): boolean {
  return getDb().prepare("SELECT 1 FROM daily_metric WHERE kind = ? LIMIT 1").get(kind) !== undefined;
}

export function getMetricSeries(
  kind: MetricKind,
  startDate: string,
  endDate: string
): MetricPoint[] {
  return getDb()
    .prepare(
      `SELECT date, value FROM daily_metric
       WHERE kind = ? AND date >= ? AND date <= ?
       ORDER BY date ASC`
    )
    .all(kind, startDate, endDate) as MetricPoint[];
}

// SECTION: Raw archive

export function appendRawPayload(
  date: string,
  source: IngestSource,
  payload: unknown,
  fetchedAt = nowSeconds()
): void {
  getDb()
    .prepare(
      "INSERT INTO raw_payload (date, source, fetched_at, json) VALUES (?, ?, ?, ?)"
    )
    .run(date, source, fetchedAt, JSON.stringify(payload ?? null));
}

/**
 * How many revisions of one (date, source) are worth keeping.
 *
 * The archive exists because Garmin restates data -- a sleep score finalises
 * hours after waking, VO2 max is recomputed after a qualifying activity -- and
 * an archive that overwrote would hide the revision worth seeing. But the table
 * was append-only with no ceiling at all, and every backfill re-writes every day
 * it touches: a nightly catch-up over a year of history adds a row per day per
 * source per run, forever. Three revisions keep the restatement visible; the
 * fourth only records that a scheduler ran.
 */
export const RAW_REVISIONS_KEPT = 3;

/**
 * Age past which a raw payload is dropped entirely. The derived rows --
 * daily_metric, activity, ingest_day -- are never touched by pruning, so
 * history and every baseline computed from it survive intact. What is lost is
 * only the ability to re-derive a day older than this from the original JSON.
 */
export const RAW_RETENTION_DAYS = 180;

export interface RawPruneResult {
  /** Rows dropped for being older than the retention window. */
  agedOut: number;
  /** Rows dropped for being the fourth or later revision of one day. */
  supersededRevisions: number;
}

/**
 * Bound the raw archive. Safe to call repeatedly; it is a no-op once the table
 * is already within both limits.
 */
export function pruneRawPayloads(
  now = nowSeconds(),
  retentionDays = RAW_RETENTION_DAYS,
  revisionsKept = RAW_REVISIONS_KEPT
): RawPruneResult {
  const database = getDb();
  const cutoff = now - retentionDays * 86_400;

  return database.transaction((): RawPruneResult => {
    // An answer stored before an aged-out one goes with it, or a row stamped by a
    // clock that ran ahead would outlive the answer that replaced it.
    const agedOut = database
      .prepare(
        `DELETE FROM raw_payload
         WHERE EXISTS (
           SELECT 1 FROM raw_payload AS later
           WHERE later.date = raw_payload.date AND later.source = raw_payload.source
             AND later.id >= raw_payload.id AND later.fetched_at < ?
         )`
      )
      .run(cutoff).changes;

    // Rank within each (date, source) newest-first and drop everything past the
    // cut. By id, the order they were stored in: a timestamp follows the clock.
    const supersededRevisions = database
      .prepare(
        `DELETE FROM raw_payload
         WHERE id IN (
           SELECT id FROM (
             SELECT id, ROW_NUMBER() OVER (
               PARTITION BY date, source ORDER BY id DESC
             ) AS rank
             FROM raw_payload
           )
           WHERE rank > ?
         )`
      )
      .run(revisionsKept).changes;

    return { agedOut, supersededRevisions };
  })();
}

/** The newest archived revision of every date for one source, oldest date first. */
export function latestRawPayloads(
  source: IngestSource
): Array<{ date: string; fetchedAt: number; json: string }> {
  return getDb()
    .prepare(
      `SELECT date, fetched_at AS fetchedAt, json FROM (
         SELECT date, fetched_at, json, ROW_NUMBER() OVER (
           PARTITION BY date ORDER BY id DESC
         ) AS rank
         FROM raw_payload
         WHERE source = ?
       )
       WHERE rank = 1
       ORDER BY date ASC`
    )
    .all(source) as Array<{ date: string; fetchedAt: number; json: string }>;
}

export function rawPayloadRevisions(
  date: string,
  source: IngestSource
): Array<{ fetchedAt: number; json: string }> {
  return getDb()
    .prepare(
      `SELECT fetched_at AS fetchedAt, json FROM raw_payload
       WHERE date = ? AND source = ?
       ORDER BY id ASC`
    )
    .all(date, source) as Array<{ fetchedAt: number; json: string }>;
}

// SECTION: Write order

/**
 * A number for one request, taken before it is sent. A later request gets a
 * higher one even within the same second, in another process, or after the
 * clock was set back.
 */
export function nextRequestNumber(): number {
  const row = getDb()
    .prepare(
      `INSERT INTO request_counter (id, value) VALUES (1, 1)
       ON CONFLICT(id) DO UPDATE SET value = value + 1
       RETURNING value`
    )
    .get() as { value: number };
  return row.value;
}

/**
 * False when a later request has already written this key, else records this one.
 * Call it inside the transaction that does the writing.
 */
export function claimWrite(key: string, source: IngestSource, request: number): boolean {
  return (
    getDb()
      .prepare(
        `INSERT INTO write_order (date, source, request) VALUES (?, ?, ?)
         ON CONFLICT(date, source) DO UPDATE SET request = excluded.request
         WHERE excluded.request >= write_order.request`
      )
      .run(key, source, request).changes > 0
  );
}

// SECTION: Ingest checkpoints

export interface IngestCheckpoint {
  fetchedAt: number;
  outcome: IngestOutcome;
  /** When a later read of an already answered day last failed. */
  failedAt: number | null;
  /** 1 or 0 as judged when the day was read; null on rows from before it was kept. */
  settled: number | null;
  coveredFrom: string | null;
}

/** A failed read never replaces an earlier answer; it only records when it failed. */
export function markIngested(
  date: string,
  source: IngestSource,
  outcome: IngestOutcome,
  fetchedAt = nowSeconds(),
  facts: { settled?: boolean; coveredFrom?: string } = {}
): void {
  const update =
    outcome === "error"
      ? "failed_at = excluded.fetched_at"
      : `fetched_at = excluded.fetched_at, outcome = excluded.outcome,
         settled = excluded.settled, covered_from = excluded.covered_from`;

  getDb()
    .prepare(
      `INSERT INTO ingest_day (date, source, fetched_at, outcome, settled, covered_from)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(date, source) DO UPDATE SET ${update}`
    )
    .run(
      date,
      source,
      fetchedAt,
      outcome,
      facts.settled === undefined ? null : Number(facts.settled),
      facts.coveredFrom ?? null
    );
}

export function getIngestCheckpoint(
  date: string,
  source: IngestSource
): IngestCheckpoint | null {
  const row = getDb()
    .prepare(
      "SELECT fetched_at AS fetchedAt, outcome, failed_at AS failedAt, settled, covered_from AS coveredFrom FROM ingest_day WHERE date = ? AND source = ?"
    )
    .get(date, source) as IngestCheckpoint | undefined;

  return row ?? null;
}

/** Every checkpointed date for a source, for the ingest planner. */
export function listIngestedDates(source: IngestSource): Map<string, IngestCheckpoint> {
  const rows = getDb()
    .prepare(
      "SELECT date, fetched_at AS fetchedAt, outcome, failed_at AS failedAt, settled, covered_from AS coveredFrom FROM ingest_day WHERE source = ?"
    )
    .all(source) as Array<IngestCheckpoint & { date: string }>;

  return new Map(rows.map((row) => [row.date, row]));
}

// SECTION: Activities

function activityDate(activity: ActivitySummary): string {
  return (
    parseActivityLocalDateTime(activity.startTimeLocal).toISODate() ??
    activity.startTimeLocal.slice(0, 10)
  );
}

export function putActivities(
  activities: ActivitySummary[],
  fetchedAt = nowSeconds()
): void {
  if (activities.length === 0) {
    return;
  }

  const statement = getDb().prepare(
    `INSERT INTO activity (
       activity_id, date, start_time_local, name, type,
       distance_m, duration_s, avg_hr, max_hr,
       elevation_gain_m, calories, avg_speed_mps, fetched_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(activity_id) DO UPDATE SET
       date = excluded.date,
       start_time_local = excluded.start_time_local,
       name = excluded.name,
       type = excluded.type,
       distance_m = excluded.distance_m,
       duration_s = excluded.duration_s,
       avg_hr = excluded.avg_hr,
       max_hr = excluded.max_hr,
       elevation_gain_m = excluded.elevation_gain_m,
       calories = excluded.calories,
       avg_speed_mps = excluded.avg_speed_mps,
       fetched_at = excluded.fetched_at`
  );

  const writeAll = getDb().transaction((rows: ActivitySummary[]) => {
    for (const activity of rows) {
      statement.run(
        activity.activityId,
        activityDate(activity),
        activity.startTimeLocal,
        activity.name,
        activity.type,
        activity.distanceMeters,
        activity.durationSeconds,
        activity.averageHeartRate,
        activity.maxHeartRate,
        activity.elevationGainMeters,
        activity.calories,
        activity.averageSpeedMps,
        fetchedAt
      );
    }
  });

  writeAll(activities);
}

export function getActivitiesBetween(startDate: string, endDate: string): StoredActivity[] {
  return getDb()
    .prepare(
      `SELECT
         activity_id       AS activityId,
         date,
         start_time_local  AS startTimeLocal,
         name,
         type,
         distance_m        AS distanceMeters,
         duration_s        AS durationSeconds,
         avg_hr            AS avgHr,
         max_hr            AS maxHr,
         elevation_gain_m  AS elevationGainMeters,
         calories,
         avg_speed_mps     AS averageSpeedMps
       FROM activity
       WHERE date >= ? AND date <= ?
       ORDER BY start_time_local ASC`
    )
    .all(startDate, endDate) as StoredActivity[];
}

// SECTION: Stats

export function historyStats(): HistoryStats {
  const database = getDb();

  const count = (table: string): number =>
    (database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;

  const span = database
    .prepare("SELECT MIN(date) AS oldest, MAX(date) AS newest FROM daily_metric")
    .get() as { oldest: string | null; newest: string | null };

  // Days, not rows. `ingest_day` is keyed (date, source) across six sources, so
  // counting rows reported "Days Garmin had no data for: 1590" on a store
  // covering 366 dates -- four and a half years' worth, from a line whose whole
  // job is to reassure someone that a short span is Garmin's fault rather than a
  // broken backfill. A number that cannot be a number of days does the opposite.
  //
  // A day Garmin had no data for is a date where no source returned data AND at
  // least one said so. A date whose only checkpoints are errors is a day nobody
  // managed to ask about, which is a different fact and stays out of this count.
  const emptyDays = (
    database
      .prepare(
        `SELECT COUNT(*) AS count FROM (
           SELECT date
           FROM ingest_day
           GROUP BY date
           HAVING SUM(outcome = 'data') = 0 AND SUM(outcome = 'empty') > 0
         )`
      )
      .get() as { count: number }
  ).count;

  return {
    metricRows: count("daily_metric"),
    rawRows: count("raw_payload"),
    activityRows: count("activity"),
    oldestDate: span.oldest,
    newestDate: span.newest,
    emptyDays,
  };
}
