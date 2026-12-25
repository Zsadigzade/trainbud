import { DateTime } from "luxon";
import { CONTEXT_KINDS } from "./history/schema.js";
import { FINDING_KINDS, type FindingKind } from "./detect/findings.js";
import { strip, trendChart, weekBars } from "./dashboardCharts.js";
import { MUTE_LABELS } from "./dashboardText.js";
import { escapeHtml } from "./dashboardShell.js";
import type { DashboardContextRow, DashboardData, ScaleRow, Trend } from "./dashboardData.js";

// SECTION: The Today view
//
// The waiting watch, what stands out, the scale of the six metrics against this
// person's usual, and beside them the insight, the week and their notes. Parts
// marked data-live are drawn again by the page script after a save.

const dotClass = (severity: string) => (severity === "warn" ? "hard" : severity === "notice" ? "caution" : "good");

const day = (date: string) => DateTime.fromISO(date).setLocale("en").toFormat("d LLL");

export function remaining(seconds: number): string {
  if (seconds <= 0) {
    return "This code has expired.";
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `It works for another ${minutes > 0 ? `${minutes} min ` : ""}${rest} s.`;
}

/** One waiting watch. Also the template the script clones, so there is one copy. */
function waitingCard(code: string, expiresIn: number | null): string {
  return `<section class="waiting" aria-label="A watch is waiting" data-code="${escapeHtml(code)}">
    <p><strong>A watch wants to connect</strong></p>
    <p class="code">${escapeHtml(`${code.slice(0, 3)} ${code.slice(3)}`.trim())}</p>
    <p class="quiet">Connect it only if your watch shows the same code. <span class="left">${expiresIn === null ? "" : remaining(expiresIn)}</span></p>
    <form class="actions approve" method="post" action="/dashboard/pair/approve">
      <input type="hidden" name="code" value="${escapeHtml(code)}">
      <button type="submit" class="main"${expiresIn !== null && expiresIn <= 0 ? " disabled" : ""}>Connect this watch</button>
    </form>
  </section>`;
}

function lead(data: DashboardData): string {
  const { coverage, findings, mutedFindings } = data;
  if (coverage.state !== "ready") {
    return `<h1>${escapeHtml(coverage.title)}</h1>
      <p>${escapeHtml(coverage.line)}</p>
      ${
        coverage.state === "cold"
          ? `<p>${coverage.days} of ${coverage.needed} days</p>
      <progress max="${coverage.needed}" value="${coverage.days}" aria-label="Days of history"></progress>`
          : ""
      }`;
  }

  const [first, ...rest] = findings;
  const head = first
    ? `<h1>${escapeHtml(first.title)}</h1><p>${escapeHtml(first.line)}</p>`
    : mutedFindings.length > 0
      ? `<h1>Nothing new stands out</h1><p>${escapeHtml(coverage.line)}</p>`
      : `<h1>${escapeHtml(coverage.title)}</h1><p>${escapeHtml(coverage.line)}</p>`;

  const also = rest.length
    ? `<ul class="also">${rest
        .map(
          (f) =>
            `<li><span class="dot ${dotClass(f.severity)}" aria-hidden="true"></span><span>${escapeHtml(f.title)}</span><small>${escapeHtml(f.line)}</small></li>`
        )
        .join("")}</ul>`
    : "";

  const why = findings.length
    ? `<details class="why" data-key="why"><summary class="quiet">Why you see this</summary>${findings
        .map((f) => `<p class="quiet">${escapeHtml(f.why)}</p>`)
        .join("")}<p class="quiet">You can change these rules in <a href="#settings">Settings</a>.</p></details>`
    : "";

  const muted = mutedFindings.length
    ? `<div class="muted-list"><p class="quiet">You asked not to hear about:</p><ul>${mutedFindings
        .map((f) => `<li class="quiet">${escapeHtml(f.title)} (your note: ${escapeHtml(f.reason)})</li>`)
        .join("")}</ul></div>`
    : "";

  return head + also + why + muted;
}

function placeWords(positions: ScaleRow["positions"]): string {
  const now = positions?.[positions.length - 1];
  if (now === null || now === undefined) {
    return "";
  }
  return now > 33 ? "Higher than your usual" : now < -33 ? "Lower than your usual" : "Within your usual";
}

function dayTable(label: string, trend: Trend, key: string): string {
  const unit = trend.unit.trim();
  return `<details class="days" data-key="days-${key}"><summary class="quiet">All ${trend.points.length} days</summary>
    <table><thead><tr><th scope="col">Day</th><th scope="col">${escapeHtml(label)}${unit ? ` (${escapeHtml(unit)})` : ""}</th></tr></thead><tbody>${trend.points
      .map(
        (p) =>
          `<tr><td>${day(p.date)}</td><td>${p.value === null ? "not measured" : p.value.toFixed(trend.places)}</td></tr>`
      )
      .join("")}</tbody></table></details>`;
}

function opened(row: ScaleRow, sleepMoved: string[]): string {
  if (row.key === "load") {
    return `<p class="quiet">Load of the last 7 days, compared with your average week over 28 days.</p>`;
  }
  const moved =
    row.key === "sleep" && sleepMoved.length
      ? `<p class="quiet">Last night, against your usual: ${escapeHtml(sleepMoved.join(". "))}.</p>`
      : "";
  if (!row.trend) {
    return `<p class="quiet">Nothing was measured in the last 30 days.</p>${moved}`;
  }
  return `${moved}${trendChart({
    ...row.trend,
    state: row.state,
    label: `${row.label}, last 30 days. Left and right arrows read one day.`,
  })}
  <p class="readout quiet" aria-live="polite">Gaps are days the watch did not measure.</p>
  ${dayTable(row.label, row.trend, row.key)}`;
}

// Only what the rows really show: there is no band before a usual, and nothing to open before a first value.
function legend(rows: ScaleRow[]): string {
  const text = [
    rows.some((row) => row.positions) ? "The shaded band is where you are on most days. Small dots are the six days before. The colour of the big dot follows your own limits in Settings." : "",
    rows.some((row) => row.value !== null) ? "Tap a row for 30 days." : "",
  ]
    .filter(Boolean)
    .join(" ");
  return text ? `<p class="quiet gap">${text}</p>` : "";
}

function metric(row: ScaleRow, sleepMoved: string[]): string {
  const note = row.note === row.learning ? "" : row.note;
  return `<details class="metric" name="metric" data-key="${row.key}"><summary>
    <span class="m-text"><span class="m-name">${row.label}</span>${
      row.value === null
        ? ""
        : `<span class="m-value">${escapeHtml(row.value)}${row.unit ? ` <small>${escapeHtml(row.unit)}</small>` : ""}</span>`
    }<span class="m-note">${escapeHtml(note)}</span></span>
    ${strip(row.positions, row.state, placeWords(row.positions), row.learning ?? "not measured")}</summary>
    <div class="m-more">${opened(row, sleepMoved)}</div></details>`;
}

function week(data: DashboardData): string {
  const { sentence, days, rows, forecast, sleepDebt } = data.week;
  const quiet = (text: string | null) => (text ? `<p class="quiet gap">${escapeHtml(text)}</p>` : "");
  const head = `<h2>Last 7 days</h2>
    <p>${escapeHtml(sentence)}</p>`;
  // With nothing stored yet, seven empty bars and a table of "no data" say nothing.
  if (!data.coverage.days && days.every((d) => !d.minutes)) return `${head}${quiet(data.race)}`;
  return `${head}
    ${weekBars(days)}
    <table><thead><tr><td></td><th scope="col">Last 7 days</th><th scope="col">7 days before</th></tr></thead><tbody>${rows
      .map(
        (r) =>
          `<tr><th scope="row">${escapeHtml(r.label)}</th><td>${escapeHtml(r.current)}</td><td>${escapeHtml(r.previous)}</td></tr>`
      )
      .join("")}</tbody></table>
    ${quiet(forecast)}${quiet(sleepDebt)}${quiet(data.race)}`;
}

export function noteLine(entry: DashboardContextRow): { title: string; mutes: string } {
  const kind = entry.kind.charAt(0).toUpperCase() + entry.kind.slice(1);
  const until = entry.effective_to
    ? `, ${entry.kind === "race" ? "" : "until "}${day(entry.effective_to)}`
    : "";
  const mutes = entry.mutes.includes("*")
    ? "Hides every warning"
    : entry.mutes.length
      ? `Hides warnings: ${entry.mutes
          .map((m) => (MUTE_LABELS[m as FindingKind] ?? m).replace(/^./, (c) => (c === "H" ? c : c.toLowerCase())))
          .join(", ")}`
      : "";
  return { title: `${kind}: ${entry.text}${until}`, mutes };
}

function noteList(entries: DashboardContextRow[]): string {
  if (entries.length === 0) {
    return `<p class="quiet gap">Nothing noted yet.</p>`;
  }
  return `<ul class="notes gap">${entries
    .map((entry) => {
      const line = noteLine(entry);
      return `<li><span>${escapeHtml(line.title)}</span><button type="button" class="link" data-close="${entry.id}">Remove</button>${
        line.mutes ? `<small>${escapeHtml(line.mutes)}</small>` : ""
      }</li>`;
    })
    .join("")}</ul>`;
}

function noteForm(): string {
  const check = (value: string, label: string) =>
    `<label class="check"><input type="checkbox" name="mutes" value="${value}"><span>${label}</span></label>`;
  return `<details class="fold gap"><summary><b>Add a note</b></summary><div>
    <form class="stack" id="context-form">
      <div class="fields">
        <label><span>What is it?</span><select name="kind">${CONTEXT_KINDS.map((k) => `<option value="${k}">${k.charAt(0).toUpperCase()}${k.slice(1)}</option>`).join("")}</select></label>
        <label><span>Date, or last day</span><input type="date" name="effective_to"></label>
      </div>
      <label><span>In your words</span><input type="text" name="text" maxlength="200" required placeholder="Half marathon in Prague"></label>
      <fieldset><legend>Do not warn me about</legend>${check("*", "Anything")}${FINDING_KINDS.map((k) => check(k, MUTE_LABELS[k])).join("")}
        <p class="quiet">Only while the note holds. With no date, a warning you stop here comes back after two weeks.</p></fieldset>
      <div class="actions"><button type="submit" class="main">Add note</button></div>
    </form></div></details>`;
}

export function renderToday(data: DashboardData): string {
  return `<div class="view on" id="today">
  <div id="pairing">${data.pending.map((p) => waitingCard(p.code, p.expires_in)).join("")}</div>
  <template id="waiting-template">${waitingCard("", null)}</template>
  <div>
    <section class="lead" data-live="lead">${lead(data)}</section>
    <section class="scale" aria-label="Today against your usual" data-live="scale">
      <div class="scale-head" aria-hidden="true"><div><span>lower</span><span>your usual</span><span>higher</span></div></div>
      ${data.scale.map((row) => metric(row, data.sleepMoved)).join("")}
      ${legend(data.scale)}
    </section>
  </div>
  <div class="side">
    <section data-live="insight"${data.insight ? "" : " hidden"}><h2>Insight</h2><p>${escapeHtml(data.insight ?? "")}</p></section>
    <section data-live="week">${week(data)}</section>
    <section>
      <h2>Your notes</h2>
      <p class="quiet">Things the watch cannot know. A note can also stop a warning you already understand.</p>
      <div data-live="notes">${noteList(data.context)}</div>
      ${noteForm()}
    </section>
  </div>
</div>`;
}
