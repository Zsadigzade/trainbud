import { DateTime } from "luxon";
import { getPendingPairings } from "./pairApi.js";
import { activeContext, upcomingContext } from "./history/context.js";
import { appConfig } from "./config.js";
import { isAiConfigured, getCachedDailyInsight } from "./promptApi.js";
import { isTranscriptionConfigured } from "./transcribe.js";
import { buildDetectorInput, describeFindingsCoverage, runDetectors } from "./detect/index.js";
import type { DetectorInput, Finding, FindingKind } from "./detect/findings.js";
import { whatMovedLastNight } from "./detect/sleepMoved.js";
import { buildWeekReview, type WeekReview } from "./detect/week.js";
import { nextRace } from "./detect/countdown.js";
import { usualDetails, type UsualDetail, type UsualKey } from "./detect/usual.js";
import { getProfile, stateFor, type MetricState, type TrainBudProfile } from "./profile.js";
import {
  budgetState,
  dailyAiSpend,
  featureCounts,
  monthToDateSpend,
  type AiSpend,
  type BudgetState,
  type DailySpend,
  type FeatureCount,
} from "./usage.js";
import { densify, type BarDay, type SeriesPoint } from "./dashboardCharts.js";
import {
  duration,
  findingText,
  forecastSentence,
  raceSentence,
  sessionsSentence,
  sleepDebtSentence,
} from "./dashboardText.js";
import type { MetricKind } from "./history/schema.js";

// SECTION: Dashboard data
//
// Everything the dashboard draws, assembled from local SQLite and nothing else.
//
// That is a deliberate constraint, not a shortcut: asking Garmin would make the
// page as slow as Connect, fail when the session expires, and spend rate limit
// on every look. The recovery score is the one computed here from stored nights
// (the same way the watch's "your usual" does it), because Garmin never stores it.

const TREND_DAYS = 30;
/** 30 drawn days, a 28-day usual before the first one, and a resting week before that. */
const HISTORY_DAYS = 100;
const READY_DAYS = 14;

export interface DashboardContextRow {
  id: number;
  kind: string;
  text: string;
  effective_from: string;
  effective_to: string | null;
  /** Finding kinds this entry silences; "*" for all. */
  mutes: string[];
}

export interface Trend {
  points: SeriesPoint[];
  median: number | null;
  spread: number | null;
  unit: string;
  places: number;
}

/** One line of the scale: a metric against this person's usual. */
export interface ScaleRow {
  key: UsualKey;
  label: string;
  /** Null when nothing was measured. */
  value: string | null;
  unit: string;
  /** The line under the value: against usual, or from when the number is. */
  note: string;
  state: MetricState;
  /** Oldest of seven days first; null when there is no usual to place against. */
  positions: (number | null)[] | null;
  /** How far the usual is from being known, when it is not yet. */
  learning: string | null;
  /** Null for training load, which has no daily history. */
  trend: Trend | null;
}

export interface DashboardFinding {
  kind: FindingKind;
  severity: string;
  title: string;
  line: string;
  /** The rule it fired on, with the numbers in force. */
  why: string;
}

export interface DashboardMutedFinding extends DashboardFinding {
  /** What the user said, in their own words. */
  reason: string;
}

export interface DashboardCoverage {
  state: "ready" | "stale" | "cold";
  title: string;
  line: string;
  days: number;
  needed: number;
}

export interface DashboardWeek {
  sentence: string;
  days: BarDay[];
  rows: { label: string; current: string; previous: string }[];
  forecast: string | null;
  sleepDebt: string | null;
}

export interface DashboardStatus {
  pending: { code: string; expires_in: number }[];
  ai_configured: boolean;
  insight: string | null;
  public_url: string;
  context: DashboardContextRow[];
}

export interface DashboardData extends DashboardStatus {
  profile: TrainBudProfile;
  speechConfigured: boolean;
  coverage: DashboardCoverage;
  scale: ScaleRow[];
  /**
   * Parts of the newest night that were unusual for this person, as sentences.
   * Empty on an ordinary night or without a recent one.
   */
  sleepMoved: string[];
  findings: DashboardFinding[];
  /**
   * Findings the user has already explained away with a context entry. Shown
   * quietly and separately, never deleted: a page that dropped them would say
   * "everything is at your usual" on a day when something was not.
   */
  mutedFindings: DashboardMutedFinding[];
  week: DashboardWeek;
  race: string | null;
  usage: {
    month: AiSpend;
    budget: BudgetState;
    daily: DailySpend[];
    features: FeatureCount[];
  };
}

function round(value: number, places = 1): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/**
 * What to call the most recent night.
 *
 * "Last night" is a claim about a date. Read at two in the morning the newest
 * stored row is the night BEFORE last, and calling that "last night" is the same
 * fault this project has already fixed once on the watch.
 */
export function nightLabel(date: string | null, today: DateTime = DateTime.local()): string {
  if (date === null) {
    return "Last night";
  }
  const recorded = DateTime.fromISO(date).startOf("day");
  const yesterday = today.startOf("day").minus({ days: 1 });
  if (!recorded.isValid || recorded >= yesterday) {
    return "Last night";
  }
  return `Night of ${recorded.toFormat("d LLL")}`;
}

/** Reads each kind from the store once, however often the history asks for it. */
function readOnce(input: DetectorInput): DetectorInput {
  const cache = new Map<MetricKind, ReturnType<DetectorInput["series"]>>();
  return {
    ...input,
    series: (kind, days) => {
      let all = cache.get(kind);
      if (!all) {
        all = input.series(kind, HISTORY_DAYS);
        cache.set(kind, all);
      }
      const start = input.now.startOf("day").minus({ days }).toISODate() ?? "";
      return all.filter((point) => point.date >= start);
    },
  };
}

/**
 * The same store as it stood on an earlier day, so usualDetails answers for that
 * day. It reads no activities: only the daily metrics are asked for this way.
 */
function asOf(input: DetectorInput, date: string): DetectorInput {
  const now = DateTime.fromISO(date);
  const age = Math.round(input.now.startOf("day").diff(now, "days").days);
  return { ...input, now, series: (kind, days) => input.series(kind, days + age), activities: () => [] };
}

const LABELS: Record<UsualKey, string> = {
  recovery: "Recovery",
  sleep: "Sleep",
  resting_hr: "Resting HR",
  hrv: "HRV",
  stress: "Stress",
  load: "Training load",
};

function stateOf(key: UsualKey, detail: UsualDetail, profile: TrainBudProfile): MetricState {
  switch (key) {
    case "recovery":
      return stateFor("recovery", detail.value, profile);
    case "sleep":
      return stateFor("sleepHours", detail.value, profile);
    case "stress":
      return stateFor("stress", detail.value, profile);
    case "resting_hr":
      // Graded on the distance from this person's own median, never the rate.
      return stateFor("restingHrDelta", detail.median === null ? null : round(detail.value - detail.median), profile);
    case "load": {
      // The detector's own rule and severities.
      const { high, low } = profile.detectorRules.load;
      if (detail.value > high) return detail.value >= 2 ? "hard" : "caution";
      return detail.value < low ? "caution" : "good";
    }
    case "hrv":
      // HRV means something only as a trend; a green or red number would be a
      // claim this product cannot support.
      return "unknown";
  }
}

export function scaleRow(
  key: UsualKey,
  detail: UsualDetail | null,
  points: SeriesPoint[] | null,
  profile: TrainBudProfile,
  today: DateTime
): ScaleRow {
  const trend =
    points && detail
      ? { points, median: detail.median, spread: detail.spread, unit: detail.unit, places: detail.places }
      : null;
  if (!detail) {
    return {
      key,
      label: LABELS[key],
      value: null,
      unit: "",
      note: "",
      state: "unknown",
      positions: null,
      learning: null,
      trend,
    };
  }

  const learning = detail.positions ? null : `${detail.days} of ${detail.needed} days`;
  const night = nightLabel(detail.date, today);
  const old =
    night === "Last night"
      ? null
      : key === "resting_hr" || key === "stress"
        ? night.replace("Night of", "From")
        : night;

  return {
    key,
    label: LABELS[key],
    value: key === "load" ? `${detail.value.toFixed(1)}x` : detail.value.toFixed(detail.places),
    unit: key === "load" ? "" : detail.unit.trim(),
    note: old ?? detail.text ?? learning ?? "",
    state: stateOf(key, detail, profile),
    positions: detail.positions,
    learning,
    trend,
  };
}

/** The six metrics, each as of the newest day it was measured in the last 30. */
export function buildScale(source: DetectorInput, profile: TrainBudProfile): ScaleRow[] {
  const input = readOnce(source);
  const today = input.now;
  const raw = (kind: MetricKind, convert: (v: number) => number | null = (v) => v): SeriesPoint[] =>
    densify(
      input.series(kind, TREND_DAYS - 1).map((point) => ({ date: point.date, value: convert(point.value) })),
      TREND_DAYS,
      today
    );

  // Zero seconds is a night with no data, as on the sleep card.
  const sleep = raw("sleep_seconds", (seconds) => (seconds > 0 ? round(seconds / 3600) : null));
  const series = {
    // Scored from the same nights the sleep row has; a day without one has none.
    recovery: sleep.map((night) => ({
      date: night.date,
      value:
        night.value === null
          ? null
          : (usualDetails(asOf(input, night.date), { sleep: null, stress: null, resting_hr: null }).recovery
              ?.value ?? null),
    })),
    sleep,
    resting_hr: raw("resting_hr"),
    hrv: raw("hrv_overnight"),
    stress: raw("stress_avg"),
  };

  const rows = (["recovery", "sleep", "resting_hr", "hrv", "stress"] as const).map((key) => {
    const latest = [...series[key]].reverse().find((point) => point.value !== null);
    const detail = latest ? usualDetails(asOf(input, latest.date))[key] : null;
    return scaleRow(key, detail, series[key], profile, today);
  });
  return [...rows, loadRow(input, profile, today)];
}

/** The load compares four weeks, so with under three the row counts them instead of saying "not measured". */
function loadRow(input: DetectorInput, profile: TrainBudProfile, today: DateTime): ScaleRow {
  const row = scaleRow("load", usualDetails(input).load, null, profile, today);
  // shortcut: repeats CHRONIC_DAYS and MIN_CHRONIC_COVERAGE_DAYS of detect/detectors.ts; a test pins them.
  const days = input.series("resting_hr", 28).length;
  return row.value === null && days > 0 && days < 21 ? { ...row, learning: `${days} of 21 days` } : row;
}

export function coverageText(
  state: "ready" | "stale" | "cold",
  days: number,
  through: string | null
): DashboardCoverage {
  const shown = { state, days, needed: READY_DAYS };
  if (state === "stale" && through) {
    return {
      ...shown,
      title: `Your data stops at ${DateTime.fromISO(through).toFormat("d LLL")}`,
      line: "Nothing is known about the days since. Run trainbud backfill --days 20 to bring it up to date.",
    };
  }
  if (state === "cold") {
    return {
      ...shown,
      title: days === 0 ? "No data yet" : "Still learning your usual",
      line: `TrainBud compares once it has ${READY_DAYS} days. Run trainbud backfill to pull what Garmin already holds.`,
    };
  }
  return { ...shown, title: "Everything is at your usual", line: "Compared with your last 28 days." };
}

/** `debtSaid`: a sleep finding, shown or muted, already counts the short hours its own way. */
export function weekView(review: WeekReview, debtSaid = false): DashboardWeek {
  const end = DateTime.fromISO(review.end);
  const days = review.dayMinutes.map((minutes, index) => {
    const day = end.minus({ days: review.dayMinutes.length - 1 - index });
    return { name: day.setLocale("en").toFormat("cccc"), letter: review.dayLetters.charAt(index), minutes };
  });

  const cell = (value: number | null, unit: string) =>
    value === null ? "no data" : `${unit === " h" ? value.toFixed(1) : value}${unit}`;
  const load = review.metrics.find((metric) => metric.key === "load") ?? null;
  // A week with no session and no measured day was not recorded: its sessions, time and load are gaps, not zeros.
  const gap = (side: "current" | "previous", sessions: number) =>
    !sessions && review.metrics.every((metric) => metric.key === "load" || metric[side] === null);
  const noCurrent = gap("current", review.sessions);
  const noPrevious = gap("previous", review.previousSessions);

  return {
    sentence: review.ready ? sessionsSentence(review.movingMinutes, review.sessions, load) : review.headline,
    days,
    rows: [
      {
        label: "Sessions",
        current: noCurrent ? "no data" : String(review.sessions),
        previous: noPrevious ? "no data" : String(review.previousSessions),
      },
      {
        label: "Training time",
        current: noCurrent ? "no data" : duration(review.movingMinutes),
        previous: noPrevious ? "no data" : duration(review.previousMovingMinutes),
      },
      ...review.metrics.map((metric) => {
        const unit = metric.unit === " TRIMP" || metric.unit === "TRIMP" ? "" : metric.unit;
        const isLoad = metric.key === "load";
        return {
          label: metric.label,
          current: cell(isLoad && noCurrent ? null : metric.current, unit),
          previous: cell(isLoad && noPrevious ? null : metric.previous, unit),
        };
      }),
    ],
    forecast: forecastSentence(review.forecast),
    sleepDebt: debtSaid ? null : sleepDebtSentence(review.sleep.debtHours),
  };
}

function findingView(finding: Finding): DashboardFinding {
  return {
    kind: finding.kind,
    severity: finding.severity,
    ...findingText(finding),
    why: finding.why,
  };
}

export function getDashboardStatus(publicUrl?: string): DashboardStatus {
  const now = Math.floor(Date.now() / 1000);
  const today = DateTime.local().toISODate() ?? "";
  return {
    pending: getPendingPairings().map((token) => ({
      code: token.code,
      expires_in: Math.max(0, token.expires_at - now),
    })),
    ai_configured: isAiConfigured(),
    insight: getCachedDailyInsight(),
    public_url: publicUrl ?? appConfig.publicUrl,
    context: [...activeContext(today), ...upcomingContext(today)].map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      text: entry.text,
      effective_from: entry.effectiveFrom,
      effective_to: entry.effectiveTo,
      mutes: entry.mutes,
    })),
  };
}

export function getDashboardData(publicUrl?: string): DashboardData {
  const status = getDashboardStatus(publicUrl);
  const profile = getProfile();
  const today = DateTime.local().toISODate() ?? "";

  const input = buildDetectorInput();
  const detection = runDetectors(input);
  const coverage = describeFindingsCoverage(detection.coverage);
  const race = nextRace([...activeContext(today), ...upcomingContext(today)], today);

  return {
    ...status,
    profile,
    speechConfigured: isTranscriptionConfigured(),
    // An empty findings list means two opposite things, and the page has to say
    // which: all is as usual, or nothing is known.
    coverage: coverageText(coverage.state, detection.coverage.days, detection.coverage.throughDate),
    scale: buildScale(input, profile),
    sleepMoved: whatMovedLastNight(input).movers.map((mover) => mover.text),
    findings: detection.findings.map(findingView),
    mutedFindings: detection.muted.map((finding) => ({
      ...findingView(finding),
      reason: finding.mutedBy.text,
    })),
    week: weekView(
      buildWeekReview(input),
      [...detection.findings, ...detection.muted].some((finding) => finding.kind === "sleep_debt")
    ),
    race: race ? raceSentence(race) : null,
    usage: {
      month: monthToDateSpend(),
      budget: budgetState(),
      daily: dailyAiSpend(TREND_DAYS),
      features: featureCounts(TREND_DAYS),
    },
  };
}

/** Tests only. */
export const __nightLabelForTests = nightLabel;
