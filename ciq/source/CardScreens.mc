import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Time;
import Toybox.WatchUi;

// The carousel cards. A summary from an older server lacks usual, the finding
// numbers, the week's days and the activity's day: each card still draws.
module CardScreens {

    function draw(dc as Dc, app as TrainBudApp, id as String) as Void {
        var summary = app.getSummary();
        if (id.equals(Cards.TODAY))           { today(dc, app, summary); }
        else if (id.equals(Cards.WEEK))       { week(dc, app, summary); }
        else if (id.equals(Cards.OVERVIEW))   { overview(dc, app, summary); }
        else if (id.equals(Cards.ACTIVITY))   { activity(dc, app, summary); }
        else if (id.equals(Cards.AI_INSIGHT)) { insight(dc, app, summary); }
        else                                  { metric(dc, app, summary, id); }
        Ui.pageDots(dc, app.getCardIndex(), app.getCardCount());
    }

    function text(id as ResourceId) as String {
        return WatchUi.loadResource(id) as String;
    }

    /** The title, with the age of the data when the fetch did not get through. */
    function title(dc as Dc, app as TrainBudApp, name as String) as Number {
        var cachedAt = app.getCachedAt();
        if (!app.getStatus().equals("stale") || cachedAt == null) {
            return Ui.title(dc, name, Ui.sec);
        }
        var age = Time.now().value() - cachedAt;
        var shown = age < 3600 ? Ui.max(1, age / 60) + "m"
            : age < 86400 ? (age / 3600) + "h" : (age / 86400) + "d";
        // Never an ellipsis: first the word "ago" goes, then the name.
        var line = Lang.format(text(Rez.Strings.StaleTitle), [name, shown]);
        if (!Ui.titleFits(dc, line)) { line = name + " " + shown; }
        if (!Ui.titleFits(dc, line)) { line = Lang.format(text(Rez.Strings.StaleAge), [shown]); }
        return Ui.title(dc, line, Palette.CAUTION);
    }

    function message(dc as Dc, top as Number, head as String) as Void {
        Ui.stack(dc, [[head, 3, Ui.WHITE, 3]], top, Ui.floor());
    }

    function usual(summary as Dictionary or Null, key) as Array or Null {
        if (!(key instanceof String)) { return null; }
        var u = Ui.at(Ui.at(summary, "usual"), key as String);
        return u instanceof Array && (u as Array).size() > 1 ? u as Array : null;
    }

    function state(app as TrainBudApp, key as String) as Number {
        return Palette.forState(app.getState(key));
    }

    /** "+4 bpm" as a hero number with its unit; words stay text. */
    function number(value as String, font as Number, color as Number, unitColor as Number) as Array {
        var n = 0;
        while (n < value.length() && "+-.,:0123456789".find(value.substring(n, n + 1)) != null) {
            n += 1;
        }
        if (n == 0) { return [value, 4, color, 1]; }
        return [[value.substring(0, n), Ui.after(value, n)], font, color, unitColor];
    }

    function duration(minutes as Number) as String {
        return minutes >= 60 ? (minutes / 60) + "h " + (minutes % 60) + "m" : minutes + "m";
    }

    function learning(dc as Dc, summary as Dictionary or Null, top as Number, hint as String or Null) as Void {
        var days = Ui.at(Ui.at(summary, "coverage"), "days");
        if (!(days instanceof Number)) { days = 0; }
        var bottom = Ui.rimProgress(dc, days / 14.0, Ui.WHITE);
        Ui.stack(dc, [
            [text(Rez.Strings.TodayGathering), 3, Ui.WHITE, 3],
            [hint != null ? hint : Lang.format(text(Rez.Strings.TodayGatheringDays), [days]),
                1, Ui.sec, 2]
        ], top, bottom);
    }

    // ---- today -----------------------------------------------------------

    function severity(finding, fallback as Number) as Number {
        var name = Ui.at(finding, "severity");
        if ("warn".equals(name))   { return Palette.HARD; }
        if ("notice".equals(name)) { return Palette.CAUTION; }
        return fallback;
    }

    function today(dc as Dc, app as TrainBudApp, summary as Dictionary or Null) as Void {
        var top = title(dc, app, text(Rez.Strings.CardToday));
        if (summary == null) { message(dc, top, text(Rez.Strings.NoData)); return; }

        var ready = Ui.at(Ui.at(summary, "coverage"), "ready");
        if (!(ready instanceof Boolean && ready as Boolean)) {
            learning(dc, summary, top, null);
            return;
        }

        var list = app.getFindings();
        if (list.size() == 0) {
            // Nothing stands out: the band alone, in the good colour.
            var bottom = Ui.rim(dc, Ui.at(summary, "usual") != null ? [""] : null, null, Palette.GOOD);
            Ui.stack(dc, [
                [text(Rez.Strings.TodayNothing), 4, Ui.WHITE, 2],
                [text(Rez.Strings.TodayNothingHint), 1, Ui.sec, 3, true]
            ], top, bottom);
            return;
        }

        var finding = list[0];
        var color = severity(finding, Ui.WHITE);
        var label = Ui.at(finding, "label");
        var value = Ui.at(finding, "value");
        var bottom = Ui.floor();
        var items = [];

        if (label instanceof String && value instanceof String) {
            bottom = Ui.rim(dc, usual(summary, Ui.at(finding, "metric")), color, Ui.band);
            items.add([label, 2, Ui.WHITE, 1]);
            items.add(number(value as String, Graphics.FONT_NUMBER_MEDIUM, color, color));
            var detail = Ui.at(finding, "detail");
            if (detail instanceof String) { items.add([detail, 1, Ui.sec, 2, true]); }
        } else {
            var headline = Ui.at(finding, "headline");
            items.add([headline instanceof String ? headline : Ui.str(Ui.at(finding, "short")),
                3, color, 5]);
        }
        more(items, list);
        Ui.stack(dc, items, top, bottom);
    }

    (:fullUi)
    function more(items as Array, list as Array) as Void {
        if (list.size() < 2) { return; }
        var worst = Ui.sec;
        for (var i = 1; i < list.size() && worst != Palette.HARD; i += 1) {
            worst = severity(list[i], worst);
        }
        items.add([Lang.format(text(Rez.Strings.FindingsMore), [list.size() - 1]), 0, worst, 1]);
    }

    // No detail view on the Forerunner 55, so the second finding is named here.
    (:lowMem)
    function more(items as Array, list as Array) as Void {
        if (list.size() < 2) { return; }
        var next = list[1];
        var line = Ui.at(next, "label") != null
            ? Ui.at(next, "label") + " " + Ui.at(next, "value")
            : Ui.str(Ui.at(next, "short"));
        items.add([line, 0, severity(next, Ui.sec), 1]);
    }

    (:fullUi)
    function findingDetail(dc as Dc, app as TrainBudApp) as Void {
        var finding = app.getSelectedFinding();
        if (finding == null) {
            message(dc, Ui.headTop(), text(Rez.Strings.TodayNothing));
            return;
        }
        var label = Ui.at(finding, "label");
        var top = Ui.title(dc, label instanceof String ? label : text(Rez.Strings.FindingWhy), Ui.sec);
        var why = Ui.at(finding, "why");
        if (why == null) { why = Ui.at(finding, "headline"); }
        if (why == null) { why = Ui.str(Ui.at(finding, "detail")); }
        var items = [
            [why, 3, Ui.WHITE, 8],
            [Lang.format(text(Rez.Strings.MuteHint), [Notices.verb()]), 1, Ui.sec, 2]
        ];
        // Beside a round window the reason needs every line.
        if (Ui.mono) { (items[1] as Array).add(true); }
        Ui.stack(dc, items, top, Ui.floor());
        Ui.pageDots(dc, app.getFindingIndex(), app.getFindings().size());
    }

    (:fullUi)
    function muteConfirm(dc as Dc, app as TrainBudApp) as Void {
        var finding = app.getSelectedFinding();
        var label = Ui.at(finding, "label");
        if (label == null) { label = Ui.str(Ui.at(finding, "short")); }
        Ui.stack(dc, [
            [text(Rez.Strings.MuteConfirm), 3, Ui.WHITE, 3],
            [label, 1, Ui.sec, 1, true],
            [Lang.format(text(Rez.Strings.MuteYesNo), [Notices.verb()]), 1, Palette.CAUTION, 2]
        ], Ui.headTop(), Ui.floor());
    }

    // ---- week ------------------------------------------------------------

    function week(dc as Dc, app as TrainBudApp, summary as Dictionary or Null) as Void {
        var top = title(dc, app, text(Rez.Strings.CardWeek));
        var w = Ui.at(summary, "week");
        if (w == null) { message(dc, top, text(Rez.Strings.NoData)); return; }
        var ready = Ui.at(w, "ready");
        if (!(ready instanceof Boolean && ready as Boolean)) {
            learning(dc, summary, top, text(Rez.Strings.WeekNeedTwo));
            return;
        }

        var items = [];
        var days = Ui.at(w, "days_min");
        var letters = Ui.at(w, "day_letters");
        var barsHeight = Ui.px(0.25);
        if (Ui.mono) { barsHeight = Ui.px(0.2); }
        var bars = days instanceof Array && (days as Array).size() == 7
            && letters instanceof String && (letters as String).length() == 7;
        if (bars) { items.add([barsHeight, 0, 0, 0]); }

        var minutes = Ui.at(w, "moving_minutes");
        if (minutes instanceof Number) {
            items.add([duration(minutes), 3, Ui.WHITE, 1]);
            // Under a round window a race name needs this line.
            if (Ui.mono) { (items[items.size() - 1] as Array).add(true); }
        }

        var parts = null;
        var sessions = Ui.at(w, "sessions");
        if (sessions instanceof Number) {
            parts = Lang.format(text(sessions == 1 ? Rez.Strings.WeekSession : Rez.Strings.WeekSessions),
                [sessions]);
        }
        var delta = Ui.at(w, "load_delta_pct");
        if (delta instanceof Number) {
            var load = Lang.format(text(Rez.Strings.WeekLoad), [(delta >= 0 ? "+" : "") + delta]);
            parts = parts == null ? load : parts + ", " + load;
        }
        // On a small screen the warning below matters more than the counts.
        if (parts != null) { items.add([parts, 1, Ui.sec, 2, true]); }

        var last = lastLine(w, Ui.at(summary, "race"));
        if (last != null) { items.add(last); }

        if (items.size() == 0) { message(dc, top, text(Rez.Strings.NoData)); return; }
        var y = Ui.stack(dc, items, top, Ui.floor());
        if (bars) { drawBars(dc, y, barsHeight, days as Array, letters as String); }
    }

    /** The first that applies: a race within 14 days, the forecast, the debt. */
    function lastLine(w, race) as Array or Null {
        var name = Ui.at(race, "text");
        var away = Ui.at(race, "days_away");
        if (name instanceof String && away instanceof Number && away <= 14) {
            var line = away == 0 ? text(Rez.Strings.RaceToday)
                : away == 1 ? text(Rez.Strings.RaceTomorrow)
                : Lang.format(text(Rez.Strings.RaceDays), [name, away]);
            return [line, 1, away <= 7 ? Palette.CAUTION : Ui.sec, 2];
        }
        var verdict = Ui.at(w, "forecast_verdict");
        if ("spike_ahead".equals(verdict)) {
            return [text(Rez.Strings.WeekSpikeAhead), 1, Palette.HARD, 2];
        }
        if ("detraining_ahead".equals(verdict)) {
            return [text(Rez.Strings.WeekEasingOff), 1, Palette.CAUTION, 2];
        }
        var debt = Ui.at(w, "sleep_debt_h");
        if (debt != null && debt >= 1) {
            return [Lang.format(text(Rez.Strings.WeekSleepDebt), [Ui.str(debt)]), 1,
                debt >= 5 ? Palette.HARD : Palette.CAUTION, 2];
        }
        return null;
    }

    function drawBars(dc as Dc, y as Number, height as Number, days as Array, letters as String) as Void {
        var letterHeight = dc.getFontHeight(Graphics.FONT_XTINY);
        var tallest = height - letterHeight;
        var most = 1;
        for (var i = 0; i < 7; i += 1) {
            if (days[i] > most) { most = days[i]; }
        }
        var width = Ui.px(0.056);
        for (var i = 0; i < 7; i += 1) {
            var x = Ui.c + (i - 3) * Ui.px(0.103) - width / 2;
            var h = days[i] > 0 ? Ui.max(4, days[i] * tallest / most) : 2;
            Ui.paint(dc, i == 6 ? Ui.WHITE : Ui.band);
            if (Ui.mono && i < 6 && h > 2) {
                dc.drawRectangle(x, y + tallest - h, width, h);
            } else {
                dc.fillRoundedRectangle(x, y + tallest - h, width, h, Ui.min(width, h) / 4);
            }
            Ui.paint(dc, i == 6 ? Ui.WHITE : Ui.sec);
            dc.drawText(x + width / 2, y + tallest, Graphics.FONT_XTINY,
                letters.substring(i, i + 1), Graphics.TEXT_JUSTIFY_CENTER);
        }
    }

    // ---- overview --------------------------------------------------------

    function overview(dc as Dc, app as TrainBudApp, summary as Dictionary or Null) as Void {
        // Beside a round window the rows have no room for strips, so no "vs usual".
        var head = Rez.Strings.CardOverview;
        if (Ui.mono) { head = Rez.Strings.CardToday; }
        var top = title(dc, app, text(head));
        var day = Ui.at(summary, "daily_overview");
        var keys = ["recovery", "sleep", "resting_hr", "stress"];
        var labels = [Rez.Strings.CardRecovery, Rez.Strings.CardSleep,
            Rez.Strings.LabelResting, Rez.Strings.CardStress];
        var values = [Ui.at(day, "recovery"), Ui.at(day, "sleep_h"),
            Ui.at(Ui.at(summary, "heart_rate"), "resting"), Ui.at(day, "stress")];

        var bottom = Ui.px(0.84);
        if (Ui.mono) { bottom = Ui.s - Ui.px(0.13); }
        var row = (bottom - top) / 4;
        var size = Graphics.FONT_MEDIUM as Number;
        var drop = 0;
        var under = 0;
        var small = Graphics.FONT_TINY as Graphics.FontDefinition;
        while (true) {
            // The strip clears the tails of "y" and "p" above it.
            if (!Ui.mono) {
                small = Ui.min(size, Graphics.FONT_TINY) as Graphics.FontDefinition;
                drop = Graphics.getFontDescent(small) + Ui.px(0.014);
                under = drop + Ui.px(0.022);
            }
            if (size == 0 || Graphics.getFontAscent(size as Graphics.FontDefinition) + under <= row) { break; }
            size -= 1;
        }
        var font = size as Graphics.FontDefinition;
        if (Ui.mono) { small = Ui.min(size, Graphics.FONT_TINY) as Graphics.FontDefinition; }
        var ascent = Graphics.getFontAscent(font);

        for (var i = 0; i < 4; i += 1) {
            var y = top + i * row + (row - ascent - under) / 2;
            var base = y + ascent;
            // Rows follow the circle: the outer ones are shorter.
            var edge = i < 2 ? y + ascent / 3 : base + under;
            var half = Ui.max(Ui.px(0.33), Ui.min(Ui.widthAt(edge, edge) / 2, Ui.px(0.4)));
            Ui.paint(dc, Ui.sec);
            dc.drawText(Ui.c - half, base - Graphics.getFontAscent(small), small,
                text(labels[i]), Graphics.TEXT_JUSTIFY_LEFT);
            Ui.paint(dc, Ui.WHITE);
            dc.drawText(Ui.c + half, base - ascent, font, Ui.str(values[i]), Graphics.TEXT_JUSTIFY_RIGHT);
            var u = usual(summary, keys[i]);
            if (u != null && !Ui.mono) {
                Ui.strip(dc, Ui.c - half, Ui.c + half, base + drop, u, state(app, keys[i]), false);
            }
        }
    }

    // ---- one metric ------------------------------------------------------

    // Recovery, sleep and stress: the rim, the number, a word and the usual.
    function metric(dc as Dc, app as TrainBudApp, summary as Dictionary or Null, id as String) as Void {
        var isSleep = id.equals(Cards.SLEEP);
        var isRecovery = id.equals(Cards.RECOVERY);
        var top = title(dc, app, text(isSleep ? Rez.Strings.CardSleep
            : isRecovery ? Rez.Strings.CardRecovery : Rez.Strings.CardStress));
        var card = Ui.at(summary, id);
        var value = Ui.at(card, isSleep ? "hours" : isRecovery ? "score" : "avg");
        if (value == null) { message(dc, top, text(Rez.Strings.NoData)); return; }

        var color = state(app, id);
        var u = usual(summary, id);
        var bottom = Ui.rim(dc, u, color, Ui.band);
        var items = [[[Ui.str(value), isSleep ? "h" : ""], Graphics.FONT_NUMBER_THAI_HOT, color,
            isSleep ? Ui.sec : color]];
        var word = Ui.at(card, "label");
        if (isSleep) {
            if (u != null) { items.add([u[0], 1, Ui.sec, 2]); }
            var score = Ui.at(card, "score");
            if (score != null) { word = Lang.format(text(Rez.Strings.SleepScore), [score]); }
            if (word != null) { items.add([word, 2, Ui.WHITE, 1, true]); }
            moved(items, card);
        } else {
            if (word != null) { items.add([word, 3, Ui.WHITE, 1]); }
            if (u != null) { items.add([u[0], 1, Ui.sec, 2, true]); }
            var resting = isRecovery ? Ui.at(Ui.at(summary, "heart_rate"), "resting") : null;
            if (resting != null) {
                items.add([text(Rez.Strings.LabelResting) + " " + resting, 1, Ui.sec, 1, true]);
            }
        }
        Ui.stack(dc, items, top, bottom);
    }

    (:fullUi)
    function moved(items as Array, card) as Void {
        var list = Ui.at(card, "moved");
        if (!(list instanceof Array)) { return; }
        for (var i = 0; i < (list as Array).size() && i < 2; i += 1) {
            items.add([(list as Array)[i], 0, Ui.sec, 1, true]);
        }
    }

    (:lowMem)
    function moved(items as Array, card) as Void {}

    function activity(dc as Dc, app as TrainBudApp, summary as Dictionary or Null) as Void {
        var card = Ui.at(summary, "activity");
        var when = Ui.at(card, "when");
        var top = title(dc, app, when instanceof String ? when : text(Rez.Strings.CardActivity));
        if (card == null) { message(dc, top, text(Rez.Strings.NoData)); return; }

        var items = [];
        var name = Ui.at(card, "name");
        if (name != null) {
            var item = [name, 2, Ui.WHITE, 2];
            if (Ui.mono) { item[3] = 1; }
            items.add(item);
        }

        var minutes = Ui.at(card, "duration_min");
        var distance = Ui.at(card, "distance_display");
        if (distance == null) {
            var km = Ui.at(card, "distance_km");
            if (km != null && km > 0) { distance = Ui.str(km) + " km"; }
        }
        var line = null;
        if (distance != null) {
            items.add(number(distance as String, Graphics.FONT_NUMBER_MEDIUM, Ui.WHITE, Ui.sec));
            if (minutes != null) { line = duration(minutes as Number); }
        } else if (minutes != null) {
            var m = minutes as Number;
            items.add([m >= 60 ? [(m / 60).toString(), "h", (m % 60).toString(), "m"] : [m.toString(), "min"],
                Graphics.FONT_NUMBER_MEDIUM, Ui.WHITE, Ui.sec]);
        }
        var heart = Ui.at(card, "avg_hr");
        // Low beside a round window the line only holds the time.
        if (heart != null && !Ui.mono) {
            line = line == null ? heart + " bpm" : line + ", " + heart + " bpm";
        }
        if (line != null) { items.add([line, 1, Ui.WHITE, 1]); }

        var vo2 = Ui.at(summary, "vo2max");
        var value = Ui.at(vo2, "value");
        if (value != null) {
            var trend = Ui.at(vo2, "trend");
            items.add([Lang.format(text(Rez.Strings.Vo2Line), [Ui.str(value)])
                + (trend == null ? "" : ", " + trend), 0, Ui.sec, 1, true]);
        }
        Ui.stack(dc, items, top, Ui.floor());
    }

    function insight(dc as Dc, app as TrainBudApp, summary as Dictionary or Null) as Void {
        var top = title(dc, app, text(Rez.Strings.CardAiInsight));
        var line = Ui.at(summary, "ai_insight");
        if (!(line instanceof String)) {
            line = text(app.isAiConfigured() ? Rez.Strings.AiNoInsight : Rez.Strings.AiNotSetUp);
        }
        Ui.stack(dc, [[line, 3, Ui.WHITE, 8]], top, Ui.floor());
    }
}
