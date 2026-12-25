import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { buildUsual, findingNumbers, loadPosition, usualDetails } from "../src/detect/usual.js";
import type { DetectorInput, Finding, FindingKind } from "../src/detect/findings.js";
import type { MetricKind } from "../src/history/schema.js";
import type { StoredActivity } from "../src/history/store.js";

const NOW = DateTime.fromISO("2026-08-19T20:00:00", { zone: "utc" });

/** The date `ago` days before `now`, in `now`'s own zone. */
function day(ago: number, now: DateTime = NOW): string {
  return now.startOf("day").minus({ days: ago }).toISODate() ?? "";
}

/** Values by days ago: at(0) is today's, undefined is a day with no row. */
type Stored = Partial<Record<MetricKind, (ago: number) => number | undefined>>;

function input(stored: Stored, now: DateTime = NOW, activities: StoredActivity[] = []): DetectorInput {
  return {
    now,
    series: (kind, days) => {
      const points = [];
      for (let ago = days; ago >= 0; ago -= 1) {
        const value = stored[kind]?.(ago);
        if (value !== undefined) {
          points.push({ date: day(ago, now), value });
        }
      }
      return points;
    },
    activities: () => activities,
    context: () => [],
  };
}

/** `today` for ago 0, then `history` steady values before it. */
function resting(today: number | undefined, usual: number, history = 40) {
  return (ago: number) => (ago === 0 ? today : ago <= history ? usual : undefined);
}

describe("how much history a usual needs", () => {
  it("is null with 13 days before today and present with 14", () => {
    assert.equal(buildUsual(input({ resting_hr: resting(50, 50, 13) })).resting_hr, null);
    assert.deepEqual(buildUsual(input({ resting_hr: resting(50, 50, 14) })).resting_hr, [
      "at your usual", 0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it("only counts the 28 days before today", () => {
    const old = (ago: number) => (ago === 0 || ago > 28 ? 50 : ago <= 13 ? 50 : undefined);
    assert.equal(buildUsual(input({ resting_hr: old })).resting_hr, null);
  });
});

describe("the numbers behind the tuple", () => {
  it("gives the median and the spread after the floor, and the tuple's own text and positions", () => {
    const stored = input({ resting_hr: resting(53, 50) });
    const detail = usualDetails(stored).resting_hr;
    assert.deepEqual(detail, {
      value: 53, date: day(0), median: 50, spread: 1.5, unit: " bpm", places: 0,
      text: "3 bpm above usual", positions: [0, 0, 0, 0, 0, 0, 67], days: 28, needed: 14,
    });
    assert.deepEqual(buildUsual(stored).resting_hr, [detail.text, ...detail.positions!]);
  });

  it("keeps the value while there is not enough history, and is null with no value", () => {
    const details = usualDetails(input({ resting_hr: resting(53, 50, 5) }));
    assert.deepEqual(details.resting_hr, {
      value: 53, date: day(0), median: null, spread: null, unit: " bpm", places: 0,
      text: null, positions: null, days: 5, needed: 14,
    });
    assert.equal(details.stress, null);
  });

  it("gives the load ratio against 1", () => {
    const runs = [1, 8, 15, 22].map(
      (ago) => ({ activityId: ago, date: day(ago), durationSeconds: 3600, avgHr: 150 }) as StoredActivity
    );
    assert.deepEqual(usualDetails(input({ resting_hr: () => 50, max_hr: () => 190 }, NOW, runs)).load, {
      value: 1, date: day(0), median: 1, spread: null, unit: "x", places: 1,
      text: "at your usual", positions: [null, null, null, null, null, null, 0], days: null, needed: null,
    });
  });
});

describe("positions", () => {
  it("uses the floor for a flat history", () => {
    // Floors: sleep 0.4 h, resting HR 1.5 bpm, stress 3, HRV 4 ms.
    const usual = buildUsual(
      input({
        resting_hr: resting(53, 50),
        stress_avg: resting(36, 30),
        hrv_overnight: resting(52, 60),
        sleep_seconds: resting(6.4 * 3600, 7.2 * 3600),
      })
    );
    assert.deepEqual([usual.resting_hr?.at(-1), usual.stress?.at(-1), usual.hrv?.at(-1), usual.sleep?.at(-1)], [
      67, 67, -67, -67,
    ]);
    assert.deepEqual(
      [usual.resting_hr?.[0], usual.stress?.[0], usual.hrv?.[0], usual.sleep?.[0]],
      ["3 bpm above usual", "6 above usual", "8 ms below usual", "0.8 h below usual"]
    );
  });

  it("raises a spread smaller than the floor to the floor, and keeps a larger one", () => {
    // MAD 0.5 -> spread 0.74 bpm, below the 1.5 floor.
    const narrow = (ago: number) => (ago === 0 ? 53 : ago % 2 ? 49.5 : 50.5);
    assert.equal(buildUsual(input({ resting_hr: narrow })).resting_hr?.at(-1), 67);
    // MAD 4 -> spread 5.93 bpm.
    const wide = (ago: number) => (ago === 0 ? 56 : ago % 2 ? 46 : 54);
    assert.equal(buildUsual(input({ resting_hr: wide })).resting_hr?.at(-1), 34);
  });

  it("clamps on both sides", () => {
    assert.equal(buildUsual(input({ resting_hr: resting(90, 50) })).resting_hr?.at(-1), 100);
    assert.equal(buildUsual(input({ resting_hr: resting(20, 50) })).resting_hr?.at(-1), -100);
  });

  it("leaves a missing day in the middle empty", () => {
    const gap = (ago: number) => (ago === 3 ? undefined : 50);
    assert.deepEqual(buildUsual(input({ resting_hr: gap })).resting_hr, [
      "at your usual", 0, 0, 0, null, 0, 0, 0,
    ]);
  });

  it("is null when today was not measured, or the card is empty", () => {
    assert.equal(buildUsual(input({ resting_hr: resting(undefined, 50) })).resting_hr, null);
    assert.equal(
      buildUsual(input({ resting_hr: resting(53, 50) }), { resting_hr: null }).resting_hr,
      null
    );
  });

  it("ends on the day of the card, with the card's number", () => {
    const stored = (ago: number) => (ago === 0 ? 70 : ago === 2 ? 51 : 50);
    const usual = buildUsual(input({ resting_hr: stored }), {
      resting_hr: { date: day(2), value: 53 },
    }).resting_hr;
    assert.deepEqual(usual, ["3 bpm above usual", 0, 0, 0, 0, 0, 0, 67]);
  });

  it("takes the day from the user's own time zone", () => {
    // 00:30 in Auckland is still the previous day in UTC.
    const now = DateTime.fromISO("2026-08-20T00:30:00", { zone: "Pacific/Auckland" });
    const stored = (ago: number) => (ago === 0 ? 53 : ago === 1 ? 47 : 50);
    assert.deepEqual(buildUsual(input({ resting_hr: stored }, now)).resting_hr?.slice(-2), [-67, 67]);
  });
});

describe("text", () => {
  it("fits 20 characters for the widest realistic values", () => {
    const usual = buildUsual(
      input({
        resting_hr: resting(30, 150),
        hrv_overnight: resting(250, 20),
        sleep_seconds: resting(3600, 12 * 3600),
        stress_avg: resting(100, 0),
      })
    );
    assert.equal(usual.resting_hr?.[0], "120 bpm below usual");
    assert.equal(usual.sleep?.[0], "11.0 h below usual");
    for (const key of ["resting_hr", "hrv", "sleep", "stress"] as const) {
      assert.ok((usual[key]?.[0].length ?? 99) <= 20, String(usual[key]?.[0]));
    }
  });

  it("says 'at your usual' when the rounded difference is nothing", () => {
    const usual = buildUsual(input({ sleep_seconds: resting(7.24 * 3600, 7.2 * 3600) }));
    assert.equal(usual.sleep?.[0], "at your usual");
  });
});

describe("recovery history", () => {
  const night: Stored = {
    sleep_seconds: () => 7.5 * 3600,
    sleep_score: () => 80,
    hrv_overnight: () => 50,
    sleep_stress: () => 20,
    resting_hr: () => 50,
  };

  it("scores stored days with the recovery card's own functions", () => {
    // 80*.3 (HRV) + 80*.3 (sleep) + 75*.2 (stress) + 75*.2 (resting HR) = 78.
    assert.deepEqual(buildUsual(input(night)).recovery, ["at your usual", 0, 0, 0, 0, 0, 0, 0]);
    // The card's number is today's; the history is 78. Floor 4 points.
    assert.deepEqual(buildUsual(input(night), { recovery: { date: day(0), value: 70 } }).recovery, [
      "8 below usual", 0, 0, 0, 0, 0, 0, -67,
    ]);
  });

  it("scores a day with parts missing as the card would, and a day with no night not at all", () => {
    const parts: Stored = {
      // Two days ago: nothing but the sleep length. 60*.3 + 75*.3 + 60*.2 + 60*.2 = 65 (-13).
      sleep_seconds: (ago) => (ago === 3 ? undefined : 7.5 * 3600),
      sleep_score: (ago) => (ago === 2 ? undefined : 80),
      hrv_overnight: (ago) => (ago === 2 ? undefined : 50),
      sleep_stress: (ago) => (ago === 2 ? undefined : 20),
      resting_hr: (ago) => (ago === 2 ? undefined : 50),
    };
    const recovery = buildUsual(input(parts)).recovery;
    assert.equal(recovery?.at(-3), -100);
    assert.equal(recovery?.at(-4), null);
  });

  it("measures resting HR against the seven days before that day", () => {
    // Today 56 against a week at 50 is +6 -> resting HR score 35, not 75: 70.
    const jump: Stored = { ...night, resting_hr: resting(56, 50) };
    assert.equal(buildUsual(input(jump)).recovery?.[0], "8 below usual");
  });
});

describe("load", () => {
  it("maps the ratio onto the rim", () => {
    assert.deepEqual([0.5, 0.8, 1.0, 1.3, 1.6, 3].map(loadPosition), [-82, -33, 0, 33, 66, 100]);
  });

  function run(ago: number, minutes: number): StoredActivity {
    return {
      activityId: ago,
      date: day(ago),
      durationSeconds: minutes * 60,
      avgHr: 150,
    } as StoredActivity;
  }

  const hr: Stored = { resting_hr: () => 50, max_hr: () => 190 };

  it("reads the same ratio as the load detector, with no history dots", () => {
    const even = [1, 8, 15, 22].map((ago) => run(ago, 60));
    assert.deepEqual(buildUsual(input(hr, NOW, even)).load, [
      "at your usual", null, null, null, null, null, null, 0,
    ]);
    const spike = [run(1, 120), ...[8, 15, 22].map((ago) => run(ago, 40))];
    assert.deepEqual(buildUsual(input(hr, NOW, spike)).load, [
      "2.0x your usual", null, null, null, null, null, null, 100,
    ]);
  });

  it("is null without training history", () => {
    assert.equal(buildUsual(input(hr)).load, null);
  });
});

describe("the four short strings of a finding", () => {
  function finding(kind: FindingKind, values: Record<string, number>): Finding {
    return { kind, severity: "warn", date: day(0), headline: "h", short: "s", why: "w", detail: "d", values };
  }

  const cases: [FindingKind, Record<string, number>, Record<string, number>][] = [
    ["rhr_elevated", { days: 3, deltaBpm: 4.3 }, { days: 7, deltaBpm: 5000 }],
    ["sleep_debt", { debtHours: 3.4, nights: 7 }, { debtHours: 500, nights: 700 }],
    ["hrv_trend_break", { nights: 3, recentMedian: 40, baseline: 52 }, { nights: 300, recentMedian: 0, baseline: 5000 }],
    ["load_ratio_high", { ratio: 1.62 }, { ratio: 5000 }],
    ["load_ratio_low", { ratio: 0.55 }, { ratio: 0 }],
    ["recovery_strain", { days: 2, restingHr: 56, restingHrBaseline: 50 }, { days: 700, restingHr: 5000, restingHrBaseline: 0 }],
  ];

  it("fits the limits for every kind, realistic and extreme", () => {
    for (const [kind, ...both] of cases) {
      for (const values of both) {
        const parts = findingNumbers(finding(kind, values));
        const where = `${kind}: ${JSON.stringify(parts)}`;
        assert.ok(["recovery", "sleep", "stress", "resting_hr", "hrv", "load"].includes(parts.metric), where);
        assert.ok(parts.label.length > 0 && parts.label.length <= 14, where);
        assert.ok(parts.value.length > 0 && parts.value.length <= 8, where);
        assert.ok(parts.detail.length > 0 && parts.detail.length <= 44, where);
        assert.ok(!parts.detail.endsWith("."), where);
        assert.doesNotMatch(where, /NaN|undefined|Infinity/);
      }
    }
  });

  it("says the number", () => {
    assert.deepEqual(
      cases.map(([kind, values]) => findingNumbers(finding(kind, values)).value),
      ["+4 bpm", "-3.4 h", "-12 ms", "1.6x", "0.6x", "+6 bpm"]
    );
  });
});
