import { CARD_IDS } from "./profile.js";
import { getDashboardData } from "./dashboardData.js";
import { escapeHtml, header, htmlPage } from "./dashboardShell.js";
import { DASHBOARD_CSS } from "./dashboardStyle.js";
import { renderToday } from "./dashboardToday.js";
import { renderSettings, renderWatch } from "./dashboardSettings.js";
import { DASHBOARD_SCRIPT } from "./dashboardScript.js";

export { getDashboardStatus } from "./dashboardData.js";
export type {
  DashboardStatus,
  DashboardContextRow,
  DashboardData,
} from "./dashboardData.js";

// SECTION: HTML dashboard
//
// One document: Today, Watch and Settings are hash links the script switches
// between, and without the script all three are visible. Phone first, because a
// code is approved while standing next to the watch.
//
// After first paint everything comes over fetch. A full-page reload every ten
// seconds used to discard whatever was half-typed into the API key field.

/**
 * `scriptNonce` has to match the nonce in this response's own
 * Content-Security-Policy, or the browser refuses to run the page's script
 * and the dashboard renders as static HTML with every control dead. It is
 * optional only so the renderer stays callable from a test without standing
 * up a server; a page rendered without one carries no nonce and is meant for
 * inspection, not for serving.
 */
export function renderDashboard(publicUrl?: string, scriptNonce?: string): string {
  const nonceAttr = scriptNonce ? ` nonce="${scriptNonce}"` : "";
  const data = getDashboardData(publicUrl);

  return htmlPage(
    "TrainBud",
    DASHBOARD_CSS,
    `${header("today", data.profile.displayName, "")}
<main>
${renderToday(data)}
${renderWatch(data)}
${renderSettings(data)}
</main>
<div class="toast" role="status" aria-live="polite"><span></span><button type="button">Close</button></div>
<script${nonceAttr}>${DASHBOARD_SCRIPT}</script>`
  );
}

/** What a form without the script lands on: one sentence and the way back. */
function smallPage(title: string, sentence: string, token?: string): string {
  const back = token ? `/dashboard?token=${encodeURIComponent(token)}` : "/dashboard";
  return htmlPage(
    title,
    "main p { margin-top: 1rem; } main a { display: inline-flex; align-items: center; min-height: var(--target); }",
    `${header(null, null)}
<main><h1>${sentence}</h1>
<p><a href="${escapeHtml(back)}">Back to the dashboard</a></p></main>`
  );
}

export function renderPairSuccess(code: string, token?: string): string {
  return smallPage("Connected", `Watch code ${escapeHtml(code)} is approved. Your watch connects shortly.`, token);
}

export function renderPairError(msg: string, token?: string): string {
  return smallPage("Not connected", escapeHtml(msg), token);
}

export { CARD_IDS };
