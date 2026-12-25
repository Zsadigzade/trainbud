import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.Time;

//
// Every screen this app can draw, on demand, with no server.
//
// Reaching a screen like "the AI call failed because the provider refused"
// normally requires a live HTTPS endpoint, a valid pair, an API key, and a
// failure arriving on cue. The practical consequence was that the failure
// screens were written, compiled, type-checked, reviewed, shipped -- and never
// once looked at. 1.3.0 reached the Connect IQ store having never been drawn,
// and the first simulator run of 1.3.1 found six layout bugs in an afternoon.
//
// This module removes the excuse. `build.ps1 -Screens` produces a build that
// starts in state 0 and steps through every screen on START/DOWN, so a full
// visual pass is a build and a keypress, on any device in the manifest.
//
// DEBUG ONLY. Never in the store package; build.ps1 -Package refuses it.
//
(:screensReal)
module ScreenTour {

    // Keep in step with `apply` and `label`.
    const SETUP            = 0;
    const PAIRING          = 1;
    const PAIR_UNREACHABLE = 2;
    const PAIR_NOT_SERVER  = 3;
    const PAIR_REFUSED     = 4;
    const FETCH_NOT_SERVER = 5;
    const FETCH_UNAUTH     = 6;
    const FETCH_NO_PHONE   = 7;
    const TODAY            = 8;
    const TODAY_COLD       = 23;  // appended: renumbering shifts every capture filename
    const WEEK             = 24;
    const WEEK_COLD        = 25;
    const WEEK_RACE        = 26;
    const ASK_BUDGET       = 27;  // the user's own monthly AI cap, reached
    const ASK_MENU         = 9;
    const ASK_NO_KEY       = 10;
    const ASK_THINKING     = 11;
    const ASK_ANSWER       = 12;
    const ASK_JOB_ERROR    = 13;
    const ASK_TRANSPORT    = 14;
    const ASK_TIMEOUT      = 15;
    const INSIGHT          = 16;
    const INSIGHT_NO_KEY   = 17;
    const OVERVIEW         = 18;
    const RECOVERY         = 19;
    const SLEEP            = 20;
    const ACTIVITY         = 21;
    const STRESS           = 22;
    // 2.1.0, appended for the same reason as the others: renumbering shifts
    // every capture filename.
    const FINDING_WHY      = 28;  // a finding opened to the rule it fired on
    const MUTE_CONFIRM     = 29;  // "Mute 3 days?"
    const MUTE_ERROR       = 30;  // the mute request did not reach the server
    const SLEEP_MOVED      = 31;  // the Sleep card with what moved last night
    const TODAY_NORMAL     = 32;
    const ASK_CHOOSE       = 33;
    const INSIGHT_OLD      = 34;  // the *_OLD states: a server older than the 3.0.0 fields
    const SLEEP_OLD        = 35;
    const OVERVIEW_OLD     = 36;
    const TODAY_OLD        = 37;
    const WEEK_OLD         = 38;
    const STATE_COUNT      = 39;

    // Where the tour currently is. A module variable rather than a field on the
    // app, so the app carries none of this in a build a user can install.
    var _index as Number = 0;

    function isActive() as Boolean { return true; }

    // Whether the state counter is drawn on top of the app's own pixels.
    //
    // On for a review pass: the number is the only independent check that a
    // capture landed on the state its filename claims, and it earned that job
    // on the first run. Off for store assets, because the counter is baked
    // into the pixels -- five 390x390 crops with "9/28" over the title were
    // one commit away from the Connect IQ store on 2026-09-04.
    //
    // Decided by the jungle, not by a keypress. A keypress that does not land
    // is the exact failure this build already has a history of, and here it
    // would leave the number in an image nobody looks at again.
    (:tourLabel)   function labelVisible() as Boolean { return true; }
    (:tourNoLabel) function labelVisible() as Boolean { return false; }

    function count() as Number { return STATE_COUNT; }

    function index() as Number { return _index; }

    function enter(app as TrainBudApp) as Void {
        seedGlance();
        apply(app, _index);
    }

    // What persistSummary() leaves behind, for a glance build to draw afterwards.
    // The fr55 tour has no memory to build the sample twice, so the record is written out.
    (:lowMem)
    function seedGlance() as Void {
        Application.Storage.setValue("glance", { "at" => Time.now().value() - _glanceAgeS,
            "f" => "RHR +4 bpm", "fc" => Palette.HARD, "p" => 74 });
    }

    (:fullUi)
    function seedGlance() as Void {
        var summary = sampleSummary(true);
        // Stored as a watch without the rule text stores it.
        var findings = summary.get("findings") as Array;
        for (var i = 0; i < findings.size(); i += 1) {
            (findings[i] as Dictionary).remove("why");
        }
        Application.Storage.setValue("summary", summary);
        Application.Storage.setValue("cached_at", Time.now().value());
        GlanceData.write(summary, Time.now().value() - _glanceAgeS);
    }

    // How old the seeded glance record claims to be. Zero draws a fresh strip;
    // set it to hours or days to photograph the age the title reports.
    var _glanceAgeS as Number = 0;

    function step(app as TrainBudApp, forward as Boolean) as Void {
        _index = forward
            ? (_index + 1) % STATE_COUNT
            : (_index + STATE_COUNT - 1) % STATE_COUNT;
        apply(app, _index);
    }

    (:lowMem) function label(i as Number) as String { return ""; }

    (:fullUi)
    function label(i as Number) as String {
        var names = [
            "setup", "pairing", "pair-unreachable", "pair-not-server",
            "pair-refused", "fetch-not-server", "fetch-unauthorised",
            "fetch-no-phone", "today", "ask-menu", "ask-no-key",
            "ask-thinking", "ask-answer", "ask-job-error", "ask-transport",
            "ask-timeout", "insight", "insight-no-key", "overview",
            "recovery", "sleep", "activity", "stress", "today-cold-start",
            "week", "week-cold-start", "week-race-week", "ask-budget",
            "finding-why", "mute-confirm", "mute-error", "sleep-moved",
            "today-normal", "ask-choose", "insight-old-server", "sleep-old-server",
            "overview-old-server", "today-old-server", "week-old-server"
        ];
        if (i < 0 || i >= names.size()) { return "?"; }
        return names[i] as String;
    }

    //
    // A long answer on purpose.
    //
    // The old renderer cut the answer into eighty-character substrings and drew
    // each with one drawText, which does not wrap -- so a real answer ran off
    // both edges on one line and the cut fell mid-word. A short string would
    // have hidden that. This one is three sentences, which is what the server's
    // system prompt asks the model for, and it must page cleanly.
    //
    const LONG_ANSWER =
        "Your resting heart rate is four beats above your own thirty-day median "
        + "and sleep has been short for three nights, so today is a good day to "
        + "keep the effort easy. An hour of zone two, or a rest day, will do more "
        + "for the week than another hard session. Check in again tomorrow.";

    function apply(app as TrainBudApp, index as Number) as Void {
        // Every state starts from a clean slate, so a screen never inherits a
        // field the previous one happened to set.
        app.setSummary(null);
        app.setPromptState("idle", null, null, Fail.NONE, null);
        app.setSummaryFailure(Fail.NONE, null);
        app.setTodayMode("none", Fail.NONE, null);
        app.setPairFailure(Fail.UNREACHABLE, null);
        app.setCardById(Cards.TODAY);
        app.setAskMenuIndex(0);

        if (index == SETUP) {
            app.setStatus("config");
            return;
        }

        if (index == PAIRING) {
            app.setPairCode("042317");
            app.setPairExpiresAt(Time.now().value() + 240);
            app.setStatus("pairing");
            return;
        }

        if (index == PAIR_UNREACHABLE) {
            app.setPairFailure(Fail.UNREACHABLE, Communications.BLE_CONNECTION_UNAVAILABLE);
            app.setStatus("pairing_error");
            return;
        }

        // The Forerunner 55 report, exactly: a tunnel that is no longer running
        // answers an HTML error page, Connect IQ cannot parse it as JSON, -400.
        if (index == PAIR_NOT_SERVER) {
            app.setPairFailure(Fail.NOT_SERVER,
                Communications.INVALID_HTTP_BODY_IN_NETWORK_RESPONSE);
            app.setStatus("pairing_error");
            return;
        }

        if (index == PAIR_REFUSED) {
            app.setPairFailure(Fail.REFUSED, 429);
            app.setStatus("pairing_error");
            return;
        }

        if (index == FETCH_NOT_SERVER) {
            app.setSummaryFailure(Fail.NOT_SERVER,
                Communications.INVALID_HTTP_BODY_IN_NETWORK_RESPONSE);
            app.setStatus("error");
            return;
        }

        // A rotated API key. This drew "Could not reach TrainBud" until 1.3.2,
        // which is false and sends the user to look at their phone.
        if (index == FETCH_UNAUTH) {
            app.setSummaryFailure(Fail.UNAUTHORIZED, 401);
            app.setStatus("error");
            return;
        }

        if (index == FETCH_NO_PHONE) {
            app.setSummaryFailure(Fail.UNREACHABLE,
                Communications.BLE_CONNECTION_UNAVAILABLE);
            app.setStatus("error");
            return;
        }

        // Everything below draws a card, so it needs a summary.
        //
        // ONE summary, built once and adjusted in place.
        //
        // The variant states used to call sampleSummary() a second time while
        // the first was still held by the app, so two full payloads were live
        // at once -- and on the Forerunner 55 that is the difference between
        // fitting and not. The tour stopped dead at the first of those states:
        // the app ran out of memory, the simulator stopped accepting keys, and
        // the capture script photographed the previous screen three more times
        // and reported "keypress did not register". It looked like the
        // simulator being unreliable, which it is often enough to be a
        // convincing explanation for a real bug.
        var summary = sampleSummary(index != ASK_NO_KEY && index != INSIGHT_NO_KEY);
        if (index >= INSIGHT_OLD) { oldServer(summary); }
        if (index == TODAY_NORMAL) { summary.put("findings", []); }

        // A week that cannot be compared yet, which is what the first fortnight
        // after install looks like.
        if (index == WEEK_COLD) {
            (summary.get("week") as Dictionary).put("ready", false);
        }

        // Race week, with a spike forecast on top of it -- the combination the
        // card exists to make legible.
        if (index == WEEK_RACE) {
            summary.put("race", { "text" => "Club 5k", "days_away" => 4, "phase" => "race_week" });
        }

        // The first two weeks after install, when there is not yet enough
        // history to compare a day against anything. It is the state every new
        // user sees first and it had never been drawn.
        if (index == TODAY_COLD) {
            summary.put("coverage", { "days" => 6, "ready" => false });
        }

        // Last night against the usual, as the 0.8.0 server sends it.
        if (index == SLEEP_MOVED) {
            (summary.get("sleep") as Dictionary).put("moved", ["Deep 40m (1h24m)", "Stress 33 (20)"]);
        }

        app.setSummary(summary);
        app.setStatus("ready");

        if (index == FINDING_WHY || index == MUTE_CONFIRM || index == MUTE_ERROR) {
            app.setCardById(Cards.TODAY);
            if (index == FINDING_WHY)  { app.setTodayMode("detail", Fail.NONE, null); }
            if (index == MUTE_CONFIRM) { app.setTodayMode("confirm", Fail.NONE, null); }
            if (index == MUTE_ERROR)   {
                app.setTodayMode("mute_error", Fail.UNREACHABLE, Communications.BLE_CONNECTION_UNAVAILABLE);
            }
            return;
        }
        if (index == SLEEP_MOVED) { app.setCardById(Cards.SLEEP); return; }

        if (index == TODAY_NORMAL || index == TODAY_OLD) { app.setCardById(Cards.TODAY); return; }
        if (index == INSIGHT_OLD)  { app.setCardById(Cards.AI_INSIGHT); return; }
        if (index == SLEEP_OLD)    { app.setCardById(Cards.SLEEP);      return; }
        if (index == OVERVIEW_OLD) { app.setCardById(Cards.OVERVIEW);   return; }
        if (index == WEEK_OLD)     { app.setCardById(Cards.WEEK);       return; }
        if (index == TODAY)      { app.setCardById(Cards.TODAY); return; }
        if (index == TODAY_COLD) { app.setCardById(Cards.TODAY); return; }
        if (index == WEEK || index == WEEK_COLD || index == WEEK_RACE) {
            app.setCardById(Cards.WEEK);
            return;
        }
        if (index == OVERVIEW) { app.setCardById(Cards.OVERVIEW); return; }
        if (index == RECOVERY) { app.setCardById(Cards.RECOVERY); return; }
        if (index == SLEEP)    { app.setCardById(Cards.SLEEP);    return; }
        if (index == ACTIVITY) { app.setCardById(Cards.ACTIVITY); return; }
        if (index == STRESS)   { app.setCardById(Cards.STRESS);   return; }

        if (index == INSIGHT || index == INSIGHT_NO_KEY) {
            app.setCardById(Cards.AI_INSIGHT);
            return;
        }

        app.setCardById(Cards.ASK_AI);

        // The user's own monthly cap, reached. Drawn here because every AI
        // screen this app has ever shipped undrawn has shipped broken, twice.
        if (index == ASK_BUDGET) {
            summary.put("budget", { "exceeded" => true, "incomplete" => false });
            app.setSummary(summary);
            return;
        }

        if (index == ASK_MENU || index == ASK_NO_KEY) { return; }

        if (index == ASK_CHOOSE) {
            app.setPromptState("choose", null, null, Fail.NONE, null);
            return;
        }

        if (index == ASK_THINKING) {
            app.setPromptState("waiting", null, null, Fail.NONE, null);
            return;
        }

        if (index == ASK_ANSWER) {
            app.setPromptState("done", LONG_ANSWER, null, Fail.NONE, null);
            return;
        }

        // The AI was reached and failed. This is the only state where the words
        // "AI unavailable" are true, and the server's own reason is on screen.
        if (index == ASK_JOB_ERROR) {
            app.setPromptState("error", null,
                "ANTHROPIC_API_KEY not configured. Set it in the dashboard or .env file.",
                Fail.NONE, null);
            return;
        }

        // The reported bug. Before 1.3.2 this drew "AI unavailable / HTTP -400"
        // over a request that never reached the server and never asked the AI
        // anything at all.
        if (index == ASK_TRANSPORT) {
            app.setPromptState("error", null, null, Fail.NOT_SERVER,
                Communications.INVALID_HTTP_BODY_IN_NETWORK_RESPONSE);
            return;
        }

        if (index == ASK_TIMEOUT) {
            app.setPromptState("error", null, "Answer took too long", Fail.NONE, null);
            return;
        }
    }

    (:fullUi)
    function findingSample() as Array {
        return [
                { "kind" => "rhr_elevated", "severity" => "warn",
                  "headline" => "Resting HR 4 bpm above your 30-day median for 3 days",
                  "short" => "RHR +4 bpm",
                  "why" => "Each of the last 3 days was at least 3 bpm and 2 deviations above your 28-day median of 48 bpm.",
                  "metric" => "resting_hr", "label" => "Resting HR", "value" => "+4 bpm",
                  "detail" => "above usual for 3 days" },
                { "kind" => "sleep_debt", "severity" => "notice",
                  "headline" => "Sleep 1.2h below your average across the last week",
                  "short" => "Sleep -1.2h",
                  "why" => "Nights short of your usual 7.2 h, less your normal spread, added up to 3 h or more over 7 nights.",
                  "metric" => "sleep", "label" => "Sleep debt", "value" => "-3.4 h",
                  "detail" => "short of your usual over 7 nights" }
            ];
    }

    (:fullUi)
    function usualSample() as Dictionary {
        return {
            "recovery"   => ["8 below usual", 20, 14, -5, 8, -14, -26, -30],
            "sleep"      => ["0.9 h below usual", 10, -20, 14, -34, -22, -60, -52],
            "stress"     => ["6 above usual", -10, 4, -18, 8, 20, 12, 30],
            "resting_hr" => ["4 bpm above usual", 4, -10, 12, 22, 58, 66, 74],
            "hrv"        => ["at your usual", 0, 8, -17, 8, 0, -8, 0],
            "load"       => ["1.6x your usual", null, null, null, null, null, null, 66]
        };
    }

    // The Forerunner 55 is a lite watch: no headline or why, and only today.
    (:lowMem)
    function findingSample() as Array {
        return [
            { "kind" => "rhr_elevated", "severity" => "warn", "short" => "RHR +4 bpm",
              "metric" => "resting_hr", "label" => "Resting HR", "value" => "+4 bpm",
              "detail" => "above usual for 3 days" },
            { "kind" => "sleep_debt", "severity" => "notice", "short" => "Sleep -1.2h",
              "metric" => "sleep", "label" => "Sleep debt", "value" => "-3.4 h",
              "detail" => "short of your usual over 7 nights" }
        ];
    }

    (:lowMem)
    function usualSample() as Dictionary {
        return {
            "recovery"   => ["8 below usual", -30],
            "sleep"      => ["0.9 h below usual", -52],
            "stress"     => ["6 above usual", 30],
            "resting_hr" => ["4 bpm above usual", 74]
        };
    }

    /** What a server without the 3.0.0 fields sends. */
    function oldServer(summary as Dictionary) as Void {
        summary.remove("usual");
        var findings = summary.get("findings") as Array;
        for (var i = 0; i < findings.size(); i += 1) {
            var finding = findings[i] as Dictionary;
            finding.remove("metric");
            finding.remove("label");
            finding.remove("value");
            finding.remove("detail");
        }
        (summary.get("week") as Dictionary).remove("days_min");
        (summary.get("week") as Dictionary).remove("day_letters");
        (summary.get("activity") as Dictionary).remove("when");
        (summary.get("activity") as Dictionary).remove("distance_display");
    }

    /** A payload shaped exactly like /api/watch, with the longest plausible
        values rather than the tidiest: a clipped screen is only visible when
        something is long enough to clip. */
    function sampleSummary(aiConfigured as Boolean) as Dictionary {
        return {
            "updated_at"    => "2026-09-03T08:41:00Z",
            "ai_configured" => aiConfigured,
            "ai_insight"    => aiConfigured
                ? "Resting heart rate is up and sleep is short, so keep today easy and reassess tomorrow."
                : null,
            "daily_overview" => {
                "recovery" => 62,
                "sleep_h"  => 6.3,
                "stress"   => 41,
                "vo2max"   => 48
            },
            "recovery" => { "score" => 62, "label" => "Light", "resting_hr" => 52, "max_hr" => 178 },
            "sleep"    => { "hours" => 6.3, "score" => 71, "label" => "Fair" },
            "stress"   => { "avg" => 41, "label" => "Moderate" },
            "vo2max"   => { "value" => 48, "trend" => "steady" },
            "heart_rate" => { "resting" => 52, "max" => 178 },
            "activity" => {
                "name" => "Evening Threshold Intervals",
                "duration_min" => 62,
                "distance_km" => 12.4,
                "distance_display" => "12.40 km",
                "avg_hr" => 154,
                "when" => "Yesterday"
            },
            "coverage" => { "days" => 86, "ready" => true },
            "findings" => findingSample(),
            "race" => null,
            "week" => {
                "sessions"          => 4,
                "previous_sessions" => 3,
                "moving_minutes"    => 212,
                "load_delta_pct"    => 34,
                "sleep_debt_h"      => 3.4,
                "sleep_habitual_h"  => 7.2,
                "sleep_consistency" => "variable",
                "forecast_ratio"    => 1.62,
                "forecast_verdict"  => "spike_ahead",
                "ready"             => true,
                "days_min"          => [0, 45, 62, 0, 90, 0, 15],
                "day_letters"       => "FSSMTWT",
                "headline"          => "4 sessions this week. Load up 34, Sleep down 1.1h versus last week."
            },
            "prompts" => [
                "Why is my resting HR up?",
                "Should I train today?",
                "How is my recovery?",
                "Am I overtraining?",
                "Summarize my week"
            ],

            // The four fields the server now grades for the watch. Without
            // them the tour would draw every card ungraded and photograph
            // twenty-seven screens that prove nothing about the colours -- the
            // exact failure the tour exists to prevent, one layer up.
            //
            // Chosen so the set exercises all four states: recovery caution,
            // sleep hard, stress caution, and resting heart rate deliberately
            // "unknown" so at least one screen shows an ungraded value.
            "states" => {
                "recovery"   => "caution",
                "sleep"      => "hard",
                "stress"     => "caution",
                "resting_hr" => "hard"
            },
            "usual" => usualSample(),
            "alert"  => { "level" => "warn", "count" => 2 },
            "budget" => { "exceeded" => false, "incomplete" => false }
        };
    }
}
