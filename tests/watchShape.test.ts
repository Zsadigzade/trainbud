import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { shapeForWatch, type WatchSummary } from "../src/watchApi.js";

// The Forerunner 55 widget has 64 KB, and 2.0.4 used 51.5 KB of it before the
// cached summary was even read -- 9.8 KB left to deserialise it. A summary is
// held in memory at several times its JSON size, so every field the server adds
// is paid for on that watch whether it draws the field or not. The rule a
// finding fired on is about 120 characters, the sleep movers two more lines, and
// together they were enough to run the widget out of memory in the simulator.
//
// So a field goes only to a build that draws it: `why` and `sleep.moved` from
// 2.1.0, and not at all to a watch that says it is short on memory.

function summary(): WatchSummary {
  return {
    daily_overview: { recovery: 62, sleep_h: 6.3, stress: 31, vo2max: 46 },
    recovery: null,
    sleep: { hours: 6.3, score: 66, label: "Good", moved: ["Deep 40m (1h24m)", "Stress 33 (20)"] },
    activity: null,
    stress: null,
    vo2max: null,
    heart_rate: null,
    findings: [
      { kind: "load_ratio_high", severity: "warn", headline: "Load is 2.31x", short: "Load 2.3x avg", why: "Your 7-day TRIMP of 400 was over 1.5x your 28-day weekly average of 173." },
    ],
    coverage: { days: 99, ready: true, throughDate: "2026-09-15", staleDays: 0 },
    week: null,
    race: null,
    prompts: [],
    ai_configured: true,
    states: { recovery: "caution", sleep: "hard", stress: "caution", resting_hr: "good" },
    display: { name: null, units: "metric", cards: ["today"] },
    alert: { level: "warn", count: 1 },
    budget: { exceeded: false, incomplete: false },
    updated_at: "2026-09-15T07:13:12.642Z",
    ai_insight: null,
  } as WatchSummary;
}

function findingKeys(shaped: WatchSummary): string[] {
  return Object.keys(shaped.findings[0] ?? {}).sort();
}

describe("the watch payload is shaped for the build asking", () => {
  it("gives a 2.1.0 watch the rule and the sleep movers", () => {
    const shaped = shapeForWatch(summary(), { build: "2.1.0", lite: false });
    assert.ok(findingKeys(shaped).includes("why"));
    assert.deepEqual(shaped.sleep?.moved, ["Deep 40m (1h24m)", "Stress 33 (20)"]);
  });

  it("leaves both off for 2.0.4, which draws neither", () => {
    const shaped = shapeForWatch(summary(), { build: "2.0.4", lite: false });
    assert.ok(!findingKeys(shaped).includes("why"));
    assert.equal(shaped.sleep?.moved, undefined);
    assert.equal(shaped.findings[0]?.short, "Load 2.3x avg", "2.0.4 draws the short line");
  });

  it("leaves both off for a watch that says it is short on memory", () => {
    const shaped = shapeForWatch(summary(), { build: "2.1.0", lite: true });
    assert.ok(!findingKeys(shaped).includes("why"));
    assert.equal(shaped.sleep?.moved, undefined);
  });

  it("treats a missing or unreadable build as an old one", () => {
    for (const build of [null, "", "dev", "2"]) {
      const shaped = shapeForWatch(summary(), { build, lite: false });
      assert.ok(!findingKeys(shaped).includes("why"), `build ${String(build)}`);
    }
  });

  it("compares versions numerically, not as strings", () => {
    assert.ok(findingKeys(shapeForWatch(summary(), { build: "2.10.0", lite: false })).includes("why"));
    assert.ok(findingKeys(shapeForWatch(summary(), { build: "3.0.0", lite: false })).includes("why"));
  });

  it("does not touch the cached summary it was given", () => {
    const original = summary();
    shapeForWatch(original, { build: "2.0.4", lite: true });
    assert.ok(findingKeys(original).includes("why"));
    assert.ok(original.sleep?.moved);
  });
});

/** The summary with everything 3.0.0 added on top of the one above. */
function full(): WatchSummary {
  const old = before();
  return {
    ...old,
    activity: { ...old.activity!, when: "Yesterday" },
    findings: old.findings.map((finding) => ({
      ...finding,
      metric: "load" as const,
      label: "Training load",
      value: "2.3x",
      detail: "above your usual week",
    })),
    week: { ...old.week!, days_min: [0, 40, 0, 62, 0, 90, 20], day_letters: "FSSMTWT" },
    usual: {
      recovery: ["8 below usual", 0, 1, 2, 3, 4, 5, -67],
      sleep: ["0.9 h below usual", null, 1, 2, 3, 4, 5, -75],
      stress: null,
      resting_hr: ["3 bpm above usual", 0, 1, 2, 3, 4, 5, 67],
      hrv: null,
      load: ["2.3x your usual", null, null, null, null, null, null, 100],
    },
  };
}

/** What the server sent before 3.0.0 existed, in the same key order. */
function before(): WatchSummary {
  return {
    ...summary(),
    activity: { name: "Morning Run", distance_km: 5.2, distance_display: "5.20 km", duration_min: 32, avg_hr: 148, date: "2026-09-14 07:30:00" },
    week: { sessions: 4, previous_sessions: 3, moving_minutes: 212, load_delta_pct: 34, sleep_debt_h: 3.4, sleep_habitual_h: 7.2, sleep_consistency: "steady", forecast_ratio: 1.1, forecast_verdict: "on_track", ready: true, headline: "4 sessions this week." } as WatchSummary["week"],
  };
}

/** What a build without the detail screen has always had taken off. */
function beforeShort(): WatchSummary {
  const old = before();
  return {
    ...old,
    findings: old.findings.map(({ why: _why, ...rest }) => rest as WatchSummary["findings"][number]),
    sleep: { hours: 6.3, score: 66, label: "Good" },
  };
}

describe("the new fields go to 3.0.0 watches only", () => {
  const same = (build: string | null, lite: boolean, expected: WatchSummary) =>
    assert.equal(JSON.stringify(shapeForWatch(full(), { build, lite })), JSON.stringify(expected), `build ${String(build)}`);

  it("gives older watches byte for byte what they had", () => {
    same("2.1.0", false, before());
    for (const build of ["2.0.4", null, "", "dev"]) {
      same(build, false, beforeShort());
    }
    same("2.1.0", true, beforeShort());
    same(null, true, beforeShort());
  });

  it("gives 3.0.0 everything", () => {
    same("3.0.0", false, full());
    same("3.1.2", false, full());
  });

  it("gives a lite 3.0.0 watch the short form", () => {
    const shaped = shapeForWatch(full(), { build: "3.0.0", lite: true });
    assert.deepEqual(shaped.findings, [
      { kind: "load_ratio_high", severity: "warn", short: "Load 2.3x avg", metric: "load", label: "Training load", value: "2.3x", detail: "above your usual week" },
    ]);
    assert.deepEqual(shaped.usual, {
      recovery: ["8 below usual", -67],
      sleep: ["0.9 h below usual", -75],
      stress: null,
      resting_hr: ["3 bpm above usual", 67],
      hrv: null,
      load: ["2.3x your usual", 100],
    });
    assert.equal(shaped.sleep?.moved, undefined);
    assert.deepEqual(shaped.week, full().week);
    assert.equal(shaped.activity?.when, "Yesterday");
  });
});
