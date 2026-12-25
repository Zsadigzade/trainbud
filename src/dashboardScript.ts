import { PROMPT_MAX_LENGTH, PROMPT_SLOTS } from "./promptSuggestions.js";

// SECTION: The dashboard's client script
//
// Served inline with the response's nonce. Every value from the server goes into
// the page as textContent, or by moving nodes of the page the server rendered:
// the self test quotes bytes from whatever answers the public URL, a host this
// project does not control, so nothing is ever assigned to innerHTML.

export const DASHBOARD_SCRIPT = `
(function () {
  "use strict";
  // The page is reached with ?token=..., and every endpoint accepts that value
  // as a Bearer header. Held in memory so no link or form has to carry it.
  var TOKEN = new URLSearchParams(location.search).get('token') || '';
  var loadedAt = Date.now();
  var touched = new Set();
  document.documentElement.classList.add('js');

  function $(sel, el) { return (el || document).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function make(tag, className, text) {
    var el = document.createElement(tag);
    if (className) { el.className = className; }
    if (text !== undefined) { el.textContent = text; }
    return el;
  }
  function on(type, sel, handler) {
    document.addEventListener(type, function (e) {
      var el = e.target.closest ? e.target.closest(sel) : null;
      if (el) { handler(e, el); }
    });
  }

  // --- views ---------------------------------------------------------------
  function showView() {
    var views = $$('.view');
    var id = location.hash.slice(1);
    if (!views.some(function (v) { return v.id === id; })) { id = 'today'; }
    views.forEach(function (v) { v.classList.toggle('on', v.id === id); });
    $$('.top nav a').forEach(function (a) {
      if (a.getAttribute('href') === '#' + id) { a.setAttribute('aria-current', 'page'); }
      else { a.removeAttribute('aria-current'); }
    });
  }
  addEventListener('hashchange', function () { showView(); scrollTo(0, 0); });
  showView();

  // --- the message at the bottom -------------------------------------------
  var toastTimer;
  function hideToast() { $('.toast').className = 'toast'; }
  function toast(message, bad) {
    var el = $('.toast');
    $('span', el).textContent = message;
    el.className = 'toast on' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    // A failure stays until it is closed or replaced.
    if (!bad) { toastTimer = setTimeout(hideToast, 2800); }
  }
  $('.toast button').addEventListener('click', hideToast);

  // --- talking to the server -----------------------------------------------
  function authHeaders(extra) {
    var h = extra || {};
    if (TOKEN) { h['Authorization'] = 'Bearer ' + TOKEN; }
    return h;
  }

  function send(method, url, body, type) {
    var headers = { 'Accept': 'application/json' };
    if (type) { headers['Content-Type'] = type; }
    return fetch(url, { method: method, headers: authHeaders(headers), body: body })
      .catch(function () { throw new Error('The server did not answer. Check that TrainBud is running, then try again.'); })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (answer) {
          if (r.ok) { return answer; }
          throw new Error(r.status === 401
            ? 'Your session ended. Open the dashboard link with your key again.'
            : (answer.message || answer.error || 'The server said ' + r.status + '. Try again.'));
        });
      });
  }

  function failed(e) { toast(e.message, true); }

  // Draws the parts marked data-live again from a fresh copy of this page, so a
  // fold's summary and the Today view say what was just saved.
  function redraw() {
    fetch('/dashboard', { headers: authHeaders({ 'Accept': 'text/html' }) })
      .then(function (r) { return r.ok ? r.text() : Promise.reject(); })
      .then(function (html) {
        var fresh = new DOMParser().parseFromString(html, 'text/html');
        $$('[data-live]').forEach(function (part) {
          var next = $('[data-live="' + part.getAttribute('data-live') + '"]', fresh);
          if (!next) { return; }
          var open = $$('details[open][data-key]', part).map(function (d) { return d.getAttribute('data-key'); });
          part.replaceChildren.apply(part, Array.prototype.map.call(next.childNodes, function (n) {
            return document.importNode(n, true);
          }));
          part.hidden = next.hidden;
          open.forEach(function (key) {
            var d = $('details[data-key="' + key + '"]', part);
            if (d) { d.open = true; }
          });
        });
      })
      .catch(function () { /* the next save or reload draws it */ });
  }

  // --- refused fields ------------------------------------------------------
  var errorCount = 0;
  function clearErrors(form) {
    $$('.err', form).forEach(function (p) { p.remove(); });
    $$('[aria-invalid]', form).forEach(function (el) {
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-describedby');
    });
  }

  function showError(form, input, message) {
    var p = make('p', 'err', message);
    p.id = 'err-' + (++errorCount);
    if (!input) { form.appendChild(p); return; }
    (input.closest('label, li') || input).after(p);
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', p.id);
    var fold = input.closest('details');
    if (fold) { fold.open = true; }
    input.focus();
  }

  // The server starts its message with the path it refused: "weeklyGoal.sessions: ..."
  function fieldFor(form, message) {
    var parts = message.split(':')[0].split('.');
    var name = parts[parts.length - 1];
    if (parts[0] === 'thresholds' || parts[0] === 'detectorRules') {
      name = parts.length > 2 ? parts[1] + '.' + parts[2] : parts[1] + '.good';
    } else if (parts[0] === 'weeklyGoal') {
      name = parts[1] === 'minutes' ? 'weeklyMinutes' : 'weeklySessions';
    } else if (parts[1] === 'customPrompts') {
      return $$('.prompt-text', form)[Number(parts[2])] || null;
    }
    return $('[name="' + name + '"]', form);
  }

  function saved(form, message) {
    touched.delete(form);
    toast(message);
    redraw();
  }

  function saveProfile(form, patch, message) {
    clearErrors(form);
    return send('PUT', '/api/profile', JSON.stringify(patch), 'application/json')
      .then(function () { saved(form, message || 'Saved'); return true; })
      .catch(function (e) {
        showError(form, fieldFor(form, e.message), e.message);
        failed(e);
        return false;
      });
  }

  function submit(id, handler) {
    $('#' + id).addEventListener('submit', function (e) {
      e.preventDefault();
      handler(e.target);
    });
  }

  ['input', 'change'].forEach(function (type) {
    on(type, 'form', function (e, form) { touched.add(form); });
  });

  // --- a watch that waits --------------------------------------------------
  function remaining(seconds) {
    if (seconds <= 0) { return 'This code has expired.'; }
    var m = Math.floor(seconds / 60);
    return 'It works for another ' + (m > 0 ? m + ' min ' : '') + (seconds % 60) + ' s.';
  }

  function renderPairing(pending) {
    var host = $('#pairing');
    var codes = pending.map(function (p) { return p.code; });
    $$('.waiting', host).forEach(function (card) {
      if (codes.indexOf(card.getAttribute('data-code')) === -1) { card.remove(); }
    });
    pending.forEach(function (p) {
      var card = $$('.waiting', host).filter(function (c) { return c.getAttribute('data-code') === p.code; })[0];
      if (!card) {
        card = $('#waiting-template').content.firstElementChild.cloneNode(true);
        card.setAttribute('data-code', p.code);
        $('.code', card).textContent = p.code.slice(0, 3) + ' ' + p.code.slice(3);
        $('[name=code]', card).value = p.code;
        host.appendChild(card);
      }
      $('.left', card).textContent = remaining(p.expires_in);
      $('button', card).disabled = p.expires_in <= 0;
    });
    var line = $('#watch-wait');
    // Rewritten only on a change: a new link on every poll would drop the keyboard focus.
    if (!!$('a', line) === pending.length > 0) { return; }
    line.textContent = pending.length ? 'A watch is waiting. Connect it on ' : 'No watch is waiting now.';
    if (pending.length) {
      var link = make('a', '', 'Today');
      link.href = '#today';
      line.append(link, '.');
    }
  }

  on('submit', 'form.approve', function (e, form) {
    e.preventDefault();
    send('POST', '/dashboard/pair/approve', 'code=' + encodeURIComponent(form.elements['code'].value), 'application/x-www-form-urlencoded')
      .then(function () { touched.delete(form); toast('Watch connected'); refresh(); })
      .catch(failed);
  });

  // Notes and the AI key can change from outside this page (an MCP client, the
  // command line), so the status is watched and the page redrawn when they do.
  var seen = null;
  function refresh() {
    send('GET', '/dashboard/status')
      .then(function (s) {
        renderPairing(s.pending);
        var now = JSON.stringify([s.context, s.ai_configured, s.insight]);
        if (seen !== null && now !== seen) { redraw(); }
        seen = now;
      })
      .catch(function () { /* transient: the next tick retries */ });
  }

  // --- You, colours, warnings ----------------------------------------------
  function numberOrNull(input) {
    var raw = input.value.trim();
    return raw === '' ? null : Number(raw);
  }

  submit('profile-form', function (f) {
    saveProfile(f, {
      displayName: f.displayName.value.trim() || null,
      units: f.units.value,
      primarySport: f.primarySport.value || null,
      weeklyGoal: { sessions: numberOrNull(f.weeklySessions), minutes: numberOrNull(f.weeklyMinutes) }
    }, 'Saved');
  });

  function nested(form) {
    var out = {};
    $$('input[name*="."]', form).forEach(function (input) {
      var parts = input.name.split('.');
      out[parts[0]] = out[parts[0]] || {};
      out[parts[0]][parts[1]] = input.type === 'checkbox' ? input.checked : Number(input.value);
    });
    return out;
  }

  submit('thresholds-form', function (f) { saveProfile(f, { thresholds: nested(f) }, 'Saved'); });
  submit('rules-form', function (f) { saveProfile(f, { detectorRules: nested(f) }, 'Saved'); });

  function reset(buttonId, key) {
    $('#' + buttonId).addEventListener('click', function (e) {
      var form = e.target.closest('form');
      send('GET', '/api/profile')
        .then(function (answer) {
          var patch = {};
          patch[key] = answer.defaults[key];
          return saveProfile(form, patch, 'Defaults are back');
        })
        .then(function (ok) { if (ok) { location.reload(); } })
        .catch(failed);
    });
  }
  reset('rules-reset', 'detectorRules');
  reset('thresholds-reset', 'thresholds');

  // --- ordered lists: cards and own questions ------------------------------
  function arrows(list) {
    var rows = $$('li', list);
    rows.forEach(function (row, i) {
      $('[data-move="up"]', row).disabled = i === 0;
      $('[data-move="down"]', row).disabled = i === rows.length - 1;
    });
  }

  on('click', '.order [data-move]', function (e, button) {
    var row = button.closest('li');
    var list = row.parentNode;
    var up = button.getAttribute('data-move') === 'up';
    if (up && row.previousElementSibling) { list.insertBefore(row, row.previousElementSibling); }
    else if (!up && row.nextElementSibling) { list.insertBefore(row.nextElementSibling, row); }
    arrows(list);
    touched.add(list.closest('form'));
    // Moving a row drops the focus, and a disabled arrow cannot take it back.
    (button.disabled ? $(up ? '[data-move="down"]' : '[data-move="up"]', row) : button).focus();
  });

  submit('cards-form', function (f) {
    var order = [];
    var hidden = [];
    $$('li', f).forEach(function (row) {
      var id = row.getAttribute('data-card');
      order.push(id);
      if (!$('input[type=checkbox]', row).checked) { hidden.push(id); }
    });
    saveProfile(f, { cards: { order: order, hidden: hidden } }, 'Cards saved');
  });

  var promptList = $('#prompt-list');
  function count(row) {
    $('.count', row).textContent = $('.prompt-text', row).value.trim().length + '/' + ${PROMPT_MAX_LENGTH};
  }
  function promptsChanged() {
    var rows = $$('li', promptList);
    arrows(promptList);
    rows.forEach(count);
    $('#prompt-add').disabled = rows.length >= ${PROMPT_SLOTS};
    $('#prompt-empty').hidden = rows.length > 0;
  }
  promptList.addEventListener('input', function (e) { count(e.target.closest('li')); });
  on('click', '[data-remove]', function (e, button) {
    button.closest('li').remove();
    touched.add($('#ai-form'));
    promptsChanged();
    $('#prompt-add').focus();
  });
  $('#prompt-add').addEventListener('click', function () {
    promptList.appendChild($('#prompt-template').content.cloneNode(true));
    promptsChanged();
    var inputs = $$('.prompt-text', promptList);
    inputs[inputs.length - 1].focus();
  });
  promptsChanged();

  // --- AI ------------------------------------------------------------------
  submit('ai-form', function (f) {
    // An empty row is one somebody added and did not fill, not a question.
    var rows = $$('li', promptList);
    rows.forEach(function (row) { if (!$('.prompt-text', row).value.trim()) { row.remove(); } });
    promptsChanged();
    saveProfile(f, {
      ai: {
        model: f.elements['model'].value,
        tone: f.elements['tone'].value,
        length: f.elements.namedItem('length').value,
        customPrompts: $$('.prompt-text', promptList).map(function (i) { return i.value.trim(); })
      },
      budget: { monthlyUsd: numberOrNull(f.elements['monthlyUsd']) }
    }, 'Saved');
  });

  function keyForm(id, name, message) {
    submit(id, function (f) {
      var input = f.elements[name];
      clearErrors(f);
      if (!input.value.trim()) { showError(f, input, 'Paste the key first.'); return; }
      send('POST', '/dashboard/settings', name + '=' + encodeURIComponent(input.value.trim()), 'application/x-www-form-urlencoded')
        .then(function () { input.value = ''; saved(f, message); })
        .catch(function (e) { showError(f, input, e.message); failed(e); });
    });
  }
  keyForm('key-form', 'anthropic_api_key', 'Key saved');
  keyForm('stt-form', 'groq_api_key', 'Speech key saved');

  $('#regen').addEventListener('click', function () {
    send('POST', '/dashboard/insight/regenerate')
      .then(function () { toast('Insight cleared. The next watch sync writes it again.'); redraw(); })
      .catch(failed);
  });

  // --- privacy -------------------------------------------------------------
  submit('analytics-form', function (f) {
    saveProfile(f, { analytics: { enabled: f.elements['analytics'].checked } }, 'Saved');
  });
  $('#analytics-clear').addEventListener('click', function () {
    send('DELETE', '/api/usage/features')
      .then(function () { toast('Counters deleted'); redraw(); })
      .catch(failed);
  });

  // --- notes ---------------------------------------------------------------
  submit('context-form', function (f) {
    clearErrors(f);
    var mutes = $$('[name=mutes]:checked', f).map(function (c) { return c.value; }).join(',');
    send('POST', '/dashboard/context', JSON.stringify({
      kind: f.elements['kind'].value,
      text: f.elements['text'].value,
      effective_to: f.elements['effective_to'].value || undefined,
      mutes: mutes
    }), 'application/json')
      .then(function () { f.reset(); saved(f, 'Note added'); })
      .catch(function (e) {
        var name = /kind/i.test(e.message) ? 'kind' : (/date|day/i.test(e.message) ? 'effective_to' : 'text');
        showError(f, f.elements[name], e.message);
        failed(e);
      });
  });

  on('click', '[data-close]', function (e, button) {
    send('POST', '/dashboard/context/close', JSON.stringify({ id: Number(button.getAttribute('data-close')) }), 'application/json')
      .then(function () { toast('Note removed'); redraw(); })
      .catch(failed);
  });

  // --- the address and the reach check --------------------------------------
  $('#copy-url').addEventListener('click', function () {
    var no = function () { toast('Could not copy. Select the address and copy it yourself.', true); };
    if (!navigator.clipboard) { no(); return; }
    navigator.clipboard.writeText($('#setup-url').textContent).then(function () { toast('Address copied'); }, no);
  });

  function selfTest() {
    var host = $('#selftest');
    host.textContent = 'Checking...';
    send('GET', '/dashboard/selftest')
      .then(function (result) {
        host.textContent = '';
        result.checks.forEach(function (check) {
          // Warning first: every warning the server produces is also "ok".
          var state = check.warning ? 'Warning' : (check.ok ? 'OK' : 'Problem');
          var row = make('div', 'result');
          var dot = make('span', 'dot ' + (state === 'OK' ? 'good' : (state === 'Warning' ? 'caution' : 'hard')));
          dot.setAttribute('aria-hidden', 'true');
          var name = make('span', '');
          name.append(make('span', state === 'OK' ? 'sr' : '', state + ': '), check.name);
          row.append(dot, name, make('small', '', check.detail + (check.fix ? ' ' + check.fix : '')));
          host.appendChild(row);
        });
      })
      .catch(function (e) { host.textContent = 'Could not run the check. ' + e.message; });
  }
  $('#run-selftest').addEventListener('click', selfTest);

  // --- reading a day off a chart -------------------------------------------
  function readDay(chart, index) {
    var rows = $$('tbody tr', chart.closest('.m-more'));
    var i = Math.max(0, Math.min(rows.length - 1, index));
    var x = Number(chart.getAttribute('data-x0')) + i * Number(chart.getAttribute('data-step'));
    var cursor = $('.cursor', chart);
    cursor.setAttribute('x1', x);
    cursor.setAttribute('x2', x);
    cursor.setAttribute('visibility', 'visible');
    chart.setAttribute('data-at', i);
    $('.readout', chart.closest('.m-more')).textContent = rows[i].cells[0].textContent + ': ' + rows[i].cells[1].textContent;
  }
  ['pointermove', 'pointerdown'].forEach(function (type) {
    on(type, '.trend', function (e, chart) {
      var box = chart.getBoundingClientRect();
      var x = (e.clientX - box.left) * chart.viewBox.baseVal.width / box.width;
      readDay(chart, Math.round((x - Number(chart.getAttribute('data-x0'))) / Number(chart.getAttribute('data-step'))));
    });
  });
  on('keydown', '.trend', function (e, chart) {
    var step = e.key === 'ArrowLeft' ? -1 : (e.key === 'ArrowRight' ? 1 : 0);
    if (!step) { return; }
    e.preventDefault();
    var last = $$('tbody tr', chart.closest('.m-more')).length - 1;
    var at = chart.getAttribute('data-at');
    readDay(chart, (at === null ? last : Number(at)) + step);
  });

  // Back in front after a while: yesterday's numbers must not pass for today's.
  // Only when the server answers: a reload without it swaps the numbers for an error page.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || touched.size > 0 || Date.now() - loadedAt <= 600000) { return; }
    send('GET', '/dashboard/status')
      .then(function () { if (touched.size === 0) { location.reload(); } })
      .catch(failed);
  });

  refresh();
  setInterval(refresh, 5000);
  // Once on load, never on the 5 s tick: it calls the public URL, and hitting it
  // twelve times a minute forever is how a tunnel starts to rate limit you.
  selfTest();
})();
`;
