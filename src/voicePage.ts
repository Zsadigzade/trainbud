// SECTION: The voice page
//
// A phone-first page at /voice: hold a button, ask a question out loud, hear
// the answer. It reuses the dashboard's session cookie and the existing
// POST /api/prompt job queue, so there is no new auth and no new AI path --
// only a different way of putting a sentence into the one that exists.
//
// WHY THIS IS A PAGE AND NOT A WATCH FEATURE
//
// Connect IQ exposes no microphone and no speaker to a widget, on any device,
// and it has no channel for the watch to trigger anything on the paired phone.
// So voice starts on the phone or it does not start. The watch's Ask card is
// untouched and stays a bounded preset menu.
//
// THE TWO PLATFORMS ARE GENUINELY DIFFERENT AND THE PAGE ADMITS IT
//
// Chrome on Android has the Web Speech API: recognition happens through the
// browser, free, with no key and no server round trip. iOS Safari's
// `webkitSpeechRecognition` is inconsistent across versions and fails silently,
// which is the worst possible behaviour for something held at arm's length
// while running -- so iOS records audio and posts it to /api/transcribe, which
// costs about a hundredth of a cent per question.
//
// Text to speech needs no such split: `speechSynthesis` works on both.
//
// THE LIMITATION, STATED ON THE PAGE ITSELF
//
// Mobile browsers suspend microphone access when the tab is backgrounded or the
// screen is off. The phone has to be awake with this page in front, per
// question. This is NOT screen-off, phone-in-pocket, earbuds-only operation,
// and no amount of work on this page changes that -- it would take a native app.
// Saying so on the page is cheaper than everyone discovering it mid-run.

import { escapeHtml, header, htmlPage } from "./dashboardShell.js";
import { voiceScript } from "./voiceScript.js";

export interface VoicePageOptions {
  /** Whether a server-side transcription key exists, which is what iOS needs. */
  transcriptionConfigured: boolean;
  /** Whether an AI key exists at all. Without one there is nothing to ask. */
  aiConfigured: boolean;
  /** The person's name, for the spoken summary. */
  name: string;
  scriptNonce?: string;
}

// The talk button wears the rim of the watch: the track, the band of your usual
// at 12 o'clock, and while listening the rim fills.
const RIM = `<svg viewBox="0 0 220 220" aria-hidden="true">
  <circle cx="110" cy="110" r="102" fill="none" stroke="#263248" stroke-width="4"/>
  <path d="M59 21.7a102 102 0 0 1 102 0" fill="none" stroke="#465C82" stroke-width="10"/>
  <circle class="fill" cx="110" cy="110" r="102" fill="none" stroke="#E6EDF5" stroke-width="10" pathLength="100" stroke-dasharray="100" transform="rotate(-90 110 110)"/>
</svg>`;

const VOICE_CSS = `
main { max-width: 35rem; margin: 0 auto; }
main > * + * { margin-top: 1.75rem; }
main > h1 + p { margin-top: 0.4rem; }
.note { border-left: 3px solid var(--caution); padding-left: 0.75rem; }
.talk { display: grid; justify-items: center; gap: 0.75rem; text-align: center; }
.rim { position: relative; width: min(14rem, 100%); aspect-ratio: 1; }
.rim svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.rim .fill { stroke-dashoffset: 100; visibility: hidden; }
#talk.listening + svg .fill { stroke-dashoffset: 0; visibility: visible; }
@media (prefers-reduced-motion: no-preference) { #talk.listening + svg .fill { transition: stroke-dashoffset 8s linear; } }
#talk {
  position: absolute; inset: 12%; border-radius: 50%; padding: 0.5rem; font-size: 1.0625rem; font-weight: 600;
  background: var(--band); border-color: var(--band-edge);
  /* The mic must not fight a long-press text selection or a double-tap zoom. */
  -webkit-touch-callout: none; -webkit-user-select: none; user-select: none;
  touch-action: manipulation;
}
#talk.listening { background: var(--ink); color: var(--ground); }
.transcript { font-size: 1.125rem; min-height: 1.5em; overflow-wrap: anywhere; }
.transcript.interim { color: var(--muted); }
.actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(11rem, 100%), 1fr)); gap: 0.6rem; }
.answer { font-size: 1.0625rem; white-space: pre-wrap; margin-top: 0.5rem; overflow-wrap: anywhere; }
#typed { display: flex; flex-wrap: wrap; gap: 0.6rem; margin-top: 0.4rem; }
#typed input { flex: 1 1 12rem; }
.hidden { display: none !important; }
`;

export function renderVoicePage(options: VoicePageOptions): string {
  const { transcriptionConfigured, aiConfigured, name, scriptNonce } = options;
  // Must match this response's own CSP nonce; see renderDashboard.
  const nonceAttr = scriptNonce ? ` nonce="${scriptNonce}"` : "";

  return htmlPage(
    "TrainBud, ask",
    VOICE_CSS,
    `${header("ask", name)}
<main>
  <h1>Ask TrainBud</h1>
  <p class="quiet">Your data, out loud.${name ? ` Hello, ${escapeHtml(name)}.` : ""}</p>
  ${
    aiConfigured
      ? ""
      : `<p class="note"><strong>No AI key yet.</strong> Save one in <a href="/dashboard#settings">Settings</a> to ask
    questions. "Read me my day" works without it.</p>`
  }
  <p id="ios-note" class="note hidden"></p>

  <div class="talk">
    <div class="rim"><button id="talk" type="button" aria-describedby="hint">Hold to talk</button>${RIM}</div>
    <p id="hint" class="quiet">Hold the button, ask, let go.</p>
    <p id="transcript" class="transcript" aria-live="polite"></p>
  </div>

  <div class="actions">
    <button id="speak-day" type="button">Read me my day</button>
    <button id="speak-insight" type="button">Read today's insight</button>
    <button id="stop-speaking" type="button" disabled>Stop speaking</button>
    <button id="repeat" type="button" disabled>Say that again</button>
  </div>

  <section>
    <h2>Answer</h2>
    <p id="answer" class="answer" aria-live="polite">Your answer appears here.</p>
    <p id="cost" class="quiet"></p>
  </section>

  <section>
    <label for="typed-input" class="quiet">Or type it</label>
    <form id="typed">
      <input id="typed-input" type="text" maxlength="500" placeholder="How did I sleep this week?">
      <button type="submit" class="main">Ask</button>
    </form>
  </section>

  <footer>
    <p class="quiet">Keep the phone awake with this page in front. A browser turns the microphone off
    when the screen is off or another tab is open.</p>
  </footer>
</main>
<script${nonceAttr}>${voiceScript(transcriptionConfigured)}</script>`
  );
}
