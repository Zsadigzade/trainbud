import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { renderDashboard, renderPairError, renderPairSuccess } from "../src/dashboard.js";
import { noteLine, remaining, renderToday } from "../src/dashboardToday.js";
import { getDashboardData } from "../src/dashboardData.js";
import { renderVoicePage } from "../src/voicePage.js";

const html = renderDashboard("https://a.example", "n0nce");
const script = html.split('<script nonce="n0nce">')[1]?.split("</script>")[0] ?? "";

describe("the dashboard page", () => {
  it("ships a client script that parses", () => {
    // The script is a string to TypeScript, so nothing else would notice.
    assert.doesNotThrow(() => new Function(script));
  });

  it("has no inline handlers and loads nothing from outside", () => {
    assert.doesNotMatch(html, /<[^>]+\son[a-z]+=/);
    assert.doesNotMatch(html, /<(script|link|img)[^>]+(src|href)="(?!data:)/);
    assert.doesNotMatch(script, /innerHTML/);
  });

  it("keeps every setting under the field name the server knows", () => {
    for (const name of [
      "displayName", "units", "primarySport", "weeklySessions", "weeklyMinutes",
      "recovery.good", "sleepHours.caution", "stress.good", "restingHrDelta.caution",
      "restingHr.days", "restingHr.minBpm", "restingHr.minZ", "sleepDebt.hours", "hrv.dropZ",
      "load.high", "load.low", "strain.days", "strain.z", "strain.enabled",
      "anthropic_api_key", "groq_api_key", "model", "length", "tone", "monthlyUsd", "analytics",
      "kind", "effective_to", "text", "mutes",
    ]) {
      assert.ok(html.includes(`name="${name}"`), name);
    }
  });

  it("never sends a key in the address bar when the script does not run", () => {
    for (const id of ["key-form", "stt-form"]) {
      assert.match(html, new RegExp(`id="${id}" method="post" action="/dashboard/settings"`));
    }
  });

  it("has one h1 in each of its three views", () => {
    const views = html.split(/<div class="view(?: on)?" id="/).slice(1);
    assert.deepEqual(views.map((view) => view.match(/<h1>/g)?.length), [1, 1, 1]);
  });
});

describe("the small pages and lines", () => {
  it("escapes what a form sent and links back with the key", () => {
    const page = renderPairSuccess("<b>", "a b");
    assert.match(page, /&lt;b&gt;/);
    assert.match(page, /href="\/dashboard\?token=a%20b"/);
    assert.match(renderPairError("Code not found or expired."), /href="\/dashboard"/);
  });

  it("counts a code down in words", () => {
    assert.equal(remaining(192), "It works for another 3 min 12 s.");
    assert.equal(remaining(9), "It works for another 9 s.");
    assert.equal(remaining(0), "This code has expired.");
  });

  it("says what a note hides", () => {
    const entry = { id: 1, kind: "note", text: "exam week", effective_from: "2026-09-01", effective_to: "2026-09-14", mutes: ["sleep_debt", "hrv_trend_break"] };
    assert.deepEqual(noteLine(entry), {
      title: "Note: exam week, until 14 Sep",
      mutes: "Hides warnings: being short on sleep, HRV dropping",
    });
    assert.equal(noteLine({ ...entry, kind: "race", mutes: ["*"] }).title, "Race: exam week, 14 Sep");
    assert.equal(noteLine({ ...entry, mutes: [] }).mutes, "");
  });
});

describe("the last seven days", () => {
  it("draws no empty bars and table before there is any history", () => {
    const data = getDashboardData();
    const days = data.week.days.map((entry) => ({ ...entry, minutes: 0 }));
    const page = (history: number) =>
      renderToday({ ...data, coverage: { ...data.coverage, days: history }, week: { ...data.week, days } });
    assert.doesNotMatch(page(0), /7 days before|class="bars"/);
    assert.match(page(3), /7 days before/);
  });
  it("explains the band and the dots only when some row has them", () => {
    const data = getDashboardData();
    const row = data.scale[0]!;
    const page = (more: Partial<typeof row>) => renderToday({ ...data, scale: [{ ...row, ...more }] });
    const empty = page({ value: null, positions: null });
    assert.doesNotMatch(empty, /shaded band|Tap a row/);
    const learning = page({ value: "82", positions: null });
    assert.doesNotMatch(learning, /shaded band/);
    assert.match(learning, /Tap a row for 30 days/);
    const known = page({ value: "82", positions: [0] });
    assert.match(known, /shaded band/);
    // An orange dot inside the band is no contradiction once the page says what colours it.
    assert.match(known, /colou?r of the big dot follows your own limits in Settings/i);
  });
});

describe("the answer length field", () => {
  it("is read by name, not through the form's own length", () => {
    // form.length and form.elements.length are the number of controls, so a
    // field called "length" is only reachable with namedItem.
    assert.match(renderDashboard(), /namedItem\('length'\)\.value/);
  });
});

describe("the voice page", () => {
  const page = renderVoicePage({ transcriptionConfigured: true, aiConfigured: false, name: "<Sam>", scriptNonce: "n0nce" });

  it("keeps its controls, its nonce and a script that parses", () => {
    for (const id of ["talk", "hint", "transcript", "answer", "cost", "ios-note", "speak-day", "speak-insight", "stop-speaking", "repeat", "typed", "typed-input"]) {
      assert.ok(page.includes(`id="${id}"`), id);
    }
    const code = page.split('<script nonce="n0nce">')[1]?.split("</script>")[0] ?? "";
    assert.match(code, /TRANSCRIPTION_CONFIGURED = true/);
    assert.doesNotThrow(() => new Function(code));
  });

  it("shares the header, escapes the name and says when there is no key", () => {
    assert.match(page, /<a href="\/voice" aria-current="page">Ask<\/a>/);
    assert.doesNotMatch(page, /<Sam>/);
    assert.match(page, /No AI key yet/);
  });
});
