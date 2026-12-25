import Toybox.Communications;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Time;

// Setup, pairing and every failure.
module Notices {

    const PHONE = 0;
    const LINK  = 1;
    const KEY   = 2;
    const CLOCK = 3;

    // Five products have no touch screen (fr55 among them): never say "tap" to those.
    function verb() as String {
        return CardScreens.text(Ui.touch ? Rez.Strings.Tap : Rez.Strings.Start);
    }

    /** One template: sign, headline, what to do, retry, and the code at the bottom. */
    function show(dc as Dc, sign as Number, head as String, hint as String, address as String or Null,
            code as Number or Null, retry as Boolean) as Void {
        var bottom = Ui.floor();
        var line = code == null ? null : CardScreens.text(Rez.Strings.ErrorCodePrefix) + " " + code;
        if (!Ui.mono) { Ui.arc(dc, -120, 120, Ui.max(2, Ui.px(0.01)), Ui.track); }
        // Beside a round window there are four lines in all: there the code gives way.
        if (code != null && !Ui.mono) {
            bottom = Ui.s - Ui.px(0.07) - dc.getFontHeight(Graphics.FONT_XTINY);
            Ui.paint(dc, Ui.sec);
            dc.drawText(Ui.c, bottom, Graphics.FONT_XTINY, line as String, Graphics.TEXT_JUSTIFY_CENTER);
        }
        var size = signSize();
        var top = Ui.headTop();
        var items = [
            [size, 0, 0, 0, true],
            [head, 4, Ui.WHITE, 2],
            [hint, 1, Ui.sec, 3]
        ];
        // Beside a round window the headline is the title, or nothing else fits.
        if (Ui.mono && Ui.beside(dc, head)) {
            top = Ui.title(dc, head, Ui.WHITE);
            items = [[size, 0, 0, 0, true], [hint, 1, Ui.sec, 3]];
        }
        if (address != null) { items.add([address, 0, Ui.sec, 3, true]); }
        if (retry) {
            var word = Rez.Strings.TryAgain;
            if (Ui.mono) { word = Rez.Strings.TryShort; }
            var again = [Lang.format(CardScreens.text(word), [verb()]), 1, Ui.WHITE, 2];
            // Three lines in all beside a round window: what to do comes first.
            if (Ui.mono) { again.add(true); }
            items.add(again);
        }
        if (Ui.mono && line != null) { items.add([line, 0, Ui.sec, 1, true]); }
        var y = Ui.stack(dc, items, top, bottom);
        drawSign(dc, sign, y, size);
    }

    // The Forerunner 55 has no room for the sign, in pixels or in bytes.
    (:lowMem) function signSize() as Number { return 0; }
    (:fullUi) function signSize() as Number { return Ui.px(0.17); }

    (:lowMem) function drawSign(dc as Dc, sign as Number, y as Number, size as Number) as Void {}

    (:fullUi)
    function drawSign(dc as Dc, sign as Number, y as Number, size as Number) as Void {
        if (y < 0) { return; }
        var x = Ui.c;
        var mid = y + size / 2;
        var u = size / 10;
        var pen = Ui.max(2, Ui.px(0.013));
        Ui.paint(dc, Palette.CAUTION);
        dc.setPenWidth(pen);
        if (sign == PHONE) {
            dc.drawRoundedRectangle(x - 3 * u, y + u / 2, 6 * u, 9 * u, u);
        } else if (sign == LINK) {
            dc.drawRoundedRectangle(x - 7 * u, mid - 2 * u, 8 * u, 4 * u, 2 * u);
            dc.drawRoundedRectangle(x - u, mid - 2 * u, 8 * u, 4 * u, 2 * u);
        } else if (sign == KEY) {
            dc.drawCircle(x - 3 * u, mid, 2 * u + u / 2);
            dc.drawLine(x, mid, x + 6 * u, mid);
            dc.drawLine(x + 6 * u, mid, x + 6 * u, mid + 2 * u);
            dc.drawLine(x + 3 * u, mid, x + 3 * u, mid + 2 * u);
        } else {
            dc.drawCircle(x, mid, 4 * u);
            dc.drawLine(x, mid, x, mid - 3 * u);
            dc.drawLine(x, mid, x + 2 * u, mid);
        }
        if (sign == PHONE || sign == LINK) {
            // Struck through: there is no way there.
            dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_TRANSPARENT);
            dc.setPenWidth(pen * 3);
            dc.drawLine(x - 5 * u, y + size, x + 5 * u, y);
            Ui.paint(dc, Palette.CAUTION);
            dc.setPenWidth(pen);
            dc.drawLine(x - 5 * u, y + size, x + 5 * u, y);
        }
        dc.setPenWidth(1);
    }

    function failure(dc as Dc, app as TrainBudApp, failClass as Number, code as Number or Null) as Void {
        var sign = LINK;
        var head = Rez.Strings.ErrUnreachable;
        var hint = Rez.Strings.HintServer;
        var address = null;
        if (code == Communications.BLE_CONNECTION_UNAVAILABLE) {
            sign = PHONE;
            head = Rez.Strings.ErrNoPhone;
            hint = Rez.Strings.HintNoPhone;
        } else if (code == Communications.SECURE_CONNECTION_REQUIRED) {
            var url = app.getServerUrl();
            hint = url != null && url.find("https://") == 0 ? Rez.Strings.HintBadCert : Rez.Strings.HintHttps;
        } else if (failClass == Fail.NOT_SERVER) {
            head = Rez.Strings.ErrNotServer;
            hint = Rez.Strings.HintCheckUrl;
            address = bare(app.getServerUrl());
        } else if (failClass == Fail.REFUSED) {
            sign = CLOCK;
            head = Rez.Strings.ErrRefused;
            hint = Rez.Strings.HintTooMany;
        } else if (failClass == Fail.UNAUTHORIZED) {
            sign = KEY;
            head = Rez.Strings.ErrUnauthorized;
            hint = Rez.Strings.HintRepair;
        } else if (failClass == Fail.EXPIRED) {
            sign = CLOCK;
            head = Rez.Strings.ErrExpired;
            hint = Rez.Strings.HintNewCode;
        }
        show(dc, sign, CardScreens.text(head), CardScreens.text(hint), address, code, true);
    }

    /** An address without its scheme. */
    function bare(url as String or Null) as String or Null {
        if (url == null) { return null; }
        var at = url.find("://");
        return at == null ? url : url.substring(at + 3, url.length());
    }

    function message(dc as Dc, line as String) as Void {
        Ui.stack(dc, [[line, 3, Ui.WHITE, 3]], Ui.headTop(), Ui.floor());
    }

    // On the fr55 the address never fits whole under the title and the words.
    (:lowMem) function setup(dc as Dc) as Void {
        Ui.stack(dc, [
            [CardScreens.text(Rez.Strings.SetupTitle), 3, Ui.WHITE, 2],
            [CardScreens.text(Rez.Strings.SetupBody), 1, Ui.sec, 5]
        ], Ui.headTop(), Ui.floor());
    }

    (:fullUi) function setup(dc as Dc) as Void {
        var head = CardScreens.text(Rez.Strings.SetupTitle);
        var body = [CardScreens.text(Rez.Strings.SetupBody), 1, Ui.sec, 5];
        if (Ui.mono) {
            // No room for the address under the window, nor for the long title beside it.
            var short = CardScreens.text(Rez.Strings.SetupShort);
            Ui.stack(dc, [body], Ui.title(dc, short, Ui.WHITE), Ui.floor());
            return;
        }
        Ui.stack(dc, [
            [head, 3, Ui.WHITE, 2],
            body,
            // Two items, and the second may only break at its slash.
            [CardScreens.text(Rez.Strings.SetupHost), 0, Ui.sec, 1, true],
            [CardScreens.text(Rez.Strings.SetupRepo), 0, Ui.sec, 2, true]
        ], Ui.headTop(), Ui.floor());
    }

    function pairing(dc as Dc, app as TrainBudApp) as Void {
        var code = app.getPairCode();
        var expires = app.getPairExpiresAt();
        if (code == null || expires == null) {
            message(dc, CardScreens.text(Rez.Strings.Loading));
            return;
        }
        var top = Ui.title(dc, CardScreens.text(Rez.Strings.PairingTitle), Ui.sec);
        var left = Ui.max(0, expires - Time.now().value());
        // Beside a round window the words need the room of the progress strip.
        var bottom = Ui.floor();
        // The code is the widest number there is: lower, so that the window's bezel cuts no digit.
        if (Ui.mono) {
            top += 6;
        } else {
            bottom = Ui.rimProgress(dc, left.toFloat() / app.getPairTtl(), Ui.WHITE);
        }
        var parts = code.length() == 6
            ? [code.substring(0, 2), "", code.substring(2, 4), "", code.substring(4, 6), ""]
            : [code, ""];
        Ui.stack(dc, [
            [parts, Graphics.FONT_NUMBER_HOT, Ui.WHITE, Ui.WHITE],
            [CardScreens.text(Rez.Strings.PairingInstructions), 1, Ui.sec, 3],
            [Lang.format(CardScreens.text(Rez.Strings.PairingLeft), [left / 60, (left % 60).format("%02d")]),
                1, Ui.WHITE, 1, true]
        ], top, bottom);
    }
}
