import Toybox.Graphics;
import Toybox.Lang;

// The Ask card: cover, chooser, thinking, answer.
module AskScreens {

    function draw(dc as Dc, app as TrainBudApp) as Void {
        var dots = true;
        var keyless = !app.isAiConfigured();
        if (keyless || app.isBudgetExceeded()) {
            var sign = Notices.CLOCK;
            var head = Rez.Strings.AiBudgetReached;
            var hint = Rez.Strings.AiBudgetHint;
            if (keyless) {
                sign = Notices.KEY;
                head = Rez.Strings.AiNotSetUp;
                hint = Rez.Strings.AiSetUpHint;
            }
            Notices.show(dc, sign, CardScreens.text(head), CardScreens.text(hint), null, null, false);
        } else {
            var status = app.getPromptStatus();
            dots = status.equals("idle");
            if (dots) {
                var top = CardScreens.title(dc, app, CardScreens.text(Rez.Strings.CardAskAi));
                // One line under a round window.
                var hint = Rez.Strings.AskFor;
                if (Ui.mono) { hint = Rez.Strings.AskShort; }
                Ui.stack(dc, [
                    [app.getPromptText(0), 4, Ui.WHITE, 3],
                    [Lang.format(CardScreens.text(hint), [Notices.verb(), app.getPromptCount()]),
                        0, Ui.sec, 2]
                ], top, Ui.floor());
            } else if (status.equals("choose")) {
                var top = Ui.title(dc, Lang.format(CardScreens.text(Rez.Strings.AskOf),
                    [app.getAskMenuIndex() + 1, app.getPromptCount()]), Ui.sec);
                Ui.stack(dc, [[app.getPromptText(app.getAskMenuIndex()), 4, Ui.WHITE, 4]],
                    top, Ui.floor());
            } else if (status.equals("submitting") || status.equals("waiting")) {
                var bottom = Ui.rimProgress(dc, app.getPromptTicks() / 30.0, Ui.WHITE);
                Ui.stack(dc, [
                    [app.getPromptText(app.getAskMenuIndex()), 1, Ui.sec, 3, true],
                    [CardScreens.text(Rez.Strings.AiThinking), 4, Ui.WHITE, 1]
                ], Ui.headTop(), bottom);
            } else if (status.equals("done")) {
                answer(dc, app);
            } else {
                error(dc, app);
            }
        }
        if (dots) { Ui.pageDots(dc, app.getCardIndex(), app.getCardCount()); }
    }

    /** The largest font that gives at most 4 pages, then the disclaimer. */
    function answer(dc as Dc, app as TrainBudApp) as Void {
        var body = app.getPromptResult();
        var flat = body == null ? "" : body as String;
        for (var n = flat.find("\n"); n != null; n = flat.find("\n")) {
            flat = flat.substring(0, n) + " " + flat.substring(n + 1, flat.length());
        }
        // Far enough from the poles that the first and last line hold more than a word.
        var top = Ui.mono ? Ui.headTop() : Ui.px(0.16);
        var bottom = Ui.mono ? Ui.floor() : Ui.s - top;
        var note = CardScreens.text(Rez.Strings.AiDisclaimer);

        var size = Graphics.FONT_MEDIUM as Number;
        var font = Graphics.FONT_MEDIUM as Graphics.FontDefinition;
        var lineHeight = 0;
        var per = 1;
        var y = 0;
        var lines = null;
        while (true) {
            font = size as Graphics.FontDefinition;
            lineHeight = dc.getFontHeight(font);
            per = Ui.max(1, (bottom - top) / lineHeight);
            y = top + (bottom - top - per * lineHeight) / 2;
            lines = Ui.wrap(dc, flat, font, y, lineHeight, 999, 100, per, size == 0);
            if (size == 0 || (lines != null && lines.size() <= per * 4)) { break; }
            size -= 1;
        }

        var text = lines as Array;
        var pages = Ui.max(1, (text.size() + per - 1) / per);
        var noteHeight = dc.getFontHeight(Graphics.FONT_XTINY);
        var noteY = y + (text.size() - (pages - 1) * per) * lineHeight;
        var under = Ui.wrap(dc, note, Graphics.FONT_XTINY, noteY, noteHeight, 2, 100, 1000, false);
        var shares = under != null && noteY + under.size() * noteHeight <= bottom;
        var total = shares ? pages : pages + 1;
        app.setPromptPageCount(total);

        var page = app.getPromptPageIndex();
        if (total == 1) {
            Ui.stack(dc, [[flat, font, Ui.WHITE, per], [note, 0, Ui.sec, 2]], top, bottom);
            return;
        }
        if (page >= pages) {
            Ui.stack(dc, [[note, 1, Ui.sec, 3]], top, bottom);
        } else {
            Ui.paint(dc, Ui.WHITE);
            for (var i = page * per; i < text.size() && i < (page + 1) * per; i += 1) {
                dc.drawText(Ui.c, y + (i - page * per) * lineHeight, font, text[i] as String,
                    Graphics.TEXT_JUSTIFY_CENTER);
            }
            if (shares && page == pages - 1) {
                Ui.paint(dc, Ui.sec);
                for (var i = 0; i < (under as Array).size(); i += 1) {
                    dc.drawText(Ui.c, noteY + i * noteHeight, Graphics.FONT_XTINY,
                        (under as Array)[i] as String, Graphics.TEXT_JUSTIFY_CENTER);
                }
            }
        }
        Ui.pageDots(dc, page, total);
    }

    // The server's own words ("ANTHROPIC_API_KEY ...") never reach the wrist.
    function error(dc as Dc, app as TrainBudApp) as Void {
        if (app.getPromptFailClass() != Fail.NONE) {
            Notices.failure(dc, app, app.getPromptFailClass(), app.getPromptErrorCode());
            return;
        }
        var reason = app.getPromptError();
        var sign = Notices.LINK;
        var head = Rez.Strings.AiError;
        var hint = Rez.Strings.AiErrorHint;
        if (reason != null && reason.equals(CardScreens.text(Rez.Strings.AiTimedOut))) {
            sign = Notices.CLOCK;
            head = Rez.Strings.AiTimedOut;
        } else if (reason != null && (reason.find("API_KEY") != null || reason.find("not configured") != null)) {
            sign = Notices.KEY;
            head = Rez.Strings.AiNotSetUp;
            hint = Rez.Strings.AiSetUpHint;
        }
        Notices.show(dc, sign, CardScreens.text(head), CardScreens.text(hint), null, null, true);
    }
}
