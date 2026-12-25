import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.WatchUi;

// The drawing kit: all sizes come from the screen's smaller side.
//
// A stack item is [content, font, color, maxLines], plus true if it may be dropped:
//   String  text, wrapped at spaces, font is the largest one to try
//   Array   hero number [number, unit, ...], maxLines is the unit colour
//   Number  a block of that many pixels, drawn by the caller
module Ui {

    const WHITE = 0xFFFFFF;

    // Constants on the fr55, so that the compiler drops the branches it never takes.
    (:fullUi) var mono as Boolean = false;  // one bit, round window at the top right
    (:lowMem) const mono = false;
    (:fullUi) var touch as Boolean = false;
    (:lowMem) const touch = false;
    var sub = null;                         // that window, only when mono
    (:fullUi) var slide = 1.0;              // today's dot, 0 = still at 12 o'clock
    (:lowMem) const slide = 1.0;
    (:fullUi) var sec as Number = 0x8FA3BD;
    (:fullUi) var track as Number = 0x263048;
    (:fullUi) var band as Number = 0x465C82;
    // The fr55 has eight colours: text white, track and band blue.
    (:lowMem) const sec = 0xFFFFFF;
    (:lowMem) const track = 0x0000FF;
    (:lowMem) const band = 0x0000FF;
    var s as Number = 0;
    var c as Number = 0;

    function setup(dc as Dc) as Void {
        var settings = System.getDeviceSettings();
        s = dc.getWidth() < dc.getHeight() ? dc.getWidth() : dc.getHeight();
        c = s / 2;
        colours(settings);
        if (dc has :setAntiAlias) { dc.setAntiAlias(true); }
    }

    // What the screen can show: 8 colours (fr55), one bit, 64 colours, AMOLED.
    (:lowMem) function colours(settings as System.DeviceSettings) as Void {}

    (:fullUi)
    function colours(settings as System.DeviceSettings) as Void {
        var t = settings.isTouchScreen;
        touch = t != null && t;
        mono = settings.screenShape == System.SCREEN_SHAPE_SEMI_OCTAGON;
        sub = mono && WatchUi has :getSubscreen ? WatchUi.getSubscreen() : null;
        if (mono) {
            sec = WHITE;
            track = WHITE;
            band = WHITE;
        } else if (!(settings has :requiresBurnInProtection && settings.requiresBurnInProtection)) {
            sec = 0xAAAAAA;
            track = 0x555555;
            band = 0x5555AA;
        }
    }

    function paint(dc as Dc, color as Number) as Void {
        dc.setColor(mono ? WHITE : color, Graphics.COLOR_TRANSPARENT);
    }

    /** obj[key], or null when obj is not a dictionary. */
    function at(obj, key as String) {
        return obj instanceof Dictionary ? (obj as Dictionary).get(key) : null;
    }

    function str(value) as String {
        if (value instanceof Float || value instanceof Double) { return value.format("%.1f"); }
        return value == null ? "--" : value.toString();
    }

    function max(a as Number, b as Number) as Number { return a > b ? a : b; }
    function min(a as Number, b as Number) as Number { return a < b ? a : b; }

    function px(share as Float) as Number { return (s * share).toNumber(); }

    function radius() as Number { return c - max(6, px(0.036)); }

    function bandPen() as Number { return max(6, px(0.033)); }

    /** The circle text has to stay inside. */
    function textRadius() as Number { return mono ? c - 4 : radius() - bandPen() / 2 - 2; }

    /** Width free for a line that covers y0..y1. */
    function widthAt(y0 as Number, y1 as Number) as Number {
        var d = max((y0 - c).abs(), (y1 - c).abs());
        var r = textRadius();
        return d >= r ? 0 : 2 * Math.sqrt(r * r - d * d).toNumber();
    }

    /** Highest y of a screen without a title. */
    function headTop() as Number { return mono && sub != null ? sub.y + sub.height + 7 : s - floor(); }

    // The bezel round the window covers a few pixels more than the window.

    /** Lowest y the body may use: the page dots sit under it. */
    function floor() as Number { return c + radius() - max(6, px(0.04)); }

    // ---- rim -------------------------------------------------------------

    // Degrees clockwise from 12 o'clock.
    function dot(dc as Dc, a, r as Number, size as Number, color as Number, ring as Number) as Void {
        var rad = Math.toRadians(a);
        var x = c + (r * Math.sin(rad) + 0.5).toNumber();
        var y = c - (r * Math.cos(rad) + 0.5).toNumber();
        if (ring > 0) {
            dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(x, y, size + ring);
        }
        paint(dc, color);
        dc.fillCircle(x, y, size);
    }

    function arc(dc as Dc, a0 as Number, a1 as Number, pen as Number, color as Number) as Void {
        paint(dc, color);
        dc.setPenWidth(pen);
        dc.drawArc(c, c, radius(), Graphics.ARC_CLOCKWISE, (450 - a0) % 360, (450 - a1) % 360);
        dc.setPenWidth(1);
        dot(dc, a0, radius(), pen / 2, color, 0);
        dot(dc, a1, radius(), pen / 2, color, 0);
    }

    /**
     * The metric on the rim: usual = [text, ...positions], last = today.
     * A null color draws no dot for today. Returns the floor of the body.
     */
    function rim(dc as Dc, usual as Array or Null, color as Number or Null, bandColor as Number) as Number {
        if (usual == null) { return floor(); }
        if (mono) {
            var y = s - px(0.12);
            strip(dc, px(0.17), s - px(0.17), y, usual, color, true);
            return y - px(0.04);
        }
        arc(dc, -120, 120, max(2, px(0.01)), track);
        arc(dc, -40, 40, bandPen(), bandColor);
        history(dc, usual);
        var today = usual[usual.size() - 1];
        if (color != null && usual.size() > 1 && today != null) {
            dot(dc, today * 1.2 * slide, radius(), max(5, px(0.028)), color, max(2, px(0.01)));
        }
        return floor();
    }

    // A lite watch is sent only today, so there is no history to draw.
    (:lowMem) function history(dc as Dc, usual as Array) as Void {}

    (:fullUi)
    function history(dc as Dc, usual as Array) as Void {
        for (var i = 1; i < usual.size() - 1; i += 1) {
            var p = usual[i];
            if (p != null) { dot(dc, p * 1.2, radius(), max(2, px(0.009)), sec, 1); }
        }
    }

    (:lowMem) function lineHistory(dc as Dc, usual as Array, m as Number, y as Number, half as Number) as Void {}

    (:fullUi)
    function lineHistory(dc as Dc, usual as Array, m as Number, y as Number, half as Number) as Void {
        if (mono) { return; }
        for (var i = 1; i < usual.size() - 1; i += 1) {
            var p = usual[i];
            if (p != null) {
                dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_TRANSPARENT);
                dc.fillCircle(m + (p * half / 100).toNumber(), y, 3);
                paint(dc, sec);
                dc.fillCircle(m + (p * half / 100).toNumber(), y, 2);
            }
        }
    }

    /** The same picture as a straight line. */
    function strip(dc as Dc, x0 as Number, x1 as Number, y as Number, usual as Array,
            color as Number or Null, past as Boolean) as Void {
        var half = (x1 - x0) / 2;
        var m = x0 + half;
        var h = max(5, px(0.022));
        paint(dc, track);
        dc.fillRectangle(x0, y, x1 - x0, max(1, px(0.008)));
        paint(dc, band);
        if (mono) {
            dc.drawRoundedRectangle(m - half / 3, y - h / 2, half * 2 / 3, h + 1, h / 2);
        } else {
            dc.fillRoundedRectangle(m - half / 3, y - h / 2, half * 2 / 3, h + 1, h / 2);
        }
        if (past) { lineHistory(dc, usual, m, y, half); }
        var today = usual[usual.size() - 1];
        if (color != null && usual.size() > 1 && today != null) {
            var x = m + (today * half / 100 * slide).toNumber();
            var size = max(4, px(0.02));
            dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(x, y, size + 2);
            paint(dc, color);
            dc.fillCircle(x, y, size);
        }
    }

    /** A share of something on the rim. Returns the floor of the body. */
    function rimProgress(dc as Dc, share as Float, color as Number) as Number {
        if (share > 1.0) { share = 1.0; }
        if (share < 0.0) { share = 0.0; }
        var pen = max(4, px(0.016));
        if (mono) {
            var y = s - px(0.12);
            paint(dc, WHITE);
            dc.fillRectangle(px(0.17), y, s - px(0.34), 1);
            dc.fillRectangle(px(0.17), y - 3, ((s - px(0.34)) * share).toNumber(), 7);
            return y - px(0.04);
        }
        arc(dc, -120, 120, max(2, px(0.01)), track);
        var end = -120 + (240 * share).toNumber();
        if (end > -120) { arc(dc, -120, end, pen, color); }
        return floor();
    }

    function pageDots(dc as Dc, index as Number, count as Number) as Void {
        if (count <= 1) { return; }
        var big = max(3, px(0.012));
        for (var k = 0; k < count; k += 1) {
            var here = k == index;
            // One bit has no rim: the dots go nearer the edge, clear of the text.
            dot(dc, 180 + (count - 1) * 3 - k * 6, mono ? c - 4 : radius(), here ? big : max(1, big / 2),
                here ? WHITE : band, 0);
        }
    }

    // ---- title -----------------------------------------------------------

    // As wrap() measures a title in its smallest font.
    (:lowMem) function titleFits(dc as Dc, text as String) as Boolean {
        var h = dc.getFontHeight(Graphics.FONT_XTINY);
        return wrap(dc, text, Graphics.FONT_XTINY, px(0.175) - h / 2, h, 1, 100, 1000, false) != null;
    }

    (:fullUi) function titleFits(dc as Dc, text as String) as Boolean {
        if (mono) { return beside(dc, text); }
        var h = dc.getFontHeight(Graphics.FONT_XTINY);
        return wrap(dc, text, Graphics.FONT_XTINY, px(0.175) - h / 2, h, 1, 100, 1000, false) != null;
    }

    /** Same height on every screen. Returns where the body may start. */
    function title(dc as Dc, text as String, color as Number) as Number {
        var font = s > 218 ? Graphics.FONT_TINY : Graphics.FONT_XTINY;
        var y = px(0.175);
        var x = c;
        var width;
        if (mono && sub != null) {
            // Left of the window.
            y = sub.y + sub.height * 7 / 10;
            width = besideWidth();
            x = c - widthAt(y - 8, y + 8) / 2 + width / 2;
            font = Graphics.FONT_XTINY;
        } else {
            width = widthAt(y - dc.getFontHeight(font) / 3, y + dc.getFontHeight(font) / 3);
        }
        if (dc.getTextWidthInPixels(text, font) > width) { font = Graphics.FONT_XTINY; }
        var h = dc.getFontHeight(font);
        var lines = mono && sub != null ? besideLines(dc, text, font, width)
            : wrap(dc, text, font, y - h / 2, h, 1, 100, 1000, true) as Array;
        paint(dc, color);
        var top = y - lines.size() * h / 2;
        for (var i = 0; i < lines.size(); i += 1) {
            dc.drawText(x, top + i * h, font, lines[i] as String, Graphics.TEXT_JUSTIFY_CENTER);
        }
        return mono && sub != null ? sub.y + sub.height + 7 : y + h / 2;
    }

    // Two even lines: "AI not / set up", not "AI not set / up".
    (:fullUi)
    function besideLines(dc as Dc, text as String, font as Graphics.FontDefinition, width as Number) as Array {
        var lines = split(dc, text, font, width, 2);
        for (var percent = 85; lines.size() > 1 && percent >= 55; percent -= 10) {
            var narrow = width * percent / 100;
            var even = split(dc, text, font, narrow, 2);
            if (even.size() > 1 && dc.getTextWidthInPixels(even[1] as String, font) <= narrow) { lines = even; }
        }
        return lines;
    }

    (:lowMem) function besideLines(dc as Dc, text as String, font as Graphics.FontDefinition, width as Number) as Array { return []; }

    // The bezel of the window covers about 14 px more to each side.
    (:fullUi) function besideWidth() as Number {
        var y = sub.y + sub.height * 7 / 10;
        return sub.x - 14 - (c - widthAt(y - 8, y + 8) / 2);
    }

    (:lowMem) function besideWidth() as Number { return 0; }

    /** Whether a text fits, on two lines at most, left of the window. */
    (:fullUi) function beside(dc as Dc, text as String) as Boolean {
        var width = besideWidth();
        var lines = split(dc, text, Graphics.FONT_XTINY, width, 2);
        return dc.getTextWidthInPixels(lines[lines.size() - 1] as String, Graphics.FONT_XTINY) <= width;
    }
    (:lowMem) function beside(dc as Dc, text as String) as Boolean { return false; }

    // ---- text ------------------------------------------------------------

    /** Lines no wider than one width, for places that are not the circle. */
    function split(dc as Dc, text as String, font as Graphics.FontDefinition, width as Number, maxLines as Number) as Array {
        var out = [];
        while (out.size() < maxLines - 1 && dc.getTextWidthInPixels(text, font) > width) {
            var n = fit(dc, text, font, width);
            if (n == 0) { break; }
            out.add(text.substring(0, n));
            text = after(text, n);
        }
        out.add(text);
        return out;
    }

    /**
     * Characters of the longest start of text that fits and ends at a space.
     * A text without spaces (an address) may also break after "." or "/".
     */
    function fit(dc as Dc, text as String, font as Graphics.FontDefinition, width as Number) as Number {
        var best = 0;
        var space = text.find(" ");
        // find() is native: a loop over the characters trips the fr55 watchdog.
        if (space != null) {
            var n = space;
            while (dc.getTextWidthInPixels(text.substring(0, n), font) <= width) {
                best = n;
                var next = text.substring(n + 1, text.length()).find(" ");
                if (next == null) { break; }
                n += 1 + next;
            }
            return best;
        }
        for (var i = 1; i < text.length(); i += 1) {
            var before = text.substring(i - 1, i);
            if (before.equals(".") || before.equals("/")) {
                if (dc.getTextWidthInPixels(text.substring(0, i), font) > width) { break; }
                best = i;
            }
        }
        return best;
    }

    function after(text as String, n as Number) as String {
        var rest = text.substring(n, text.length());
        return rest.length() > 0 && rest.substring(0, 1).equals(" ")
            ? rest.substring(1, rest.length()) : rest;
    }

    /**
     * Wrap inside the circle: line i starts at y + (i % per) * lh.
     * null when the text does not fit, unless cut adds an ellipsis.
     */
    function wrap(dc as Dc, text as String, font as Graphics.FontDefinition, y as Number, lh as Number,
            maxLines as Number, percent as Number, per as Number, cut as Boolean) as Array or Null {
        var out = [];
        while (text.length() > 0) {
            var top = y + (out.size() % per) * lh;
            var width = widthAt(top + lh / 6, top + lh * 5 / 6) * percent / 100;
            // No line holds 200 characters, and the width of thousands overflows.
            if (text.length() < 200 && dc.getTextWidthInPixels(text, font) <= width) {
                out.add(text);
                break;
            }
            var last = out.size() >= maxLines - 1;
            var n = last ? 0 : fit(dc, text, font, width);
            if (n == 0 && cut && !last) {
                // A word wider than the line: split it, the rest still follows.
                n = 1;
                while (n < text.length() && dc.getTextWidthInPixels(text.substring(0, n + 1), font) <= width) { n += 1; }
            }
            if (n == 0) {
                if (!cut) { return null; }
                // Only now an ellipsis, after a whole word where there is one.
                var room = width - dc.getTextWidthInPixels("...", font);
                n = fit(dc, text, font, room);
                if (n == 0) {
                    n = text.length();
                    while (n > 1 && dc.getTextWidthInPixels(text.substring(0, n), font) > room) { n -= 1; }
                }
                out.add(text.substring(0, n) + "...");
                break;
            }
            out.add(text.substring(0, n));
            text = after(text, n);
        }
        return out;
    }

    // ---- hero ------------------------------------------------------------

    function unitFont(dc as Dc, font as Graphics.FontDefinition) as Graphics.FontDefinition {
        var a = Graphics.getFontAscent(font);
        for (var f = Graphics.FONT_SMALL as Number; f > 0; f -= 1) {
            if (a * 10 >= Graphics.getFontAscent(f as Graphics.FontDefinition) * 19) { return f as Graphics.FontDefinition; }
        }
        return Graphics.FONT_XTINY;
    }

    // Digits sit on the baseline with room above them inside the ascent.
    function heroHeight(font as Graphics.FontDefinition) as Number {
        var a = Graphics.getFontAscent(font);
        return (font as Number) >= (Graphics.FONT_NUMBER_MILD as Number) ? a * 3 / 4 : a;
    }

    /** Draws when y is not null. Returns the width. */
    function hero(dc as Dc, parts as Array, font as Graphics.FontDefinition, x as Number, y as Number or Null,
            color as Number, unitColor as Number) as Number {
        var uf = unitFont(dc, font);
        var gap = px(0.012);
        var group = px(0.045);
        var base = y == null ? 0 : y + heroHeight(font);
        var w = 0;
        for (var i = 0; i < parts.size(); i += 2) {
            var number = parts[i] as String;
            var unit = parts[i + 1] as String;
            if (i > 0) { w += group; }
            if (y != null) {
                paint(dc, color);
                dc.drawText(x + w, base - Graphics.getFontAscent(font), font, number, Graphics.TEXT_JUSTIFY_LEFT);
            }
            w += dc.getTextWidthInPixels(number, font);
            if (unit.length() > 0) {
                w += gap;
                if (y != null) {
                    paint(dc, unitColor);
                    dc.drawText(x + w, base - Graphics.getFontAscent(uf), uf, unit, Graphics.TEXT_JUSTIFY_LEFT);
                }
                w += dc.getTextWidthInPixels(unit, uf);
            }
        }
        return w;
    }

    // ---- stack -----------------------------------------------------------

    /**
     * The one way text gets on the screen: centred between top and bottom,
     * every line inside the circle. Smaller fonts first, then optional items
     * go, and only then an ellipsis. Returns the y of the first block item.
     */
    function stack(dc as Dc, items as Array, top as Number, bottom as Number) as Number {
        // Only under a title or the window: at the pole the top is the narrow part.
        var most = top > s / 6 ? 8 : 2;
        while (true) {
            // No further than the largest font has to go.
            var deepest = 0;
            for (var i = 0; i < items.size(); i += 1) {
                var item = items[i] as Array;
                if (!(item[0] instanceof Number)) { deepest = max(deepest, item[1]); }
            }
            for (var k = 0; k <= min(deepest, 9); k += 1) {
                // Centred, or else from the top, where the lower lines are wider.
                for (var lean = 2; lean <= most; lean += 6) {
                    var got = layout(dc, items, k, top, bottom, lean, false);
                    if (got != null) { return draw(dc, items, evener(dc, items, got, top, bottom)); }
                }
            }
            var drop = items.size() - 1;
            while (drop >= 0 && (items[drop] as Array).size() < 5) { drop -= 1; }
            if (drop < 0) { break; }
            items.remove(items[drop]);
        }
        var got = layout(dc, items, 9, top, bottom, most, true);
        return draw(dc, items, got as Array);
    }

    // A single word alone on a third line: one size smaller, if that cures it.
    (:fullUi)
    function evener(dc as Dc, items as Array, got as Array, top as Number, bottom as Number) as Array {
        if (!widow(got[2] as Array)) { return got; }
        var next = layout(dc, items, (got[1] as Number) + 1, top, bottom, 2, false);
        return next != null && !widow(next[2] as Array) ? next : got;
    }

    (:lowMem) function evener(dc as Dc, items as Array, got as Array, top as Number, bottom as Number) as Array { return got; }

    (:fullUi)
    function widow(rows as Array) as Boolean {
        for (var i = 0; i < rows.size(); i += 1) {
            var lines = rows[i];
            if (lines instanceof Array && (lines as Array).size() > 2
                    && ((lines as Array)[(lines as Array).size() - 1] as String).find(" ") == null) {
                return true;
            }
        }
        return false;
    }

    // Under the big number, so that the words do not hang on its digits.
    function heroGap() as Number { return px(0.035); }

    // The hero number shrinks a third as fast as the words around it: on the
    // fr55 one step down is from 63 px of ascent to 29.
    function shrunk(item as Array, k as Number) as Graphics.FontDefinition {
        return max(0, item[1] - (item[0] instanceof Array ? k / 3 : k)) as Graphics.FontDefinition;
    }

    /** [y, k, rows] with rows[i] = lines, font or height of item i. */
    function layout(dc as Dc, items as Array, k as Number, top as Number, bottom as Number,
            lean as Number, cut as Boolean) as Array or Null {
        var band = bottom - top;
        var gap = px(0.012);
        var limit = 20;
        var total = 0;
        for (var i = 0; i < items.size(); i += 1) {
            var item = items[i] as Array;
            var content = item[0];
            var font = shrunk(item, k);
            // A guess at the lines, or the first try starts too low to fit a long text.
            total += content instanceof Number ? content
                : content instanceof Array ? heroHeight(font) + heroGap()
                : dc.getFontHeight(font) * min(item[3],
                    1 + dc.getTextWidthInPixels(content, font) * 10 / (textRadius() * 18)) + gap;
        }
        while (true) {
            var y0 = 0;
            var rows = [];
            for (var pass = 0; pass < 3; pass += 1) {
                y0 = top + max(0, (band - total) / lean);
                var y = y0;
                rows = [];
                for (var i = 0; i < items.size(); i += 1) {
                    var item = items[i] as Array;
                    var content = item[0];
                    var font = shrunk(item, k);
                    if (content instanceof Number) {
                        rows.add(null);
                        y += content;
                    } else if (content instanceof Array) {
                        var h = heroHeight(font);
                        // A third of the screen, and whole.
                        if (!cut && (h > s / 3
                                || hero(dc, content, font, 0, null, 0, 0) > widthAt(y, y + h))) {
                            return null;
                        }
                        rows.add(font);
                        y += h + heroGap();
                    } else {
                        var lh = dc.getFontHeight(font);
                        var most = min(item[3], limit);
                        var lines = wrap(dc, content, font, y, lh, most, 100, 1000, cut);
                        if (lines == null) { return null; }
                        rows.add(lines);
                        y += lines.size() * lh + gap;
                    }
                }
                if (y - y0 == total) { break; }
                total = y - y0;
            }
            if (total - gap <= band) { return [y0, k, rows]; }
            if (!cut) { return null; }
            if (limit <= 1) { return [y0, k, rows]; }
            limit = limit > 8 ? 8 : limit - 1;
        }
        return null;
    }

    function draw(dc as Dc, items as Array, got as Array) as Number {
        var y = got[0] as Number;
        var k = got[1] as Number;
        var rows = got[2] as Array;
        var block = -1;
        for (var i = 0; i < items.size(); i += 1) {
            var item = items[i] as Array;
            var content = item[0];
            var font = shrunk(item, k);
            if (content instanceof Number) {
                if (block < 0) { block = y; }
                y += content;
                continue;
            }
            if (content instanceof Array) {
                var w = hero(dc, content, font, 0, null, 0, 0);
                hero(dc, content, font, c - w / 2, y, item[2], item[3]);
                y += heroHeight(font) + heroGap();
                continue;
            }
            var lines = rows[i] as Array;
            var lh = dc.getFontHeight(font);
            // Narrower while it stays as few lines, so no word is left alone.
            for (var percent = 85; lines.size() > 1 && percent >= 65; percent -= 10) {
                var even = wrap(dc, content, font, y, lh, lines.size(), percent, 1000, false);
                if (even == null) { break; }
                lines = even;
            }
            paint(dc, item[2]);
            for (var j = 0; j < lines.size(); j += 1) {
                dc.drawText(c, y, font, lines[j] as String, Graphics.TEXT_JUSTIFY_CENTER);
                y += lh;
            }
            y += px(0.012);
        }
        return block;
    }
}
