/** Styles of the dashboard itself; tokens, header and controls are in dashboardShell.ts. */
export const DASHBOARD_CSS = `
/* Views: every one is in the page; the script shows one at a time. */
.view { scroll-margin-top: 10rem; }
.js .view:not(.on) { display: none; }
.view > section + section, .side > section + section { margin-top: 2.75rem; }
section > h2 + * { margin-top: 0.75rem; }
.gap { margin-top: 0.75rem; }

/* What stands out */
.lead > p, .lead .why, .lead .why p { margin-top: 0.6rem; }
.lead > p { color: var(--muted); }
summary { min-height: var(--target); cursor: pointer; }
.why > summary, .days > summary { display: flex; align-items: center; gap: 0.4rem; list-style: none; }
.why > summary::before, .days > summary::before { content: "+"; }
.why[open] > summary::before, .days[open] > summary::before { content: "\\2212"; }
.also, .muted-list ul, .notes { list-style: none; }
.also { margin-top: 1.1rem; display: grid; gap: 0.6rem; }
.also li { display: grid; grid-template-columns: 0.75rem minmax(0, 1fr); gap: 0 0.6rem; align-items: baseline; }
.also small { grid-column: 2; }
.muted-list { margin-top: 1rem; }
progress { width: 100%; max-width: 20rem; height: 0.5rem; margin-top: 0.4rem; accent-color: var(--ink); }
.dot { width: 0.7rem; height: 0.7rem; border-radius: 50%; background: var(--past); align-self: center; }
.good { background: var(--good); } .caution { background: var(--caution); } .hard { background: var(--hard); }

/* The scale: one band down the page is "your usual" */
.scale { --name: 9.2rem; margin-top: 2rem; }
.scale-head, .metric > summary { display: grid; grid-template-columns: minmax(0, min(var(--name), 45%)) minmax(0, 1fr); }
.scale-head { color: var(--muted); font-size: 0.8125rem; }
.scale-head div { grid-column: 2; display: flex; flex-wrap: wrap; justify-content: space-between; padding-bottom: 0.35rem; }
.metric { border-top: 1px solid var(--line); }
.metric:last-of-type { border-bottom: 1px solid var(--line); }
.metric > summary { list-style: none; min-height: 5.1rem; }
summary::-webkit-details-marker { display: none; }
.metric > summary:hover .m-name { color: var(--ink); }
.m-text { display: block; padding: 0.6rem 0.25rem 0.6rem 0; min-width: 0; }
.m-name { display: block; color: var(--muted); font-size: 0.9375rem; }
.m-value { display: block; font-size: 1.375rem; line-height: 1.25; font-weight: 640; font-variant-numeric: tabular-nums; }
.m-value small { font-size: 0.9375rem; font-weight: 500; }
.m-note { display: block; color: var(--muted); font-size: 0.8125rem; line-height: 1.35; }
.strip { position: relative; display: block; background:
    linear-gradient(var(--line), var(--line)) center / 100% 2px no-repeat,
    linear-gradient(90deg, transparent 34%, var(--band) 34% 66%, transparent 66%); }
/* --p is the server's position, -100..100; the band is -33..33 */
.strip i, .strip b { position: absolute; top: 50%; left: calc(50% + var(--p) * (0.5% - 0.1px)); border-radius: 50%; translate: -50% -50%; }
.strip i { width: 6px; height: 6px; background: var(--past); }
.strip b { width: 14px; height: 14px; border: 3px solid var(--ground); box-sizing: content-box; }
.strip b:not([class]) { background: var(--ink); }
.strip em { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; font-style: normal;
            color: var(--muted); font-size: 0.875rem; background: var(--ground); }
.m-more { padding: 0.25rem 0 1.25rem; }

/* Charts */
.chart { display: block; width: 100%; height: auto; max-width: 30rem; touch-action: pan-y; }
.chart text { font: 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; fill: var(--muted); }
.chart .now { fill: var(--ink); }
.readout { min-height: 1.4em; font-variant-numeric: tabular-nums; }
.bars { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 0.5rem; height: 7.5rem; max-width: 24rem; margin-top: 1rem; }
.bars div { display: flex; flex-direction: column; justify-content: flex-end; text-align: center; font-size: 0.8125rem;
            color: var(--muted); font-variant-numeric: tabular-nums; }
.bars i { height: max(2px, var(--h) * 0.68%); margin: 0.2rem 0; background: var(--band-edge); border-radius: 4px 4px 0 0; }
.bars .today i { background: var(--ink); } .bars .today { color: var(--ink); }

table { border-collapse: collapse; font-variant-numeric: tabular-nums; width: 100%; max-width: 34rem; margin-top: 1.25rem; }
th, td { overflow-wrap: anywhere; text-align: right; padding: 0.45rem 0 0.45rem 0.5rem; border-top: 1px solid var(--line); font-weight: 400; }
th:first-child, td:first-child { text-align: left; padding-left: 0; }
thead th, thead td { border: 0; color: var(--muted); font-size: 0.8125rem; }

/* Forms */
label { display: block; }
.fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(9.5rem, 100%), 1fr)); gap: 0.9rem 1rem; }
.fields.wide { grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr)); }
.fields label > span, .stack label > span { display: block; font-size: 0.875rem; margin-bottom: 0.25rem; color: var(--muted); }
.stack { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; max-width: 38rem; }
.stack + .stack { margin-top: 1.75rem; }
.stack label.check, .check { display: flex; align-items: center; gap: 0.65rem; min-height: var(--target); }
.stack label.check > span, .check > span { display: inline; margin: 0; font-size: 1rem; color: var(--ink); overflow-wrap: anywhere; min-width: 0; }
.actions { display: flex; flex-wrap: wrap; gap: 0.6rem; }
fieldset { border: 0; display: grid; gap: 0.5rem; min-width: 0; }
legend { font-weight: 600; margin-bottom: 0.35rem; }
.err { color: var(--ink); font-size: 0.875rem; border-left: 3px solid var(--hard); padding-left: 0.6rem; margin-top: 0.35rem; overflow-wrap: anywhere; }

.fold { border-top: 1px solid var(--line); }
.fold:last-of-type { border-bottom: 1px solid var(--line); }
.fold > summary { list-style: none; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0 1rem; padding: 0.8rem 0; }
.fold > summary b { font-weight: 600; } .fold > summary small { grid-column: 1; }
.fold > summary::after { content: ""; grid-column: 2; grid-row: 1 / span 2; width: 0.6rem; height: 0.6rem; margin-right: 0.3rem;
  border: solid var(--muted); border-width: 0 2px 2px 0; rotate: 45deg; }
.fold[open] > summary::after { rotate: 225deg; }
.fold > div { padding: 0.25rem 0 1.5rem; }

.order { list-style: none; max-width: 30rem; }
.order li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; border-top: 1px solid var(--line); padding: 0.3rem 0; }
.order li:last-child { border-bottom: 1px solid var(--line); }
.order .grow { flex: 1 1 8rem; min-width: 0; }
.order .prompt-text { flex-basis: 16rem; }
@media (max-width: 37.49rem) { .order .prompt-text { flex-basis: 100%; } .order .count { margin-right: auto; } }
.order button { width: var(--target); padding: 0; }
.count { font-variant-numeric: tabular-nums; white-space: nowrap; }

/* A watch that waits is the one thing that may shout */
.waiting { border: 2px solid var(--ink); border-radius: 14px; padding: 1rem 1.1rem; margin-bottom: 1rem; display: grid; gap: 0.75rem; }
#pairing:not(:empty) { margin-bottom: 2rem; }
.code { font-size: 2.4rem; line-height: 1.1; font-weight: 640; font-variant-numeric: tabular-nums; word-spacing: 0.12em; }

.result { display: grid; grid-template-columns: 0.75rem minmax(0, 1fr); gap: 0 0.7rem; padding: 0.6rem 0; border-top: 1px solid var(--line); }
.result small { grid-column: 2; overflow-wrap: anywhere; }
.notes li { border-top: 1px solid var(--line); padding: 0.6rem 0; display: flex; flex-wrap: wrap; align-items: center; gap: 0 1rem; justify-content: space-between; }
.notes span { min-width: 0; flex: 1 1 10rem; overflow-wrap: anywhere; }
.notes small { flex-basis: 100%; }
.address { display: block; font: 0.9375rem/1.5 ui-monospace, "SF Mono", Menlo, Consolas, monospace; overflow-wrap: anywhere; margin-bottom: 0.75rem; }

.toast { position: fixed; inset: auto 1rem max(1rem, env(safe-area-inset-bottom)) 1rem; margin: 0 auto; width: fit-content; max-width: calc(100% - 2rem);
         display: flex; gap: 0.75rem; align-items: center; padding: 0.7rem 1.1rem; border-radius: 10px; background: var(--ink); color: var(--ground);
         font-weight: 550; visibility: hidden; opacity: 0; pointer-events: none; }
.toast.on { visibility: visible; opacity: 1; pointer-events: auto; }
.toast button { display: none; color: var(--ground); border-color: var(--ground); }
.toast button:hover { background: #fff; }
.toast.bad button { display: inline-block; }
.toast.bad > span::before { content: "Not done. "; font-weight: 700; }
.toast button:focus-visible { outline-color: var(--ground); }

@media (min-width: 60rem) {
  #today.on, html:not(.js) #today { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); gap: 0 4.5rem; align-items: start; }
  #pairing { grid-column: 1 / -1; }
  .side { padding-top: 0.3rem; }
  .scale { --name: 12rem; }
}
@media (max-width: 59.99rem) { .side { margin-top: 2.75rem; } }
@media (prefers-reduced-motion: no-preference) {
  .strip b { animation: settle 0.45s cubic-bezier(.2, .8, .2, 1) backwards; }
  .toast { transition: opacity 0.2s, visibility 0.2s; }
}
@keyframes settle { from { left: 50%; } }
@media (forced-colors: active) { .strip b, .strip i, .dot, .bars i { forced-color-adjust: none; } }
`;
