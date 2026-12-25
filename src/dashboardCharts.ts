import { DateTime } from "luxon";
import type { MetricState } from "./profile.js";

// SECTION: Charts — inline SVG, no library, no CDN
//
// Every chart on the dashboard is built here, as a pure function from data to
// an SVG string. Three reasons it is not a charting library.
//
// This server is reached over a public tunnel from a phone. A CDN script tag
// would tell a third party every time the user opened their own health
// dashboard, and would leave the page blank on a train. Nothing here loads.
//
// A pure function can be tested. Chart bugs are geometry bugs -- a bar taller
// than its own axis, a line interpolated across a week the watch was not worn
// -- and geometry is exactly what a unit test is good at. A canvas rendered in
// a browser is not.
//
// And the rule that matters most for this product: A MISSING DAY IS A GAP, NOT
// A ZERO. An unworn watch is not a resting heart rate of nothing. Every path
// below breaks at an absence rather than drawing through it, because a line
// that slides smoothly across four unrecorded days is a measurement the chart
// invented -- the same mistake, in pixels, that this codebase has now fixed
// four times in prose.

/** Chart ink. Mirrors the CSS custom properties; SVG attributes cannot read them. */
export const CHART_COLORS = {
  surface: "#0D1220",
  grid: "#263248",
  ink: "#E6EDF5",
  muted: "#8FA3BD",
  /** Bars carry no state, so they are the band's edge and never a state colour. */
  series: "#465C82",
  band: "#1C2946",
  /**
   * Green is #4CD964, not the mint #3DDC84 it started as, because of a device
   * this file never renders on. The Forerunner 55 has an EIGHT-COLOUR palette
   * and Connect IQ snaps every colour to the nearest entry -- #3DDC84 lands on
   * CYAN, so "good" would reach that wrist as a colour carrying no meaning in
   * this system. One palette across the browser and the watch is worth more
   * than the exact shade, so the shade moved.
   */
  good: "#4CD964",
  caution: "#F5A623",
  hard: "#E5484D",
} as const;

export interface SeriesPoint {
  date: string;
  value: number | null;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function round(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/**
 * A chart with nothing to draw says so.
 *
 * Not an empty axis, which reads as "zero everywhere" -- the distinction this
 * whole file exists to preserve.
 */
function emptyChart(width: number, height: number, message: string): string {
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(message)}">
  <text x="${width / 2}" y="${height / 2}" text-anchor="middle" dominant-baseline="middle"
        fill="${CHART_COLORS.muted}" font-size="13">${escapeXml(message)}</text>
</svg>`;
}

/**
 * Fill in every day in the range, marking the ones with no measurement null.
 *
 * The store only holds a row for a day that was actually recorded, so an array
 * of points is not a timeline -- it is a list of the days that happened to have
 * data. Plotting it by index puts a three-week gap and a one-day gap the same
 * distance apart.
 */
export function densify(points: SeriesPoint[], days: number, today = DateTime.local()): SeriesPoint[] {
  const byDate = new Map<string, number | null>();
  for (const point of points) {
    byDate.set(point.date, point.value);
  }

  const out: SeriesPoint[] = [];
  const start = today.startOf("day").minus({ days: days - 1 });
  for (let i = 0; i < days; i += 1) {
    const date = start.plus({ days: i }).toISODate();
    if (date) {
      out.push({ date, value: byDate.get(date) ?? null });
    }
  }
  return out;
}

interface Scale {
  min: number;
  max: number;
}

export interface ColumnPoint {
  label: string;
  value: number;
}

export interface ColumnChartOptions {
  label: string;
  width?: number;
  height?: number;
  format?: (value: number) => string;
}

/**
 * Magnitude over a short run of periods.
 *
 * Bars are capped at 24px and always leave a 2px gap, so neighbours read apart
 * because of the air between them rather than because of a stroke drawn round
 * each one. Only the largest bar is labelled: a number on every column is
 * noise, and the tooltip and the table carry the rest.
 */
export function columnChart(points: ColumnPoint[], options: ColumnChartOptions): string {
  const width = options.width ?? 320;
  const height = options.height ?? 110;
  const padLeft = 34;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 16;

  if (points.length === 0) {
    return emptyChart(width, height, "Nothing recorded yet");
  }

  const format = options.format ?? ((value: number) => String(round(value, 2)));
  const maxValue = Math.max(...points.map((p) => p.value));

  // Every column zero is a real and common answer -- a month with no AI calls.
  // It must draw as a flat empty axis, not divide by zero. Drawn short, too:
  // at full height the "nothing" state reserved as much room as a month of
  // data and left a hole in the page.
  if (maxValue <= 0) {
    const flat = 54;
    return `<svg class="chart" viewBox="0 0 ${width} ${flat}" role="img" aria-label="${escapeXml(options.label)}" preserveAspectRatio="none">
  <line x1="${padLeft}" x2="${width - padRight}" y1="${flat - 14}" y2="${flat - 14}" stroke="${CHART_COLORS.grid}" stroke-width="1"/>
  <text x="${width / 2}" y="${flat / 2 - 4}" text-anchor="middle" fill="${CHART_COLORS.muted}" font-size="12">Nothing spent</text>
</svg>`;
  }

  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  const slot = plotWidth / points.length;
  const barWidth = Math.max(1, Math.min(24, slot - 2));
  const radius = Math.min(4, barWidth / 2);

  const bars = points
    .map((point, index) => {
      const barHeight = (point.value / maxValue) * plotHeight;
      const bx = round(padLeft + index * slot + (slot - barWidth) / 2);
      const by = round(padTop + plotHeight - barHeight);
      const title = `${escapeXml(point.label)}: ${escapeXml(format(point.value))}`;
      if (barHeight <= 0) {
        // A recorded zero still gets a hit target, so hovering an empty day
        // says "nothing on this day" rather than nothing at all.
        return `<rect x="${bx}" y="${round(padTop + plotHeight - 1)}" width="${round(barWidth)}" height="1"
          fill="${CHART_COLORS.grid}" class="bar"><title>${title}</title></rect>`;
      }
      return `<rect x="${bx}" y="${by}" width="${round(barWidth)}" height="${round(barHeight)}"
        rx="${round(radius)}" fill="${CHART_COLORS.series}" class="bar"><title>${title}</title></rect>`;
    })
    .join("");

  const peakIndex = points.findIndex((p) => p.value === maxValue);
  const peakX = round(padLeft + peakIndex * slot + slot / 2);
  const peakY = round(padTop + plotHeight - (maxValue / maxValue) * plotHeight) - 4;

  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img"
     aria-label="${escapeXml(options.label)}" preserveAspectRatio="none">
  <line x1="${padLeft}" x2="${width - padRight}" y1="${padTop + plotHeight}" y2="${padTop + plotHeight}" stroke="${CHART_COLORS.grid}" stroke-width="1"/>
  <text x="4" y="${padTop + 4}" fill="${CHART_COLORS.muted}" font-size="10">${escapeXml(format(maxValue))}</text>
  ${bars}
  <text x="${peakX}" y="${peakY}" text-anchor="middle" fill="${CHART_COLORS.ink}" font-size="11">${escapeXml(format(maxValue))}</text>
</svg>`;
}

/**
 * One metric's place on the scale: the band in the middle is the usual, the big
 * dot is the newest day, the small ones the six before. Positions are the
 * server's -100..100, the same numbers the watch draws.
 */
export function strip(
  positions: (number | null)[] | null,
  state: MetricState,
  label: string,
  empty: string
): string {
  if (!positions) {
    return `<span class="strip"><em>${escapeXml(empty)}</em></span>`;
  }
  const small = positions
    .slice(0, -1)
    .map((p, i) => (p === null ? "" : `<i style="--p:${p};opacity:${round(0.45 + i * 0.1)}"></i>`))
    .join("");
  const now = positions[positions.length - 1];
  const big =
    now === null || now === undefined
      ? ""
      : `<b${state === "unknown" ? "" : ` class="${state}"`} style="--p:${now}"></b>`;
  return `<span class="strip" role="img" aria-label="${escapeXml(label)}">${small}${big}</span>`;
}

export interface TrendOptions {
  points: SeriesPoint[];
  /** The usual and its spread; null before there are enough days. */
  median: number | null;
  spread: number | null;
  unit: string;
  places: number;
  state: MetricState;
  label: string;
}

const TREND = { width: 360, height: 150, right: 58, top: 8, bottom: 22, inset: 6 };

/**
 * Thirty days of one metric over the band of the usual.
 *
 * The data-x0 and data-step attributes let the page script turn a pointer
 * position back into a day; the numbers it shows come from the table below.
 */
export function trendChart(options: TrendOptions): string {
  const { points, median, spread, state } = options;
  const { width, height, right, top, bottom, inset } = TREND;
  const measured = points.filter((p): p is { date: string; value: number } => p.value !== null);
  if (measured.length === 0) {
    return emptyChart(width, height, "Nothing recorded yet");
  }

  const band = median !== null && spread !== null ? { low: median - spread, high: median + spread } : null;
  const all = measured.map((p) => p.value).concat(band ? [band.low, band.high] : []);
  let low = Math.min(...all);
  let high = Math.max(...all);
  // A flat series must not divide by zero.
  const pad = high > low ? (high - low) * 0.1 : 1;
  low -= pad;
  high += pad;

  const step = round((width - right - inset * 2) / Math.max(1, points.length - 1), 4);
  const x = (i: number) => round(inset + i * step);
  const y = (v: number) => round(top + (height - top - bottom) * (1 - (v - low) / (high - low)));

  // M starts a new subpath, so an unworn week leaves a hole, not a straight line.
  let path = "";
  let dots = "";
  let open = false;
  points.forEach((point, i) => {
    if (point.value === null) {
      open = false;
      return;
    }
    path += `${open ? "L" : "M"}${x(i)} ${y(point.value)}`;
    // A day between two gaps would otherwise draw nothing at all.
    if (!open && (points[i + 1]?.value ?? null) === null) {
      dots += `<circle cx="${x(i)}" cy="${y(point.value)}" r="2" fill="${CHART_COLORS.muted}"/>`;
    }
    open = true;
  });

  const lastIndex = points.reduce((found, p, i) => (p.value === null ? found : i), 0);
  const last = points[lastIndex]?.value ?? 0;
  const format = (v: number) => v.toFixed(options.places);
  const color = state === "unknown" ? CHART_COLORS.ink : CHART_COLORS[state];
  const textX = width - right + 8;
  const first = DateTime.fromISO(points[0]?.date ?? "").setLocale("en").toFormat("d LLL");

  return `<svg class="chart trend" viewBox="0 0 ${width} ${height}" role="img" tabindex="0" aria-label="${escapeXml(options.label)}" data-x0="${inset}" data-step="${step}">
  ${band ? `<rect x="0" y="${y(band.high)}" width="${width - right}" height="${round(y(band.low) - y(band.high))}" fill="${CHART_COLORS.band}"/>` : ""}
  <line class="cursor" x1="0" x2="0" y1="${top}" y2="${height - bottom}" stroke="${CHART_COLORS.ink}" stroke-width="1" visibility="hidden"/>
  <path d="${path}" fill="none" stroke="${CHART_COLORS.muted}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}
  <circle cx="${x(lastIndex)}" cy="${y(last)}" r="5.5" fill="${color}" stroke="${CHART_COLORS.surface}" stroke-width="2.5"/>
  <text class="now" x="${textX}" y="${round(y(last) + 4)}">${escapeXml(format(last) + options.unit)}</text>
  ${median !== null && Math.abs(y(last) - y(median)) > 15 ? `<text x="${textX}" y="${round(y(median) + 4)}">usual ${escapeXml(format(median))}</text>` : ""}
  <text x="${inset}" y="${height - 5}">${escapeXml(first)}</text>
  <text x="${x(points.length - 1)}" y="${height - 5}" text-anchor="end">Today</text>
</svg>`;
}

export interface BarDay {
  name: string;
  letter: string;
  minutes: number;
}

/** Training minutes of the last seven days; the last bar is today. */
export function weekBars(days: BarDay[]): string {
  const most = Math.max(1, ...days.map((d) => d.minutes));
  const spoken = days.map((d) => `${d.name} ${d.minutes}`).join(", ");
  return `<div class="bars" role="img" aria-label="Training minutes: ${escapeXml(spoken)}">${days
    .map(
      (d, i) =>
        `<div${i === days.length - 1 ? ' class="today"' : ""}>${d.minutes || ""}<i style="--h:${round((d.minutes / most) * 100)}"></i>${escapeXml(d.letter)}</div>`
    )
    .join("")}</div>`;
}
