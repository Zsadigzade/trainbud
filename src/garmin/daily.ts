import type {
  HeartRateData,
  IActivity,
  SleepData,
  WeightDataResponse,
} from "./garminApiTypes.js";
import type { GarminConnectInstance } from "./garminConnect.js";
import {
  fetchDailyStress,
  fetchMaxMetrics,
  mapDailyStress,
  mapMaxMetrics,
  type DailyStressSummary,
  type Vo2MaxEntry,
} from "./rawApi.js";
import type {
  ActivitySummary,
  BodyCompositionEntry,
  HeartRateDaySummary,
  SleepNightSummary,
} from "./types.js";
import { average, formatIsoDate } from "../utils/helpers.js";

// SECTION: Per-date fetchers
//
// One place where a Garmin response for a single day is turned into a row. The
// tools call these inside their batched loops; ingest calls them one at a time
// with a delay. Both get the same mapping, which is the point: two copies of
// "which field is the average stress" is exactly how a mapper reading
// `overallStressLevel` -- a field Connect does not send -- shipped with a
// passing test written against the same invented shape.
//
// Each returns the untouched response alongside the mapped row, so ingest can
// archive one and store the other without fetching twice.

export interface DailyFetch<T> {
  raw: unknown;
  mapped: T | null;
}

// SECTION: What counts as an answer

/**
 * Every Garmin response goes through this before anything reads it. A 200 that
 * carries text, such as a maintenance page, is a failed request and not a day
 * with nothing in it. "" and null are what a 204 leaves, a real empty answer.
 */
export function garminData<T>(answer: T): T {
  if (typeof answer === "string" && answer.trim() !== "") {
    throw new Error("Garmin answered with a page instead of data");
  }
  return answer;
}

// SECTION: Mappers

export function mapSleepData(date: Date, sleepData: SleepData): SleepNightSummary | null {
  const dailySleep = sleepData.dailySleepDTO;

  if (!dailySleep) {
    return null;
  }

  return {
    date: formatIsoDate(date),
    totalSleepSeconds: dailySleep.sleepTimeSeconds,
    deepSleepSeconds: dailySleep.deepSleepSeconds,
    lightSleepSeconds: dailySleep.lightSleepSeconds,
    remSleepSeconds: dailySleep.remSleepSeconds,
    awakeCount: dailySleep.awakeCount,
    sleepScore: dailySleep.sleepScores?.overall?.value ?? null,
    avgSleepStress: dailySleep.avgSleepStress ?? null,
    avgOvernightHrv: sleepData.avgOvernightHrv ?? null,
    hrvStatus: sleepData.hrvStatus ?? null,
  };
}

export function mapHeartRateData(
  date: Date,
  heartRate: HeartRateData | null
): HeartRateDaySummary | null {
  if (!heartRate) {
    return null;
  }

  // Connect returns null entries inside heartRateValues, and null rows in place
  // of whole buckets. Both crashed this on a real account before the guard.
  const samples = (heartRate.heartRateValues ?? [])
    .flat()
    .filter((entry): entry is { heartrate: number } => entry != null)
    .map((entry) => entry.heartrate);

  const averageHeartRate = samples.length > 0 ? average(samples) : null;

  if (
    heartRate.restingHeartRate == null &&
    heartRate.maxHeartRate == null &&
    averageHeartRate == null
  ) {
    return null;
  }

  return {
    date: formatIsoDate(date),
    restingHeartRate: heartRate.restingHeartRate ?? null,
    maxHeartRate: heartRate.maxHeartRate ?? null,
    minHeartRate: heartRate.minHeartRate ?? null,
    averageHeartRate,
  };
}

/**
 * Connect omits these for activities they do not apply to -- strength training
 * reports no distance or pace, an indoor ride no elevation. They were once
 * typed as plain numbers, which type-checked while crashing on
 * `undefined.toFixed`.
 */
export function mapActivity(activity: IActivity): ActivitySummary {
  return {
    activityId: activity.activityId,
    name: activity.activityName,
    type: activity.activityType.typeKey,
    startTimeLocal: activity.startTimeLocal,
    distanceMeters: activity.distance ?? null,
    durationSeconds: activity.duration ?? null,
    averageHeartRate: activity.averageHR ?? null,
    maxHeartRate: activity.maxHR ?? null,
    elevationGainMeters: activity.elevationGain ?? null,
    calories: activity.calories ?? null,
    averageSpeedMps: activity.averageSpeed ?? null,
  };
}

/** Connect reports body masses in grams. */
function gramsToKg(grams: number | null | undefined): number | null {
  return grams == null ? null : grams / 1000;
}

export function mapWeightData(
  date: Date,
  weightData: WeightDataResponse
): BodyCompositionEntry[] {
  // Several weigh-ins can share a day, and a later one may carry a weight only, so
  // each field comes from the latest entry that has it. The order of the list is
  // not documented, so its timestamps decide.
  // An entry for another day is not this day's weight; that day is asked for itself.
  const day = formatIsoDate(date);
  const newestFirst = weightData.dateWeightList
    .filter((entry) => !entry.calendarDate || entry.calendarDate === day)
    .sort((a, b) => (a.timestampGMT ?? 0) - (b.timestampGMT ?? 0))
    .reverse();

  if (newestFirst.length === 0) {
    return [];
  }

  const latest = (field: "weight" | "bodyFat" | "muscleMass" | "bmi") =>
    newestFirst.find((entry) => entry[field] != null)?.[field];

  return [
    {
      date: day,
      weightKg: gramsToKg(latest("weight")),
      bodyFatPercent: latest("bodyFat") ?? null,
      muscleMassKg: gramsToKg(latest("muscleMass")),
      bmi: latest("bmi") ?? null,
    },
  ];
}

// SECTION: Fetchers

export async function fetchSleepDay(
  client: GarminConnectInstance,
  date: Date
): Promise<DailyFetch<SleepNightSummary>> {
  const raw = garminData(await client.getSleepData(date));
  return { raw, mapped: mapSleepData(date, raw) };
}

export async function fetchHeartRateDay(
  client: GarminConnectInstance,
  date: Date
): Promise<DailyFetch<HeartRateDaySummary>> {
  const raw = garminData(await client.getHeartRate(date));
  return { raw, mapped: mapHeartRateData(date, raw) };
}

export async function fetchStressDay(
  client: GarminConnectInstance,
  date: Date
): Promise<DailyFetch<DailyStressSummary>> {
  const raw = garminData(await fetchDailyStress(client, date));
  return { raw, mapped: mapDailyStress(date, raw) };
}

export async function fetchVo2MaxDay(
  client: GarminConnectInstance,
  date: Date
): Promise<DailyFetch<Vo2MaxEntry>> {
  const raw = garminData(await fetchMaxMetrics(client, date));
  return { raw, mapped: mapMaxMetrics(date, raw) };
}

export async function fetchBodyCompositionDay(
  client: GarminConnectInstance,
  date: Date
): Promise<DailyFetch<BodyCompositionEntry[]>> {
  const raw = garminData(await client.getDailyWeightData(date));
  const mapped = mapWeightData(date, raw);
  return { raw, mapped: mapped.length > 0 ? mapped : null };
}
