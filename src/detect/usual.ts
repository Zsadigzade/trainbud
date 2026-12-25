import { DateTime } from "luxon";
import {
  buildRecoveryStatus,
  normalizeWeights,
  scoreFromHrv,
  scoreFromRestingHr,
  scoreFromSleep,
  scoreFromStress,
} from "../tools/recovery.js";
import { buildBaseline, DEFAULT_MINIMUM_COUNT, meanOf } from "./baseline.js";
import { loadRatio } from "./detectors.js";
import type { DetectorInput, Finding } from "./findings.js";
import type { MetricKind } from "../history/schema.js";

// SECTION: Your usual
//
// Where a number sits against this person's own history: 0 is their median,
// -33..33 their usual spread. The watch draws it and the dashboard can too.

export const USUAL_KEYS = ["recovery", "sleep", "stress", "resting_hr", "hrv", "load"] as const;
export type UsualKey = (typeof USUAL_KEYS)[number];

/** [text, ...positions]: oldest day first, the last one is the day of the number. */
export type WatchUsual = [string, ...(number | null)[]];
export type UsualSet = Record<UsualKey, WatchUsual | null>;

/** The number a card shows and its day; null when the card is empty. */
export type CardDay = { date: string; value: number } | null;
export type UsualCards = Partial<Record<"recovery" | "sleep" | "stress" | "resting_hr", CardDay>>;

/** The numbers behind a WatchUsual, for a surface with room to print them. */
export interface UsualDetail {
  /** The number on the card and its day. For load, the ratio itself. */
  value: number;
  date: string;
  /** In the unit of the card, the spread after its floor. Null without a baseline. */
  median: number | null;
  spread: number | null;
  unit: string;
  places: number;
  text: string | null;
  positions: (number | null)[] | null;
  /** How many of the 28 days have a value, and how many a baseline takes. Null for load. */
  days: number | null;
  needed: number | null;
}

const BASELINE_DAYS = 28;
const POSITIONS = 7;
const RESTING_WEEK_DAYS = 7;
const MAD_PER_SIGMA = 0.6745;

/** A very steady history must not turn an ordinary day into a far one. */
const SPREAD_FLOOR = { sleep: 0.4, resting_hr: 1.5, stress: 3, hrv: 4, recovery: 4 };

function position(raw: number): number {
  return Math.max(-100, Math.min(100, Math.round(raw)));
}

function roundTo(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** 0.8 = -33, 1.0 = 0, 1.3 = +33, straight lines between and beyond. */
export function loadPosition(ratio: number): number {
  return position(((ratio - 1) / (ratio < 1 ? 0.2 : 0.3)) * 33);
}

function differenceText(difference: number, unit: string, places: number): string {
  const size = roundTo(Math.abs(difference), places);
  return size === 0
    ? "at your usual"
    : `${size.toFixed(places)}${unit} ${difference > 0 ? "above" : "below"} usual`;
}

/** Stored values of one kind by date, far enough back for a baseline of `from`. */
function storedByDate(input: DetectorInput, kind: MetricKind, age: number): Map<string, number> {
  const days = age + BASELINE_DAYS + RESTING_WEEK_DAYS;
  return new Map(input.series(kind, days).map((point) => [point.date, point.value]));
}

function daysBefore(date: string, days: number): string {
  return DateTime.fromISO(date, { zone: "utc" }).minus({ days }).toISODate() ?? "";
}

/**
 * The recovery card's score for a stored day. Null without a recorded night,
 * the same condition the card's own store fallback has: the scoring functions
 * answer 60 for a part that is missing, so an empty day would score too.
 */
function storedRecovery(input: DetectorInput, age: number): (date: string) => number | null {
  const of = (kind: MetricKind) => storedByDate(input, kind, age);
  const seconds = of("sleep_seconds");
  const score = of("sleep_score");
  const hrv = of("hrv_overnight");
  const stress = of("sleep_stress");
  const resting = of("resting_hr");

  return (date) => {
    const slept = seconds.get(date);
    if (slept === undefined) {
      return null;
    }

    const week = [];
    for (let back = 1; back <= RESTING_WEEK_DAYS; back += 1) {
      const day = daysBefore(date, back);
      const value = resting.get(day);
      if (value !== undefined) {
        week.push({ date: day, value });
      }
    }

    return buildRecoveryStatus(
      {
        hrvScore: scoreFromHrv(hrv.get(date) ?? null, null),
        sleepScore: scoreFromSleep(score.get(date) ?? null, slept),
        stressScore: scoreFromStress(stress.get(date) ?? null),
        restingHrScore: scoreFromRestingHr(resting.get(date) ?? null, meanOf(week)),
      },
      normalizeWeights()
    ).score;
  };
}

interface Metric {
  unit: string;
  places: number;
  floor: number;
  /** The stored figure for a date, in the unit of the card. */
  on: (date: string) => number | null;
}

function usualOf(today: string, metric: Metric, card: CardDay | undefined): UsualDetail | null {
  if (card === null) {
    return null;
  }

  const date = card?.date.slice(0, 10) ?? today;
  const value = card ? card.value : metric.on(date);
  if (value === null) {
    return null;
  }

  const history = [];
  for (let back = BASELINE_DAYS; back >= 1; back -= 1) {
    const day = daysBefore(date, back);
    const stored = metric.on(day);
    if (stored !== null) {
      history.push({ date: day, value: stored });
    }
  }

  const shown = { value, date, unit: metric.unit, places: metric.places, days: history.length, needed: DEFAULT_MINIMUM_COUNT };
  const baseline = buildBaseline(history);
  if (!baseline) {
    return { ...shown, median: null, spread: null, text: null, positions: null };
  }

  const spread = Math.max(baseline.mad / MAD_PER_SIGMA, metric.floor);
  const place = (v: number | null): number | null =>
    v === null ? null : position((33.3 * (v - baseline.median)) / spread);

  const positions = [];
  for (let back = POSITIONS - 1; back >= 1; back -= 1) {
    positions.push(place(metric.on(daysBefore(date, back))));
  }

  return {
    ...shown,
    median: baseline.median,
    spread,
    text: differenceText(value - baseline.median, metric.unit, metric.places),
    positions: [...positions, place(value)],
  };
}

function loadUsual(input: DetectorInput): UsualDetail | null {
  const load = loadRatio(input);
  if (!load) {
    return null;
  }

  const shown = roundTo(load.ratio, 1);
  const text = shown === 1 ? "at your usual" : `${shown.toFixed(1)}x your usual`;
  return {
    value: load.ratio,
    date: input.now.toISODate() ?? "",
    median: 1,
    spread: null,
    unit: "x",
    places: 1,
    text,
    positions: [...Array<null>(POSITIONS - 1).fill(null), loadPosition(load.ratio)],
    days: null,
    needed: null,
  };
}

/** The tuples the watch gets: only a metric with a baseline has one. */
export function buildUsual(input: DetectorInput, cards: UsualCards = {}): UsualSet {
  const details = usualDetails(input, cards);
  const set = {} as UsualSet;
  for (const key of USUAL_KEYS) {
    const detail = details[key];
    set[key] = detail?.positions && detail.text ? [detail.text, ...detail.positions] : null;
  }
  return set;
}

/**
 * Every metric against its usual. A key left out of `cards` takes today's stored
 * figure; a card that was passed decides the number and the day itself.
 */
export function usualDetails(
  input: DetectorInput,
  cards: UsualCards = {}
): Record<UsualKey, UsualDetail | null> {
  const today = input.now.toISODate() ?? "";
  const ageOf = (card: CardDay | undefined): number =>
    card
      ? Math.max(0, Math.round(DateTime.fromISO(today).diff(DateTime.fromISO(card.date.slice(0, 10)), "days").days))
      : 0;

  const stored = (kind: MetricKind, age: number, convert = (v: number) => v) => {
    const values = storedByDate(input, kind, age);
    return (date: string): number | null => {
      const value = values.get(date);
      return value === undefined ? null : convert(value);
    };
  };

  return {
    recovery: usualOf(
      today,
      { unit: "", places: 0, floor: SPREAD_FLOOR.recovery, on: storedRecovery(input, ageOf(cards.recovery)) },
      cards.recovery
    ),
    sleep: usualOf(
      today,
      {
        unit: " h",
        places: 1,
        floor: SPREAD_FLOOR.sleep,
        // Zero seconds is a night with no data, as on the sleep card.
        on: ((on) => (date: string) => on(date) || null)(
          stored("sleep_seconds", ageOf(cards.sleep), (s) => roundTo(s / 3600, 1))
        ),
      },
      cards.sleep
    ),
    stress: usualOf(
      today,
      { unit: "", places: 0, floor: SPREAD_FLOOR.stress, on: stored("stress_avg", ageOf(cards.stress)) },
      cards.stress
    ),
    resting_hr: usualOf(
      today,
      { unit: " bpm", places: 0, floor: SPREAD_FLOOR.resting_hr, on: stored("resting_hr", ageOf(cards.resting_hr)) },
      cards.resting_hr
    ),
    hrv: usualOf(
      today,
      { unit: " ms", places: 0, floor: SPREAD_FLOOR.hrv, on: stored("hrv_overnight", 0) },
      undefined
    ),
    load: loadUsual(input),
  };
}

// SECTION: A finding as a number

export interface FindingNumbers {
  metric: UsualKey;
  /** At most 14 characters. */
  label: string;
  /** At most 8 characters. */
  value: string;
  /** At most 44 characters, no full stop. */
  detail: string;
}

export function findingNumbers(finding: Finding): FindingNumbers {
  const v = finding.values;
  const whole = (n: number | undefined, most: number) => Math.min(most, Math.round(Math.abs(n ?? 0)));
  const decimal = (n: number | undefined) => Math.min(99.9, Math.abs(n ?? 0)).toFixed(1);
  const count = (n: number | undefined, noun: string) => {
    const size = whole(n, 99);
    return `${size} ${noun}${size === 1 ? "" : "s"}`;
  };

  switch (finding.kind) {
    case "rhr_elevated":
      return {
        metric: "resting_hr",
        label: "Resting HR",
        value: `+${whole(v.deltaBpm, 999)} bpm`,
        detail: `above usual for ${count(v.days, "day")}`,
      };
    case "sleep_debt":
      return {
        metric: "sleep",
        label: "Sleep debt",
        value: `-${decimal(v.debtHours)} h`,
        detail: `short of your usual over ${count(v.nights, "night")}`,
      };
    case "hrv_trend_break":
      return {
        metric: "hrv",
        label: "HRV",
        value: `-${whole((v.baseline ?? 0) - (v.recentMedian ?? 0), 999)} ms`,
        detail: `below usual for ${count(v.nights, "night")}`,
      };
    case "load_ratio_high":
    case "load_ratio_low":
      return {
        metric: "load",
        label: "Training load",
        value: `${decimal(v.ratio)}x`,
        detail: `${finding.kind === "load_ratio_high" ? "above" : "below"} your usual week`,
      };
    case "recovery_strain":
      return {
        metric: "resting_hr",
        label: "3 signals off",
        value: `+${whole((v.restingHr ?? 0) - (v.restingHrBaseline ?? 0), 999)} bpm`,
        detail: `resting HR up, HRV down, stress up, ${count(v.days, "day")}`,
      };
  }
}
