import { appConfig } from "./config.js";
import { CARD_IDS, DEFAULT_PROFILE, type TrainBudProfile } from "./profile.js";
import { PROMPT_MAX_LENGTH, PROMPT_SLOTS } from "./promptSuggestions.js";
import type { DetectorRules } from "./detect/findings.js";
import { columnChart } from "./dashboardCharts.js";
import { escapeHtml } from "./dashboardShell.js";
import type { DashboardData } from "./dashboardData.js";

// SECTION: The Watch and Settings views

const CARD_LABELS: Record<(typeof CARD_IDS)[number], string> = {
  today: "Today",
  ask: "Ask AI",
  insight: "AI insight",
  week: "Week",
  overview: "Overview",
  recovery: "Recovery",
  sleep: "Sleep",
  activity: "Activity",
  stress: "Stress",
};

const MODELS = [
  ["claude-haiku-4-5", "Haiku 4.5", "cheapest"],
  ["claude-sonnet-5", "Sonnet 5", ""],
  ["claude-opus-5", "Opus 5", "most capable"],
] as const;

const money = (value: number) => `${value.toFixed(2)} USD`;

function options(current: string | null, list: readonly (readonly [string, string])[]): string {
  return list
    .map(([value, label]) => `<option value="${value}"${current === value ? " selected" : ""}>${label}</option>`)
    .join("");
}

function cardRows(order: string[], hidden: string[]): string {
  return order
    .map((id, index) => {
      const label = escapeHtml(CARD_LABELS[id as keyof typeof CARD_LABELS] ?? id);
      return `<li data-card="${escapeHtml(id)}"><label class="check grow"><input type="checkbox"${hidden.includes(id) ? "" : " checked"}><span>${label}</span></label>
      <button type="button" data-move="up" aria-label="Move ${label} up"${index === 0 ? " disabled" : ""}>&uarr;</button>
      <button type="button" data-move="down" aria-label="Move ${label} down"${index === order.length - 1 ? " disabled" : ""}>&darr;</button></li>`;
    })
    .join("");
}

export function renderWatch(data: DashboardData): string {
  const serverUrl = data.public_url || `http://localhost:${appConfig.mcpPort}`;
  return `<div class="view" id="watch">
  <section><h1>Watch</h1></section>
  <section><h2>Connect a watch</h2>
    <p>Open TrainBud on the watch. It shows a code of six digits, and the same code appears here.
      <span id="watch-wait">${data.pending.length ? 'A watch is waiting. Connect it on <a href="#today">Today</a>.' : "No watch is waiting now."}</span></p></section>
  <section><h2>Server address</h2>
    <code class="address" id="setup-url">${escapeHtml(serverUrl)}</code>
    <p class="quiet">Copy it into TrainBud's settings in the phone app, in the field Server URL.</p>
    <div class="actions gap"><button type="button" id="copy-url">Copy address</button></div>
    ${data.public_url ? "" : `<p class="err gap">No public address yet, so the watch cannot reach this computer. Set TRAINBUD_PUBLIC_URL in .env, or run scripts/start-watch-stack.ps1.</p>`}</section>
  <section><h2>Is the server within reach?</h2>
    <p class="quiet">What the watch would see if it called right now.</p>
    <div id="selftest" class="gap" aria-live="polite"></div>
    <div class="actions gap"><button type="button" id="run-selftest">Check again</button></div></section>
  <section><h2>Cards on the watch</h2>
    <p class="quiet">In this order. The watch takes a change over when it loads the next time.</p>
    <form id="cards-form" class="gap">
      <ul class="order" id="card-list">${cardRows(data.profile.cards.order, data.profile.cards.hidden)}</ul>
      <div class="actions gap"><button type="submit" class="main">Save cards</button></div>
    </form></section>
</div>`;
}

/** The one line under each fold that says the present state. */
export function summaries(data: DashboardData): Record<string, string> {
  const p = data.profile;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const sessions = p.weeklyGoal.sessions;
  const model = MODELS.find(([id]) => id === p.ai.model)?.[1] ?? p.ai.model;
  const cap = data.usage.budget.capUsd;
  return {
    you: [
      p.units === "metric" ? "Metric" : "Imperial",
      p.primarySport ?? "no main sport",
      sessions === null ? null : `${sessions} session${sessions === 1 ? "" : "s"} a week`,
    ]
      .filter(Boolean)
      .join(", "),
    colours: same(p.thresholds, DEFAULT_PROFILE.thresholds) ? "Default values" : "Your own values",
    warnings: same(p.detectorRules, DEFAULT_PROFILE.detectorRules) ? "Default rules" : "Your own rules",
    ai: `${data.ai_configured ? "Key saved" : "No key saved"}, ${model}, ${p.ai.length} answers`,
    cost: `${money(data.usage.month.costUsd)} this month, ${cap === null ? "no limit" : `limit ${money(cap)}`}`,
    iphone: data.speechConfigured ? "Groq key saved" : "Needs a Groq key. Android does not.",
    privacy: p.analytics.enabled ? "Usage is counted on this computer only" : "Counting is off",
  };
}

function fold(key: string, title: string, summary: string, body: string): string {
  return `<details class="fold" data-key="${key}"><summary><b>${title}</b><small data-live="sum-${key}">${escapeHtml(summary)}</small></summary><div>${body}</div></details>`;
}

const actions = (more = "") => `<div class="actions"><button type="submit" class="main">Save</button>${more}</div>`;

function numberField(name: string, label: string, value: number | null, min?: number, max?: number, step?: number): string {
  const bound = (key: string, v: number | undefined) => (v === undefined ? "" : ` ${key}="${v}"`);
  return `<label><span>${label}</span><input type="number" name="${name}" value="${value ?? ""}"${bound("min", min)}${bound("max", max)}${bound("step", step)}></label>`;
}

function youForm(profile: TrainBudProfile): string {
  const sports = ["running", "cycling", "swimming", "strength", "mixed"] as const;
  return `<form class="stack" id="profile-form">
    <label><span>Name</span><input type="text" name="displayName" maxlength="60" value="${escapeHtml(profile.displayName ?? "")}" placeholder="Optional"></label>
    <div class="fields wide">
      <label><span>Units</span><select name="units">${options(profile.units, [["metric", "Kilometres, kilograms"], ["imperial", "Miles, pounds"]])}</select></label>
      <label><span>Main sport</span><select name="primarySport">${options(profile.primarySport ?? "", [["", "Not set"], ...sports.map((s) => [s, s.charAt(0).toUpperCase() + s.slice(1)] as const)])}</select></label>
      ${numberField("weeklySessions", "Sessions a week", profile.weeklyGoal.sessions, 0, 30)}
      ${numberField("weeklyMinutes", "Minutes a week", profile.weeklyGoal.minutes, 0, 10000)}
    </div>${actions()}</form>`;
}

function coloursForm(profile: TrainBudProfile): string {
  const bands = [
    ["recovery", "Recovery score", true],
    ["sleepHours", "Hours of sleep", true],
    ["stress", "Stress average", false],
    ["restingHrDelta", "Resting heart rate above your usual (bpm)", false],
  ] as const;
  return `<form class="stack" id="thresholds-form">
    <p class="quiet">When a number turns green, amber or red, here and on the watch. Anything past amber is red.</p>
    ${bands
      .map(([key, label, higher]) => {
        const band = profile.thresholds[key];
        const word = higher ? "from" : "up to";
        return `<fieldset><legend>${label}</legend><div class="fields">
        ${numberField(`${key}.good`, `Green ${word}`, band.good, undefined, undefined, 0.1)}
        ${numberField(`${key}.caution`, `Amber ${word}`, band.caution, undefined, undefined, 0.1)}</div></fieldset>`;
      })
      .join("")}
    ${actions('<button type="button" id="thresholds-reset">Reset to defaults</button>')}</form>`;
}

function rulesForm(rules: DetectorRules): string {
  const group = (title: string, hint: string, fields: string, more = "") =>
    `<fieldset><legend>${title}</legend><p class="quiet">${hint}</p><div class="fields">${fields}</div>${more}</fieldset>`;
  return `<form class="stack" id="rules-form">
    <p class="quiet">A step is one normal day-to-day swing of your own numbers. So "2 steps" means clearly unusual for you, not a fixed number.</p>
    ${group(
      "Resting heart rate up",
      "A run of days above your usual.",
      numberField("restingHr.days", "Days in a row", rules.restingHr.days, 2, 7, 1) +
        numberField("restingHr.minBpm", "At least (bpm)", rules.restingHr.minBpm, 1, 20, 0.5) +
        numberField("restingHr.minZ", "At least (steps)", rules.restingHr.minZ, 0.5, 5, 0.1)
    )}
    ${group("Short of sleep", "Added up over seven nights.", numberField("sleepDebt.hours", "Hours short", rules.sleepDebt.hours, 0.5, 20, 0.5))}
    ${group("HRV down", "The last three nights against your usual.", numberField("hrv.dropZ", "Steps below", rules.hrv.dropZ, 0.5, 5, 0.1))}
    ${group(
      "Training load",
      "The last 7 days against your average week of the last 28.",
      numberField("load.high", "High above (times usual)", rules.load.high, 1.05, 5, 0.05) +
        numberField("load.low", "Low below (times usual)", rules.load.low, 0.1, 0.95, 0.05)
    )}
    ${group(
      "Several signals together",
      "Resting heart rate, HRV and sleep stress all off at once.",
      numberField("strain.days", "Days in a row", rules.strain.days, 1, 7, 1) +
        numberField("strain.z", "At least (steps)", rules.strain.z, 0.5, 5, 0.1),
      `<label class="check"><input type="checkbox" name="strain.enabled"${rules.strain.enabled ? " checked" : ""}><span>Warn me about this</span></label>`
    )}
    ${actions('<button type="button" id="rules-reset">Reset to defaults</button>')}</form>`;
}

/**
 * One row of the own-questions editor. Rendered for the questions that exist and
 * once into a <template>, so "Add question" clones the same markup. The script
 * numbers the rows and sets which arrows work.
 */
function promptRow(text: string): string {
  return `<li class="prompt-row"><input type="text" class="prompt-text grow" maxlength="${PROMPT_MAX_LENGTH}" value="${escapeHtml(text)}" placeholder="A question in your own words" aria-label="Your question">
    <small class="count">0/${PROMPT_MAX_LENGTH}</small>
    <button type="button" data-move="up" aria-label="Move up">&uarr;</button>
    <button type="button" data-move="down" aria-label="Move down">&darr;</button>
    <button type="button" data-remove aria-label="Remove question">&times;</button></li>`;
}

function keyForm(id: string, name: string, label: string, placeholder: string, button: string): string {
  // method and action keep a key out of the address bar when the script does not run.
  return `<form class="stack" id="${id}" method="post" action="/dashboard/settings" autocomplete="off">
    <label><span>${label}</span><input type="password" name="${name}" placeholder="${placeholder}" autocomplete="off"></label>
    <p class="quiet">Stored on this computer and sent only to the provider. Leave it empty to keep the present key.</p>
    <div class="actions"><button type="submit">${button}</button></div></form>`;
}

function aiForms(data: DashboardData): string {
  const { ai, budget } = data.profile;
  return `${keyForm("key-form", "anthropic_api_key", "Anthropic API key", "sk-ant-...", "Save key")}
  <form class="stack" id="ai-form">
    <div class="fields wide">
      <label><span>Model</span><select name="model">${options(ai.model, MODELS.map(([id, label, hint]) => [id, hint ? `${label}, ${hint}` : label] as const))}</select></label>
      <label><span>Answer length</span><select name="length">${options(ai.length, [["short", "Short"], ["normal", "Normal"], ["detailed", "Detailed"]])}</select></label>
      <label><span>Tone</span><select name="tone">${options(ai.tone, [["direct", "Direct"], ["supportive", "Supportive"], ["technical", "Technical, names the metric"]])}</select></label>
    </div>
    <fieldset><legend>Your own questions</legend>
      <p class="quiet">They come first in the Ask menu on the watch, in this order. Free places of the ${PROMPT_SLOTS} are filled from what TrainBud noticed. The watch can draw ${PROMPT_MAX_LENGTH} characters on one line.</p>
      <ul class="order" id="prompt-list">${ai.customPrompts.map(promptRow).join("")}</ul>
      <template id="prompt-template">${promptRow("")}</template>
      <p class="quiet" id="prompt-empty"${ai.customPrompts.length ? " hidden" : ""}>None yet.</p>
      <div class="actions"><button type="button" id="prompt-add">Add question</button></div>
    </fieldset>
    ${numberField("monthlyUsd", "Limit per month (USD), empty for no limit", budget.monthlyUsd, 0, undefined, 0.5)}
    <p class="quiet">Past the limit a question is refused on the watch with a message. It is never charged silently.</p>
    ${actions('<button type="button" id="regen">Write today\'s insight again</button>')}
  </form>`;
}

function costBody(data: DashboardData): string {
  const { month, budget, daily } = data.usage;
  const calls = `${month.calls} call${month.calls === 1 ? "" : "s"}`;
  const unpriced = month.unpricedCalls;
  return `<p>${money(month.costUsd)}${unpriced > 0 ? " or more" : ""} this month, in ${calls}.
    ${budget.capUsd === null ? "No limit is set." : `The limit is ${money(budget.capUsd)}.`}</p>
    ${budget.exceeded ? `<p class="err">The limit is used up. Raise it under AI answers, or wait for next month.</p>` : ""}
    ${unpriced > 0 ? `<p class="quiet">${unpriced} call${unpriced === 1 ? "" : "s"} used a model with no known price, so the real total is higher.</p>` : ""}
    <div class="gap">${columnChart(
      daily.map((d) => ({ label: d.day, value: d.costUsd })),
      { label: "AI cost per day, 30 days", format: money }
    )}</div>`;
}

function privacyBody(data: DashboardData): string {
  const { features } = data.usage;
  return `<form class="stack" id="analytics-form">
    <label class="check"><input type="checkbox" name="analytics"${data.profile.analytics.enabled ? " checked" : ""}><span>Count which features I use</span></label>
    <p class="quiet">The counters stay on this computer. Nothing sends them anywhere. Turning this off stops the counting and keeps what is there.</p>
    ${actions('<button type="button" id="analytics-clear">Delete what is stored</button>')}</form>
    <div data-live="counters">${
      features.length
        ? `<table><thead><tr><th scope="col">Feature</th><th scope="col">Last 30 days</th></tr></thead><tbody>${features
            .slice(0, 12)
            .map((f) => `<tr><td>${escapeHtml(f.name)}</td><td>${f.count}</td></tr>`)
            .join("")}</tbody></table>`
        : `<p class="quiet gap">Nothing counted yet.</p>`
    }</div>`;
}

export function renderSettings(data: DashboardData): string {
  const s = summaries(data) as Record<"you" | "colours" | "warnings" | "ai" | "cost" | "iphone" | "privacy", string>;
  return `<div class="view" id="settings">
  <section><h1>Settings</h1></section>
  <section>
    ${fold("you", "You", s.you, youForm(data.profile))}
    ${fold("colours", "Green, amber and red", s.colours, coloursForm(data.profile))}
    ${fold("warnings", "Warnings", s.warnings, rulesForm(data.profile.detectorRules))}
    ${fold("ai", "AI answers", s.ai, aiForms(data))}
    ${fold("cost", "AI cost", s.cost, `<div data-live="cost">${costBody(data)}</div>`)}
    ${fold(
      "iphone",
      "Speaking on an iPhone",
      s.iphone,
      `<p class="quiet">Only an iPhone needs this. Chrome on Android turns speech into text for free. Groq charges about 0.04 USD for an hour of audio. <a href="/voice">Open the Ask page</a>.</p>
      <div class="gap">${keyForm("stt-form", "groq_api_key", "Groq API key", "gsk_...", "Save speech key")}</div>`
    )}
    ${fold("privacy", "Privacy", s.privacy, privacyBody(data))}
  </section>
</div>`;
}
