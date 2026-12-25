import Toybox.Application;
import Toybox.Application.Properties;
import Toybox.Application.Storage;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// How a request failed is classified in Fail.mc, shared by every request path.
// It lived here as `PairFail`, on the pairing flow alone, and the summary and
// prompt paths each went on to invent their own vocabulary -- which is how a
// dead tunnel came to be reported to the user as "AI unavailable".

class TrainBudApp extends Application.AppBase {

    // Storage keys
    const STORAGE_SUMMARY_KEY    = "summary";
    const STORAGE_UPDATED_AT_KEY = "updated_at";
    const STORAGE_CACHED_AT_KEY  = "cached_at";
    const STORAGE_API_KEY        = "api_key";
    const STORAGE_SERVER_URL     = "server_url";

    // Carousel layout lives in Cards.mc — see that module for the card order.
    // The carousel is whatever the server says it is, defaulting to the
    // shipping order. See Cards.mc: a card is an id, not a position, because
    // the user can now hide and reorder them and a position renumbers itself
    // the moment one disappears.
    // Built on first use by cardOrder(), never here. A field initializer that
    // reaches into another module runs in the glance build scope too, where
    // Cards does not exist -- see cardOrder() for what that cost.
    private var _cardOrder as Array<String> or Null = null;

    const FETCH_TIMEOUT_MS  = 10000;

    // Below this total, the watch asks /api/watch for the lean payload. The
    // Forerunner 55 widget reports 61 KB; every other product in the manifest
    // has at least 128 KB.
    const LITE_MEMORY_BYTES = 100000;
    const PAIR_POLL_MS      = 5000;
    const PROMPT_POLL_MS    = 3000;
    const PROMPT_TIMEOUT_MS = 30000;

    // Preset prompts (must match AskPrompt* strings)
    const PROMPT_COUNT = 5;

    // Stamped into pairing telemetry so the server log names the exact binary
    // that is running. Guessing which build the simulator had loaded wasted
    // several cycles.
    const BUILD_ID = "2.1.0";

    // Console tracing. The simulator's CIQ_LOG.YML records crashes only, but
    // System.println goes to the monkeydo console, which nobody had been
    // reading — a day was spent inferring control flow from server traffic that
    // this would have shown directly. Flip to false for the store build; see
    // the debug checklist in ciq/STORE-LISTING.md.
    const DEBUG_LOG = false;

    // Sent on every request. The ngrok free tier answers any GET whose
    // User-Agent looks like a browser with an HTML interstitial under a 200,
    // and Connect IQ's User-Agent is "Mozilla/5.0" and cannot be changed. The
    // watch then reports -400 INVALID_HTTP_BODY_IN_NETWORK_RESPONSE, the
    // request never reaches the server, and the server log shows nothing --
    // which reads exactly like a watch that sent nothing at all. POSTs are not
    // intercepted, which is why pairing could fetch a code but never poll for
    // its status, and why the summary fetch failed the same silent way.
    // Meaningless to any other host, so it costs nothing to always send it.
    const SKIP_INTERSTITIAL = "1";

    private var _summary    as Dictionary or Null = null;
    private var _status     as String = "idle";
    private var _cardIndex  as Number = 0;
    private var _updatedAt  as String or Null = null;
    private var _cachedAt   as Number or Null = null;

    // Pairing state
    // Last transport/HTTP code from a failed pairing attempt. Without this every
    // failure rendered the same "Pairing failed" screen, so a phone that was not
    // connected looked identical to a server that was down.
    private var _pairErrorCode as Number or Null = null;
    private var _pairFailClass as Number = Fail.UNREACHABLE;

    // Why the summary fetch failed. Every failure drew "Could not reach
    // TrainBud", which is a specific claim and was frequently false: a 401 from
    // a server whose API key had been rotated was reached perfectly well and
    // needs the watch paired again, not a network fixed.
    private var _summaryErrorCode as Number or Null = null;
    private var _summaryFailClass as Number = Fail.NONE;

    // First slice of the response body when pairing fails with a 2xx. A 200 with
    // an unexpected body means something answered that is not our server — a
    // proxy, a captive portal, or an error page — and the only way to identify
    // it from the wrist is to show what actually came back.
    private var _pairErrorBody as String or Null = null;

    // Poll telemetry, surfaced on the pairing screen so a silently failing poll
    // is visible rather than looking like "not approved yet".
    // Attempts counts calls to pollPairStatus; count counts callbacks that came
    // back. Only one counter existed, on the callback, so "the poll function
    // never ran" and "it ran and was discarded on the device" were the same
    // reading — which is most of why this bug survived a day of work.
    private var _pairPollAttempts as Number = 0;
    private var _pairPollCount as Number = 0;
    private var _pairRequestCount as Number = 0;
    private var _pairPollCode  as Number or Null = null;

    private var _pairCode      as String or Null = null;
    private var _pairExpiresAt as Number or Null = null;
    private var _pairTimer     as Timer.Timer or Null = null;
    private var _pairTtl       as Number = 300;
    private var _promptTicks   as Number = 0;

    // Prompt state
    private var _promptJobId      as String or Null = null;
    private var _promptResult     as String or Null = null;
    private var _promptStatus     as String = "idle";
    private var _promptTimer      as Timer.Timer or Null = null;
    private var _promptTimeoutTimer as Timer.Timer or Null = null;
    private var _promptPageIndex  as Number = 0;
    private var _promptPageCount  as Number = 0;

    // Why the last prompt failed, as the server described it.
    //
    // The server puts a real reason in the job record -- on this install, every
    // prompt ever submitted failed with "ANTHROPIC_API_KEY not configured" --
    // and the watch read only the status field and drew "AI unavailable". The
    // one fact that would have told the user what to do was on the wire and
    // thrown away, which is exactly what the single "Pairing failed" screen did.
    private var _promptError as String or Null = null;

    // Set only when the prompt failed in transport rather than in the model.
    //
    // These are different failures and they were drawn identically. A dead
    // tunnel answers an HTML error page, Connect IQ cannot parse it as JSON and
    // returns -400, and the Ask card printed "AI unavailable / HTTP -400" --
    // blaming the one component that was never even asked. When this is set,
    // the screen names the request failure instead; when it is Fail.NONE, the
    // AI really was reached and really did fail, and _promptError says why.
    private var _promptFailClass as Number = Fail.NONE;
    private var _promptErrorCode as Number or Null = null;

    // Consecutive failed status polls. One dropped response over Bluetooth is
    // normal and must not kill a job that is running fine; a poll that fails
    // every time is the silent-callback trap, where the screen sat on "Asking
    // AI..." until the timeout and then said "Timed out", naming nothing.
    private var _promptPollFailures as Number = 0;
    private const PROMPT_POLL_FAIL_LIMIT = 3;

    // Ask AI menu state
    private var _askMenuIndex     as Number = 0;

    private var _fetchTimer as Timer.Timer or Null = null;

    // Finding detail on the Today card (2.1.0): "none", "detail" (the rule the
    // finding fired on), "confirm" (mute 3 days?), "muting", "mute_error".
    // Plain values only -- field initializers run in the glance scope too.
    private var _todayMode     as String = "none";
    private var _findingIndex  as Number = 0;
    private var _muteFailClass as Number = Fail.NONE;
    private var _muteErrorCode as Number or Null = null;

    function initialize() {
        AppBase.initialize();
    }

    function onStart(state as Dictionary or Null) as Void {
    }

    function onStop(state as Dictionary or Null) as Void {
        stopFetchTimer();
        stopPairTimer();
        stopPromptTimers();
    }

    function getInitialView() {
        return [ new TrainBudView(), new TrainBudDelegate() ];
    }

    // From API level 4.0.0 an app without a glance view does not appear in the
    // device's glance list at all. The view reads the cached summary directly
    // from storage so the glance scope stays small — see TrainBudGlanceView.
    (:glance)
    function getGlanceView() {
        return [ new TrainBudGlanceView() ];
    }

    // -------------------------------------------------------------------------
    // Accessors
    // -------------------------------------------------------------------------

    function getSummary() as Dictionary or Null { return _summary; }
    function getStatus()  as String             { return _status; }
    function getCardIndex() as Number           { return _cardIndex; }
    function getUpdatedAt() as String or Null   { return _updatedAt; }
    function getCachedAt()  as Number or Null   { return _cachedAt; }
    function getCardCount() as Number           { return cardOrder().size(); }
    function getCardOrder() as Array<String>    { return cardOrder(); }

    //
    // The carousel order, built on first use.
    //
    // The system instantiates this class to ask it for getGlanceView(), so
    // every field initializer on it runs inside the glance build scope -- and
    // Cards is not in that scope. `= Cards.defaultOrder()` on the field killed
    // the glance with "Illegal Access (Out of Bounds) - Failed invoking
    // <symbol>" before onUpdate was ever reached, which on the watch is the
    // app icon with an empty strip beside it. It shipped that way from the
    // commit that added the glance, because nothing in the widget notices --
    // the widget scope has Cards and draws fine.
    //
    // Nothing on the glance path calls this. Keep it that way.
    //
    private function cardOrder() as Array<String> {
        if (_cardOrder == null) {
            _cardOrder = Cards.defaultOrder();
        }
        return _cardOrder as Array<String>;
    }

    /** The id of the card at a position, or the Today card if out of range. */
    function getCardId(index as Number) as String {
        var order = cardOrder();
        if (index < 0 || index >= order.size()) { return Cards.TODAY; }
        return order[index] as String;
    }

    /** The id currently on screen. */
    function currentCardId() as String { return getCardId(_cardIndex); }

    function setPairCode(code as String or Null) as Void { _pairCode = code; }
    function getPairCode() as String or Null             { return _pairCode; }
    function getPairExpiresAt() as Number or Null        { return _pairExpiresAt; }
    function getPairTtl() as Number                      { return _pairTtl; }
    function getPromptTicks() as Number                  { return _promptTicks; }

    function getPromptStatus()    as String             { return _promptStatus; }
    function getPromptError()     as String or Null     { return _promptError; }

    /** Fail.NONE when the AI itself failed and _promptError says why; a Fail
        class when the request never got far enough to ask it anything. */
    function getPromptFailClass() as Number             { return _promptFailClass; }
    function getPromptErrorCode() as Number or Null     { return _promptErrorCode; }

    function getSummaryFailClass() as Number            { return _summaryFailClass; }
    function getSummaryErrorCode() as Number or Null    { return _summaryErrorCode; }

    /** Whether the server has an AI key at all.
     *
     *  Absent from summaries produced by a server older than 1.3.1, and from
     *  any cached before this field existed. Missing is treated as configured,
     *  so an old server keeps its previous behaviour rather than being reported
     *  as unconfigured on no evidence.
     */
    function isAiConfigured() as Boolean {
        if (_summary == null) { return true; }
        var flag = _summary.get("ai_configured");
        if (flag == null || !(flag instanceof Boolean)) { return true; }
        return flag as Boolean;
    }
    function getPromptResult()    as String or Null     { return _promptResult; }
    function getPromptPageIndex() as Number             { return _promptPageIndex; }
    function getPromptPageCount() as Number             { return _promptPageCount; }
    function getAskMenuIndex()    as Number             { return _askMenuIndex; }

    function setStatus(status as String) as Void  { _status = status; }
    function setSummary(data as Dictionary or Null) as Void {
        _summary = data;
        adoptCardOrder(data);

        // A new summary can carry fewer prompts than the last one, which would
        // leave the menu cursor pointing past the end of the array.
        if (_askMenuIndex >= getPromptCount()) {
            _askMenuIndex = 0;
        }

        // The order can shrink -- the user hid a card while this watch was
        // showing it. Left alone the cursor points past the end and the next
        // draw is a blank screen.
        if (_cardIndex >= cardOrder().size()) {
            _cardIndex = 0;
        }

        // The same for the finding being explained: a new summary can carry
        // fewer findings, or none once one has been muted.
        var count = getFindings().size();
        if (_findingIndex >= count) { _findingIndex = 0; }
        if (count == 0 && (_todayMode.equals("detail") || _todayMode.equals("confirm"))) {
            _todayMode = "none";
        }
    }

    //
    // Take the carousel from the payload, if it brought one.
    //
    // Three ways this can be absent or wrong, and all three end at the default
    // order rather than at an empty carousel:
    //   * an older server sends no `display` at all;
    //   * a newer server names a card this build cannot draw, which would
    //     otherwise reserve a slot that renders blank -- indistinguishable from
    //     a crash on a wrist;
    //   * every id is unknown, leaving nothing to show.
    //
    private function adoptCardOrder(data as Dictionary or Null) as Void {
        if (data == null) { return; }

        var display = data.get("display");
        if (display == null || !(display instanceof Dictionary)) { return; }

        var cards = Cards.sanitize((display as Dictionary).get("cards"));
        if (cards.size() > 0) {
            _cardOrder = cards;
        }
    }

    /**
     * The state the server graded a metric as: "good", "caution", "hard" or
     * "unknown". Null on a server too old to send them, which the view draws
     * ungraded rather than guessing at a threshold of its own.
     */
    function getState(key as String) as String or Null {
        if (_summary == null) { return null; }
        var states = (_summary as Dictionary).get("states");
        if (states == null || !(states instanceof Dictionary)) { return null; }
        var value = (states as Dictionary).get(key);
        return (value != null && value instanceof String) ? value as String : null;
    }

    /** "none", "notice" or "warn" -- the worst finding right now. */
    function getAlertLevel() as String {
        if (_summary == null) { return "none"; }
        var alert = (_summary as Dictionary).get("alert");
        if (alert == null || !(alert instanceof Dictionary)) { return "none"; }
        var level = (alert as Dictionary).get("level");
        return (level != null && level instanceof String) ? level as String : "none";
    }

    /** True when the user's own monthly AI cap would refuse an Ask. */
    function isBudgetExceeded() as Boolean {
        if (_summary == null) { return false; }
        var budget = (_summary as Dictionary).get("budget");
        if (budget == null || !(budget instanceof Dictionary)) { return false; }
        var flag = (budget as Dictionary).get("exceeded");
        return (flag != null && flag instanceof Boolean) ? flag as Boolean : false;
    }
    function setUpdatedAt(v as String or Null) as Void { _updatedAt = v; }
    function setCachedAt(v as Number or Null) as Void  { _cachedAt = v; }

    function nextCard() as Void {
        _todayMode = "none";
        _cardIndex = (_cardIndex + 1) % getCardCount();
    }

    function prevCard() as Void {
        _todayMode = "none";
        var count = getCardCount();
        _cardIndex = (_cardIndex + count - 1) % count;
    }

    function nextPromptPage() as Void {
        if (_promptPageIndex < _promptPageCount - 1) {
            _promptPageIndex += 1;
        }
    }

    function prevPromptPage() as Void {
        if (_promptPageIndex > 0) {
            _promptPageIndex -= 1;
        }
    }

    function nextAskMenuItem() as Void {
        _askMenuIndex = (_askMenuIndex + 1) % getPromptCount();
    }

    function prevAskMenuItem() as Void {
        var count = getPromptCount();
        _askMenuIndex = (_askMenuIndex + count - 1) % count;
    }

    // -------------------------------------------------------------------------
    // Screen tour hooks
    //
    // The single most expensive fact about this app is that its screens were
    // shipped without being looked at. 1.3.0 went to the store having never
    // been drawn once and six layout bugs came out of the first simulator run;
    // the AI screens then shipped in 1.3.1 undrawn for a different reason --
    // reaching them needs a live HTTPS server, an Anthropic key and a failure
    // to happen on cue, and one of those three was never available at the same
    // time as the other two.
    //
    // These setters let ScreenTour put the app into any state directly, with no
    // server, so every screen can be drawn and photographed on demand. The tour
    // driver itself lives in ciq/source-screens and is absent from the store
    // build; only these few setters ship, which is a price worth paying to make
    // "have you actually seen it" answerable in one command.
    //
    // See ciq/monkey-screens.jungle and build.ps1 -Screens.
    // -------------------------------------------------------------------------

    /**
     * Put the carousel on a named card.
     *
     * The screen tour names the card it wants to photograph, and a number
     * would silently photograph the wrong one the moment the order changed --
     * which is exactly the failure the tour exists to catch. A card absent
     * from the current order leaves the position alone.
     */
    function setCardById(id as String) as Void {
        var order = cardOrder();
        for (var i = 0; i < order.size(); i += 1) {
            if ((order[i] as String).equals(id)) {
                _cardIndex = i;
                return;
            }
        }
    }

    function setCardIndex(index as Number) as Void {
        _cardIndex = index < 0 ? 0 : (index % getCardCount());
    }

    function setAskMenuIndex(index as Number) as Void {
        var count = getPromptCount();
        _askMenuIndex = count <= 0 ? 0 : (index % count);
    }

    function setPairFailure(failClass as Number, code as Number or Null) as Void {
        _pairFailClass = failClass;
        _pairErrorCode = code;
    }

    function setPairExpiresAt(v as Number or Null) as Void { _pairExpiresAt = v; }

    function setSummaryFailure(failClass as Number, code as Number or Null) as Void {
        _summaryFailClass = failClass;
        _summaryErrorCode = code;
    }

    function setPromptState(
        status as String,
        result as String or Null,
        error as String or Null,
        failClass as Number,
        code as Number or Null
    ) as Void {
        stopPromptTimers();
        _promptStatus    = status;
        _promptResult    = result;
        _promptError     = error;
        _promptFailClass = failClass;
        _promptErrorCode = code;
        _promptPageIndex = 0;
        _promptPageCount = 1;
    }

    // -------------------------------------------------------------------------
    // Stored credentials
    // -------------------------------------------------------------------------

    // The user's setting wins over the stored value.
    //
    // This used to read Storage first and only fall back to the setting, so once
    // a URL had been stored — by a pairing, or by an earlier build — editing
    // Server URL in the app settings did nothing at all and the app kept calling
    // the old address. Storage remains the fallback for the value handed back by
    // the server during pairing, which is what keeps the watch working when no
    // setting has been entered.
    function getServerUrl() as String or Null {
        var prop = Properties.getValue("ServerUrl");
        if (prop != null && prop instanceof String && (prop as String).length() > 0) {
            return prop as String;
        }
        var stored = Storage.getValue(STORAGE_SERVER_URL);
        if (stored != null && stored instanceof String && (stored as String).length() > 0) {
            return stored as String;
        }
        return null;
    }

    function getApiKey() as String or Null {
        var stored = Storage.getValue(STORAGE_API_KEY);
        if (stored != null && stored instanceof String) {
            return stored as String;
        }
        return null;
    }

    function saveCredentials(apiKey as String, serverUrl as String) as Void {
        Storage.setValue(STORAGE_API_KEY, apiKey);
        Storage.setValue(STORAGE_SERVER_URL, serverUrl);
    }

    // Drop the stored key so the next fetch falls into the pairing branch.
    //
    // The server URL is deliberately kept: it is still correct, and a user who
    // rotated a key should not have to retype an address on a watch.
    function clearApiKey() as Void {
        Storage.deleteValue(STORAGE_API_KEY);
    }

    // -------------------------------------------------------------------------
    // Health summary fetch
    // -------------------------------------------------------------------------

    function loadCachedSummary() as Boolean {
        var cached      = Storage.getValue(STORAGE_SUMMARY_KEY);
        var cachedUpdAt = Storage.getValue(STORAGE_UPDATED_AT_KEY);
        var cachedAt    = Storage.getValue(STORAGE_CACHED_AT_KEY);

        if (cached == null || !(cached instanceof Dictionary)) {
            return false;
        }

        setSummary(cached as Dictionary);
        setUpdatedAt(cachedUpdAt != null ? cachedUpdAt as String : null);
        setCachedAt(cachedAt != null ? cachedAt as Number : null);

        // A watch updated from 2.0.3 holds the full summary and no glance
        // record, so its glance says "Open to sync" until something writes one.
        // Only when missing: this path runs on every failed fetch, and a flash
        // write each time buys nothing.
        if (Storage.getValue(GlanceData.KEY) == null) {
            GlanceData.write(cached as Dictionary, cachedAt instanceof Number ? cachedAt as Number : null);
        }
        setStatus("stale");
        WatchUi.requestUpdate();
        return true;
    }

    private function persistSummary(data as Dictionary) as Void {
        var updatedAt = data.get("updated_at");
        var now = Time.now().value();
        Storage.setValue(STORAGE_SUMMARY_KEY, data);
        Storage.setValue(STORAGE_CACHED_AT_KEY, now);
        setCachedAt(now);
        // The glance reads this small record, never the summary itself -- see
        // GlanceData for the out-of-memory that reading the summary risked.
        GlanceData.write(data, now);
        if (updatedAt != null) {
            Storage.setValue(STORAGE_UPDATED_AT_KEY, updatedAt as String);
        }
    }

    private function stopFetchTimer() as Void {
        if (_fetchTimer != null) {
            _fetchTimer.stop();
            _fetchTimer = null;
        }
    }

    private function startFetchTimer() as Void {
        stopFetchTimer();
        _fetchTimer = new Timer.Timer();
        _fetchTimer.start(method(:onFetchTimeout), FETCH_TIMEOUT_MS, false);
    }

    function onFetchTimeout() as Void {
        if (!_status.equals("loading")) { return; }
        if (!loadCachedSummary()) {
            setStatus("error");
            WatchUi.requestUpdate();
        }
    }

    function fetchSummary() as Void {
        var serverUrl = getServerUrl();
        var apiKey    = getApiKey();

        if (serverUrl == null || serverUrl.length() == 0) {
            if (!loadCachedSummary()) {
                setStatus("config");
                WatchUi.requestUpdate();
            }
            return;
        }

        if (apiKey == null || apiKey.length() == 0) {
            // Do not restart a pairing that is already running.
            //
            // View.onShow() calls this, and startPairing() clears _pairCode while
            // it requests a new one. The poll timer skips a null code, so every
            // re-show issued a fresh code and blanked it again before the 5s timer
            // could fire — the server handed out eleven codes in one run and the
            // watch never polled any of them. Pairing could not complete.
            if (_status.equals("pairing") && _pairCode != null && !isPairCodeExpired()) {
                return;
            }
            // Also hold off while a code request is still in flight. The guard
            // above only covers the window after a code arrives; a re-show
            // between the POST and its response would fire a second request,
            // which is why the server still saw pairs of /api/pair calls.
            if (_status.equals("pairing_request")) {
                return;
            }
            startPairing(serverUrl);
            return;
        }

        var url = serverUrl as String;
        while (url.length() > 0 && url.substring(url.length() - 1, url.length()).equals("/")) {
            url = url.substring(0, url.length() - 1);
        }

        var watchPath = "/api/watch";
        if (url.length() >= watchPath.length()) {
            var tail = url.substring(url.length() - watchPath.length(), url.length());
            if (!tail.equals(watchPath)) {
                url = url + watchPath;
            }
        } else {
            url = url + watchPath;
        }

        // Which card the user was on when they synced.
        //
        // The server counts these locally so the app can answer "which of nine
        // cards does anyone actually open" -- a question it could not answer
        // about itself. Carried on a request the watch was already making
        // rather than reported per swipe: a request every time a wrist turns is
        // a battery cost, and the answer is not worth one.
        //
        // Nothing identifying, nothing sent anywhere. The counters live in
        // app.db on the user's own machine and there is no endpoint to send
        // them to.
        url = url + "?card=" + currentCardId() + "&build=" + BUILD_ID;

        // A watch this short on memory asks for the lean payload: no rule text
        // on findings, no sleep movers. The Forerunner 55 widget has 64 KB and
        // 51.5 KB of it is gone before a summary is read; the fields it does
        // not draw are the difference between loading and running out.
        if (System.getSystemStats().totalMemory < LITE_MEMORY_BYTES) {
            url = url + "&lite=1";
        }

        setStatus("loading");
        WatchUi.requestUpdate();
        startFetchTimer();

        // Let go of the summary on screen before the new one arrives. Held
        // across the request, the old and the new payload are both alive at
        // the moment the response is parsed, which on the Forerunner 55 is two
        // summaries in the room for one. The loading screen draws nothing from
        // it, and a failed fetch reloads the cached copy.
        _summary = null;

        var options = {
            :method  => Communications.HTTP_REQUEST_METHOD_GET,
            :headers => {
                "Authorization" => "Bearer " + apiKey,
                "ngrok-skip-browser-warning" => SKIP_INTERSTITIAL
            },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        };

        logd("summary GET " + url);
        Communications.makeWebRequest(url, {}, options, method(:onSummaryReceived));
    }

    function onSummaryReceived(responseCode as Number, data as Dictionary or String or Null) as Void {
        stopFetchTimer();
        logd("summary cb rc=" + responseCode.toString()
            + " keys=" + (data != null && data instanceof Dictionary
                ? (data as Dictionary).keys().toString()
                : "none"));

        if (responseCode == 200 && data != null && data instanceof Dictionary) {
            var summary = data as Dictionary;
            setSummary(summary);
            persistSummary(summary);
            var updatedAt = summary.get("updated_at");
            setUpdatedAt(updatedAt != null ? updatedAt as String : null);
            _summaryFailClass = Fail.NONE;
            _summaryErrorCode = null;
            setStatus("ready");
            WatchUi.requestUpdate();
            return;
        }

        // Record why before deciding what to draw. The cached-summary fallback
        // below hides the failure entirely when there is something to fall back
        // on, which is right -- stale data beats no data -- but it must not
        // also discard the reason: a 401 here means the key was rotated and the
        // watch will keep showing yesterday's numbers forever without ever
        // saying so.
        _summaryErrorCode = responseCode;
        _summaryFailClass = Fail.classify(responseCode);

        // A rotated key must not be hidden behind yesterday's numbers.
        //
        // Falling back to the cached summary is right for a dropped connection:
        // stale data beats a blank screen, and the "Updated N ago" badge says it
        // is stale. It is wrong for a 401. That state never recovers on its own
        // -- the watch holds a key the server no longer has -- so the fallback
        // meant the user saw plausible, ageing numbers forever and was never
        // told the one thing they could act on, which is to pair again.
        if (_summaryFailClass == Fail.UNAUTHORIZED) {
            // Saying "not authorised" was not enough: the key stayed in
            // Storage, and fetchSummary() only starts pairing when the key is
            // *empty*, so every retry re-sent the dead key and 401'd again.
            // There was no way out of a rotated key from the watch at all --
            // and rotating the key is exactly what the docs tell you to do to
            // revoke a paired watch. Reinstalling the app was the only cure.
            //
            // A 401 means this key will never work again, so dropping it loses
            // nothing and turns the next press into a fresh pairing code.
            // Status stays "error", not "pairing_error": that screen reads the
            // *pairing* fail class, which is unset here, so it would draw
            // "Could not reach TrainBud" for a server that answered 401. The
            // error screen already names this cause correctly. Clearing the key
            // is enough on its own — the next fetchSummary() finds no key and
            // starts pairing.
            clearApiKey();
            setStatus("error");
            WatchUi.requestUpdate();
            return;
        }

        if (!loadCachedSummary()) {
            setSummary(null);
            setUpdatedAt(null);
            setStatus("error");
        }

        WatchUi.requestUpdate();
    }

    // -------------------------------------------------------------------------
    // Pairing flow
    // -------------------------------------------------------------------------

    private function logd(message as String) as Void {
        if (DEBUG_LOG) {
            System.println("[tb] " + message);
        }
    }

    /** True when there is no live pairing code to poll for. */
    private function isPairCodeExpired() as Boolean {
        if (_pairExpiresAt == null) { return true; }
        return Time.now().value() >= (_pairExpiresAt as Number);
    }

    function startPairing(serverUrl as String) as Void {
        // Stop any poll still running for the code we are about to discard.
        stopPairTimer();
        _pairCode = null;
        _pairExpiresAt = null;
        setStatus("pairing_request");
        WatchUi.requestUpdate();

        // Diagnostic query string. The server logs the full path, so the app's
        // internal state shows up in the server log without anyone having to read
        // it off the watch face. Harmless to the endpoint, which ignores the query.
        _pairRequestCount += 1;
        var url = buildBaseUrl(serverUrl) + "/api/pair"
            + "?build=" + BUILD_ID
            + "&n=" + _pairRequestCount.toString()
            + "&polls=" + _pairPollCount.toString()
            + "&lastpoll=" + (_pairPollCode == null ? "none" : (_pairPollCode as Number).toString())
            + "&from=" + _status;
        var options = {
            :method  => Communications.HTTP_REQUEST_METHOD_POST,
            // Only Content-Type, and only via the REQUEST_CONTENT_TYPE_* constant.
            //
            // Connect IQ validates request headers on the device and refuses the
            // whole request with responseCode -200
            // (INVALID_HTTP_HEADER_FIELDS_IN_REQUEST) and null data if it does not
            // like one — nothing is sent, so the server sees no traffic at all and
            // the failure is indistinguishable from an empty response. Two things
            // here caused that: a literal "application/json" instead of the
            // constant, and an "Accept" header, which the system manages itself and
            // does not accept from the app. Keep this dictionary minimal.
            :headers => {
                "Content-Type" => Communications.REQUEST_CONTENT_TYPE_JSON
            },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        };

        Communications.makeWebRequest(url, {}, options, method(:onPairCodeReceived));
    }

    function onPairCodeReceived(responseCode as Number, data as Dictionary or String or Null) as Void {
        logd("pair cb rc=" + responseCode.toString()
            + " data=" + (data == null ? "null" : data.toString()));
        if (responseCode == 200 && data != null && data instanceof Dictionary) {
            var d = data as Dictionary;
            var code = d.get("code");
            var expiresIn = d.get("expires_in");
            if (code != null && code instanceof String) {
                _pairCode = code as String;
                _pairTtl = expiresIn instanceof Number ? expiresIn as Number : 300;
                _pairExpiresAt = Time.now().value() + _pairTtl;
                setStatus("pairing");
                WatchUi.requestUpdate();
                startPairPolling();
                return;
            }
        }
        _pairErrorCode = responseCode;
        _pairFailClass = Fail.classify(responseCode);

        if (data == null) {
            _pairErrorBody = "<null body>";
        } else {
            var text = data.toString();
            _pairErrorBody = text.length() > 90 ? text.substring(0, 90) : text;
        }

        setStatus("pairing_error");
        WatchUi.requestUpdate();
    }

    function getPairErrorCode() as Number or Null { return _pairErrorCode; }
    function getPairFailClass() as Number          { return _pairFailClass; }

    /** True in a debug build. Gates on-screen diagnostics that mean nothing to
        a user but were worth a day of investigation to whoever is debugging. */
    function isDebugBuild() as Boolean { return DEBUG_LOG; }
    function getPairPollCount() as Number          { return _pairPollCount; }
    function getPairPollAttempts() as Number       { return _pairPollAttempts; }
    function getPairPollCode()  as Number or Null  { return _pairPollCode; }
    function getPairErrorBody() as String or Null { return _pairErrorBody; }

    private function stopPairTimer() as Void {
        if (_pairTimer != null) {
            _pairTimer.stop();
            _pairTimer = null;
        }
    }

    private function startPairPolling() as Void {
        logd("startPairPolling code=" + (_pairCode == null ? "null" : _pairCode as String));
        stopPairTimer();
        _pairTimer = new Timer.Timer();
        _pairTimer.start(method(:pollPairStatus), PAIR_POLL_MS, true);

        // Poll once immediately rather than waiting for the first timer tick.
        // Telemetry showed polls=0 forever: the code appeared on screen, so this
        // function ran, but the timer callback never fired even once. A direct
        // call separates "the timer is broken" from "the request is rejected",
        // and it also means an already-approved code is picked up at once
        // instead of after a five second wait.
        pollPairStatus();
    }

    function pollPairStatus() as Void {
        _pairPollAttempts += 1;
        logd("pollPairStatus enter attempt=" + _pairPollAttempts.toString()
            + " code=" + (_pairCode == null ? "null" : _pairCode as String));
        if (_pairCode == null) { logd("poll abort: no code"); return; }
        var serverUrl = getServerUrl();
        if (serverUrl == null) { logd("poll abort: no server url"); return; }

        // No :headers at all. This carried an empty dictionary, which Connect IQ
        // treats as invalid header fields and rejects on the device — the poll
        // never left the watch, and onPairStatusReceived has no error path, so
        // pairing sat on the code screen forever with nothing to show for it.
        var url = buildBaseUrl(serverUrl) + "/api/pair/" + (_pairCode as String) + "/status";
        var options = {
            :method  => Communications.HTTP_REQUEST_METHOD_GET,
            // Bypasses the ngrok free-tier interstitial. Without it ngrok answers
            // any GET carrying a browser-ish User-Agent -- and Connect IQ sends
            // "Mozilla/5.0", which cannot be overridden -- with an HTML warning
            // page under a 200, and the request never reaches the server at all.
            // The watch then reports -400 INVALID_HTTP_BODY_IN_NETWORK_RESPONSE,
            // because HTML is not the JSON it asked for. POSTs are not
            // intercepted, which is exactly why /api/pair worked and every
            // status poll died. Harmless against any other host.
            :headers => {
                "ngrok-skip-browser-warning" => SKIP_INTERSTITIAL
            },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        };

        // Parameters, not null. Every request in this file that has been observed
        // reaching the server passes a dictionary; every one that vanished passed
        // null. On a GET, Connect IQ encodes these into the query string, so this
        // doubles as telemetry: the server log now shows which binary polled and
        // how many attempts it had made by then.
        var params = {
            "build"    => BUILD_ID,
            "attempts" => _pairPollAttempts.toString(),
            "replies"  => _pairPollCount.toString()
        };
        logd("poll GET " + url);
        Communications.makeWebRequest(url, params, options, method(:onPairStatusReceived));
    }

    function onPairStatusReceived(responseCode as Number, data as Dictionary or String or Null) as Void {
        // Record every outcome. This returned silently on all failure paths, so a
        // poll that was rejected on the device looked identical to one that had
        // simply not been approved yet — the pairing screen just sat there.
        _pairPollCount += 1;
        _pairPollCode = responseCode;
        logd("poll cb rc=" + responseCode.toString()
            + " data=" + (data == null ? "null" : data.toString()));
        WatchUi.requestUpdate();

        // A 404 is a dead code, not a code that has not been approved yet.
        //
        // The server answers 404 when the code has expired or has already been
        // consumed -- and it deletes the token the moment it hands the API key
        // over. So both "you took longer than five minutes" and "this code was
        // already used" arrived here and were treated as "still waiting": the
        // screen kept showing a six-digit number that could never be approved,
        // and the poll kept asking about it until the user gave up. Nothing on
        // screen ever changed, which is the same silent-failure shape as the
        // original "Pairing failed".
        if (responseCode == 404) {
            stopPairTimer();
            _pairErrorCode = null;
            _pairFailClass = Fail.EXPIRED;
            _pairErrorBody = null;
            setStatus("pairing_error");
            WatchUi.requestUpdate();
            return;
        }

        if (responseCode != 200 || data == null || !(data instanceof Dictionary)) {
            return;
        }

        // The code can also simply run out while the poll is still succeeding.
        // Nothing checked, so an unapproved code was polled for as long as the
        // app stayed open, against a token the server had already deleted.
        if (isPairCodeExpired()) {
            stopPairTimer();
            _pairErrorCode = null;
            _pairFailClass = Fail.EXPIRED;
            _pairErrorBody = null;
            setStatus("pairing_error");
            WatchUi.requestUpdate();
            return;
        }

        var d = data as Dictionary;
        var approved = d.get("approved");
        if (approved == null || !(approved instanceof Boolean) || !(approved as Boolean)) {
            return;
        }

        stopPairTimer();

        var apiKey    = d.get("api_key");
        var serverUrl = d.get("server_url");

        if (apiKey != null && apiKey instanceof String && serverUrl != null && serverUrl instanceof String) {
            saveCredentials(apiKey as String, serverUrl as String);
        } else if (apiKey != null && apiKey instanceof String) {
            var sv = getServerUrl();
            if (sv != null) {
                saveCredentials(apiKey as String, sv);
            }
        }

        setStatus("idle");
        fetchSummary();
    }

    // -------------------------------------------------------------------------
    // Prompt flow
    // -------------------------------------------------------------------------

    // The prompts the server generated from today's findings, if it sent any.
    //
    // Returns null rather than an empty array so callers fall back cleanly:
    // a watch talking to an older server, or one rendering a cached summary
    // from before this field existed, still gets the built-in five.
    private function getServerPrompts() as Array or Null {
        if (_summary == null) { return null; }

        var prompts = _summary.get("prompts");
        if (prompts == null || !(prompts instanceof Array)) { return null; }
        if ((prompts as Array).size() == 0) { return null; }

        return prompts as Array;
    }

    // How many entries the Ask menu has. The server sends five, but reading the
    // length rather than assuming it means a short list cannot walk off the end
    // of the array.
    function getPromptCount() as Number {
        var prompts = getServerPrompts();
        if (prompts == null) { return PROMPT_COUNT; }

        var size = prompts.size();
        return size < PROMPT_COUNT ? size : PROMPT_COUNT;
    }

    function getPromptText(index as Number) as String {
        var prompts = getServerPrompts();
        if (prompts != null && index >= 0 && index < prompts.size()) {
            var text = prompts[index];
            if (text instanceof String) { return text as String; }
        }

        // The built-in five. They read the same on an app with no memory at
        // all, which is exactly why the server generates better ones -- but
        // they are the right thing to show when it has not.
        if (index == 0) { return WatchUi.loadResource(Rez.Strings.AskPrompt1) as String; }
        if (index == 1) { return WatchUi.loadResource(Rez.Strings.AskPrompt2) as String; }
        if (index == 2) { return WatchUi.loadResource(Rez.Strings.AskPrompt3) as String; }
        if (index == 3) { return WatchUi.loadResource(Rez.Strings.AskPrompt4) as String; }
        return WatchUi.loadResource(Rez.Strings.AskPrompt5) as String;
    }

    function submitSelectedPrompt() as Void {
        var serverUrl = getServerUrl();
        var apiKey    = getApiKey();
        if (serverUrl == null || apiKey == null) { return; }

        var prompt = getPromptText(_askMenuIndex);
        _promptJobId    = null;
        _promptResult   = null;
        _promptError    = null;
        _promptFailClass = Fail.NONE;
        _promptErrorCode = null;
        _promptPollFailures = 0;
        _promptStatus   = "submitting";
        _promptPageIndex = 0;
        _promptPageCount = 0;
        WatchUi.requestUpdate();

        var url = buildBaseUrl(serverUrl) + "/api/prompt";
        var options = {
            :method  => Communications.HTTP_REQUEST_METHOD_POST,
            :headers => {
                "Authorization" => "Bearer " + apiKey,
                "Content-Type"  => Communications.REQUEST_CONTENT_TYPE_JSON,
                "ngrok-skip-browser-warning" => SKIP_INTERSTITIAL
            },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        };

        Communications.makeWebRequest(url, { "prompt" => prompt }, options, method(:onPromptSubmitted));
    }

    function onPromptSubmitted(responseCode as Number, data as Dictionary or String or Null) as Void {
        if (responseCode == 202 && data != null && data instanceof Dictionary) {
            var d = data as Dictionary;
            var jobId = d.get("job_id");
            if (jobId != null && jobId instanceof String) {
                _promptJobId  = jobId as String;
                _promptStatus = "waiting";
                _promptPollFailures = 0;
                WatchUi.requestUpdate();
                startPromptPolling();
                return;
            }
        }

        // The reported bug. This used to be `_promptError = "HTTP " + code`
        // under the heading "AI unavailable", so a dead tunnel -- which answers
        // an HTML error page that Connect IQ cannot parse as JSON, returning
        // -400 -- told the user their AI was broken. The AI was never asked.
        // Nothing in this callback knows anything about the AI; all it knows is
        // whether the server took the job.
        failPrompt(responseCode);
    }

    /** Record a prompt failure that happened in transport, not in the model. */
    private function failPrompt(responseCode as Number) as Void {
        stopPromptTimers();
        _promptFailClass = Fail.classify(responseCode);
        _promptErrorCode = responseCode;
        _promptError     = null;
        _promptStatus    = "error";
        WatchUi.requestUpdate();
    }

    private function stopPromptTimers() as Void {
        if (_promptTimer != null) {
            _promptTimer.stop();
            _promptTimer = null;
        }
        if (_promptTimeoutTimer != null) {
            _promptTimeoutTimer.stop();
            _promptTimeoutTimer = null;
        }
    }

    private function startPromptPolling() as Void {
        stopPromptTimers();
        _promptTimer = new Timer.Timer();
        _promptTimer.start(method(:pollPromptStatus), PROMPT_POLL_MS, true);
        _promptTimeoutTimer = new Timer.Timer();
        _promptTimeoutTimer.start(method(:onPromptTimeout), PROMPT_TIMEOUT_MS, false);
    }

    function onPromptTimeout() as Void {
        stopPromptTimers();
        if (!_promptStatus.equals("done")) {
            // A timeout is not a transport failure: the polls may have been
            // answered perfectly and the job simply be slow. Fail.NONE keeps it
            // on the AI screen, where the wording belongs.
            _promptStatus = "error";
            _promptFailClass = Fail.NONE;
            _promptErrorCode = null;
            _promptError = WatchUi.loadResource(Rez.Strings.AiTimedOut) as String;
            WatchUi.requestUpdate();
        }
    }

    function pollPromptStatus() as Void {
        if (_promptJobId == null) { return; }
        var serverUrl = getServerUrl();
        var apiKey    = getApiKey();
        if (serverUrl == null || apiKey == null) { return; }

        var url = buildBaseUrl(serverUrl) + "/api/prompt/" + (_promptJobId as String);
        var options = {
            :method  => Communications.HTTP_REQUEST_METHOD_GET,
            :headers => {
                "Authorization" => "Bearer " + apiKey,
                "ngrok-skip-browser-warning" => SKIP_INTERSTITIAL
            },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        };
        logd("prompt status GET " + url);
        Communications.makeWebRequest(url, {}, options, method(:onPromptStatusReceived));
    }

    function onPromptStatusReceived(responseCode as Number, data as Dictionary or String or Null) as Void {
        // This used to be a bare `return`, which is the single most expensive
        // habit in this codebase: a poll that fails on every attempt and a poll
        // that has not finished yet were the same screen. The user watched
        // "Asking AI..." for thirty seconds and was then told "Timed out",
        // which names nothing and blames the wrong component.
        //
        // One dropped response over Bluetooth is normal, so a single failure is
        // tolerated; a run of them is a real failure and is reported as one. An
        // unauthorized answer is never retried -- the key will not become valid
        // between two polls three seconds apart.
        if (responseCode != 200 || data == null || !(data instanceof Dictionary)) {
            var failClass = Fail.classify(responseCode);
            _promptPollFailures += 1;
            if (failClass == Fail.UNAUTHORIZED
                || _promptPollFailures >= PROMPT_POLL_FAIL_LIMIT) {
                failPrompt(responseCode);
            }
            return;
        }
        _promptPollFailures = 0;

        var d = data as Dictionary;
        var status = d.get("status");
        if (status == null || !(status instanceof String)) { return; }
        var s = status as String;

        if (s.equals("done")) {
            stopPromptTimers();
            var result = d.get("result");
            _promptResult = result != null && result instanceof String ? result as String : "";
            _promptStatus = "done";
            _promptPageIndex = 0;
            // Page count is measured by the view, which is the only thing that
            // knows the font metrics and the chord width at each line. See
            // setPromptPageCount.
            _promptPageCount = 1;
            WatchUi.requestUpdate();
        } else if (s.equals("error")) {
            stopPromptTimers();
            // Carry the server's reason to the screen. It is the difference
            // between "no API key" and "the provider refused", and the user
            // can act on the first.
            var reason = d.get("error");
            _promptError = reason != null && reason instanceof String
                ? reason as String
                : null;
            // The server reached the model and the model or its key failed.
            // This is the one case where "AI unavailable" is the truth, so it
            // is the one case that draws it.
            _promptFailClass = Fail.NONE;
            _promptErrorCode = null;
            _promptStatus = "error";
            WatchUi.requestUpdate();
        }
    }

    function clearPrompt() as Void {
        stopPromptTimers();
        _promptJobId  = null;
        _promptResult = null;
        _promptError  = null;
        _promptFailClass = Fail.NONE;
        _promptErrorCode = null;
        _promptPollFailures = 0;
        _promptStatus = "idle";
        _promptPageIndex = 0;
        _promptPageCount = 0;
    }

    //
    // Pagination is the view's measurement, reported back here so the delegate
    // can bound navigation without a Dc of its own.
    //
    // It used to be arithmetic on the character count -- eighty characters per
    // page, cut with substring -- and the view then drew that eighty-character
    // string with a single drawText. Monkey C does not wrap: the whole page was
    // laid out on one line and ran off both edges of the screen, and the cut
    // itself fell mid-word. No AI answer this app has ever produced could be
    // read. It survived every build, type check and store review because no
    // Anthropic key was ever configured on the machine it was written on, so
    // the success path had never once been drawn.
    //
    function setPromptPageCount(count as Number) as Void {
        var safe = count < 1 ? 1 : count;
        if (_promptPageCount == safe) { return; }
        _promptPageCount = safe;
        if (_promptPageIndex >= safe) { _promptPageIndex = safe - 1; }
    }

    // -------------------------------------------------------------------------
    // Finding detail and mute (2.1.0)
    //
    // Two replies on r/GarminWatches, on the wrist: "transparency about
    // metrics is helpful" -- a finding opens to the rule it fired on -- and
    // "being able to ignore feedback that I can justify but the watch can't" --
    // from there it can be muted for three days. Two presses, never one: a
    // single tap on a wrist is too easy to make without meaning it.
    // -------------------------------------------------------------------------

    function getTodayMode() as String           { return _todayMode; }
    function getFindingIndex() as Number        { return _findingIndex; }
    function getMuteFailClass() as Number       { return _muteFailClass; }
    function getMuteErrorCode() as Number or Null { return _muteErrorCode; }

    /** The findings in the current summary, never null. */
    function getFindings() as Array {
        if (_summary == null) { return [] as Array; }
        var findings = (_summary as Dictionary).get("findings");
        return (findings != null && findings instanceof Array) ? findings as Array : [] as Array;
    }

    function getSelectedFinding() as Dictionary or Null {
        var list = getFindings();
        if (_findingIndex < 0 || _findingIndex >= list.size()) { return null; }
        var item = list[_findingIndex];
        return item instanceof Dictionary ? item as Dictionary : null;
    }

    /**
     * Whether the Today card can open a finding.
     *
     * Keyed on the server having sent the rule. A server older than 0.8.0 sends
     * no `why` and has no /api/mute, so offering either would open a screen with
     * nothing to say and a button that can only fail. On such a server START
     * keeps its old meaning, next card.
     */
    (:fullUi)
    function canExplainFindings() as Boolean {
        var list = getFindings();
        if (list.size() == 0) { return false; }
        var first = list[0];
        if (!(first instanceof Dictionary)) { return false; }
        var why = (first as Dictionary).get("why");
        return why != null && why instanceof String;
    }

    // The Forerunner 55 build. Its widget has 64 KB in total and 2.0.4 already
    // used 55.5 of it with an ordinary payload; the detail and mute screens are
    // about 7 KB of code and ran it out of memory loading the cached summary.
    // monkey.jungle compiles those out for that one device, so there START on
    // the Today card keeps its old meaning.
    (:lowMem)
    function canExplainFindings() as Boolean { return false; }

    (:fullUi)
    function openFindingDetail() as Void {
        _findingIndex = 0;
        _todayMode = "detail";
    }

    (:fullUi)
    function closeFindingDetail() as Void {
        _todayMode = "none";
    }

    (:fullUi)
    function stepFinding(forward as Boolean) as Void {
        var count = getFindings().size();
        if (count <= 1) { return; }
        _findingIndex = forward
            ? (_findingIndex + 1) % count
            : (_findingIndex + count - 1) % count;
    }

    (:fullUi) function askToMute() as Void   { _todayMode = "confirm"; }
    (:fullUi) function cancelMute() as Void  { _todayMode = "detail"; }

    (:fullUi)
    function submitMute() as Void {
        var finding = getSelectedFinding();
        var serverUrl = getServerUrl();
        var apiKey = getApiKey();
        var kind = finding == null ? null : finding.get("kind");
        if (kind == null || !(kind instanceof String) || serverUrl == null || apiKey == null) {
            _todayMode = "detail";
            return;
        }

        _todayMode = "muting";
        WatchUi.requestUpdate();

        var options = {
            :method  => Communications.HTTP_REQUEST_METHOD_POST,
            // Same three headers the prompt submit sends, and nothing else:
            // Connect IQ validates request headers on the device and drops the
            // whole request for one it dislikes. See Trap -- Connect IQ web
            // requests fail silently.
            :headers => {
                "Authorization" => "Bearer " + apiKey,
                "Content-Type"  => Communications.REQUEST_CONTENT_TYPE_JSON,
                "ngrok-skip-browser-warning" => SKIP_INTERSTITIAL
            },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        };

        Communications.makeWebRequest(buildBaseUrl(serverUrl) + "/api/mute",
            { "kind" => kind as String }, options, method(:onMuteResponse));
    }

    (:fullUi)
    function onMuteResponse(responseCode as Number, data as Dictionary or String or Null) as Void {
        if (responseCode == 200) {
            _todayMode = "none";
            _findingIndex = 0;
            _muteFailClass = Fail.NONE;
            _muteErrorCode = null;
            // The server has already dropped its cached summary, so this fetch
            // comes back without the finding.
            fetchSummary();
            return;
        }

        _muteErrorCode = responseCode;
        _muteFailClass = Fail.classify(responseCode);
        _todayMode = "mute_error";
        WatchUi.requestUpdate();
    }

    /** Screen tour hook: put the Today card in a given mode with no server. */
    function setTodayMode(mode as String, failClass as Number, code as Number or Null) as Void {
        _todayMode = mode;
        _findingIndex = 0;
        _muteFailClass = failClass;
        _muteErrorCode = code;
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private function buildBaseUrl(serverUrl as String) as String {
        var url = serverUrl;
        while (url.length() > 0 && url.substring(url.length() - 1, url.length()).equals("/")) {
            url = url.substring(0, url.length() - 1);
        }
        return url;
    }
}
