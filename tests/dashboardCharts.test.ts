import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import {
  columnChart,
  densify,
  strip,
  trendChart,
  weekBars,
  type SeriesPoint,
  type TrendOptions,
} from "../src/dashboardCharts.js";

/** Count of subpaths in a `d` attribute — one per unbroken run of measurements. */
function subpaths(svg: string): number {
  const match = svg.match(/ d="([^"]*)"/);
  return match ? (match[1]?.match(/M/g)?.length ?? 0) : 0;
}

function trend(values: (number | null)[], more: Partial<TrendOptions> = {}): string {
  const points: SeriesPoint[] = values.map((value, i) => ({ date: `2026-09-${String(i + 1).padStart(2, "0")}`, value }));
  return trendChart({ points, median: null, spread: null, unit: " bpm", places: 0, state: "unknown", label: "Resting HR", ...more });
}

describe("a missing day is a gap, not a zero", () => {
  it("breaks the line where the watch was not worn", () => {
    // The whole point. A line drawn straight across four unrecorded days is a
    // measurement the chart invented, and it looks exactly like real data.
    assert.equal(subpaths(trend([50, 51, null, null, 55])), 2);
  });

  it("draws one unbroken path when nothing is missing", () => {
    assert.equal(subpaths(trend([50, 51, 52])), 1);
  });

  it("shows a day that stands alone between two gaps", () => {
    assert.match(trend([50, null, 60, null, 55, 56]), /r="2"/);
  });

  it("says there is nothing rather than drawing an empty axis", () => {
    // An empty axis reads as "zero, every day".
    const svg = trend([null]);
    assert.match(svg, /Nothing recorded yet/);
    assert.doesNotMatch(svg, / d="M/);
  });

  it("places a day by its date, not by its position in the array", () => {
    // The store only holds a row for a day that was recorded, so an array of
    // points is a list of days that happened, not a timeline. Plotted by index,
    // a three-week gap and a one-day gap sit the same distance apart.
    const today = DateTime.fromISO("2026-09-10T12:00:00") as DateTime<true>;
    const dense = densify(
      [
        { date: "2026-09-04", value: 1 },
        { date: "2026-09-10", value: 2 },
      ],
      7,
      today
    );
    assert.equal(dense.length, 7);
    assert.equal(dense[0]?.date, "2026-09-04");
    assert.equal(dense[0]?.value, 1);
    assert.equal(dense[1]?.value, null);
    assert.equal(dense[6]?.value, 2);
  });
});

describe("trend chart", () => {
  it("survives a series where every value is identical", () => {
    // A flat series would otherwise divide by zero and stack every point on
    // one pixel with no readable axis.
    assert.doesNotMatch(trend([50, 50]), /NaN|Infinity/);
  });

  it("draws the band of the usual only when there is one", () => {
    assert.doesNotMatch(trend([50, 52]), /<rect/);
    assert.match(trend([50, 52], { median: 48, spread: 2 }), /<rect/);
  });

  it("names the usual when today is far from it", () => {
    assert.match(trend([48, 60], { median: 48, spread: 2 }), />usual 48</);
    assert.doesNotMatch(trend([48, 48], { median: 48, spread: 20 }), />usual 48</);
  });

  it("colours today's dot by its state and nothing else", () => {
    assert.match(trend([50], { state: "hard" }), /r="5.5" fill="#E5484D"/);
    assert.match(trend([50], { state: "unknown" }), /r="5.5" fill="#E6EDF5"/);
  });

  it("carries what the page script needs to read a day", () => {
    const svg = trend([50, 51, 52]);
    assert.match(svg, /data-x0="6" data-step="145"/);
    assert.match(svg, /tabindex="0"/);
    assert.match(svg, />1 Sep</);
    assert.match(svg, />Today</);
  });

  it("escapes text rather than letting it close a tag", () => {
    assert.doesNotMatch(trend([50], { label: '"><script>x</script>' }), /<script>/);
  });
});

describe("strip", () => {
  const places = [-10, null, 5, 0, 12, 20, 62];

  it("draws the six days before as small dots and today as the big one", () => {
    const html = strip(places, "caution", "4 bpm above usual", "");
    assert.equal(html.match(/<i /g)?.length, 5);
    assert.match(html, /<b class="caution" style="--p:62"><\/b>/);
  });

  it("keeps an ungraded number in ink", () => {
    assert.match(strip(places, "unknown", "at your usual", ""), /<b style="--p:62">/);
  });

  it("says why there is nothing to place", () => {
    const html = strip(null, "unknown", "", "3 of 14 days");
    assert.match(html, /<em>3 of 14 days<\/em>/);
    assert.doesNotMatch(html, /<b|<i /);
  });
});

describe("week bars", () => {
  it("scales to the biggest day, marks today and says the minutes aloud", () => {
    const html = weekBars([
      { name: "Wednesday", letter: "W", minutes: 30 },
      { name: "Thursday", letter: "T", minutes: 60 },
    ]);
    assert.match(html, /--h:50/);
    assert.match(html, /class="today">60<i style="--h:100"/);
    assert.match(html, /aria-label="Training minutes: Wednesday 30, Thursday 60"/);
  });

  it("draws a week without training without dividing by zero", () => {
    assert.doesNotMatch(weekBars([{ name: "Monday", letter: "M", minutes: 0 }]), /NaN|Infinity/);
  });
});

describe("column chart", () => {
  it("never draws a bar wider than the cap", () => {
    const svg = columnChart([{ label: "a", value: 1 }], { label: "Spend", width: 600 });
    const widths = [...svg.matchAll(/<rect[^>]*width="([\d.]+)"/g)].map((m) => Number(m[1]));
    for (const width of widths) {
      assert.ok(width <= 24, `bar width ${width} exceeds the 24px cap`);
    }
  });

  it("leaves a gap between adjacent bars instead of a stroke", () => {
    const svg = columnChart(
      Array.from({ length: 5 }, (_, i) => ({ label: `d${i}`, value: 1 })),
      { label: "Spend", width: 320 }
    );
    const rects = [...svg.matchAll(/<rect[^>]*x="([\d.]+)"[^>]*width="([\d.]+)"/g)].map((m) => ({
      x: Number(m[1]),
      w: Number(m[2]),
    }));
    for (let i = 1; i < rects.length; i += 1) {
      const gap = rects[i]!.x - (rects[i - 1]!.x + rects[i - 1]!.w);
      assert.ok(gap >= 1.9, `gap of ${gap} between bars ${i - 1} and ${i}`);
    }
    assert.doesNotMatch(svg, /<rect[^>]*stroke="/);
  });

  it("draws a month that cost nothing as an empty axis, not a divide by zero", () => {
    const svg = columnChart(
      Array.from({ length: 30 }, (_, i) => ({ label: `d${i}`, value: 0 })),
      { label: "Spend" }
    );
    assert.doesNotMatch(svg, /NaN|Infinity/);
    assert.match(svg, /Nothing spent/);
  });

  it("labels only the peak", () => {
    const svg = columnChart(
      [
        { label: "a", value: 1 },
        { label: "b", value: 9 },
        { label: "c", value: 3 },
      ],
      { label: "Spend", format: (v) => `$${v}` }
    );
    const labels = [...svg.matchAll(/<text[^>]*font-size="11"[^>]*>([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(labels, ["$9"]);
    assert.equal(svg.match(/\$9</g)?.length, 2, "once as the label and once as the bar's title");
  });
});
