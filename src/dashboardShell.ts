// SECTION: The frame every page of the web UI shares
//
// Tokens, controls and the header. Colour rule, and it is the whole design:
// GREEN, AMBER AND RED MEAN A STATE AND NOTHING ELSE. Buttons and links are ink
// on ground. The same three colours are drawn on a watch face from this server,
// and a user who learns that amber means "look at this" must not then meet amber
// as a button.

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const BASE_CSS = `
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
:root {
  --ground: #0D1220; --band: #1C2946; --band-edge: #465C82; --field: #161F35; --line: #263248;
  --ink: #E6EDF5; --muted: #8FA3BD; --past: #6E83A6;
  --good: #4CD964; --caution: #F5A623; --hard: #E5484D;
  --target: 32px;
}
@media (pointer: coarse) { :root { --target: 44px; } }
html { -webkit-text-size-adjust: 100%; background: var(--ground); }
body {
  font: 1rem/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--ink);
  max-width: 68rem; margin: 0 auto; overflow-wrap: break-word;
  padding: 0 max(1rem, env(safe-area-inset-right)) max(4rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
}
[hidden] { display: none !important; }
h1, h2, h3 { font-weight: 640; letter-spacing: -0.012em; line-height: 1.3; text-wrap: balance; overflow-wrap: anywhere; }
h1 { font-size: clamp(1.7rem, 1.25rem + 2.2vw, 2.4rem); line-height: 1.15; }
h2 { font-size: 1.25rem; }
h3 { font-size: 1rem; }
p { text-wrap: pretty; max-width: 62ch; }
small, .quiet { color: var(--muted); font-size: 0.875rem; }
a { color: inherit; text-underline-offset: 0.2em; }
:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; border-radius: 4px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.top { display: flex; align-items: center; gap: 0.5rem 1.25rem; flex-wrap: wrap; padding: 0.9rem 0 1.6rem; }
.brand { display: inline-flex; align-items: center; gap: 0.5rem; font-weight: 640; text-decoration: none; margin-right: auto;
         min-height: var(--target); max-width: 100%; }
.brand svg { flex: none; }
.brand span { min-width: 0; overflow-wrap: anywhere; }
.top nav { display: flex; flex-wrap: wrap; gap: 0.25rem; }
.top nav a { display: inline-flex; align-items: center; justify-content: center; min-height: var(--target); min-width: var(--target);
             padding: 0 0.6rem; color: var(--muted); text-decoration: none; border-bottom: 2px solid transparent; }
.top nav a:hover { color: var(--ink); }
.top nav a[aria-current] { color: var(--ink); border-color: var(--ink); }

button, .button { font: inherit; min-height: var(--target); padding: 0.35rem 0.95rem; border-radius: 8px; border: 1px solid var(--band-edge);
         background: transparent; color: var(--ink); cursor: pointer; }
button:hover { background: var(--band); }
button:disabled { opacity: 0.4; cursor: default; background: none; }
.main { background: var(--ink); color: var(--ground); border-color: var(--ink); font-weight: 600; }
.main:hover { background: #fff; }
.link { display: inline-flex; align-items: center; border: 0; padding: 0; min-width: var(--target); color: var(--muted);
        text-decoration: underline; text-underline-offset: 0.2em; background: none; }
.link:hover { color: var(--ink); background: none; }
input, select { font: inherit; color: var(--ink); background: var(--field); border: 1px solid var(--band-edge); border-radius: 8px;
                padding: 0.35rem 0.7rem; min-height: var(--target); width: 100%; min-width: 0; }
input[type=checkbox] { width: 1.25rem; height: 1.25rem; min-height: 0; accent-color: var(--ink); flex: none; }
[aria-invalid=true] { border-color: var(--hard); border-width: 2px; }
`;

const MARK = `<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><path d="M4.34 18a10 10 0 1 1 17.32 0" fill="none" stroke="#263248" stroke-width="2"/><path d="M6.57 5.34a10 10 0 0 1 12.86 0" fill="none" stroke="#465C82" stroke-width="5"/><circle cx="21.7" cy="8.1" r="3.4" fill="#E6EDF5"/></svg>`;

const ICON = MARK.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');

export type PageName = "today" | "ask" | "watch" | "settings";

/** `base` is empty on the dashboard itself, where the pages are hash links. */
export function header(current: PageName | null, name: string | null, base = "/dashboard"): string {
  const link = (page: PageName, href: string, label: string) =>
    `<a href="${href}"${current === page ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<header class="top">
  <a class="brand" href="${base}#today">${MARK}<span>${escapeHtml(name || "TrainBud")}</span></a>
  <nav aria-label="Pages">${link("today", `${base}#today`, "Today")}${link("ask", "/voice", "Ask")}${link("watch", `${base}#watch`, "Watch")}${link("settings", `${base}#settings`, "Settings")}</nav>
</header>`;
}

export function htmlPage(title: string, css: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(ICON)}">
<style>${BASE_CSS}${css}</style>
</head>
<body>
${body}
</body>
</html>`;
}
