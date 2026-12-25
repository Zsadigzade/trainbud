import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { buildScale, coverageText, scaleRow, weekView } from "../src/dashboardData.js";
import type { WeekReview } from "../src/detect/week.js";
import {
  findingText,
  forecastSentence,
  raceSentence,
  sessionsSentence,
  sleepDebtSentence,
} from "../src/dashboardText.js";
import { FINDING_KINDS } from "../src/detect/findings.js";
import type { DetectorInput } from "../src/detect/findings.js";
import type { UsualDetail } from "../src/detect/usual.js";
import { DEFAULT_PROFILE } from "../src/profile.js";
import type { MetricKind } from "../src/history/schema.js";

const today = DateTime.fromISO("2026-09-30T09:00:00") as DateTime<true>;
const day = (back: number) => today.minus({ days: back }).toISODate();

/** A store in memory: `values(kind, back)` is the figure `back` days ago. */
function input(values: (kind: MetricKind, back: number) => number | null): DetectorInput {
  return {
    now: today,
    series: (kind, days) => {
      const points = [];
      for (let back = days; back >= 0; back -= 1) {
        const value = values(kind, back);
        if (value !== null) points.push({ date: day(back), value });
      }
      return points;
    },
    activities: () => [],
    context: () => [],
  };
}

const usual: Partial<Record<MetricKind, number>> = {
  sleep_seconds: 7 * 3600,
  sleep_score: 80,
  resting_hr: 48,
  hrv_overnight: 50,
  stress_avg: 25,
  sleep_stress: 15,
};

function detail(more: Partial<UsualDetail>): UsualDetail {
  return {
    value: 52,
    date: day(0),
    median: 48,
    spread: 2,
    unit: " bpm",
    places: 0,
    text: "4 bpm above usual",
    positions: [0, 0, 0, 0, 0, 0, 66],
    days: 28,
    needed: 14,
    ...more,
  };
}

describe("a sentence per finding kind", () => {
  const values = {
    deltaBpm: 4,
    days: 3,
    baselineBpm: 48,
    debtHours: 3.4,
    nights: 7,
    baselineHours: 7.2,
    dropPercent: 12,
    baseline: 50,
    ratio: 1.62,
  };
  const title = (kind: (typeof FINDING_KINDS)[number]) => findingText({ kind, values }).title;

  it("says each measurement in plain words", () => {
    assert.equal(title("rhr_elevated"), "Your resting heart rate is 4 bpm above your usual");
    assert.equal(findingText({ kind: "rhr_elevated", values }).line, "For 3 days now. Your usual is 48 bpm.");
    assert.equal(title("sleep_debt"), "You are 3.4 h short of sleep");
    assert.equal(findingText({ kind: "sleep_debt", values }).line, "Over the last 7 nights, against your usual 7.2 h.");
    assert.equal(title("hrv_trend_break"), "Your HRV is 12% below your usual");
    assert.equal(title("load_ratio_high"), "Your training load is 1.6 times your usual");
    assert.equal(
      findingText({ kind: "load_ratio_low", values: { ratio: 0.6 } }).title,
      "Your training load is down to 0.6 times your usual"
    );
    assert.equal(title("recovery_strain"), "Resting heart rate, HRV and sleep stress are all off your usual");
  });

  it("has one for every kind, with no em dash in it", () => {
    for (const kind of FINDING_KINDS) {
      const text = findingText({ kind, values });
      assert.doesNotMatch(`${text.title} ${text.line}`, /—|undefined|NaN/);
    }
  });
});

describe("the week in sentences", () => {
  it("compares load with the week before", () => {
    assert.equal(
      sessionsSentence(212, 4, { current: 412, previous: 307 }),
      "3 h 32 min in 4 sessions. Load is up 34% on the week before."
    );
    assert.equal(
      sessionsSentence(45, 1, { current: 101, previous: 100 }),
      "45 min in 1 session. Load is about the same as the week before."
    );
    assert.equal(sessionsSentence(0, 0, null), "No training in the last 7 days.");
  });

  it("reads the forecast, the sleep debt and the race", () => {
    assert.equal(forecastSentence({ projectedRatio: null, verdict: "unknown" }), null);
    assert.match(
      forecastSentence({ projectedRatio: 1.4, verdict: "spike_ahead" }) ?? "",
      /1\.4 times your usual\. That is a sharp rise\./
    );
    assert.equal(sleepDebtSentence(null), null);
    assert.equal(sleepDebtSentence(3.4), "Over the last 7 nights you slept 3.4 h less than usual.");
    assert.equal(sleepDebtSentence(-1), "Over the last 7 nights you slept 1.0 h more than usual.");
    assert.equal(sleepDebtSentence(0.2), "Over the last 7 nights you slept about as much as usual.");
    assert.equal(
      raceSentence({ text: "Club 5k", daysAway: 4, phase: "race_week" }),
      "Race: Club 5k, in 4 days. Race week."
    );
  });

  it("says why nothing can be compared", () => {
    assert.equal(coverageText("ready", 40, day(0)).title, "Everything is at your usual");
    assert.equal(coverageText("cold", 6, day(0)).title, "Still learning your usual");
    assert.equal(coverageText("cold", 0, null).title, "No data yet");
    assert.equal(coverageText("stale", 40, "2026-09-12").title, "Your data stops at 12 Sep");
  });
});

describe("the state of a number", () => {
  const state = (key: Parameters<typeof scaleRow>[0], more: Partial<UsualDetail>) =>
    scaleRow(key, detail(more), null, DEFAULT_PROFILE, today).state;

  it("follows the user's own thresholds", () => {
    assert.equal(state("recovery", { value: 71 }), "good");
    assert.equal(state("sleep", { value: 6.6 }), "caution");
    assert.equal(state("stress", { value: 60 }), "hard");
    // Resting heart rate is graded on the distance from the median, never the rate.
    assert.equal(state("resting_hr", { value: 49, median: 48 }), "good");
    assert.equal(state("resting_hr", { value: 54, median: 48 }), "hard");
    assert.equal(state("resting_hr", { value: 54, median: null }), "unknown");
  });

  it("follows the detector's rule for load, and leaves HRV ungraded", () => {
    assert.equal(state("load", { value: 1.1 }), "good");
    assert.equal(state("load", { value: 1.6 }), "caution");
    assert.equal(state("load", { value: 2.1 }), "hard");
    assert.equal(state("load", { value: 0.5 }), "caution");
    assert.equal(state("hrv", { value: 20 }), "unknown");
  });

  it("says from when a number is, and how far the usual is from known", () => {
    const row = (key: "sleep" | "resting_hr", more: Partial<UsualDetail>) =>
      scaleRow(key, detail(more), null, DEFAULT_PROFILE, today);
    assert.equal(row("sleep", { date: day(3) }).note, "Night of 27 Sep");
    assert.equal(row("resting_hr", { date: day(3) }).note, "From 27 Sep");
    assert.equal(row("sleep", { positions: null, text: null, days: 3 }).note, "3 of 14 days");
    assert.equal(row("sleep", { positions: null, text: null, days: 3 }).learning, "3 of 14 days");
    assert.equal(scaleRow("sleep", null, null, DEFAULT_PROFILE, today).value, null);
  });
});

describe("the scale", () => {
  const rows = (values: Parameters<typeof input>[0]) =>
    Object.fromEntries(buildScale(input(values), DEFAULT_PROFILE).map((row) => [row.key, row]));

  it("lists the six metrics in the order of the page", () => {
    assert.deepEqual(
      buildScale(input(() => null), DEFAULT_PROFILE).map((row) => row.label),
      ["Recovery", "Sleep", "Resting HR", "HRV", "Stress", "Training load"]
    );
  });

  it("places today's numbers against the usual, with 30 days behind each", () => {
    const scale = rows((kind, back) => (kind === "resting_hr" && back === 0 ? 52 : (usual[kind] ?? null)));
    assert.equal(scale["resting_hr"]?.value, "52");
    assert.equal(scale["resting_hr"]?.note, "4 bpm above usual");
    assert.equal(scale["resting_hr"]?.positions?.length, 7);
    assert.equal(scale["sleep"]?.value, "7.0");
    assert.equal(scale["sleep"]?.note, "at your usual");
    assert.equal(scale["recovery"]?.trend?.points.length, 30);
    assert.ok(scale["recovery"]?.trend?.points.every((point) => point.value !== null));
    assert.equal(scale["load"]?.trend, null);
  });

  it("keeps the newest number when today has none, and says from when", () => {
    const scale = rows((kind, back) => (back < 3 ? null : (usual[kind] ?? null)));
    assert.equal(scale["hrv"]?.value, "50");
    assert.equal(scale["hrv"]?.note, "Night of 27 Sep");
    assert.equal(scale["stress"]?.note, "From 27 Sep");
    assert.equal(scale["recovery"]?.note, "Night of 27 Sep");
    assert.equal(scale["sleep"]?.trend?.points.at(-1)?.value, null);
  });

  it("treats a night of zero seconds as a gap", () => {
    const scale = rows((kind, back) => (kind === "sleep_seconds" && back === 0 ? 0 : (usual[kind] ?? null)));
    assert.equal(scale["sleep"]?.trend?.points.at(-1)?.value, null);
    assert.equal(scale["recovery"]?.trend?.points.at(-1)?.value, null);
  });

  it("counts the days while still learning", () => {
    const scale = rows((kind, back) => (back > 5 ? null : (usual[kind] ?? null)));
    assert.equal(scale["sleep"]?.positions, null);
    assert.equal(scale["sleep"]?.learning, "5 of 14 days");
  });

  it("counts toward the three weeks the load needs, instead of calling it not measured", () => {
    const scale = rows((kind, back) => (back > 5 ? null : (usual[kind] ?? null)));
    assert.equal(scale["load"]?.value, null);
    assert.equal(scale["load"]?.learning, "6 of 21 days");
    const full = rows((kind, back) => (back > 20 ? null : (usual[kind] ?? null)));
    assert.equal(full["load"]?.learning, null);
    assert.equal(rows(() => null)["load"]?.learning, null);
  });
});

describe("the week before", () => {
  const review = (previousSessions: number, sleep: number | null) =>
    ({
      end: "2026-09-30",
      ready: false,
      headline: "",
      sessions: 3,
      previousSessions,
      movingMinutes: 100,
      previousMovingMinutes: previousSessions * 30,
      dayMinutes: [0, 0, 0, 0, 0, 0, 0],
      dayLetters: "TFSSMTW",
      metrics: [
        { key: "load", label: "Load", unit: " TRIMP", current: 270, previous: 0 },
        { key: "sleep", label: "Sleep", unit: " h", current: 7, previous: sleep },
      ],
      forecast: { projectedRatio: null },
      sleep: { debtHours: null },
    }) as unknown as WeekReview;
  const before = (r: WeekReview) => weekView(r).rows.map((row) => row.previous);

  it("shows a week with nothing recorded as no data, never as zeros", () => {
    assert.deepEqual(before(review(0, null)), ["no data", "no data", "no data", "no data"]);
  });

  it("leaves the sleep sentence out when the warning above already says how short the nights were", () => {
    const short = { ...review(3, 7), sleep: { debtHours: 8.3 } } as unknown as WeekReview;
    assert.match(weekView(short).sleepDebt ?? "", /8\.3 h less/);
    assert.equal(weekView(short, true).sleepDebt, null);
  });

  it("keeps a real zero when the week was recorded", () => {
    assert.deepEqual(before(review(0, 7)), ["0", "0 min", "0", "7.0 h"]);
  });
});
