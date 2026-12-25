import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Timer;
import Toybox.WatchUi;

// Decides which screen draws. The screens are in CardScreens, AskScreens and
// Notices; the drawing kit is Ui.
class TrainBudView extends WatchUi.View {

    (:fullUi) private var _shown as String = "";
    (:fullUi) private var _slideTimer as Timer.Timer or Null = null;
    (:fullUi) private var _slideStep as Number = 0;

    function initialize() {
        View.initialize();
    }

    function onShow() as Void {
        var app = Application.getApp() as TrainBudApp;

        // A -Screens build fetches nothing: there may be no server.
        if (ScreenTour.isActive()) {
            ScreenTour.enter(app);
            return;
        }

        app.fetchSummary();
    }

    function onHide() as Void {
        stopSlide();
    }

    function onUpdate(dc as Dc) as Void {
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();
        Ui.setup(dc);
        drawScreen(dc, Application.getApp() as TrainBudApp);

        // The tour's own counter: says which state a capture really shows.
        if (ScreenTour.isActive() && ScreenTour.labelVisible()) {
            dc.setColor(Graphics.COLOR_BLUE, Graphics.COLOR_TRANSPARENT);
            dc.drawText(dc.getWidth() / 2, 2, Graphics.FONT_XTINY,
                (ScreenTour.index() + 1) + "/" + ScreenTour.count(), Graphics.TEXT_JUSTIFY_CENTER);
        }
    }

    private function drawScreen(dc as Dc, app as TrainBudApp) as Void {
        var status = app.getStatus();

        if (status.equals("pairing_request") || status.equals("loading")) {
            Notices.message(dc, CardScreens.text(Rez.Strings.Loading));
        } else if (status.equals("pairing")) {
            Notices.pairing(dc, app);
        } else if (status.equals("pairing_error")) {
            Notices.failure(dc, app, app.getPairFailClass(), app.getPairErrorCode());
        } else if (status.equals("config")) {
            Notices.setup(dc);
        } else if (status.equals("error")) {
            Notices.failure(dc, app, app.getSummaryFailClass(), app.getSummaryErrorCode());
        } else {
            var id = app.currentCardId();
            slideIn(id);
            if (id.equals(Cards.ASK_AI)) {
                AskScreens.draw(dc, app);
            } else if (!id.equals(Cards.TODAY) || !drawTodayOverlay(dc, app)) {
                CardScreens.draw(dc, app, id);
            }
        }
    }

    (:fullUi)
    private function drawTodayOverlay(dc as Dc, app as TrainBudApp) as Boolean {
        var mode = app.getTodayMode();
        if (mode.equals("detail")) {
            CardScreens.findingDetail(dc, app);
        } else if (mode.equals("confirm")) {
            CardScreens.muteConfirm(dc, app);
        } else if (mode.equals("muting")) {
            Notices.message(dc, CardScreens.text(Rez.Strings.Muting));
        } else if (mode.equals("mute_error")) {
            Notices.failure(dc, app, app.getMuteFailClass(), app.getMuteErrorCode());
        } else {
            return false;
        }
        return true;
    }

    // The Forerunner 55 build has no finding detail -- see monkey.jungle.
    (:lowMem) private function drawTodayOverlay(dc as Dc, app as TrainBudApp) as Boolean { return false; }

    // Today's dot slides from 12 o'clock to its place when a card opens.
    (:fullUi)
    private function slideIn(id as String) as Void {
        if (id.equals(_shown) || ScreenTour.isActive()) { return; }
        _shown = id;
        stopSlide();
        _slideStep = 0;
        Ui.slide = 0.0;
        _slideTimer = new Timer.Timer();
        _slideTimer.start(method(:onSlide), 50, true);
    }

    (:lowMem) private function slideIn(id as String) as Void {}

    (:fullUi)
    function onSlide() as Void {
        _slideStep += 1;
        var left = 1.0 - _slideStep / 6.0;
        Ui.slide = 1.0 - left * left;
        if (_slideStep >= 6) { stopSlide(); }
        WatchUi.requestUpdate();
    }

    (:lowMem) private function stopSlide() as Void {}

    (:fullUi)
    private function stopSlide() as Void {
        var timer = _slideTimer;
        if (timer != null) {
            timer.stop();
            _slideTimer = null;
        }
        Ui.slide = 1.0;
    }
}
