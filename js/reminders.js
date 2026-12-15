/* JiksChrono reminders: turns on push notifications and keeps the reminder server's list of times
 * up to date. The reminder texts are saved on the phone for the service worker; the server only
 * gets this phone's push address and the times reminders are due. */
'use strict';

var Reminders = (function () {
  var cfg = self.JC_CONFIG;
  var syncTimer = null;
  var lastSentSig = null;
  var syncing = false;

  function supported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  }
  function isStandalone() {
    return window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  }
  function isIOS() {
    return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function cleanKey(k) { return String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  function keyBytes(b64) {
    var s = b64.replace(/-/g, '+').replace(/_/g, '/');
    s += '='.repeat((4 - s.length % 4) % 4);
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function call(path, body) {
    return fetch(cfg.pushServer + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cleanKey(S.reminders.key) },
      body: JSON.stringify(body),
      cache: 'no-store',
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { data._status = res.status; return data; });
    });
  }

  function problemFor(res) {
    if (res._status === 401) return 'The reminder key is wrong. Check it and turn reminders on again.';
    if (res._status === 409) return 'The reminder server already serves 10 devices.';
    if (res._status >= 400) return 'The reminder server refused the update (' + (res.error || res._status) + ').';
    return '';
  }

  function setStatus(fields) {
    Object.assign(S.reminders, fields);
    flushSave();
    if (V.sheet && V.sheet.draw === drawSheet) refreshSheet(); else render();
  }

  function writePlan() {
    var plan = JC.reminderPlan(S, Date.now());
    return JStore.put('kv', 'reminderPlan', plan).then(function () { return plan; }, function () { return plan; });
  }

  function currentSubscription() {
    if (!supported()) return Promise.resolve(null);
    return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); });
  }

  /** Sends the reminder times to the server when they changed (or every few hours to stay fresh). */
  function sync(force) {
    if (!S || !S.reminders.enabled || syncing) return Promise.resolve();
    syncing = true;
    return writePlan().then(function (plan) {
      return currentSubscription().then(function (sub) {
        if (!sub) {
          var denied = 'Notification' in window && Notification.permission === 'denied';
          setStatus({ lastError: denied
            ? 'Notifications are off for JiksChrono. Turn them on in iPhone Settings → Notifications → JiksChrono.'
            : 'This phone’s push subscription ended. Turn reminders on again.' });
          return;
        }
        var times = plan.map(function (r) { return r.at; });
        var sig = sub.endpoint + '|' + times.join(',');
        var stale = Date.now() - (S.reminders.lastSync || 0) > 6 * 3600000;
        if (!force && sig === lastSentSig && !stale && !S.reminders.lastError) return;
        return call('/sync', { endpoint: sub.endpoint, reminders: times }).then(function (res) {
          var problem = problemFor(res);
          if (problem) { setStatus({ lastError: problem }); return; }
          lastSentSig = sig;
          setStatus({ endpoint: sub.endpoint, lastSync: Date.now(), lastError: '' });
        });
      });
    }).catch(function (err) {
      // Offline or the server is unreachable: keep the old list there and try again later.
      console.warn('reminder sync', err);
      if (!S.reminders.lastSync) setStatus({ lastError: 'Couldn’t reach the reminder server. It will try again when you’re online.' });
    }).then(function () { syncing = false; }, function () { syncing = false; });
  }

  function stateChanged() {
    if (!S || !S.reminders.enabled) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { sync(false); }, 1500);
  }

  function enable() {
    var input = document.getElementById('reminder-key');
    var key = cleanKey(input ? input.value : S.reminders.key);
    if (key.length < 12) { toast(tr('Enter the reminder key'), true); return; }
    if (!supported()) { toast(tr(isIOS() && !isStandalone() ? 'Open JiksChrono from your Home Screen first' : 'This browser can’t show reminders'), true); return; }

    // iPhone only asks for permission straight from a tap, so this comes first.
    Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') throw new Error('Notifications weren’t allowed. You can allow them in iPhone Settings → Notifications → JiksChrono.');
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      var opts = { userVisibleOnly: true, applicationServerKey: keyBytes(cfg.vapidPublicKey) };
      return reg.pushManager.subscribe(opts).catch(function () {
        // Subscribed earlier with another key: start over.
        return reg.pushManager.getSubscription().then(function (old) {
          return (old ? old.unsubscribe() : Promise.resolve()).then(function () { return reg.pushManager.subscribe(opts); });
        });
      });
    }).then(function (sub) {
      S.reminders.key = key;
      return writePlan().then(function (plan) {
        return call('/sync', { endpoint: sub.endpoint, reminders: plan.map(function (r) { return r.at; }) }).then(function (res) {
          var problem = problemFor(res);
          if (problem) throw new Error(problem);
          lastSentSig = sub.endpoint + '|' + plan.map(function (r) { return r.at; }).join(',');
          Object.assign(S.reminders, { enabled: true, endpoint: sub.endpoint, lastSync: Date.now(), lastError: '' });
          flushSave();
          openSheetView();
          render();
          toast(tr('Reminders are on'));
        });
      });
    }).catch(function (err) {
      toast(tr(err && err.message ? err.message : 'Couldn’t turn on reminders'), true);
    });
  }

  function disable(silent) {
    var endpoint = S.reminders.endpoint;
    return currentSubscription().then(function (sub) {
      var tasks = [];
      if (endpoint || sub) tasks.push(call('/unsubscribe', { endpoint: (sub && sub.endpoint) || endpoint }).catch(function () {}));
      if (sub) tasks.push(sub.unsubscribe().catch(function () {}));
      return Promise.all(tasks);
    }).catch(function () {}).then(function () {
      Object.assign(S.reminders, { enabled: false, endpoint: '', lastSync: 0, lastError: '' });
      lastSentSig = null;
      flushSave();
      if (!silent) { if (V.sheet) openSheetView(); render(); toast(tr('Reminders are off')); }
    });
  }

  function test() {
    var endpoint;
    currentSubscription().then(function (sub) {
      if (!sub) throw new Error('This phone has no push subscription. Turn reminders on again.');
      endpoint = sub.endpoint;
      // The push carries no text, so the test reminder is left for the service worker first.
      return JStore.get('kv', 'reminderPlan');
    }).then(function (plan) {
      var now = Date.now();
      plan = (plan || []).concat([{ at: now, tag: 'test-' + now, title: 'Test reminder', body: 'Shift reminders are working.' }]);
      return JStore.put('kv', 'reminderPlan', plan);
    }).then(function () {
      toast(tr('Sending a test…'));
      return call('/test', { endpoint: endpoint });
    }).then(function (res) {
      if (res.ok) { toast(tr('Test sent. It should arrive in a few seconds.')); return; }
      throw new Error(problemFor(res) || 'Apple’s push service refused the test (' + res.status + '). Turn reminders off and on again.');
    }).catch(function (err) { toast(tr(err.message), true); });
  }

  function statusText() {
    var r = S.reminders;
    if (!r.enabled) return tr('Off. Turn them on to get a notification before each shift.');
    if (r.lastError) return tr(r.lastError);
    var n = JC.reminderPlan(S, Date.now()).length;
    return JC.fmt(n === 1 ? 'On. {0} reminder planned for the next 5 weeks.' : 'On. {0} reminders planned for the next 5 weeks.', n);
  }
  function when(ms) { return JC.formatDateShort(JC.todayIso(ms)) + ' ' + fmtTime(JC.hmOf(new Date(ms))); }

  function drawSheet() {
    var r = S.reminders, body = '';
    if (isIOS() && !isStandalone()) {
      body = card('<p class="text-sm font-bold">' + T('First, add JiksChrono to your Home Screen') + '</p>' +
        '<ol class="list-decimal ps-5 text-xs muted space-y-1"><li>' + T('In Safari, tap the Share button.') + '</li><li>' + T('Tap “Add to Home Screen”, then “Add”.') + '</li>' +
        '<li>' + T('Open JiksChrono from the Home Screen and come back here.') + '</li></ol>' +
        '<p class="text-[11px] faint">' + T('iPhone only allows notifications for web apps on the Home Screen (iOS 16.4 or later).') + '</p>', { cls: 'space-y-2' });
    } else if (!supported()) {
      body = emptyState('This browser can’t receive push notifications. On iPhone, update to iOS 16.4 or later and open JiksChrono from the Home Screen.');
    } else if (r.enabled) {
      var plan = JC.reminderPlan(S, Date.now());
      body = card('<p class="text-sm font-bold flex items-center gap-2">' + icon(r.lastError ? 'alert-triangle' : 'bell-ring', 'w-4 h-4 ' + (r.lastError ? 'text-rose-500' : 'accent-ink')) + T(r.lastError ? 'Needs attention' : 'Reminders are on') + '</p>' +
        '<p class="text-xs muted">' + esc(statusText()) + '</p>' +
        (r.lastSync ? '<p class="text-[11px] faint">' + F('Server updated {0}', when(r.lastSync)) + '</p>' : ''), { cls: 'space-y-1.5' }) +
        (plan.length ? sectionLabel('Next reminders') + plan.slice(0, 5).map(function (p) {
          return '<div class="card-surface rounded-xl px-3 py-2 text-xs flex justify-between gap-2"><span class="truncate">' + esc(p.title) + '</span><span class="muted shrink-0">' + esc(when(p.at)) + '</span></div>';
        }).join('') : '') +
        ghostBtn('Send a test notification', test, 'send', 'w-full') +
        ghostBtn('Update the server now', function () { sync(true).then(function () { if (V.sheet) refreshSheet(); }); }, 'refresh-cw', 'w-full') +
        dangerButton('Turn reminders off', function () { disable(); });
    } else {
      body = card('<p class="text-sm">' + T('Get a notification before each shift, and a reminder to punch out when it ends.') + '</p>' +
        '<div class="space-y-1"><p class="text-xs muted">' + T('Reminder key') + '</p>' +
        '<input id="reminder-key" type="text" value="' + esc(r.key) + '" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" class="field w-full font-mono font-bold tracking-wider" />' +
        '<p class="text-[11px] faint">' + T('The key that was made when your reminder server was set up. You only enter it once.') + '</p></div>' +
        accentBtn('Turn on reminders', enable, 'bell', 'w-full py-3.5'), { cls: 'space-y-3' });
    }
    return sheetHeader('Shift reminders', openSettings, 'Done', closeSheet, 'Back') + sheetBody(body +
      '<p class="text-[11px] faint px-1">' + T('Privacy: only the times reminders are due and this phone’s push address go to the JiksChrono reminder server. Shift names, clients and timesheets stay on this phone.') + '</p>', 'space-y-3');
  }
  function openSheetView() { openSheet(drawSheet); }

  function init() {
    if (S.reminders.enabled) setTimeout(function () { sync(false); }, 1500);
    window.addEventListener('online', function () { sync(false); });
  }

  return {
    init: init, stateChanged: stateChanged, sync: sync, enable: enable, disable: disable, test: test,
    openSheet: openSheetView, statusText: statusText,
  };
})();
