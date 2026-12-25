// SECTION: The voice page's client script
//
// Push to talk, speech out and the typed question. Served inline with the
// response's nonce; how the two phone platforms differ is told in voicePage.ts.

export function voiceScript(transcriptionConfigured: boolean): string {
  return `
(function () {
  "use strict";

  var talk = document.getElementById("talk");
  var hint = document.getElementById("hint");
  var transcriptEl = document.getElementById("transcript");
  var answerEl = document.getElementById("answer");
  var costEl = document.getElementById("cost");
  var iosNote = document.getElementById("ios-note");
  var stopBtn = document.getElementById("stop-speaking");
  var repeatBtn = document.getElementById("repeat");
  var lastSpoken = "";

  var TRANSCRIPTION_CONFIGURED = ${transcriptionConfigured ? "true" : "false"};

  // --- speech out ---------------------------------------------------------

  function speak(text) {
    if (!text) return;
    lastSpoken = text;
    repeatBtn.disabled = false;
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    var utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    utterance.onstart = function () { stopBtn.disabled = false; };
    utterance.onend = function () { stopBtn.disabled = true; };
    utterance.onerror = function () { stopBtn.disabled = true; };
    window.speechSynthesis.speak(utterance);
  }

  stopBtn.addEventListener("click", function () {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    stopBtn.disabled = true;
  });
  repeatBtn.addEventListener("click", function () { speak(lastSpoken); });

  // --- asking -------------------------------------------------------------

  function setAnswer(text, muted) {
    answerEl.textContent = text;
    answerEl.style.color = muted ? "var(--muted)" : "";
  }

  function ask(question) {
    if (!question) return;
    transcriptEl.textContent = question;
    transcriptEl.classList.remove("interim");
    setAnswer("Thinking…", true);
    costEl.textContent = "";

    fetch("/api/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: question })
    })
      .then(function (response) {
        if (!response.ok) return response.text().then(function (body) { throw new Error(body || response.status); });
        return response.json();
      })
      .then(function (job) { poll(job.job_id); })
      .catch(function (error) { setAnswer("Could not ask: " + error.message); });
  }

  function poll(id) {
    if (!id) { setAnswer("The server accepted the question but returned no job id."); return; }
    var attempts = 0;

    (function next() {
      attempts++;
      // ~60s. An answer that has not arrived by then is a failure worth saying
      // out loud rather than a spinner somebody stares at while running.
      if (attempts > 60) { setAnswer("Timed out waiting for an answer."); return; }

      fetch("/api/prompt/" + encodeURIComponent(id))
        .then(function (response) { return response.json(); })
        .then(function (status) {
          // The job API answers { status, result, error } — nothing else.
          // Guessing at alternative field names here would turn a rename into
          // a silent "empty answer" rather than a visible failure.
          if (status.status === "done") {
            var text = status.result || "";
            setAnswer(text || "(empty answer)");
            speak(text);
            return;
          }
          if (status.status === "error") {
            setAnswer(status.error || "The answer failed.");
            return;
          }
          setTimeout(next, 1000);
        })
        .catch(function () { setTimeout(next, 1500); });
    })();
  }

  document.getElementById("typed").addEventListener("submit", function (event) {
    event.preventDefault();
    var input = document.getElementById("typed-input");
    var value = input.value.trim();
    if (!value) return;
    input.value = "";
    ask(value);
  });

  // --- the spoken day -----------------------------------------------------

  document.getElementById("speak-day").addEventListener("click", function () {
    setAnswer("Reading your day…", true);
    fetch("/api/speak/day")
      .then(function (response) { return response.json(); })
      .then(function (payload) { setAnswer(payload.text); speak(payload.text); })
      .catch(function () { setAnswer("Could not read your day."); });
  });

  document.getElementById("speak-insight").addEventListener("click", function () {
    setAnswer("Fetching today's insight…", true);
    fetch("/api/speak/insight")
      .then(function (response) { return response.json(); })
      .then(function (payload) {
        if (!payload.text) { setAnswer("No insight for today yet."); return; }
        setAnswer(payload.text);
        speak(payload.text);
      })
      .catch(function () { setAnswer("Could not fetch the insight."); });
  });

  // --- speech in: Web Speech where it works, recorded audio where it does not

  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var isAppleMobile = /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  // iOS Safari EXPOSES webkitSpeechRecognition and then does not reliably use
  // it. Feature detection is not enough here, which is why this is a platform
  // check rather than a capability check -- a rare case where that is correct.
  var useBrowserRecognition = !!Recognition && !isAppleMobile;

  if (useBrowserRecognition) {
    setUpBrowserRecognition();
  } else if (TRANSCRIPTION_CONFIGURED && navigator.mediaDevices && window.MediaRecorder) {
    setUpRecording();
  } else {
    talk.disabled = true;
    talk.textContent = "Voice off";
    iosNote.classList.remove("hidden");
    iosNote.innerHTML = !navigator.mediaDevices || !window.MediaRecorder
      ? "<strong>This browser cannot record audio.</strong> Typing below still works, and answers are still read aloud."
      : "<strong>Speech-to-text is not set up.</strong> This browser has no built-in speech " +
        "recognition, so save a Groq API key on the <a href='/dashboard#settings'>Settings page</a>. " +
        "Typing works now, and answers are read aloud either way.";
  }

  function setUpBrowserRecognition() {
    var recognition = new Recognition();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;
    var finalText = "";

    recognition.onresult = function (event) {
      var interim = "";
      finalText = "";
      for (var i = 0; i < event.results.length; i++) {
        var chunk = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += chunk;
        else interim += chunk;
      }
      transcriptEl.textContent = finalText || interim;
      transcriptEl.classList.toggle("interim", !finalText);
    };

    recognition.onerror = function (event) {
      setListening(false);
      transcriptEl.textContent =
        event.error === "not-allowed"
          ? "Microphone permission denied. Allow it in the browser's site settings."
          : "Could not hear that (" + event.error + "). Try again, or type it below.";
    };

    recognition.onend = function () {
      setListening(false);
      if (finalText.trim()) ask(finalText.trim());
    };

    bindHold(
      function () { finalText = ""; transcriptEl.textContent = "Listening…"; try { recognition.start(); } catch (e) {} },
      function () { try { recognition.stop(); } catch (e) {} }
    );
  }

  function setUpRecording() {
    var recorder = null;
    var chunks = [];

    // Safari produces mp4/aac and Chrome webm/opus; asking for an unsupported
    // type throws rather than degrading, so the type is negotiated rather than
    // assumed.
    function pickMimeType() {
      var candidates = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"];
      for (var i = 0; i < candidates.length; i++) {
        if (window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(candidates[i])) {
          return candidates[i];
        }
      }
      return "";
    }

    bindHold(
      function () {
        transcriptEl.textContent = "Listening…";
        navigator.mediaDevices.getUserMedia({ audio: true })
          .then(function (stream) {
            var mimeType = pickMimeType();
            recorder = mimeType ? new MediaRecorder(stream, { mimeType: mimeType }) : new MediaRecorder(stream);
            chunks = [];
            recorder.ondataavailable = function (event) { if (event.data.size) chunks.push(event.data); };
            recorder.onstop = function () {
              // Releasing the tracks matters: a live mic leaves the recording
              // indicator on and, on iOS, keeps the audio session captured so
              // speechSynthesis has nowhere to play the answer.
              stream.getTracks().forEach(function (track) { track.stop(); });
              sendAudio(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
            };
            recorder.start();
          })
          .catch(function () {
            setListening(false);
            transcriptEl.textContent = "Microphone permission denied. Allow it in site settings.";
          });
      },
      function () {
        setListening(false);
        if (recorder && recorder.state === "recording") recorder.stop();
      }
    );

    function sendAudio(blob) {
      if (!blob.size) { transcriptEl.textContent = "Nothing was recorded."; return; }
      transcriptEl.textContent = "Transcribing…";
      fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": blob.type || "audio/webm" },
        body: blob
      })
        .then(function (response) {
          return response.json().then(function (payload) {
            if (!response.ok) throw new Error(payload.error || ("HTTP " + response.status));
            return payload;
          });
        })
        .then(function (payload) {
          if (payload.costUsd != null) {
            costEl.textContent = "Transcription cost about " + payload.costUsd.toFixed(4) + " USD.";
          }
          if (!payload.text) { transcriptEl.textContent = "No words in that. Try again."; return; }
          ask(payload.text);
        })
        .catch(function (error) { transcriptEl.textContent = "Transcription failed: " + error.message; });
    }
  }

  function setListening(on) {
    talk.classList.toggle("listening", on);
    talk.textContent = on ? "Listening…" : "Hold to talk";
    hint.textContent = on ? "Let go when you are done." : "Hold the button, ask, let go.";
  }

  /**
   * Push to talk, on a touchscreen and a mouse.
   *
   * pointer events rather than touch+mouse: binding both fires twice on phones
   * that emulate mouse events, which starts recognition and immediately
   * restarts it. pointercancel is not optional either -- a scroll that steals
   * the gesture never sends pointerup, and without it the mic stays open.
   */
  function bindHold(onStart, onStop) {
    var held = false;

    function start(event) {
      if (held) return;
      event.preventDefault();
      held = true;
      setListening(true);
      onStart();
    }
    function stop() {
      if (!held) return;
      held = false;
      onStop();
    }

    talk.addEventListener("pointerdown", start);
    talk.addEventListener("pointerup", stop);
    talk.addEventListener("pointercancel", stop);
    talk.addEventListener("pointerleave", stop);
    talk.addEventListener("contextmenu", function (event) { event.preventDefault(); });
  }
})();
`;
}
