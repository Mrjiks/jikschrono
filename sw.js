/* JiksChrono service worker: works offline, and shows shift reminders.
 * Bump CACHE_VERSION every time you publish changed files, so phones pick up the update. */
'use strict';

importScripts('./js/strings.js', './js/i18n.js', './js/config.js', './js/core.js', './js/store.js');

var CACHE_VERSION = 'jikschrono-v1.1.8';
var APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/strings.js',
  './js/i18n.js',
  './js/config.js',
  './js/core.js',
  './js/store.js',
  './js/app.js',
  './js/screens.js',
  './js/sheets.js',
  './js/importer.js',
  './js/shifts.js',
  './js/reports.js',
  './js/dashboard.js',
  './js/export.js',
  './js/reminders.js',
  './vendor/lucide.min.js',
  './vendor/xlsx.full.min.js',
  './vendor/jspdf.umd.min.js',
  './vendor/pptxgen.bundle.js',
  './vendor/pdf.min.js',
  './vendor/pdf.worker.min.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      // cache: 'reload' bypasses the HTTP cache so a new version never mixes in stale files
      return cache.addAll(APP_SHELL.map(function (url) { return new Request(url, { cache: 'reload' }); }));
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) { return key !== CACHE_VERSION ? caches.delete(key) : null; }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(caches.match('./index.html').then(function (cached) { return cached || fetch(req); }));
    return;
  }
  event.respondWith(caches.match(req, { ignoreSearch: true }).then(function (cached) { return cached || fetch(req); }));
});

// ---- reminders ---------------------------------------------------------------------------------
// The server's push carries no text. The reminder text was saved on the phone when the shifts were
// planned, so it is read from storage here. iPhone requires a notification for every push, so if
// nothing is due (for example a shift was deleted after the server was told), a short note is shown.

self.addEventListener('push', function (event) {
  event.waitUntil(showDue());
});

function showDue() {
  var now = Date.now();
  return Promise.all([JStore.get('kv', 'reminderPlan'), JStore.get('kv', 'shown'), JStore.get('kv', 'state').catch(function () { return null; })]).then(function (res) {
    var plan = res[0] || [];
    var shown = res[1] || {};
    // Punch reminders only make sense if the timer is (or isn't) running for that client right now.
    var timer = res[2] && res[2].timer;
    var running = function (cid) { return !!(timer && timer.isRunning && timer.clientId === cid); };
    if (res[2] && res[2].settings && self.I18N) I18N.use(res[2].settings.appLanguage);
    var due = JC.dueReminders(plan, shown, now).filter(function (r) {
      if (r.ifRunning && !running(r.ifRunning)) return false;
      if (r.ifNotRunning && running(r.ifNotRunning)) return false;
      return true;
    });
    if (due.length === 0) {
      // iPhone needs a notification for every push, even when the reminder no longer applies.
      return self.registration.showNotification('JiksChrono', {
        body: timer && timer.isRunning ? JC.tr('You are clocked in. Open JiksChrono to see your time card.') : JC.tr('You have a shift reminder. Open JiksChrono to see your shifts.'),
        tag: 'jikschrono-generic', icon: './icons/icon-192.png', badge: './icons/icon-192.png',
      });
    }
    // Keep only recent "shown" marks so the list doesn't grow forever.
    var keep = {};
    Object.keys(shown).forEach(function (k) { if (shown[k] > now - 2 * 86400000) keep[k] = shown[k]; });
    due.forEach(function (r) { keep[r.tag + '@' + r.at] = now; });
    return JStore.put('kv', 'shown', keep).catch(function () {}).then(function () {
      return Promise.all(due.map(function (r) {
        return self.registration.showNotification(r.title, {
          body: r.body, tag: r.tag, icon: './icons/icon-192.png', badge: './icons/icon-192.png',
          data: { tab: r.tab || 'shifts' },
        });
      }));
    });
  }).catch(function () {
    return self.registration.showNotification('JiksChrono', { body: 'You have a shift reminder.', tag: 'jikschrono-generic' });
  });
}

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var tab = (event.notification.data && event.notification.data.tab) || 'shifts';
  var target = new URL('./?tab=' + tab, self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if ('focus' in list[i]) {
          list[i].postMessage({ type: 'open-tab', tab: tab });
          return list[i].focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
