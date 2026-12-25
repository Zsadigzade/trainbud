import type { FindingKind } from "./detect/findings.js";
import type { LoadForecast } from "./detect/forecast.js";
import type { RaceCountdown } from "./detect/countdown.js";

// SECTION: The dashboard's own sentences
//
// Plain, one per finding kind, for a person reading their own page. The MCP
// texts on a finding (headline, detail, why) are written for a model and stay
// as they are. A sentence states a measurement, never a cause.

/** Finding kinds in the words a person would use about their own watch. */
export const MUTE_LABELS: Record<FindingKind, string> = {
  rhr_elevated: "Resting heart rate being up",
  sleep_debt: "Being short on sleep",
  hrv_trend_break: "HRV dropping",
  load_ratio_high: "Training load being high",
  load_ratio_low: "Training load being low",
  recovery_strain: "Several recovery signals being off together",
};

export function findingText(finding: { kind: FindingKind; values: Record<string, number> }): {
  title: string;
  line: string;
} {
  const v = finding.values;
  const days = (n: number | undefined, noun: string) => (n === 1 ? `1 ${noun}` : `${n} ${noun}s`);
  const ratio = (v["ratio"] ?? 0).toFixed(1);
  const weeks = "The last 7 days against your average week of the last 28.";

  switch (finding.kind) {
    case "rhr_elevated":
      return {
        title: `Your resting heart rate is ${v["deltaBpm"]} bpm above your usual`,
        line: `For ${days(v["days"], "day")} now. Your usual is ${v["baselineBpm"]} bpm.`,
      };
    case "sleep_debt":
      return {
        title: `You are ${v["debtHours"]} h short of sleep`,
        line: `Over the last ${days(v["nights"], "night")}, against your usual ${v["baselineHours"]} h.`,
      };
    case "hrv_trend_break":
      return {
        title: `Your HRV is ${v["dropPercent"]}% below your usual`,
        line: `Over the last ${days(v["nights"], "night")}. Your usual is ${v["baseline"]} ms.`,
      };
    case "load_ratio_high":
      return { title: `Your training load is ${ratio} times your usual`, line: weeks };
    case "load_ratio_low":
      return { title: `Your training load is down to ${ratio} times your usual`, line: weeks };
    case "recovery_strain":
      return {
        title: "Resting heart rate, HRV and sleep stress are all off your usual",
        line: `For ${days(v["days"], "day")} now.`,
      };
  }
}

export function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return hours === 0 ? `${rest} min` : `${hours} h ${rest} min`;
}

export function sessionsSentence(
  minutes: number,
  sessions: number,
  load: { current: number | null; previous: number | null } | null
): string {
  const first =
    sessions === 0
      ? "No training in the last 7 days."
      : `${duration(minutes)} in ${sessions} session${sessions === 1 ? "" : "s"}.`;
  if (!load || load.current === null || !load.previous) {
    return first;
  }
  const change = Math.round(((load.current - load.previous) / load.previous) * 100);
  return Math.abs(change) < 5
    ? `${first} Load is about the same as the week before.`
    : `${first} Load is ${change > 0 ? "up" : "down"} ${Math.abs(change)}% on the week before.`;
}

export function forecastSentence(forecast: Pick<LoadForecast, "projectedRatio" | "verdict">): string | null {
  if (forecast.projectedRatio === null) {
    return null;
  }
  const meaning =
    forecast.verdict === "spike_ahead"
      ? "That is a sharp rise."
      : forecast.verdict === "detraining_ahead"
        ? "That is low enough to lose fitness."
        : "That is a steady level.";
  return `If the next 7 days look like these, your load goes to ${forecast.projectedRatio.toFixed(1)} times your usual. ${meaning}`;
}

export function sleepDebtSentence(hours: number | null): string | null {
  if (hours === null) {
    return null;
  }
  const size = Math.abs(hours).toFixed(1);
  return Math.abs(hours) < 0.5
    ? "Over the last 7 nights you slept about as much as usual."
    : `Over the last 7 nights you slept ${size} h ${hours > 0 ? "less" : "more"} than usual.`;
}

export function raceSentence(race: Pick<RaceCountdown, "text" | "daysAway" | "phase">): string {
  const when =
    race.daysAway === 0 ? "today" : race.daysAway === 1 ? "tomorrow" : `in ${race.daysAway} days`;
  const phase = {
    race_week: "Race week.",
    taper: "Time to taper.",
    build: "Time to build.",
    far_out: "Still far off.",
  }[race.phase];
  return `Race: ${race.text}, ${when}. ${phase}`;
}
