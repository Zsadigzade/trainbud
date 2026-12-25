# Changelog

All notable changes to this project will be documented in this file.

## [0.10.0] — server 0.10.0 · watch 3.0.0 — 2026-12-25

**Back up your data folder (`.trainbud/` by default) before the first start.** It rewrites old
weight rows, and there is no way back without the copy. Watch 3.0.0 is a store update; the new
watch screens need server 0.10.0.

### When you upgrade

- **Old weights are repaired at the first start.** Earlier builds stored grams as kilograms.
  Where the raw archive still has the weigh-in, weight, muscle mass and body fat are taken from
  it again; other rows are divided by 1000. A day whose archived answer is empty keeps its
  values and is asked again on the next run.
- **The cache starts empty, and `history.db` gets new columns and tables.** Days that were read
  before they had finished are read again, so the first start and the first run are slower.
- **No setting is added, removed or renamed**, in `.env`, in your profile or on the watch.
- **A watch token now opens only the watch functions.** Before, it also opened the dashboard and
  `/mcp`. A watch paired before 0.5.2 holds the API key itself and is not limited by this:
  pair it again, then run `trainbud rotate api-key`.
- **Older watch apps keep working.** They get the same `/api/watch` answer as before; the new
  fields go only to 3.0.0 and later.
- **Watch 3.0.0 on an older server** shows its numbers and text without the usual band, the dots
  or the week bars.

### Security

- **Watch tokens are limited to watch routes**, and every day range is capped at 365, including
  `trainbud backfill --days`.

### Added — your usual, on the wrist

- **Today, Recovery, Sleep and Stress draw your usual on the rim of the watch**: a band at 12
  o'clock, small dots for the six days before, a large dot for today. Left is lower, right is
  higher. It needs 14 measured days out of the last 28.
- **Today shows a finding as a number** (label, value, one line), with the rim of that metric.
  With nothing found it says "All normal"; with too little history, "Learning your usual".
- **Overview is now "You vs usual"**: Recovery, Sleep, Resting HR and Stress, each with a strip.
- **Week draws seven bars**, one per day, with total time, sessions and load change.
- **Ask opens as a cover** with the first question, then shows one question per page. UP and
  DOWN on the cover move to the next card.
- **The glance draws a short strip** of today against your usual, where it has one.
- **Every screen was redrawn**, including setup, pairing, waiting and error screens. An error
  now says what to do.
- **Removed from the watch:** maximum heart rate on Recovery, VO2 max on the overview (it stays
  on Activity), and the usual-night and regularity line on Sleep.

### Added — a new dashboard

- **Today, Ask, Watch and Settings** instead of one long page.
- **Today starts with one sentence about the most serious finding**, then the others, and "Why
  you see this" with the rule behind each.
- **Six metrics on one scale** (Recovery, Sleep, Resting HR, HRV, Stress, Training load): a dot
  left or right of your usual. Open one for its last 30 days, with gaps left as gaps.
- **Watch** holds the server address, the reachability check and the order of the cards.
- **Settings are folded**, and each line says its present state. "Thresholds" is now "Green,
  amber and red"; "Detector rules" is now "Warnings", counted in "steps" instead of
  "deviations".
- **A page left open reloads itself** when you come back after 10 minutes, unless you have
  started to edit something.
- **The Ask page (`/voice`) has the same header and colours**, with the watch's rim around the
  talk button.

### Fixed

- **Weight and muscle mass are in kg**, not grams.
- **A failed request no longer replaces a good day.** A maintenance page answered with 200 is a
  failure now, not an empty day.
- **An expired session is renewed** when sleep, heart rate, stress, weight or VO2 max find it
  refused.
- **An empty answer replaces the day**, so a weigh-in you delete in your account disappears here
  too when that day is read again.
- **Two weigh-ins on one day keep body fat and muscle mass** from the entry that has them. A
  weigh-in or an activity dated outside the requested days is no longer stored under them.
- **A late answer to an older request no longer replaces a newer one**, and a cached answer from
  yesterday is not served after midnight.
- **A race added in the dashboard counts down to its date**, not to the day it was typed in, also
  for races already stored. A race now needs a date.
- **A training summary of N days covers N dates**, not N+1.
- **A day is written in one transaction**, so a crash cannot leave it half stored.
- **Watch: a pairing code that runs out while the phone or server is away says so**, instead of
  staying at "0:00 left".
- **Watch: long answers are wrapped in full**, also past a word that is wider than the screen.
- For contributors: the test suite can no longer reach the network or a real database.

## [0.9.0] — server 0.9.0 · watch 2.1.0 — 2026-09-18

**The watch app is unchanged at 2.1.0.** Everything here is server-side, which means
the sleep-line fix below reaches a wrist without a store update.

### Security — the credential you could not see, and a policy that now means something

- **A watch still on the master key is named.** One paired before 0.5.2 carries
  `TRAINBUD_API_KEY` itself and has no `device_tokens` row, so `trainbud devices list`
  printed "No paired watches" while a watch synced every few seconds, `devices revoke
  --all` reported everything revoked while that one kept working, and `rotate api-key`
  could only tell you to deduce it from an empty list. The master key arriving on a
  watch-only route is now recorded — after the auth check, throttled to once a minute —
  and `devices list`, `doctor`, `revoke --all` and `rotate api-key` all say which case
  you are in. The record expires a week after the last sighting, because a re-paired
  watch simply stops using the key and there is no event to catch.
- **`rotate api-key` forgets that watch**, instead of warning for a week about a
  credential the rotation itself revoked.
- **`script-src` no longer allows inline script.** It carries a fresh nonce per
  response. The old allowance rested on inline event handlers that do not exist in
  either page. `style-src` keeps `'unsafe-inline'` deliberately — inline `style`
  attributes cannot be nonce-covered — and a test pins the difference.

### Fixed

- **The watch's sleep line lost its closing bracket.** `"Sleep 7h30m (8h05m)"` is
  nineteen characters and was cut to eighteen, so the most ordinary sleep line there is
  arrived as `"Sleep 7h30m (8h05m"`. The budget was never a hard limit — the watch
  measures real pixel width — so the comparison is now dropped whole rather than cut
  into: `"Sleep 12h35m"`.
- **The `!` warning state could not be drawn.** Both the CLI and the dashboard tested
  `ok` before `warning`, and every warning sets both, so warnings rendered as a plain
  tick reading "ok". `ok` still decides the exit code.
- **The watchdog restarted a healthy tunnel.** A VPN whose resolver sinkholes the
  hostname made the public probe fail; it restarted the tunnel 243 times in 29 hours,
  dropping watch requests each time. Unreachable *from here* is not unreachable: the
  tunnel's own metrics are consulted, and a filter that serves a block page counts too.
- **The watchdog could stop itself.** Reading a missing property under
  `Set-StrictMode -Version Latest` throws rather than returning null, which ended the
  script before it ever checked the tunnel.
- **`restart-server.ps1` blamed the wrong thing** when an orphaned listener left the
  task's process tree — stop and start both report success and run nothing. It now names
  that state and prints the one elevated command that clears it.

### Changed

- `profile.timezone` **removed**. It was validated, defaulted, persisted and read by
  nothing. Not a missing feature: every day boundary comes from `DateTime.local()`, and
  that is what makes the day asked of Connect the day you lived. Existing profiles load
  unchanged; the key is stripped.
- `@anthropic-ai/sdk` 0.124 → 0.126, and three `hono` advisories cleared through the
  lock file without touching the manifest. `npm audit` is clean.
- Docs: the README advertised **Node 20+** in one place and 22 in another while
  `engines` enforces **22.12**; a test now walks every stated floor in every document.

## [0.8.0] — server 0.8.0 · watch 2.1.0 — 2026-09-15

### Added — the rule behind every finding, and the bars moved into your hands

Three replies on r/GarminWatches, acted on.

- **Every finding carries `why`**: the rule it fired on with the numbers in force
  ("Each of the last 3 days was at least 3 bpm and 2 deviations above your 28-day
  median of 48 bpm"). Shown on the dashboard, in `trainbud findings`, in the
  `get_findings` text as `Rule:`, and behind START on the watch's Today card (2.1.0).
- **Detector rules are editable** (`profile.detectorRules`, dashboard section
  *Detector rules*): the resting-HR run, bpm floor and deviations, the sleep-debt hours,
  the HRV drop, the load ratios. Defaults equal the old constants, so nothing moves on
  upgrade; bounds keep any setting from making every day, or no day, a finding.
- **`recovery_strain`**: resting HR up, overnight HRV down and sleep stress up, all off
  their 28-day medians on every day of the window. It stands in for the single-signal
  findings it covers rather than raising three alarms for one fact, and like every
  finding it states measurements, never a cause.

### Added — which parts of last night moved

- Deep, REM, light and awake count are stored as measurements. They sat in the raw
  archive for every night and no baseline could reach them; `trainbud serve` re-derives
  them once from the archive (no Garmin request) and `trainbud rederive` does it on demand.
- The newest night's score, duration, deep, REM, awakenings, sleep stress and HRV are
  compared with your last 28 nights and the unusual ones named, biggest first — in
  `get_sleep_data` (explicitly not as an explanation of Garmin's score), on the dashboard,
  and on the watch's Sleep card as `sleep.moved`.

### Added — mute from the wrist

- **`POST /api/mute`** silences one finding kind for three days from the watch. Never
  `*`; a second press reuses the active entry.

### Changed — the watch payload is shaped for the watch asking

- `findings[].why` and `sleep.moved` go only to watch builds 2.1.0+, and never to a watch
  that sends `lite=1`. The Forerunner 55 widget has 64 KB and 2.0.4 used 51.5 KB before the
  cached summary was read; the new fields ran it out of memory in the simulator.
- `PROMPT_MAX_LENGTH` and `PROMPT_SLOTS` moved to `src/promptLimits.ts`, breaking an import
  cycle that made the profile unreadable from the detectors.

### Fixed — watch 2.1.0

- BACK on an AI answer closed the widget: `onBack` compared a card position with a card id.
- The stale label was drawn through every card title and counted only minutes.
- The Forerunner 55 build compiles the finding detail, mute and sleep line out, drops the
  old summary before fetching, and is built at optimization level 2: it now loads at
  55.3/59.9 kB, below 2.0.4.
- The dashboard's week chart drew long value labels ("310 TRIMP") over this week's dot.


### Fixed — watch 2.0.4: the glance, drawn properly on every device

Reported on a Forerunner 70 as "sometimes not rendered properly": text cut off,
sometimes an empty strip, sometimes old numbers. A seeded simulator run found
five separate faults behind it.

- **An out-of-memory crash on the 32 KB devices.** The glance read the whole
  cached `/api/watch` summary out of Storage — twice per draw — and on the
  Forerunner 55 the simulator reproduced `Out Of Memory Error` at that read with
  an ordinary two-finding payload. On the wrist that is the icon beside an empty
  strip. The widget now writes a small pre-formatted record (`GlanceData`) and
  the glance reads nothing else: 23.2 KB of 28.6 KB on the Forerunner 55, and
  18.4 KB against 22.7 KB before on the Forerunner 70.
- **Headlines elided to nothing.** Findings gained a `short` line of at most 14
  characters ("Load 2.3x avg"), sent to the watch beside the headline; the
  glance prefers it and falls back to wrapping the headline over two lines.
- **Text under the bezel.** The glance rectangle runs under the round edge at the
  top of the screen and under the Instinct 3 Solar's sub-display. Line widths
  and the left edge are now measured against the visible screen.
- **A black rectangle over the device's glance card**, from clearing to
  `COLOR_BLACK` on devices that theme the selected glance.
- **Old numbers with no date.** The title reads "TrainBud 3h ago" once the
  record is two hours old, and recovery is coloured by the server-graded state
  rather than by thresholds the glance kept for itself.

### Added — feedback you can justify, and the watch cannot

The first substantive reply this project ever received found a design fault
before the author did: you could tell TrainBud you were travelling, injured or
deliberately deloading, the AI answers would use it, and the Today screen would
go on reporting a raised resting heart rate for three days as though nothing had
been said. The context layer existed and **no detector read it**.

- **A context entry can now silence a finding while it holds.** `remember_context`
  takes a `mutes` list, the dashboard form has a matching field, and the entry
  must name what it silences — `rhr_elevated`, `sleep_debt`, `hrv_trend_break`,
  `load_ratio_high`, `load_ratio_low`, or `*` for all of them.
- **Nothing is muted unless you said so.** Inferring it from the entry's kind —
  an injury quietens heart rate, a race quietens load — is one line of code and a
  guess about causation the data cannot support, and it would hand mute powers to
  a goal typed in March.
- **A mute expires by itself after 14 days** when no end date is given. An
  open-ended mute is how a person turns the app off without deciding to; making
  it lapse means forgetting is the safe outcome. Recording a goal or an injury is
  still open-ended, because that is history rather than an instruction.
- **Nothing is deleted.** A muted finding moves to `muted` rather than vanishing,
  keeping its severity and its numbers. The watch's alert badge is derived from
  the live list, so it stops lighting for something you explained — and every
  surface can still tell a quiet day from a silenced one. "Nothing stands out"
  and "nothing stands out that you have not already explained" are different
  sentences, and the second one is now printed by the CLI, the dashboard, the
  `get_findings` tool and the Ask prompt.
- The model is handed the muted findings **with your reason attached** and told
  not to raise them — the one surface where prose can carry both halves.
- A finding dated yesterday is muted by an entry you write today. Garmin
  finalises a sleep score hours after waking, so the alarm someone reaches to
  silence is routinely dated the day before; matching only the finding's own date
  would accept the mute and leave it ringing.
- **`context_entry` gained a `mutes` column**, added to existing databases by a
  guarded `ALTER TABLE` on open. `CREATE TABLE IF NOT EXISTS` skips the whole
  statement for a table that already exists, so a column added to the schema
  reaches a fresh install and never reaches the database that has been collecting
  your history for months — the only one that matters.

### Added — ask out loud, and hear the answer

- **`/voice`** — a phone-first page: hold a button, ask a question, hear the
  answer read back. It reuses the dashboard's session cookie and the existing
  `POST /api/prompt` queue, so there is no new auth path and no new AI path.
  Not a watch feature and it cannot become one: Connect IQ exposes no microphone
  or speaker to a widget, and no way for the watch to trigger the paired phone.
- **Android and iPhone take different routes, because they genuinely differ.**
  Chrome on Android uses the Web Speech API — in the browser, free, no key.
  iOS Safari exposes `webkitSpeechRecognition` and then fails silently and
  inconsistently across versions, so iPhones record audio and post it to a new
  **`POST /api/transcribe`**, which calls Groq's `whisper-large-v3-turbo`. Text
  to speech needs no such split; `speechSynthesis` works on both.
- **`GET /api/speak/day` and `GET /api/speak/insight`** — spoken summaries that
  cost nothing. The day is composed in code from the same payload the watch
  draws, so the wrist and the ear cannot disagree about what today was; the
  insight speaks the one already cached rather than generating a new one,
  because a button that quietly spends money each press is a button nobody can
  trust. Both work with no AI key at all.
- Spoken text is written for an ear: `1.6x` becomes "1.6 times", `+4 bpm`
  becomes "up 4 beats per minute", and a metric with no measurement is left out
  rather than announced. An eye skips a dash on a screen; an ear cannot skip,
  and "sleep, unknown" mid-sentence sounds like a fault.
- Transcription is billed by **audio duration, not tokens**, so those usage rows
  carry zero tokens and a cost computed from seconds. A call whose duration the
  provider did not report is recorded as unpriced rather than as zero — a
  zero-cost call would make a spending cap that can never trip.

### Fixed — a blank console window that killed the server when closed

- The scheduled task launched the server through `cmd.exe`, and **`-WindowStyle
  Hidden` does not propagate**: the task's `powershell.exe` was hidden while the
  `cmd.exe` it started allocated its own console. A blank terminal appeared,
  looked like junk, was closed, and took the server with it.
- Fixed with `CreateNoWindow` + `UseShellExecute=$false` (`CREATE_NO_WINDOW`).
  It stays a **direct child** on purpose — `Start-Process` also hides the window
  and detaches, which is what left an orphan holding port 3847 earlier. And
  `cmd` keeps doing its own file redirection, because piping a pino-chatty
  server back through PowerShell deadlocks when the pipe buffer fills.

### Added — `scripts/fix-cloudflared-service.ps1`

- `cloudflared service install` (without a token) registers the Windows service
  with **no arguments**, running as LocalSystem. It then looks for its config in
  *LocalSystem's* profile rather than the user's, finds none, and reports
  **Running while tunnelling nothing**. The hostname answers **Cloudflare Error
  1033**, which reads like a DNS or tunnel fault and is neither.
- The signature is the pair: `Get-Service` says **Running**, and `cloudflared
  tunnel info <name>` says **"does not have any active connection"**.
- The script puts the config and credentials where the service account looks and
  sets an explicit service command line naming both, so nothing depends on a
  search path. It also handles a service wedged in `StopPending`, and uses
  `sc.exe config` because `Set-Service` cannot change a binary path on Windows
  PowerShell 5.1.

### Fixed — `docs/WEB-MCP.md` documented a claude.ai flow that no longer exists

- Connectors moved from **Settings** to **Customize**, and adding one is now two
  steps. Rewritten against the live UI.
- **The authentication page steers you wrong.** Claude probes the server, sees
  TrainBud's `401` carrying `WWW-Authenticate: Bearer`, and tags OAuth as
  *Detected* — a false positive, because TrainBud has no OAuth endpoints at all.
  The correct choice is **No sign-in** plus a request header
  `authorization: Bearer <key>`, with the scheme **inside the value**.
- Verification now points at the server's own log rather than the connector page:
  a page saying "Connected" is a claim about claude.ai's state, not TrainBud's.

### Added — the server comes back by itself

- **`scripts/install-always-on.ps1`** registers a scheduled task for the server
  and a five-minute watchdog, so the stack survives a reboot, a logoff and every
  closed terminal. **`docs/ALWAYS-ON.md`** covers Cloudflare named tunnels,
  ngrok static domains, systemd, launchd and Docker Compose.
- **`scripts/watchdog.ps1`** grades the two halves by different evidence,
  because a tunnel that answers is not a server that answers: a tunnel with
  nothing behind it serves its own error page under a 200, which is why the
  watch once reported `HTTP -400` while the domain loaded fine in a browser.
  A green local and a red public restarts only the tunnel.
- **`scripts/restart-server.ps1`** — there is no `Restart-ScheduledTask` cmdlet,
  stopping the task does not always stop a nested `node`, and `Start-ScheduledTask`
  reports success for an action that exits a millisecond later. This one waits
  for the port to be free and then for a `/health` answered by a process newer
  than itself. Without that check a rebuilt server answered `/health` perfectly
  while every newly added route returned 404, because the process answering was
  the previous build.

### Added — rotating a secret no longer means re-running setup

- **`trainbud rotate api-key`**, **`rotate ai-key`**, **`rotate status`** and
  **`rotate env-names`**. The only supported way to change the API key used to
  be `trainbud setup`, which rebuilds `.env` from a template and demands the
  Connect password on the way through — so rotating one secret meant
  re-authenticating a different account. People hand-edited `.env` instead, and
  that is how the AI key came to differ between `.env` and `app.db` with the
  stale one winning.
- `rotate ai-key` writes **both** stores or neither, and `rotate status` reports
  when they disagree and says which one is actually read.
- `rotate api-key` prints what it just invalidated: the running process, every
  remote MCP connector, the dashboard bookmark, and any watch paired before
  0.5.2 that still holds the master key.

### Fixed — a failed Garmin sign-in now costs something

- A rejected `client.login()` recorded nothing, so every call that needed data
  tried again immediately. With a wrong password in `.env` that is an unbounded
  loop of sign-in attempts against Connect's auth endpoint, and the account it
  eventually locks out is the user's own. On a laptop somebody was watching that
  was a bad minute; from a scheduled task that runs unattended it is a bad week.
- Failures now back off 30s, 1m, 2m, 4m, 8m, then 15m. **The backoff is keyed to
  the credentials that failed**, so correcting the password clears it on the
  spot — a safety feature whose fix is "now wait fifteen minutes" is one people
  disable. Only a SHA-256 of the credentials is stored.

### Fixed — `npm test` no longer hangs when a server is running

- `app.db` resolves beside `appConfig.cachePath`, which defaults into the
  project's own `.trainbud/`, so the suite opened the same SQLite file a live
  `trainbud serve` had open and better-sqlite3 blocked — synchronously, forever,
  with no timeout and no message. The runner now gives the suite a temporary
  data directory of its own. This mattered more after the server moved to a
  scheduled task and became always-on.

### Fixed — `.env` stops printing a deprecation warning on every start

- `trainbud rotate env-names` rewrites the pre-0.3.0 `GARMIN_MCP_*` spellings to
  their current names, values untouched. The old names still work, which is why
  this was never urgent — but the warning fired on every single run, and a
  warning that always fires is one people stop reading.

## [0.7.2] — server 0.7.2 · watch 2.0.3 — 2026-09-08

### Fixed — the MCP server name was spelled in the wrong case

- 0.7.1 registered itself as `io.github.zsadigzade/trainbud`. **The registry
  namespace is case-sensitive**, and OIDC grants `io.github.Zsadigzade/*` —
  matching the GitHub username, capital Z. The publish was refused with a 403
  naming both strings, which is the most useful error in this whole exercise.
- It needs a release rather than a commit for the same reason 0.7.1 did: the
  registry reads `mcpName` out of the **published** `package.json`, and the
  ownership label is baked into the **pushed** container image. Neither can be
  corrected in place, so the identifier ships again, spelled correctly.
- npm 0.7.1 and `ghcr.io/zsadigzade/trainbud:0.7.1` published fine and are
  unaffected; only the registry entry was blocked. The image path stays
  lowercase, which is a container-registry rule and a different identifier.

## [0.7.1] — server 0.7.1 · watch 2.0.3 — 2026-09-08

### Added — TrainBud is published where MCP clients actually look

- **Listed on the official MCP Registry** as `io.github.zsadigzade/trainbud`.
  Searching that registry for this kind of server returned seventeen results
  and none of them was this one. `server.json` describes both install paths,
  and the release workflow publishes it over OIDC — no stored token, no
  interactive login.
- The registry proves you own an npm package by reading **`mcpName` from the
  published `package.json`**, not from the repository, so that field ships from
  this release onward. The workflow waits until npm actually serves the field
  for the exact version being released before it publishes the server — the
  alternative is a race with replication whose error reads like a
  misconfiguration rather than a timing problem.
- **The Docker image is published**, to `ghcr.io/zsadigzade/trainbud`. It was
  offered in the README and in a public post while nothing had ever pushed one:
  CI built it on every commit and threw it away, so `docker pull` could not have
  worked and only `docker build` could. The release now pushes the image, then
  pulls it back and runs the binary inside it, because an image that exists is
  not an image that runs.

### Added — the things a stranger needs before they can report anything

- **`SECURITY.md`**, with a private reporting route. This tool holds Connect
  credentials and an optional model key on your machine and had no disclosure
  channel at all. It names what is in scope, what is not, and a response time
  that a one-maintainer project can actually honour.
- **A bug-report template** that asks for `trainbud doctor` and `trainbud check`
  first, since between them they answer most of what would otherwise take three
  rounds — and warns not to paste raw config, which is the thing a helpful
  reporter does by default.
- **Dependabot**, grouped so routine updates arrive as one pull request and
  majors arrive alone. The dependency sweep that found the native-binary trap
  was run by hand; this puts the next one in front of CI automatically.
- **An OpenSSF Scorecard workflow.** The npm release already publishes over OIDC
  with no stored token and carries a SLSA provenance attestation; this makes
  that legible instead of something you find by querying the registry.


### Fixed — the glance had been crashing on load since the day it was added

- **The strip beside the launcher icon was blank on every device, in every
  release that has ever had a glance.** Connect IQ builds the app class into the
  glance scope so it can ask it for `getGlanceView()`, and that runs every field
  initializer on `TrainBudApp` inside a scope holding only `(:glance)` code.
  `private var _cardOrder = Cards.defaultOrder()` was one of them and `Cards` is
  not in that scope, so the glance died with `Illegal Access (Out of Bounds) -
  Failed invoking <symbol>` before `onUpdate` drew a pixel. On the wrist that is
  the app icon with nothing beside it: no name, no numbers, no finding. The
  order is built on first use now.
- Nothing caught it because nothing could. The build was green, the store
  accepted the package, and the widget was never affected — the widget scope has
  `Cards` and draws correctly. The only symptom was on a surface no automated
  step looks at. `tests/watchGlanceScope.test.ts` fails now if anything that
  runs while the app class is constructed calls into a module the glance lacks;
  it was verified by putting the original line back and watching it fail.
- **The numbers were drawn half outside the strip.** `Rec 94  Sleep 7.2h` sat on
  a baseline of `height - 2` with `TEXT_JUSTIFY_VCENTER`, which centres the line
  two pixels above the bottom edge and leaves the lower half of every glyph off
  the screen. It is placed by the measured height of the tallest font it uses
  now. The finding line shared the same baseline and the same fault.
- **`Sleep 7.2h` ran off the right-hand edge.** The pair started at the halfway
  mark and is wider than half a glance on every product in the manifest, so the
  trailing `h` was drawn past the side of the screen. It is measured and
  right-aligned to the strip.
- The build id stamped into pairing telemetry read `2.0.0-states` on a 2.0.2
  binary, so the server log named the wrong build. It follows the manifest now.

### Fixed — the week review ran a number straight into its unit

- `get_week_review` read **"Load up 106TRIMP"**, and its metric lines read
  "Load: 106TRIMP vs 0TRIMP". Both the headline and the per-metric line
  concatenate the unit onto the number, and the week metrics were the only
  place in this codebase where a unit did not carry its own leading space — the
  dashboard series have written `" bpm"` and `" h"` since they were added.
  Resting HR and HRV had the same fault more quietly, as `2bpm` and `11ms`.
- It never reached the watch, whose Week card renders `load_delta_pct` instead.
  It reached the MCP tool whose text the model repeats back to you, and the
  dashboard. Verified against the real store: the line now reads "Load up 106
  TRIMP, Sleep up 1.2 h, Resting HR down 2 bpm, HRV up 11 ms, Stress down 6".
- Two tests hold it — every non-empty unit must begin with a space, and the
  headline must never run a digit into a letter — both verified by removing the
  space again and watching them fail.

## [0.7.0] — server 0.7.0 · watch 2.0.2 — 2026-09-08

### Changed — Node 22.12 is the floor, because Node 20 never actually worked

- **`better-sqlite3` publishes no prebuilt binary for Node 20 on any platform.**
  Its earliest is ABI 127, which is Node 22. Every Node 20 install therefore
  compiled it from source, which needs a C++ toolchain: build-essential on
  Linux, the Xcode command line tools on macOS, and Visual Studio Build Tools on
  Windows. The README promised "Works everywhere — Windows, macOS, Linux
  (Node.js 20+)" and only Linux had ever been checked, on a CI runner that ships
  a compiler.
- Adding `windows-latest` to CI reproduced what an ordinary Windows user gets:
  `gyp ERR! stack Error: Could not find any Visual Studio installation to use`.
  For a product whose first instruction is `npx trainbud setup`, an install that
  demands a compiler is not a supported platform.
- Node 20 also reached end of life in April 2026. `engines`, `.nvmrc`, the
  README badge, QUICKSTART and the Dockerfile all say 22 now, and QUICKSTART
  says why. **If you are on Node 20, stay on 0.6.0 or upgrade Node** — 0.7.0
  will refuse to install.
- This also settles an inconsistency that was already there: `commander@15`
  requires Node >= 22.12 while the package promised 20, so every Node 20 install
  printed an EBADENGINE warning about a core dependency.

### Fixed — the comparison told people it was their first when it was not

- `compare_workouts` shipped in 0.6.0 saying "This is the first one that
  qualifies" whenever nothing was comparable. Run across a real 28-activity
  store, 14 workouts had no comparable effort — and 8 of those did have earlier
  workouts of the same sport, one of them eleven, separated only by distance.
  Those now get the true answer, naming the count and the nearest effort.
- A line whose three numbers disagreed: elevation rendered as "24 m vs 38 m —
  15 m lower", because both endpoints were rounded for display while the delta
  was rounded separately. The shown difference now comes from the shown pair.
- The tool's payload carries `earlierSameType` and `nearest`, so a client
  reading the data can tell "nine earlier runs at other distances" from a
  genuine first instead of only the rendered text knowing.

### Fixed — the plugin hid six tools, including the one worth having

- `plugin/skills/trainbud/SKILL.md` said "MCP tools (9)" and listed nine while
  the server had fifteen. Anyone installing through the README's recommended
  path got a skill that pointed Claude at the raw-metric tools and never
  mentioned `get_findings`, `get_week_review`, `compare_workouts`, or the three
  context tools. The intent table now routes "anything unusual / how am I
  doing?" straight to findings.
- Both copies of the tool list — the README table and the plugin skill, plus the
  count in the skill's own heading — are pinned to the registry by tests.

### Fixed — `trainbud check` says which Node it is running on

- The command people run when nothing works had nothing to say about the
  runtime underneath it, which is the failure they are most likely hitting. Too
  old, and it now names the version, the floor, and the reason in one line.

### Added — the Docker image is built, and documented

- CI builds the image and runs the CLI inside it on every push. It had never
  been built anywhere, while the README listed it as shipped.
- The README now explains how to run it: mount a volume at `/app/.trainbud` or
  every restart discards the history and re-authenticates; `-i` on the stdio
  entrypoint or the MCP client sees a server that goes silent; and
  `TRAINBUD_HOST=0.0.0.0` for `serve`, since binding 127.0.0.1 is right on a
  laptop and unreachable from inside a container.
- The Dockerfile no longer installs python3, make and g++ — on Node 22 the
  prebuilt binary is used and the file does not touch apt at all.

### Fixed — tooling that never worked

- `npm run test:coverage` and `test:vitest` failed on all 67 test files with
  "No test suite found": the suite is written against `node:test`, which vitest
  cannot collect, so those scripts could never have run a single test here —
  while the README told contributors to use one. Coverage runs through Node's
  own runner now (93% lines), `test:watch` points at `node --watch`, and vitest
  is gone along with 1,464 lines of lockfile.
- `scripts/run-tests.mjs` appended forwarded flags after the file list, where
  Node ignores them — so `--experimental-test-coverage` produced a green run and
  no report, the same silent-success shape that script exists to prevent.

### Changed — dependencies

- `@anthropic-ai/sdk` 0.124, `@modelcontextprotocol/sdk` 1.30, `zod` 4.5.4, and
  the type and lint packages. `better-sqlite3` stays on 12.x: 13.x bundles its
  binaries but still falls through to node-gyp under `npm ci` on Windows.
  TypeScript stays on 6: `typescript-eslint` does not support 7 yet.

## [0.6.0] — server 0.6.0 · watch 2.0.2 — 2026-09-08

### Added — `compare_workouts`, the last item on the roadmap

- **A workout against the ones like it.** A single activity summary cannot
  answer the question people actually ask about a session: a 25 minute 5k means
  nothing without the other times you ran 5k. `compare_workouts` picks your own
  earlier efforts of the same sport within 20% on distance — or on duration, for
  a sport that records none, so strength sessions compare against sessions — and
  reports duration, pace, average and max heart rate, elevation and calories
  against the closest one, with the median across the comparable set beside it.
- **It withholds a "typical" value below three samples**, rather than calling one
  previous workout typical.
- **Absence stays a state.** A measurement missing on either side reads
  `unknown` and produces no delta, and a workout with nothing comparable says so
  instead of comparing against zero.
- It reads the local store rather than Connect, like `get_findings`, so it still
  answers with the connection down, and it renders in miles and feet when the
  profile says imperial.

### Fixed — the log stops drowning its own signal

- **A client hanging up is no longer an error.** 712 of the 795 error-level
  lines in this machine's own `mcp.log` were one event: a client abandoning a
  streaming `/mcp` request, written with an `Error: aborted` stack. That is the
  ordinary end of such a request — a watch losing Bluetooth, a tab closing, the
  tunnel dropping — and it buried the 17 ingest failures, the rejected API key
  and the 51 auth retries that were worth reading, in the file the
  troubleshooting docs point users at. Client aborts log at debug now, and a 500
  is no longer written into a socket the client already destroyed.
- **A body the server cannot parse answers 400, not 500.** Malformed JSON to
  `/mcp` returned HTTP 500 with JSON-RPC `-32603`, the code reserved for a fault
  inside the server; JSON-RPC defines `-32700` for this, and an oversized body is
  a client error too (`413`, `-32600`). `/mcp` is reachable through the tunnel
  whenever the watch is paired, so every malformed probe was manufacturing
  server errors indistinguishable from real ones.

### Fixed — `trainbud check` was exercising nine of fourteen tools and saying "all"

- It filtered its list down to tools that are registered, which catches a check
  for a tool that no longer exists and does nothing about the reverse: a
  registered tool nobody wrote a check for was never called, and the summary
  still reported everything passing. `get_findings` and `get_week_review` — the
  two the watch's Today screen is built from — were among the five it skipped.
- Twelve tools are exercised now, the two that write to your history are
  excluded on purpose and say why, and a tool that is neither covered nor
  excused prints as an advisory instead of vanishing. A test fails if one is
  added without either.

### Fixed — a budget cap that could not be verified was treated as no cap

- `aiSpendSince` caught any failure reading the usage table and returned zeros,
  which every caller read as "$0.00 spent this month": the state reported
  `exceeded: false`, the call went through, and the watch drew a healthy budget.
  A locked or damaged `app.db` was indistinguishable from a month with no
  spending in it, on the one feature whose promise is that it refuses rather
  than spending past a limit you set, against your own API key.
- The failure is carried now: `spendUnknown` says the total means nothing,
  `incomplete` goes true so the dashboard and watch show the caveat, and a call
  is refused with a distinct `BudgetUnverifiableError`.
- **Behaviour change.** With a cap set and an unreadable store, Ask and the
  daily insight now fail closed rather than running. With no cap set nothing
  changes, because no limit was asked for.

### Added — tests for two things that had none

- **The security headers**, which 0.5.1 shipped without entirely while the
  server was internet-reachable. Now pinned across a 200, a 401 and a 404, plus
  the two documented decisions: no remote origin in the policy, and no HSTS over
  plain http, which would make the loopback dashboard unreachable.
- **The rate-limit identity**, which decides whether a forged `X-Forwarded-For`
  buys a fresh 30-requests-a-minute budget against the pairing endpoint — the
  one flow reachable with no credential, where guessing a six-digit code hands
  over the API key. Verified by mutation, not by a green run.

## [0.5.2] — server 0.5.2 · watch 2.0.2 — 2026-09-06

### Added — a paired watch no longer holds the master key

- **Pairing mints a token scoped to that device.** `/api/pair/<code>/status` used
  to hand the watch `TRAINBUD_API_KEY` itself: the credential that also opens the
  dashboard and `/mcp`, sent to a device over a public tunnel, with no way to take
  it back except rotating the key for everything at once. It now mints a
  256-bit token per pairing and stores only its SHA-256, so a copy of `app.db` is
  not a working watch credential.
- **`trainbud devices`** lists paired watches with when they were paired and last
  seen; **`trainbud devices revoke <id>`** (or `--all`) takes one away without
  logging out the dashboard, the MCP endpoint, or the other watches. Revoking is
  now the documented way to remove a watch — rotating `TRAINBUD_API_KEY` is not.
- **Nothing on the watch changed and no re-pair is forced.** The field name in the
  pairing response is unchanged, the master key is still accepted, and a watch
  paired before this release keeps working. Re-pair it to swap its stored master
  key for a scoped token.

### Added — security headers, on every response including the 401s

- The server shipped 0.5.1 with none, while being reachable from the internet for
  as long as the watch's tunnel is up. Now sends `Content-Security-Policy`
  (`frame-ancestors 'none'`, `form-action 'self'`, no external script or style),
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy: no-referrer`, and
  the two `Cross-Origin-*` policies. Applied before routing, so an error path
  cannot miss them.
- `script-src` keeps `'unsafe-inline'`: the dashboard is server-rendered HTML with
  inline handlers, and a nonce policy is a rewrite of the page, not a header.
- **HSTS only when the request actually arrived over TLS.** Pinning https on a
  host the user reaches at `http://127.0.0.1:3847` would lock them out of their
  own dashboard.

### Changed

- npm keywords: added `mcp-server`, `cursor`, `chatgpt`, `connect-iq`.
- 569 tests (567 pass, 2 skipped), up from 551.

## [0.5.1] — server 0.5.1 · watch 2.0.2 — 2026-09-06

First release published to npm: `npx trainbud setup`. Trusted publishing over
OIDC, no stored token — see `docs/RELEASING.md`.

### Fixed — the published package was 42% dead weight

- **134 of 274 files in the tarball were source maps that resolved to nothing.**
  `.js.map` and `.d.ts.map` both point at `../src/*.ts`, and `files` does not
  ship `src`, so every map in the published package referenced a file that was
  not there. Excluded with `!dist/**/*.map`; maps are still generated locally.
  **274 files → 140, 1.0 MB → 644 kB unpacked.**

### Fixed — docs that told users the package did not exist

- `QUICKSTART.md` led with `git clone` and stated TrainBud was not on the npm
  registry. Both Claude Code setup skills said the same, one of them in the very
  step that installs the CLI. All now lead with `npx trainbud setup`, with the
  clone path kept for running an unreleased commit.
- README gains an npm version badge.


### Fixed — a rotated key left the watch with no way back

- **A 401 cleared nothing, so the watch could never pair again.** The summary
  fetch classified the failure correctly and drew "Watch not authorised / Pair
  this watch again", then kept the dead key in `Application.Storage`. Pressing
  the button called `fetchSummary()`, which only starts pairing when the key is
  *empty*, so every press re-sent the same dead key and got the same 401. The
  instruction on screen was not something the watch could actually do, and
  reinstalling the app was the only cure — for a state the security docs
  actively tell users to create, since rotating `TRAINBUD_API_KEY` is how you
  revoke a paired watch. A 401 now drops the stored key, and the next press
  requests a fresh pairing code. The server URL is kept: it is still right, and
  nobody should retype an address on a watch.
- Status deliberately stays `error` rather than `pairing_error`: that screen
  reads the *pairing* fail class, which is unset on a summary 401, so it would
  have drawn "Could not reach TrainBud" about a server that answered.

### Note on versions

**The store served 2.0.1 and this repository could not build it** — no tag, no
manifest bump, no changelog entry. This release is **2.0.2**, built from `main`,
so the shipped artifact and the source agree again.


### Security — the key stopped living in the address bar

- **The dashboard trades `?token=` for a session cookie and redirects to a clean
  URL.** The API key opened the dashboard and then stayed in the address bar for
  the whole session, which put it in browser history, in the tunnel provider's
  access log, and in every screenshot of the page — and this page is about to be
  screenshotted by people announcing it. The token still gets you in; what carries
  you afterwards is an opaque 32-byte session id held in the server's memory, so it
  grants nothing after a restart and cannot be replayed against another server.
  `HttpOnly` keeps page script off it and `SameSite=Lax` is what stops cookie auth
  from adding the CSRF that a Bearer header never had. `Secure` goes on only when
  the request arrived over TLS, because a browser silently discards a Secure cookie
  on `http://127.0.0.1` — which is how the local dashboard is reached.
  A Bearer header still works untouched, and is what the watch and MCP clients use.
- **The paired watch holds the API key itself, and the docs now say so.** Approving
  a pairing hands the watch the same credential that opens the dashboard and `/mcp`,
  not a narrower per-device token. The privacy policy implied a scoped token; it now
  states what is actually handed over and how to revoke it. A per-device token is
  still owed.
- **`scripts/start-watch-stack.ps1` no longer defaults to the maintainer's own ngrok
  domain.** Anyone who cloned the repo and ran the script published a tunnel pointed
  at somebody else's address. It reads `TRAINBUD_NGROK_DOMAIN` and refuses to guess.

### Changed — the README a launch link lands on

- Quick start leads with `npx trainbud setup`; the clone-and-link path moves into a
  "from source" fold. The old first instruction was four commands and a caveat.
- A **"What TrainBud is not"** section: no hosted service, not an official Garmin
  integration, not MFA-compatible, and the AI features bill to your own key.
- The test count said 33. It is 551.

TrainBud knew a great deal about your body and nothing about you. This release
adds the half that was missing, and takes four decisions off the watch that it
was never in a position to make.

### Added — a profile, and a product that knows who it is talking to

- **`src/profile.ts`** — name, units, primary sport, weekly goal, the bands at
  which a number turns amber or red, the watch card order, and the AI's voice.
  One row of `app.db`, read by every surface. Reads salvage field by field
  (a settings row that is not JSON is wreckage, not configuration, and
  `getProfile` sits on the path of every watch fetch); writes are strict and
  name the field they refused.
- **Personal thresholds decide colour everywhere.** Resting heart rate is graded
  on the distance from *your own* median rather than on the rate — 58 bpm is
  unremarkable for one person and a warning for another.
- **Card order and visibility** are set in the dashboard and live on the watch's
  next fetch. No Connect IQ settings sync, no store update.

### Added — what the AI costs, which nothing had ever counted

- Every AI call records its tokens and its price. Month-to-date spend is a
  **calendar month**, not a rolling thirty days: a cap on a sliding window never
  resets, and the number is compared against a bill that runs in months.
- An optional monthly cap **refuses the request before the money is spent**, and
  says so on the watch instead of after a round trip. No cap is set by default,
  so nothing is ever blocked out of the box.
- **An unknown price is null, never zero.** A model this build has no rate for
  records its tokens and leaves the cost unknown, because a call priced at zero
  is a cap that can never trip. Every total carries the count of calls it could
  not price and says when it is a floor rather than a total.

### Added — the Ask menu you write yourself

Up to five questions, set in the dashboard, that lead the Ask menu on the wrist in
the order you put them — ahead of the generated ones, in every state, including the
first fortnight when the app has nothing of its own worth asking about. Whatever
slots are left still fill from what actually fired, so "Why is my resting HR up?"
keeps its place on the day it is up.

**`ai.customPrompts` had existed since the profile landed and nothing read it.** It
was in the schema, it validated, it saved — and no dashboard control wrote it and no
code path consumed it, so a question typed against that API could never have appeared
on a watch. The bounds it shipped with said as much: eight questions for a five-slot
menu, 120 characters for a line the watch draws at 32. Both now come from
`promptSuggestions.ts`, which owns the menu, and the profile refuses to store a
question that could not be shown.

### Added — a training dashboard

- Phone first, because the pairing flow already was. Findings, the week against
  last week, resting heart rate and sleep against your own median, spend, and
  every setting above.
- Drawn from local SQLite and nothing else — no Garmin round trip, so it paints
  instantly and works with an expired session. Charts are inline SVG built by
  pure functions; there is no CDN, because a script tag would tell a third party
  every time you opened your own health dashboard.
- **A missing day is a gap, not a zero.** Lines break at an absence, days are
  placed by date rather than by array position, and a chart with nothing to draw
  says so instead of rendering an empty axis that reads as "zero, every day".

### Added — local feature counters

Which of the nine cards anyone opens, and how often the Ask path runs. Counted
on a request the watch was already making rather than per swipe. On by default
because there is no endpoint to send them to; switchable off, with a delete
button, in the dashboard under Privacy.

### Changed — the watch draws state, it no longer decides it

`recoveryColor`, `sleepColor`, `stressColor` and `heartRateColor` are gone from
the Monkey C. The server grades; the watch colours. That removed three defects
rather than moving code: the Overview grid graded two of its four cells and
recovered the number by re-parsing its own formatted string (`parseNumber("6.3h")`
returns 6); `heartRateColor` painted one line holding both the resting and the
maximum heart rate while grading only the resting one; and a missing value fell
through to white, which is also what "graded and unremarkable" looks like.

### Fixed — on the wrist

- A finding that does not fit is **counted, not dropped**. The same payload
  showed two findings on a Fenix and one, silently, on a Forerunner 55.
- The recovery ring no longer strikes through the heart-rate line beneath it.
  A circle narrows as it descends; the label had been tested against that since
  1.3.2 and the line under it never was.
- Severity is a marker, not the text colour. A warning arrived as five lines of
  red on black — the least legible combination there is on a transflective
  screen in daylight.
- A big **fall** in training load is marked. Only a rise was, so a 40% collapse
  — the shape of an illness week — passed without a mark.
- Colours are chosen against the worst screen in the manifest. The Forerunner 55
  has an eight-colour palette and rounds everything to the nearest entry, which
  is why "good" is `#4CD964`: the mint the dashboard shipped with rounds to CYAN
  there.

### Fixed — verification

The Forerunner 55 could not finish the screen tour. It died partway through,
twice, reported as "keypress did not register" — which reads exactly like the
simulator being flaky, and was not: the tour allocated a second full payload
while the first was still live, and on that device it is the difference between
fitting and not. All 28 states now capture on fr55 and fenix847mm.

### Fixed — store screenshots the app actually drew

The Connect IQ listing still carried five 1.3.x captures: an Overview grid from
before all four cells were graded, and findings as coloured body text rather
than white text with a severity marker. Replacing them had already failed twice
in one day — once because the screen tour paints its state counter over the app
("9/28" above the title, in five images that reached the tree), once because the
crop was measured inwards from the simulator window instead of from the device,
so it sat off-centre and carried the watch case, and the vendor's wordmark
printed on it, into a picture meant to be the screen.

- **`build.ps1 -Screens -NoLabel`** compiles the counter out through a
  `ScreenTour.labelVisible()` annotation pair, so no keypress can bring it back.
- **`capture-sim.ps1 -Display -Device <id>`** locates the device artwork in the
  window and adds `display.location` from the SDK's own `simulator.json`,
  writing the display at native resolution — 390×390 on fr70 — with the corners
  a round screen cannot physically show blacked out. If the artwork is not
  there at 1:1 it refuses, rather than cropping something plausible.
- **`capture-store-shots.ps1`** drives the tour, refuses any build but the
  label-free one, re-checks every saved image for the counter's colour, and
  stops the run when a keypress does not land instead of naming every remaining
  file after the state before it.

`ciq/store/screenshots/store/` is now Today, Week, Recovery, Overview and Ask as
2.0.0 draws them. The five whole-watch 558x558 images that sat beside them are
gone: nothing referenced them, they were 1.3.x too, and they were pictures of a
watch rather than of a screen.

---

## [0.4.1] — server 0.4.1 · watch 1.4.0

"The AI says it has no access to my data" was reported once and fixed once, in
`bb1fae8`. This release is what an audit found behind it: **four more distinct
causes of that same sentence**, none of which the first fix touched, plus six
defects the sweep turned up alongside them. Every one was verified against this
machine's real install, whose Garmin session is genuinely gone and whose record
genuinely stops on 2026-08-21 — which turned out to be the most valuable test
fixture in the project.

### Fixed — the AI could not see the user's data, four more ways

- **The one tool that reads the store told the model the store was empty.**
  `get_findings` and `trainbud findings`, on a store holding 74 days:
  *"Still gathering data — 74 of the 14 days needed."* `coverage.ready` carries
  two refusals that need opposite answers — not enough history yet, and plenty
  of history that stops weeks ago — and `bb1fae8` taught exactly one of the four
  surfaces to tell them apart. `FindingsPayload.coverage` was also typed
  `{ days, ready }` while the value assigned to it carried four fields, so the
  renderer could not have read `throughDate` had it wanted to. One
  `describeFindingsCoverage`, read by all four surfaces.

- **Nothing on the read path had ever opened the history store.** Every
  per-metric tool read Garmin and nothing else, so an expired session meant
  `get_sleep_data` threw, all six of the watch summary's payload calls returned
  null, and an MCP client got a tool error — with 598 measurements and 2139
  archived Connect responses on disk. Tools now fall back to `raw_payload`,
  re-run through the *same* mapper the live path uses so a stored night keeps
  its stage breakdown, and to `daily_metric` behind it for days older than the
  180-day archive. **The window moves too**: with the record ending 08-21, "the
  last 7 nights" selects seven days that were never recorded, so serving the
  store changed nothing until the window could slide to where the data is — and
  say so, in capitals, so no model reads a fortnight-old week as this week.

- **A dependency printed English into the middle of the MCP protocol stream.**
  `garmin-connect` calls `console.log('login page title:', …)` on every
  re-login, and `console.log` writes to stdout, which is the JSON-RPC channel
  for `trainbud start`. Claude Desktop and Cursor — the two clients `setup`
  configures — lose the session on any re-login inside a tool call. Stdout is
  now claimed for the life of the process rather than one more `console` method
  being patched at one more call site.

- **Any CLI command killed the answer the watch was waiting for.**
  `reconcilePromptJobs` ran inside `getDb()`, so the first time *any* process
  opened `app.db` it flipped every in-flight job to *"The server stopped before
  this answer came back."* Running `trainbud doctor` while the watch waited did
  exactly that. It now runs once, from `serve`, and never touches a job younger
  than five minutes.

### Fixed — numbers the app stated and had not measured

- **"This week against last week" compared seven days against eight.**
  `series(kind, n)` spans `n + 1` days inclusive, so `WEEK_DAYS * 2` split at
  `today - 7` gave halves of 7 and 8. The TRIMP load line beside it summed two
  correct seven-day windows, so a single card disagreed with itself.

- **The sleep card called a fortnight-old night "last night".**
  `hours.slice(-7)` is the last seven *rows*, which are seven nights only if the
  watch was worn every night. Windowed by date now, like `detectors.ts` and
  `week.ts` already were; a week with nothing in it reports no debt rather than
  a debt of zero.

- **`status` reported 1590 empty days for a store covering 366 dates.** The
  count was over `ingest_day` rows, which are keyed (date, source) across six
  sources. Now 292 empty days against 74 measured — figures that add up.

### Fixed — security and data loss

- **The crash handler wrote the API key to the log the request logger had
  stopped writing.** The dashboard authenticates with `?token=`, and
  `logger.error({ error, url: req.url })` was raw. The occurrence already
  present in `.trainbud/mcp.log` has been scrubbed. **Rotate the key**: a
  credential that has sat in a world-readable file is exposed whatever the file
  says now.

- **Only `app.db` was hardened to 0600.** `history.db` — a year of sleep, heart
  rate and HRV — `cache.db` and the log file were all at the default 0644.

- **`setup` rewrote the user's Claude Desktop config keeping only our own key.**
  `readMcpConfig` returned `{ mcpServers }` and the write dropped everything
  else; a config with no `mcpServers` key at all was replaced wholesale. The
  file is now read whole and copied to `<name>.bak.json` before being touched.

- **The retry path erased the rate-limit block it had just walked into.**
  `withGarminClient` called `resetGarminClient`, which clears the persisted
  cooldown, and then forced a login into the live block — on the single path
  that block exists to guard. Splitting "forget the session" from "forget the
  limit" also lets the backoff ladder escalate, which it never could.

- **The cooldown test wrote a live five-minute Garmin block into the
  developer's own database.** Found by attempting a backfill after the suite
  passed. Tests no longer touch the real `app.db`.

### Notes

Two regression tests in this release passed against the deliberately broken
build before being rebuilt. Reverting the fix remains the only thing that
separates a regression test from a decoration.

## [0.4.0] — server 0.4.0 · watch 1.4.0 - 2026-09-03

Reported as "AI Unavailable, Error HTTP -400" on the Ask card. The AI was never
asked: the tunnel was down, ngrok answered an HTML error page, and Connect IQ
cannot parse HTML as JSON. Three surfaces had by now invented three vocabularies
for the same class of failure, and this release collapses them into one — then
adds the check that would have found it in a sentence.

### Fixed

- **A request that never reached the server was reported as a broken AI.**
  `onPromptSubmitted` set the error to `"HTTP " + responseCode` under the heading
  *AI unavailable*, so `-400` — which means the response body could not be parsed
  — blamed the one component that had not been contacted. The pairing flow
  already classified this exact code correctly and the prompt flow never called
  it. `PairFail` is now `Fail` (`ciq/source/Fail.mc`) and pairing, the summary
  fetch and the prompt all route through it.

- **A rotated API key was reported as an unreachable server.** Any summary
  failure drew "Could not reach TrainBud", including a 401 from a server that had
  answered perfectly well. A new `UNAUTHORIZED` class says *Watch not authorised
  — pair this watch again*.

- **A prompt poll that failed every time looked like one still running.**
  `onPromptStatusReceived` returned silently on any non-200, so the screen sat on
  "Asking AI..." for thirty seconds and then said "Timed out", naming nothing.
  One dropped Bluetooth response is now tolerated and a run of them is reported;
  a 401 is reported at once.

- **No AI answer this app ever produced was readable.** The result was cut into
  80-character substrings and each was handed to a single `drawText`, which does
  not wrap in Monkey C — so a page was laid out on one line, ran off both edges,
  and the cut fell mid-word. It survived every build, type check and store review
  because no Anthropic key had ever been configured on the machine it was written
  on, so the success path had never once been drawn. Answers now wrap to the
  chord width and page by line.

- **`trainbud check` caused the failure it reported.** A rate-limited Garmin
  login was retried once per tool call, so one expired session became nine logins
  into a Cloudflare 429 in about five seconds. There is now a single cooldown,
  taken from the upstream's own retry-after and honoured before any login is
  attempted; a session already in hand keeps working.

- **A test asserted against the developer's environment.** `checkAiStatus`
  cleared `ANTHROPIC_API_KEY` in a `before` hook, but `src/config.ts` calls dotenv
  at module load, so the dynamic import that followed put it straight back. Green
  for the life of the project purely because no key had ever existed on the
  machine it ran on; it failed the day one was added.

### Fixed — found by an adversarial sweep

A ten-lens audit produced 52 candidates; each went to two independent verifiers
told to refute it, and 42 survived. The ones fixed here:

- **Every daily metric was fetched for the wrong day, west of UTC.**
  garmin-connect derives the calendar day from the Date it is given by
  subtracting `getTimezoneOffset()` — a function that round-trips a
  local-midnight Date and shifts a UTC-midnight one. Every Date this codebase
  produced was UTC midnight, so at UTC-5 the library asked Garmin about the 18th
  while the answer was stored under the 19th. Sleep, resting heart rate, stress
  and weight were all off by one day, silently, and every baseline and finding
  built on them described a day the user did not live. Invisible here because
  this machine is UTC+4. The suite now passes under Los Angeles, UTC, Baku and
  Auckland.

- **Sleep debt was noise roughly half the time.** It summed one-sided shortfalls
  against the user's own median, and half of anyone's nights fall below their
  median by construction. Measured over 2000 synthetic steady sleepers with no
  deficit at all it fired on 46.7% of weeks at an hour of night-to-night
  variation. Now measured against a floor; false positives fall to 8.0% while a
  genuine 1.5 h/night deficit is still caught 93% of the time.

- **An unworn night scored as a bad night.** Recovery read
  `sleep?.sleepTimeSeconds ?? 0`, scored zero hours as 35/100, and dragged an
  otherwise excellent day under the "fatigued" line.

- **A gap in the store read as a run of days.** The recent window was the last N
  *points*, not N days.

- **The request handler could not survive a throw.** One unguarded async
  callback, so a malformed `Host` header — accepted by Node's parser, rejected by
  `new URL` — exited the process, with no credential required.

- **`trainbud setup` destroyed the Anthropic key**, and a Garmin password
  containing `#` broke setup permanently, because values were written to `.env`
  unquoted.

- **Every goal and injury was saved twice**; the dashboard bound its form twice.

- **`trainbud check` caused the rate limit it reported**, and a backfill answered
  a 429 with ~1800 more requests.

- **`app.db` held the Anthropic key at 0644**, and live pairing codes were
  written to the log.

- **The glance drew a tofu box** for the "h" in "6.3h"; **an expired pairing code
  was polled forever**; **a rotated API key was hidden** behind ageing cached
  numbers; and **the Ask card accepted presses with no AI key**.

- **The only type check CI ran never looked at a test file**, which is why four
  stale fixtures compiled.

### Added

- **`trainbud doctor`, `GET /api/selftest`, and a Connection panel on the
  dashboard.** Fetches the configured public URL from outside this machine with
  the watch's own headers and grades the answer with the watch's taxonomy. Status
  alone is not the test — both of this project's expensive network bugs were a
  200 or a 404 carrying HTML — so the body is graded and a 200 of HTML fails.

- **A Week card, and `get_week_review`.** This week against last, per metric,
  split by date rather than by position so a missing day cannot shift the
  boundary. A metric absent on either side reads as unknown rather than as a
  delta against zero.

- **A load forecast.** Where the acute:chronic ratio lands if next week repeats
  this one. The existing detector fires after the jump; this fires before it. The
  projection slides the whole 28-day window forward rather than only advancing
  the acute end.

- **Sleep debt and consistency**, against the user's own median night rather than
  eight hours, with consistency as median absolute deviation so one recovery
  sleep cannot make a metronomic sleeper look erratic. Surfaced under last
  night's hours as "Usually 7.2h · variable".

- **A race countdown.** The context store has held races since the memory layer
  landed and nothing ever read one for its date, though it changes what every
  other number means — a falling load ratio is a warning in January and the plan
  in a taper. `activeContext` excludes future dates by design, so
  `upcomingContext` was added.

- **`build.ps1 -Screens` and `scripts/capture-screens.ps1`.** Every screen the
  app can draw, with no server, photographed on any device in one command. 1.3.0
  shipped to the store having never been drawn once. Three faults it caught
  immediately: the default jungle `sourcePath` was pulling the debug driver into
  the store build; a jungle setting is assigned rather than appended, so listing
  two jungles silently un-excluded the glance; and the Forerunner 55's recovery
  card collided with its own ring.

## [watch 1.3.1] - 2026-09-02

Nobody who installed the watch app from the store could ever pair it. Reported
from a Forerunner 55 on firmware 11.03; it affected every user on every device.

### Fixed — watch

- **The store build shipped a default Server URL pointing at a developer's
  personal ngrok tunnel.** From 1.2.0 onward `properties.xml` carried
  `https://backpedal-immorally-cathouse.ngrok-free.dev` as the default, so a
  fresh install found a non-empty URL, skipped the setup screen entirely, POSTed
  `/api/pair` at a host that was usually offline, and rendered "Pairing failed"
  forever. The tunnel answers `ERR_NGROK_3200` when it is not running; the watch
  read the HTML error page as `-400` and reported a pairing failure. The default
  is now empty, which routes a fresh install to a **Setup required** screen
  naming the setup guide. Sideloading keeps a baked URL through the new
  `ciq/monkey-dev.jungle` overlay, which is gitignored and never in a store
  build.

  The same default was a privacy hazard in the other direction: while that
  tunnel was up, a stranger's watch minted a pairing code against the
  developer's own health server, one approval click away from handing out a
  bearer token to somebody else's Garmin data.

- **One "Pairing failed" screen became three, each naming what the user can
  fix.** *Cannot reach server* (nothing answered), *Not a TrainBud server*
  (something answered and it was not us — a dead tunnel, a captive portal, the
  wrong address), *Server refused pairing*. The address in use is drawn on
  screen whenever the address is the suspect, and `-104`, `-1001` and `429` get
  their own one-line hints. `-1001` distinguishes a plain `http://` URL from an
  `https://` one whose certificate was refused: the same code, two different
  problems, and telling a self-hosted user to "use https" when they already do
  is a dead end.

- **Round screens were detected by measuring pixels rather than asking the
  device.** `isRoundScreen()` was `width == height && width >= 240`, so the
  Forerunner 55 — round, 208×208 — was treated as rectangular and drew the
  recovery bar instead of the ring. Now `System.getDeviceSettings().screenShape`.

- **Text wrapped to a fixed character count, which a circle does not honour.**
  A line near the top of a round screen has far less room than one through the
  middle; "Cannot reach server" rendered as "annot reach serve". Wrapping is now
  measured in pixels against the chord width available at that height.

- **The five button-only products could not navigate.** `BehaviorDelegate` maps
  UP and DOWN to `onNextPage`/`onPreviousPage` and neither was implemented, so
  on fr55, fr745 and the three Instinct 3 variants the carousel only moved
  forwards one START press at a time and the Ask menu could not be scrolled at
  all. Every on-screen hint also said "tap"; hints are now chosen from
  `System.getDeviceSettings().isTouchScreen`.

- **Grey was invisible on the Forerunner 55.** Its palette holds eight colours
  and none of them is grey, so `COLOR_DK_GRAY` snapped to black on a black
  background: inactive page dots, faded Ask items, card footnotes and the ring
  track all vanished. Secondary elements use a colour that survives the palette,
  and inactive dots are outlined rather than filled, so the hierarchy is carried
  by shape.

- **Pairing telemetry is debug-only.** The pairing screen drew `9/8 200` in the
  corner of a store build — unexplainable to a user, and the difference between
  a poll that never ran and one discarded on the device to anyone debugging.

- **The AI disclaimer is now on screen.** The string existed from 1.2.0 and was
  never drawn anywhere, so the app made training and recovery statements on a
  health device with nothing to qualify them. It renders on the last page of an
  answer.

### Fixed — watch, found by drawing it

Everything below was found by running 1.3.1 in the simulator on a Forerunner 55
and a fenix 8 47mm and looking at every card. None of it was visible from the
source, the type checker or a green build, and none of these screens had ever
been drawn on any watch: 1.3.0 shipped its `.iq` without a single render.

- **The Today card printed its first finding through its own title,** and cut a
  character off each end of it: "Resting HR 4 bpm above" drew as "esting HR 4 bpm
  above". It centred the text block on the screen rather than in the space below
  the heading, and wrapped to a fixed 24 characters. This is card 0 — the first
  thing a paired user sees.

- **The Sleep card drew an empty yellow box next to "6.3".** The FONT_NUMBER_*
  faces contain digits and separators and no letters, so the "h" rendered as a
  missing-glyph box — and a box has a width, so the "does this fit" check passed
  and the value never stepped down to a font that has letters. The Recovery
  card's "No data" had the same fault waiting.

- **The Ask AI card printed the selected prompt underneath its own hint:**
  "Why is my re[STA]sting HR up?". The hint was right-justified against the
  screen edge at the vertical centre, which on a circle is exactly where the
  widest line already is.

- **The carousel dead-ended on the Ask card.** Going back from the first prompt
  left the card, but going forward from the last one wrapped around, so the six
  metric cards after it could only be reached by paging *backwards* from Today.
  It now leaves at both ends, on buttons and on swipe.

- **The AI Insight card overlapped its own lines on large screens.** The line
  step was a hardcoded 20 px, which is about right for the 208 px Forerunner 55
  and much too small for a 454 px fenix. Every hardcoded line step is now
  derived from the font.

- **The Recovery card printed "Ready" through the bottom of the score,** for the
  same reason: the label sat at a fixed offset from the centre while the score
  is drawn in a font whose height nearly doubles between those two devices. The
  label and the heart rate line are now stacked off the score's measured height.

- **"Resting 48  Max 178" lost its last digits** at the bottom of a 208 px round
  screen. It now shortens the *label* before the number: "Rest 48  Max 178".

- Activity card: the workout name was cut to 14 characters before being drawn,
  which threw away room a smaller font would have used. `drawFittedValue`
  already measures and steps down; the character cut is gone. This was the last
  item open on that card.

### Fixed — "AI unavailable" meant four different things

Reported as "it still shows AI Unavailable". The cause on this install was that
**no Anthropic key had ever been configured**: the settings table was empty,
`.env` had no `ANTHROPIC_API_KEY`, and the only two prompt jobs ever created, on
2026-08-17 and 2026-08-19, both failed with
`ANTHROPIC_API_KEY not configured`. AI is bring-your-own-key and genuinely could
not run. The defect is that the watch could not say so.

- **`/api/watch` now carries `ai_configured`.** `ai_insight: null` meant three
  different things — no key, a failed call, or today's insight not generated
  yet — and the watch drew one screen for all of them. The Ask card now shows
  **"AI not set up / Add an API key in the dashboard"** instead of offering five
  questions that cannot succeed, and the AI Insight card no longer tells a user
  with no key that there is "No insight today", which is a claim about today. A
  summary from an older server carries no such field; missing is read as
  configured, so nothing is asserted on no evidence.

- **The watch threw away the reason a prompt failed.** `GET /api/prompt/<id>`
  returns the server's error string, and `onPromptStatusReceived` read only
  `status` — so a missing API key and a provider outage rendered identically.
  The reason is now drawn under the message, along with a timeout and the HTTP
  code from a failed submit.

- **`trainbud check` reported AI status from the environment only.** It read
  `appConfig.anthropicApiKey` instead of `isAiConfigured()`, so a key saved
  through the dashboard — the route the setup guide tells users to take — was
  reported as absent forever. `resolveAnthropicKey()` exists for exactly this
  and this call site never used it.

### Fixed — dependencies

- `qs` 6.15.3 → 6.16.0 and `fast-uri` 3.1.5 → 3.1.7, clearing one high and one
  moderate advisory. `npm audit` is clean.

### Removed

- Dead resources and code: `drawHint()` and the `TapHint` string it drew
  (replaced by page dots in 1.2.0), plus the unused `AskHint`, `PairingPolling`
  and `CardHeartRate` strings.

## [0.3.1] - 2026-08-19

Watch pairing works. It never had, on any build, and the cause was the last one
still open: a status poll that never reached the server.

### Fixed — watch

- **Pairing completes end to end.** ngrok's free tier answers any GET carrying a
  browser-ish User-Agent with an HTML interstitial under a 200. Connect IQ sends
  `Mozilla/5.0` and will not let an app override it, so every status poll was
  answered by the tunnel, never reached the server, and failed on the watch as
  `-400 INVALID_HTTP_BODY_IN_NETWORK_RESPONSE`. POSTs are not intercepted, which
  is why `/api/pair` always worked and the poll never did. Verified in the
  simulator against the live tunnel: code issued, approved in the dashboard,
  credentials saved, summary fetched.
- Recovery ring drew the inverse of the score: the end angle is measured
  clockwise but the arc was drawn counter-clockwise, so 91 rendered as the
  missing 9%.
- Recovery ring overlapped the card title.
- Fractional values drew with six decimal places (`6.300000h`), on both the
  widget and the glance.
- The four-cell overview grid used "No data" as its placeholder, which drew over
  the neighbouring cells and their labels; it now uses a dash.
- Activity card: subtitle and footnote collided, and a strength workout listed
  "0 km" as though zero were a measurement.

### Fixed — server

- **Recovery score was NaN on every default call** and reached the watch as
  `null`: normalizeWeights spread an object of explicit `undefined` weights over
  its defaults, and `NaN <= 0` is false so the guard missed it.
- **Stress and VO2 max were fetched from URLs Connect answers 404 for.** Both
  take the date as a path segment; VO2 max is `maxmet/latest`, not
  `maxmet/daily`. The stress mapper also read fields the response does not
  contain (`overallStressLevel` rather than `avgStressLevel`), and Connect's
  negative "not measured" sentinels were averaged in as real readings.
- Pair codes came from `Math.random()`. `/api/pair` is unauthenticated by
  design, so an attacker could mint codes, recover the PRNG state, predict the
  code the watch was showing and collect the API key on approval. Now
  `crypto.randomInt`.
- Rate limiting only ever ran on `/mcp`, leaving the unauthenticated pair
  endpoints open to a walk through the six-digit code space; and buckets were
  keyed on the socket address, which behind a tunnel is one bucket for every
  client. Limits now cover every route, with a tighter budget for pairing, keyed
  on the forwarded address.
- API key compared in constant time.
- `.env`, `session.json` and the MCP client config were written world-readable
  (0644) and are now 0600.
- A single failed Garmin login was memoised and poisoned every later call until
  the process restarted.
- All four npm audit advisories cleared.

### Added

- Real Connect IQ Store screenshots, captured from a paired app in the
  simulator (`ciq/store/screenshots/`). The previous set was drawn in PowerShell
  and removed in 1.2.0.
- Tests: pair code randomness, pair rate limiting, secret file permissions,
  client auth lifecycle, the real Connect stress payload, recovery weights.
  91 tests, up from 73.

## [0.2.0] - 2026-06-26

### Fixed

- **Critical:** Logger no longer writes to stdout — pino-pretty uses stderr; file logging starts only when server starts
- **Critical:** Credentials validated at server startup, not on first tool call
- N+1 Garmin API calls batched with concurrency limit (`mapInBatches`, max 6 parallel)
- Body composition fetches parallelized instead of sequential
- Activities range queries use shared paginated pool cache (up to 500 activities) with truncation warning
- Cache keys unified via `buildToolCacheKey()` with stable sorted-param hashing
- Recovery tool uses yesterday's sleep data with fallback to prior nights
- Activity date filtering uses consistent Luxon parsing
- Session path resolved from single `getSessionPath()` in config
- Version read from `package.json` instead of hardcoded strings
- `GarminApiError` is now a proper class; auth retry uses `await`
- Tool errors sanitized before returning to MCP clients
- SQLite cache closed on SIGTERM/SIGINT/exit

### Added

- `src/version.ts`, `src/utils/batch.ts`, `src/garmin/garminApiTypes.ts`, `src/tools/types.ts`
- `filterActivitiesByRange()`, `sanitizeErrorMessage()`, `getYesterday()` helpers
- `configureLogger()` for lazy log file initialization
- `.nvmrc` (Node 20)
- `.github/workflows/publish.yml` for npm + GitHub Releases on version tags
- Project knowledge base moved to Obsidian vault (`05-Projects/trainbud/`); see `docs/VAULT.md`
- 11 new tests (32 total): cache key stability, date filtering, recovery scoring, error sanitization

### Changed

- **Rebranded** from garmin-mcp to **TrainBud** (package `trainbud`, CLI `trainbud`)
- README rewritten as product page with disclaimer, badges, and security section
- Added CONTRIBUTING.md; updated vault docs and examples
- Removed imports from internal `garmin-connect/dist/` paths
- Tool registry uses shared `ToolDefinition` interface without unsafe casts
- `runCacheClear` is synchronous

## [0.1.0] - 2026-06-26

### Added

- Initial MCP server exposing 6 Garmin Connect tools
- Email/password authentication with session persistence (`.trainbud/session.json`)
- SQLite caching layer with configurable TTL per resource type
- CLI commands: `start`, `auth`, `cache clear`, `status`
- Unit and integration tests using Node test runner
- README, QUICKSTART, and example prompts

### Notes

- Uses unofficial `garmin-connect` npm package (Windows/macOS/Linux compatible)
- MFA is not yet supported by the underlying library
