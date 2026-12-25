import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

class TrainBudDelegate extends WatchUi.BehaviorDelegate {

    function initialize() {
        BehaviorDelegate.initialize();
    }

    // -------------------------------------------------------------------------
    // Back / Menu
    // -------------------------------------------------------------------------

    function onBack() as Boolean {
        var app = Application.getApp() as TrainBudApp;
        var promptStatus = app.getPromptStatus();

        if (backFromToday(app)) { return true; }

        // Back from prompt result / error → return to Ask AI menu.
        //
        // This compared getCardIndex(), a position, with Cards.ASK_AI, which
        // became the string "ask" when cards turned into ids. A Number never
        // equals a String, so the test was always false and BACK on an answer
        // left the widget instead of returning to the menu.
        if (app.currentCardId().equals(Cards.ASK_AI) && !promptStatus.equals("idle")) {
            app.clearPrompt();
            WatchUi.requestUpdate();
            return true;
        }

        return false;
    }

    // -------------------------------------------------------------------------
    // Tap / Select — primary action
    // -------------------------------------------------------------------------

    function onTap(clickEvent as WatchUi.ClickEvent) as Boolean {
        handleSelect();
        return true;
    }

    function onSelect() as Boolean {
        handleSelect();
        return true;
    }

    private function handleSelect() as Void {
        var app    = Application.getApp() as TrainBudApp;

        // In a -Screens build every key is "next screen". The normal actions
        // would fire requests at a server that is not there and leave the tour
        // stuck on an error state of its own making.
        if (ScreenTour.isActive()) {
            ScreenTour.step(app, true);
            WatchUi.requestUpdate();
            return;
        }

        var status = app.getStatus();
        var cardId = app.currentCardId();

        // Pairing screens
        if (status.equals("pairing_error") || status.equals("config")) {
            var serverUrl = app.getServerUrl();
            if (serverUrl != null) {
                app.startPairing(serverUrl);
            } else {
                app.fetchSummary();
            }
            return;
        }

        if (status.equals("error")) {
            app.fetchSummary();
            return;
        }

        // Ask AI card
        if (cardId.equals(Cards.ASK_AI)) {
            // Without a key or budget there is nothing to press: UP/DOWN moves on.
            if (!app.isAiConfigured() || app.isBudgetExceeded()) { return; }

            var promptStatus = app.getPromptStatus();
            if (promptStatus.equals("idle")) {
                app.startChoosing();
            } else if (promptStatus.equals("choose") || promptStatus.equals("error")) {
                app.submitSelectedPrompt();
            } else if (promptStatus.equals("done")) {
                app.nextPromptPage();
            }
            WatchUi.requestUpdate();
            return;
        }

        if (cardId.equals(Cards.TODAY) && (status.equals("ready") || status.equals("stale"))
                && selectOnToday(app)) {
            return;
        }

        // Normal cards — navigate forward
        if (status.equals("ready") || status.equals("stale")) {
            app.nextCard();
            WatchUi.requestUpdate();
        }
    }

    // Out of a finding's detail, one level at a time: the confirm returns to
    // the detail, the detail to the card.
    (:fullUi)
    private function backFromToday(app as TrainBudApp) as Boolean {
        var todayMode = app.getTodayMode();
        if (todayMode.equals("none")) { return false; }
        if (todayMode.equals("confirm")) {
            app.cancelMute();
        } else if (!todayMode.equals("muting")) {
            app.closeFindingDetail();
        }
        WatchUi.requestUpdate();
        return true;
    }

    /** True when START on the Today card was used by the finding detail. */
    (:fullUi)
    private function selectOnToday(app as TrainBudApp) as Boolean {
        var mode = app.getTodayMode();
        if (mode.equals("detail"))     { app.askToMute(); WatchUi.requestUpdate(); return true; }
        if (mode.equals("confirm"))    { app.submitMute(); return true; }
        if (mode.equals("muting"))     { return true; }
        // The failure screen says "Tap to retry", so a tap retries; BACK is
        // the way out.
        if (mode.equals("mute_error")) { app.submitMute(); return true; }
        if (app.canExplainFindings()) {
            app.openFindingDetail();
            WatchUi.requestUpdate();
            return true;
        }
        return false;
    }

    // The Forerunner 55 build has no finding detail -- see canExplainFindings.
    (:lowMem) private function backFromToday(app as TrainBudApp) as Boolean { return false; }
    (:lowMem) private function selectOnToday(app as TrainBudApp) as Boolean { return false; }
    (:lowMem) private function stepToday(app as TrainBudApp, forward as Boolean) as Boolean { return false; }

    /**
     * Paging and swiping while a finding is open.
     *
     * Returns true when the gesture was used here. In the detail it moves
     * between findings; on the confirm it cancels, because a page press is not
     * a "yes"; while muting or on the error it is swallowed so the carousel does
     * not move underneath a screen that is still up.
     */
    (:fullUi)
    private function stepToday(app as TrainBudApp, forward as Boolean) as Boolean {
        var mode = app.getTodayMode();
        if (mode.equals("none")) { return false; }
        if (mode.equals("detail")) {
            app.stepFinding(forward);
        } else if (mode.equals("confirm")) {
            app.cancelMute();
        }
        WatchUi.requestUpdate();
        return true;
    }

    // -------------------------------------------------------------------------
    // Buttons
    //
    // BehaviorDelegate maps the DOWN and UP keys to these on every device, and
    // neither was implemented: on the five products in the manifest with no
    // touch screen -- fr55, fr745 and the three Instinct 3 variants -- the
    // carousel could only ever move forwards, one START press at a time, and
    // the Ask menu could not be scrolled at all. Everything below mirrors
    // onSwipe: DOWN behaves as a left swipe, UP as a right swipe.
    // -------------------------------------------------------------------------

    function onNextPage() as Boolean {
        return step(true);
    }

    function onPreviousPage() as Boolean {
        return step(false);
    }

    private function step(forward as Boolean) as Boolean {
        var app = Application.getApp() as TrainBudApp;

        if (ScreenTour.isActive()) {
            ScreenTour.step(app, forward);
            WatchUi.requestUpdate();
            return true;
        }

        if (stepToday(app, forward)) { return true; }

        if (app.currentCardId().equals(Cards.ASK_AI)) {
            var promptStatus = app.getPromptStatus();

            if (promptStatus.equals("choose")) {
                if (forward) { app.nextAskMenuItem(); } else { app.prevAskMenuItem(); }
                WatchUi.requestUpdate();
                return true;
            }

            if (promptStatus.equals("done")) {
                if (forward) {
                    app.nextPromptPage();
                } else if (app.getPromptPageIndex() > 0) {
                    app.prevPromptPage();
                } else {
                    app.clearPrompt();
                }
                WatchUi.requestUpdate();
                return true;
            }

            // The cover pages like any card; thinking and failures hold still.
            if (!promptStatus.equals("idle")) { return true; }
        }

        var status = app.getStatus();
        if (status.equals("ready") || status.equals("stale")) {
            if (forward) { app.nextCard(); } else { app.prevCard(); }
            WatchUi.requestUpdate();
            return true;
        }

        // Not on a card yet: a page press on an error or setup screen is a
        // retry, the same as a tap. Without this the only way off those screens
        // on a button watch was START, which is not what a stuck user presses.
        if (status.equals("error") || status.equals("config")
            || status.equals("pairing_error")) {
            handleSelect();
            return true;
        }

        return false;
    }

    // -------------------------------------------------------------------------
    // Swipe
    // -------------------------------------------------------------------------

    // Left and up go forward. Returning true keeps the behaviour from firing twice.
    function onSwipe(swipeEvent as WatchUi.SwipeEvent) as Boolean {
        var direction = swipeEvent.getDirection();
        step(direction == WatchUi.SWIPE_LEFT || direction == WatchUi.SWIPE_UP);
        return true;
    }
}
