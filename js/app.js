/* JiksChrono app shell: the state and every change to it (with date locks), Face ID, the screen
 * and sheet rendering, shared building blocks, dialogs, punch in with location, photos and files.
 * Screens: screens.js, shifts.js, reports.js. Editors and settings: sheets.js. Files: export.js. */
'use strict';

var S = null;          // the app data, same shape as the Android app's (see core.js)
var V = {};            // what the screens show: tab, filters, the open sheet; not saved
var storageOk = true;
var saveTimer = null;
var lastRenderedDay = null;
var editsUnlockedUntil = 0;
var muteToasts = false;
var lastBlocked = false;
var esc = JC.esc;

var PAL = { danger: '#F43F5E', amber: '#FBBF24', violet: '#A78BFA', blue: '#60A5FA', green: '#10B981' };
var ACCENT_PRESETS = [['Neon lime', '#B8F226'], ['Electric cyan', '#22D3EE'], ['Royal violet', '#A78BFA'], ['Solar amber', '#FBBF24'], ['Vibrant coral', '#FB7185'],
  ['Sky blue', '#38BDF8'], ['Ocean blue', '#60A5FA'], ['Orchid', '#C084FC'], ['Hot pink', '#F472B6'], ['Tangerine', '#FB923C'], ['Emerald', '#34D399'], ['Teal', '#2DD4BF']];
var SWATCHES = ['#B8F226', '#22D3EE', '#60A5FA', '#38BDF8', '#A78BFA', '#C084FC', '#F472B6', '#FB7185', '#FB923C', '#FBBF24', '#34D399', '#9CA3AF'];
var TABS = [
  { id: 'OVERVIEW', label: 'Overview', icon: 'bar-chart-3' },
  { id: 'PROJECTS', label: 'Projects', icon: 'folder' },
  { id: 'SHIFTS', label: 'Shifts', icon: 'calendar-clock' },
  { id: 'TIMECARD', label: 'Time card', icon: 'timer' },
  { id: 'TIMESHEETS', label: 'Time sheets', icon: 'list-checks' },
  { id: 'REPORTS', label: 'Reports', icon: 'file-bar-chart' },
];

// ---- words in the app language ------------------------------------------------------------------

/** Translated and escaped, ready for HTML. */
function T(s) { return esc(JC.tr(s)); }
/** A translated phrase with {0}, {1}… filled in, escaped. */
function F(key) { return esc(JC.fmt.apply(null, arguments)); }
function tr(s) { return JC.tr(s); }

// ---- event handlers: closures registered per render, called from onclick="A('s',3,this,event)" ----

var HANDLERS = { s: [], h: [], d: [], l: [] };
var scope = 's';
function on(fn) { HANDLERS[scope].push(fn); return 'A(\'' + scope + '\',' + (HANDLERS[scope].length - 1) + ',this,event)'; }
window.A = function (s, i, el, ev) { var fn = HANDLERS[s][i]; if (fn) fn(el, ev); };
function inScope(s, build) { var prev = scope; scope = s; HANDLERS[s] = []; try { return build(); } finally { scope = prev; } }

// ---- state & storage ----------------------------------------------------------------------------

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 250);
  if (window.Reminders) Reminders.stateChanged();
}
function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  return JStore.put('kv', 'state', S).then(function () { storageOk = true; }).catch(function (err) {
    storageOk = false;
    console.error('save failed', err);
    toast(tr('Could not save on this phone') + ': ' + (err && err.message ? err.message : 'storage error'), true);
  });
}

/** Puts [next] in place, saves it and redraws. */
function commit(next) {
  S = next;
  save();
  render();
}

/**
 * Every change goes through here, as on Android. A change to a locked date (or to the locks
 * themselves) waits for Face ID or the passcode, then is made.
 */
function update(fn) {
  var next = fn(S);
  if (!next || next === S) { lastBlocked = false; return S; }
  if (Date.now() > editsUnlockedUntil && JC.Locks.needsUnlock(S, next)) {
    lastBlocked = true;
    muteToasts = true;
    setTimeout(function () { muteToasts = false; }, 0);
    askOwner('Unlock locked dates', JC.fmt('Dates up to {0} are locked', JC.formatDateShort(S.settings.lockedUntil)), function () {
      editsUnlockedUntil = Date.now() + 5 * 60000;
      commit(fn(S));
      toast(tr('Saved'));
    }, function () { toast(tr('Not saved: those dates are locked')); });
    return S;
  }
  lastBlocked = false;
  commit(next);
  return next;
}

document.addEventListener('visibilitychange', function () {
  if (!S) return;
  if (document.visibilityState === 'hidden') {
    if (saveTimer) flushSave();
    if (!authenticating) { backgroundAt = Date.now(); editsUnlockedUntil = 0; }
  } else {
    if (!authenticating && backgroundAt && S.settings.appLock && Date.now() - backgroundAt >= S.settings.lockAfterSeconds * 1000) lockApp();
    backgroundAt = 0;
    var extended = JC.ShiftOps.extendRepeats(S, JC.todayIso());
    if (extended !== S) commit(extended); else render();
    if (window.Reminders) Reminders.stateChanged();
  }
});
window.addEventListener('pagehide', function () { if (saveTimer) flushSave(); });

// ---- small lookups --------------------------------------------------------------------------------

function activeClients() { return S.clients.filter(function (c) { return !c.archived; }); }
function projectsOf(cid) { return S.projects.filter(function (p) { return p.clientId === cid && !p.archived; }); }
function mins(e) { return JC.minutes(S, e); }
function money(v) { return esc(JC.formatMoney(v, S.settings)); }
function colorOf(x, fb) { return JC.safeColor(x && x.color, fb); }
function clientColor(id) { return colorOf(JC.client(S, id)); }
function fmtTime(hm) { return JC.formatTime(hm, S.settings); }

// ---- rendering ------------------------------------------------------------------------------------

function icons() { if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } }); }

function applyTheme() {
  var root = document.documentElement;
  var s = S.settings;
  root.classList.toggle('dark', !!s.darkMode);
  root.classList.toggle('light', !s.darkMode);
  root.style.setProperty('--accent', JC.safeColor(s.accentHex, '#B8F226'));
  root.style.setProperty('--accent-fg', '#0D0E10');
  if (window.I18N) I18N.use(s.appLanguage);
  root.lang = s.appLanguage === 'DE' ? 'de' : s.appLanguage === 'AR' ? 'ar' : 'en';
  root.dir = s.appLanguage === 'AR' ? 'rtl' : 'ltr';
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', s.darkMode ? '#0D0E10' : '#F3F4F6');
}

function renderNav() {
  var nav = document.getElementById('bottom-nav');
  nav.innerHTML = TABS.map(function (t) {
    var active = V.tab === t.id;
    var dot = t.id === 'TIMECARD' && S.timer.isRunning
      ? '<span class="absolute top-0 end-0 w-2.5 h-2.5 rounded-full ' + (S.timer.isPaused ? 'bg-amber-400' : 'accent-bg animate-pulse') + '"></span>' : '';
    return '<button onclick="switchTab(\'' + t.id + '\')" class="flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 ' + (active ? 'accent-ink font-semibold' : 'muted') + '" aria-label="' + T(t.label) + '">' +
      '<span class="relative px-3 py-1 rounded-full ' + (active ? 'accent-soft' : '') + '"><i data-lucide="' + t.icon + '" class="w-5 h-5"></i>' + dot + '</span>' +
      '<span class="text-[10px] leading-tight truncate max-w-full">' + T(t.label) + '</span></button>';
  }).join('');
}

/** Keeps the cursor (and scroll) in place when a part of the page is redrawn. */
function keepFocus(container, draw) {
  var active = document.activeElement;
  var focusId = active && active.id && container.contains(active) ? active.id : null;
  var caret = focusId && typeof active.selectionStart === 'number' ? active.selectionStart : null;
  draw();
  if (focusId) {
    var el = document.getElementById(focusId);
    if (el) { el.focus({ preventScroll: true }); if (caret != null && el.setSelectionRange) try { el.setSelectionRange(caret, caret); } catch (e) { /* not text */ } }
  }
}

function render() {
  if (!S) return;
  applyTheme();
  renderNav();
  lastRenderedDay = JC.todayIso();
  var container = document.getElementById('screen-container');
  keepFocus(container, function () {
    container.innerHTML = inScope('s', function () {
      switch (V.tab) {
        case 'PROJECTS': return renderProjectsScreen();
        case 'SHIFTS': return renderShiftsScreen();
        case 'TIMECARD': return renderTimeCardScreen();
        case 'TIMESHEETS': return renderTimeSheetsScreen();
        case 'REPORTS': return renderReportsScreen();
        default: return renderOverviewScreen();
      }
    });
  });
  if (V.sheet) refreshSheet();
  if (V.dialog) refreshDialog();
  icons();
  if (V.afterRender) { var f = V.afterRender; V.afterRender = null; f(); }
}

function switchTab(id) {
  V.tab = id;
  V.paintMode = false;
  render();
  document.getElementById('screen-container').scrollTop = 0;
}

/** Updates running clocks every second without redrawing. */
function tick() {
  if (!S) return;
  if (JC.todayIso() !== lastRenderedDay) { render(); return; }
  var now = Date.now();
  if (!S.timer.isRunning) return;
  var secs = Math.floor(JC.elapsedMillis(S.timer, now) / 1000);
  document.querySelectorAll('[data-live="clock"]').forEach(function (el) { el.textContent = JC.formatClock(secs); });
  var net = JC.TimerOps.netMinutes(S, now);
  var t = S.timer;
  var rate = JC.isBillable(S, t.clientId, t.projectId) ? JC.rateFor(S, t.clientId, t.projectId) : 0;
  document.querySelectorAll('[data-live="earn"]').forEach(function (el) { el.textContent = JC.formatMoney(net / 60 * rate, S.settings); });
  if (now % 60000 < 1000 && (V.tab === 'OVERVIEW' || V.tab === 'TIMECARD') && !V.sheet && !V.dialog) render();
}

// ---- toast ----------------------------------------------------------------------------------------

/** A short confirmation. Things done get a tick; refusals and failures get a warning sign. */
function toast(msg, warn) {
  if (muteToasts) return;
  msg = String(msg);
  var refused = warn === true || /(^not |failed|isn't|can't|locked|nicht|fehlgeschlagen|لم |فشل)/i.test(msg);
  var done = !refused && /(saved|added|deleted|logged|marked|started|imported|loaded|adjusted|gespeichert|hinzugefügt|gelöscht|تم)/i.test(msg);
  var t = document.getElementById('toast');
  document.getElementById('toast-inner').innerHTML =
    (done ? '<i data-lucide="check-circle-2" class="w-4 h-4 accent-ink shrink-0"></i>' : refused ? '<i data-lucide="alert-circle" class="w-4 h-4 text-amber-400 shrink-0"></i>' : '') +
    '<span>' + esc(msg) + '</span>';
  icons();
  t.classList.remove('opacity-0', 'translate-y-3');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(function () { t.classList.add('opacity-0', 'translate-y-3'); }, 2800);
}
function hideToast() {
  clearTimeout(window._toastTimer);
  document.getElementById('toast').classList.add('opacity-0', 'translate-y-3');
}

// ---- sheets ---------------------------------------------------------------------------------------

/** Shows a sheet drawn by [draw]; it is drawn again whenever the data changes or refreshSheet() is called. */
function openSheet(draw, opts) {
  V.sheet = { draw: draw, full: !(opts && opts.short) };
  var modal = document.getElementById('modal-root');
  modal.classList.remove('hidden');
  modal.innerHTML = '';
  refreshSheet(true);
}
function refreshSheet(fresh) {
  if (!V.sheet) return;
  var modal = document.getElementById('modal-root');
  var body = modal.querySelector('.sheet-body');
  var top = body && !fresh ? body.scrollTop : 0;
  keepFocus(modal, function () {
    modal.innerHTML = '<div class="sheet app-shell w-full ' + (V.sheet.full ? 'h-[94%]' : '') + ' rounded-t-[28px] sm:rounded-[28px] border-t sm:border flex flex-col overflow-hidden shadow-2xl">' +
      inScope('h', V.sheet.draw) + '</div>';
  });
  var nb = modal.querySelector('.sheet-body');
  if (nb) nb.scrollTop = top;
  icons();
}
function closeSheet() {
  V.sheet = null;
  var modal = document.getElementById('modal-root');
  modal.classList.add('hidden');
  modal.innerHTML = '';
  HANDLERS.h = [];
  render();
}
document.addEventListener('click', function (ev) {
  if (ev.target && ev.target.id === 'modal-root' && V.sheet && V.sheet.full === false) closeSheet();
});

/** Cancel on the left, the title, and an action on the right, as on Android. */
function sheetHeader(title, onCancel, action, onAction, cancelLabel) {
  return '<div class="shrink-0 border-b border-subtle"><div class="flex items-center px-3 py-2.5 gap-2">' +
    '<div class="flex-1 min-w-0">' + (onCancel ? '<button onclick="' + on(onCancel) + '" class="text-sm muted px-2 py-1">' + T(cancelLabel || 'Cancel') + '</button>' : '') + '</div>' +
    '<h2 class="text-base font-bold text-center truncate max-w-[55%]">' + T(title) + '</h2>' +
    '<div class="flex-1 min-w-0 text-end">' + (action ? '<button onclick="' + on(onAction) + '" class="text-sm font-bold accent-ink px-2 py-1">' + T(action) + '</button>' : '') + '</div>' +
    '</div></div>';
}
function sheetBody(html, cls) { return '<div class="sheet-body flex-1 overflow-y-auto no-scrollbar p-4 pb-8 space-y-4 ' + (cls || '') + '">' + html + '</div>'; }

// ---- dialogs (over sheets): confirm, choices, a reason, Face ID ------------------------------------

/**
 * opts: title, body, actions [{label, fn, tone: 'accent'|'danger'|'muted', keep}], input {placeholder,
 * required, value}, working (shows progress), onDismiss. An action gets the typed text.
 */
function dialog(opts) {
  V.dialog = opts;
  V.dialogText = opts.input ? (opts.input.value || '') : '';
  refreshDialog(true);
}
function refreshDialog(fresh) {
  var o = V.dialog;
  var root = document.getElementById('dialog-root');
  if (!o) { root.classList.add('hidden'); root.innerHTML = ''; return; }
  root.classList.remove('hidden');
  keepFocus(root, function () {
    root.innerHTML = inScope('d', function () {
      var ok = !o.input || !o.input.required || V.dialogText.trim();
      return '<div class="card-surface rounded-[26px] w-full max-w-sm p-5 space-y-4 shadow-2xl">' +
        '<h3 class="text-lg font-bold">' + T(o.title) + '</h3>' +
        (o.body ? '<p class="text-sm muted whitespace-pre-line">' + (o.bodyHtml ? o.body : esc(JC.tr(o.body))) + '</p>' : '') +
        (o.working ? '<div class="h-1 rounded-full card2 overflow-hidden"><div class="h-full w-1/3 accent-bg rounded-full progress-slide"></div></div>' : '') +
        (o.input ? '<textarea id="dialog-input" rows="2" oninput="' + on(function (el) { var was = !!V.dialogText.trim(); V.dialogText = el.value; if (was !== !!el.value.trim()) refreshDialog(); }) + '" placeholder="' + T(o.input.placeholder || '') + '" class="field w-full">' + esc(V.dialogText) + '</textarea>' +
          (o.input.required ? '<p class="text-xs faint">' + T('A reason is required.') + '</p>' : '') : '') +
        '<div class="flex flex-wrap justify-end gap-x-5 gap-y-3 pt-1">' +
        (o.actions || []).map(function (a, i) {
          var disabled = a.needsText && !ok;
          var tone = disabled ? 'faint' : a.tone === 'danger' ? 'text-rose-500' : a.tone === 'muted' ? 'muted' : 'accent-ink';
          return '<button ' + (disabled ? 'disabled ' : '') + 'onclick="' + on(function () {
            if (!a.keep) closeDialog();
            if (a.fn) a.fn(V.dialogText.trim());
          }) + '" class="text-sm ' + (a.tone === 'muted' ? '' : 'font-bold') + ' ' + tone + '">' + T(a.label) + '</button>';
        }).join('') + '</div></div>';
    });
  });
  icons();
  if (fresh) { var inp = document.getElementById('dialog-input'); if (inp) setTimeout(function () { inp.focus(); }, 50); }
}
function closeDialog() {
  V.dialog = null;
  refreshDialog();
}
document.addEventListener('click', function (ev) {
  if (ev.target && ev.target.id === 'dialog-root' && V.dialog && !V.dialog.working) {
    var d = V.dialog; closeDialog(); if (d.onDismiss) d.onDismiss();
  }
});

function confirmDialog(title, body, action, fn, keepLabel, danger) {
  dialog({ title: title, body: body, actions: [
    { label: keepLabel || 'Cancel', tone: 'muted' },
    { label: action, tone: danger === false ? 'accent' : 'danger', fn: fn },
  ] });
}

/** Asks why a punched session or entry is changed; the change waits for the answer. */
function askReason(title, change, apply) {
  dialog({
    title: title, body: JC.fmt('Change: {0}. The time, your location and this reason are kept with it.', change),
    input: { placeholder: 'Why did you make this change?', required: true },
    actions: [{ label: 'Cancel', tone: 'muted' }, { label: 'Save change', needsText: true, fn: apply }],
  });
}

// ---- Face ID / passcode: a passkey on this phone, checked before locked things change --------------

var authenticating = false;
var backgroundAt = 0;
var appLocked = false;
var OWNER_KEY = 'ownerCredential';

function b64(bytes) { return btoa(String.fromCharCode.apply(null, new Uint8Array(bytes))); }
function unb64(s) { var b = atob(s); var out = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; }
function randomBytes(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return a; }
function ownerSupported() { return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext); }

/** Makes the passkey that stands for "the phone's owner" (Face ID, Touch ID or the passcode). */
function ownerSetup() {
  authenticating = true;
  return navigator.credentials.create({ publicKey: {
    rp: { name: 'JiksChrono', id: location.hostname },
    user: { id: randomBytes(16), name: 'JiksChrono', displayName: 'JiksChrono' },
    challenge: randomBytes(32),
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    timeout: 60000, attestation: 'none',
  } }).then(function (cred) {
    return JStore.put('kv', OWNER_KEY, b64(cred.rawId)).then(function () { return true; });
  }).finally(function () { authenticating = false; });
}
function ownerCheck(id) {
  authenticating = true;
  return navigator.credentials.get({ publicKey: {
    challenge: randomBytes(32), rpId: location.hostname, userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: unb64(id), transports: ['internal'] }],
  } }).then(function () { return true; }).finally(function () { authenticating = false; });
}

/**
 * Asks for Face ID (or the passcode) before [onOk]. Without a passkey on this phone it goes ahead
 * when [okWithoutLock], and otherwise makes one first.
 */
function askOwner(title, subtitle, onOk, onCancel, okWithoutLock) {
  if (okWithoutLock === undefined) okWithoutLock = true;
  JStore.get('kv', OWNER_KEY).catch(function () { return null; }).then(function (id) {
    if (!ownerSupported()) {
      if (okWithoutLock) onOk(); else toast(tr('Face ID is not available here. Open JiksChrono from the Home Screen.'), true);
      return;
    }
    if (!id && okWithoutLock) { onOk(); return; }
    dialog({
      title: title, body: subtitle || (id ? 'Use Face ID or your passcode to continue.' : 'JiksChrono will use Face ID or your passcode to check it is you.'),
      onDismiss: onCancel,
      actions: [{ label: 'Cancel', tone: 'muted', fn: function () { if (onCancel) onCancel(); } },
        { label: 'Use Face ID', fn: function () {
          (id ? ownerCheck(id) : ownerSetup()).then(function () { onOk(); }).catch(function (err) {
            if (!id) toast(tr('Set up Face ID or a passcode on your iPhone first'), true);
            else toast(tr('Not confirmed') + (err && err.name && err.name !== 'NotAllowedError' ? ' (' + err.name + ')' : ''), true);
            if (onCancel) onCancel();
          });
        } }],
    });
  });
}

function lockApp() { appLocked = true; renderLock(); }
function renderLock() {
  var root = document.getElementById('lock-root');
  if (!appLocked) { root.classList.add('hidden'); root.innerHTML = ''; return; }
  root.classList.remove('hidden');
  root.innerHTML = inScope('l', function () {
    return '<div class="flex flex-col items-center justify-center gap-4 h-full p-8 text-center">' +
      '<div class="w-20 h-20 rounded-full card2 flex items-center justify-center"><i data-lucide="lock" class="w-9 h-9 accent-ink"></i></div>' +
      '<p class="text-2xl font-bold">' + T('JiksChrono is locked') + '</p>' +
      '<p class="text-sm muted">' + T('Use Face ID or your passcode to open it.') + '</p>' +
      accentBtn('Unlock', function () { unlockApp(); }, 'lock-open') + '</div>';
  });
  icons();
}
function unlockApp() {
  JStore.get('kv', OWNER_KEY).catch(function () { return null; }).then(function (id) {
    if (!id || !ownerSupported()) { appLocked = false; renderLock(); return; }
    ownerCheck(id).then(function () { appLocked = false; renderLock(); }).catch(function () { toast(tr('Not confirmed'), true); });
  });
}

// ---- building blocks (the Android components) -----------------------------------------------------

function icon(name, cls, style) { return '<i data-lucide="' + name + '" class="' + (cls || 'w-4 h-4') + '"' + (style ? ' style="' + style + '"' : '') + '></i>'; }
function card(html, opts) {
  opts = opts || {};
  var border = opts.border ? ' style="border-color:' + opts.border + '"' : '';
  var tag = opts.onclick ? 'button type="button" onclick="' + on(opts.onclick) + '"' : 'div';
  return '<' + tag + ' class="card-surface block w-full text-start ' + (opts.radius || 'rounded-[18px]') + ' ' + (opts.pad || 'p-4') + ' ' + (opts.cls || 'space-y-3') + '"' + border + '>' + html + '</' + tag.split(' ')[0] + '>';
}
function screenHeader(title, overline, actions) {
  return '<div class="flex items-center gap-2 pt-1"><div class="flex-1 min-w-0">' +
    (overline ? '<p class="text-xs muted font-semibold">' + T(overline) + '</p>' : '') +
    '<h1 class="text-[26px] font-bold tracking-tight leading-tight">' + T(title) + '</h1></div>' +
    '<div class="flex items-center gap-2 shrink-0">' + (actions || '') + '</div></div>';
}
function accentBtn(label, fn, ic, cls) {
  return '<button type="button" onclick="' + on(fn) + '" class="accent-bg rounded-full px-4 py-2.5 text-sm font-bold inline-flex items-center justify-center gap-1.5 ' + (cls || '') + '">' + (ic ? icon(ic, 'w-4 h-4') : '') + '<span>' + T(label) + '</span></button>';
}
function ghostBtn(label, fn, ic, cls) {
  return '<button type="button" onclick="' + on(fn) + '" class="card-surface rounded-full px-4 py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-1.5 ' + (cls || '') + '">' + (ic ? icon(ic, 'w-4 h-4 accent-ink') : '') + '<span>' + T(label) + '</span></button>';
}
function textAction(label, fn, cls) { return '<button type="button" onclick="' + on(fn) + '" class="text-sm ' + (cls || 'font-bold accent-ink') + '">' + T(label) + '</button>'; }
function iconSquare(ic, label, fn, accent) {
  return '<button type="button" onclick="' + on(fn) + '" aria-label="' + T(label) + '" class="w-[42px] h-[42px] rounded-[14px] flex items-center justify-center ' + (accent ? 'accent-bg' : 'card-surface') + '">' + icon(ic, 'w-5 h-5') + '</button>';
}
function sectionLabel(text) { return '<p class="text-[11px] font-bold uppercase tracking-wider muted px-1">' + T(text) + '</p>'; }
function pill(text, selected, fn, dot, filled, raw) {
  return '<button type="button" onclick="' + on(fn) + '" class="shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 border ' +
    (selected ? (filled ? 'accent-bg border-transparent' : 'accent-soft accent-border') : 'card-surface') + '">' +
    (dot ? '<span class="w-2 h-2 rounded-full" style="background:' + dot + '"></span>' : '') + (raw ? esc(text) : T(text)) + '</button>';
}
function pillRow(html) { return '<div class="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4">' + html + '</div>'; }
/** options: [[value, label]]. */
function segmented(options, selected, fn, cls) {
  return '<div class="card-surface rounded-[14px] p-[3px] flex ' + (cls || '') + '">' + options.map(function (o) {
    var onIt = o[0] === selected;
    return '<button type="button" onclick="' + on(function () { fn(o[0]); }) + '" class="flex-1 min-w-0 rounded-[11px] py-2 text-xs font-semibold truncate ' + (onIt ? 'accent-bg' : 'muted') + '">' + T(o[1]) + '</button>';
  }).join('') + '</div>';
}
function toggle(onIt, fn) {
  return '<button type="button" onclick="' + on(fn) + '" role="switch" aria-checked="' + !!onIt + '" class="switch shrink-0 ' + (onIt ? 'on' : '') + '"><span></span></button>';
}
function switchRow(label, onIt, sub, fn) {
  return labeledRow(label, sub, toggle(onIt, function () { fn(!onIt); }));
}
function labeledRow(label, sub, trailing, rawLabel) {
  return '<div class="flex items-center gap-3 min-h-[40px]"><div class="flex-1 min-w-0"><p class="text-sm font-medium">' + (rawLabel ? label : T(label)) + '</p>' +
    (sub ? '<p class="text-xs muted mt-0.5">' + esc(sub) + '</p>' : '') + '</div><div class="flex items-center gap-2 shrink-0">' + (trailing || '') + '</div></div>';
}
function groupCard(rows) { return '<div class="card-surface rounded-[18px] px-4 divide">' + rows.filter(Boolean).map(function (r) { return '<div class="py-2.5">' + r + '</div>'; }).join('') + '</div>'; }
function stepBtn(label, fn) { return '<button type="button" onclick="' + on(fn) + '" class="card2 rounded-[10px] px-3 py-1.5 text-xs font-bold">' + esc(label) + '</button>'; }
function stepper(value, minus, plus, minusLabel, plusLabel) {
  return '<div class="flex items-center gap-1.5">' + stepBtn(minusLabel || '−', minus) + '<span class="text-sm font-bold font-mono min-w-[52px] text-center">' + esc(value) + '</span>' + stepBtn(plusLabel || '+', plus) + '</div>';
}
function dot(color, size) { size = size || 10; return '<span class="inline-block rounded-full shrink-0" style="width:' + size + 'px;height:' + size + 'px;background:' + JC.safeColor(color) + '"></span>'; }
function colorBar(color, h) { return '<span class="inline-block w-1 rounded-full shrink-0" style="height:' + (h || 40) + 'px;background:' + JC.safeColor(color) + '"></span>'; }
function tag(text, color, raw) {
  return '<span class="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold" style="color:' + color + ';background:' + color + '22">' + (raw ? esc(text) : T(text)) + '</span>';
}
function iconChip(ic, tint, size) {
  size = size || 36;
  return '<span class="rounded-full flex items-center justify-center shrink-0" style="width:' + size + 'px;height:' + size + 'px;background:' + tint + '26">' + icon(ic, '', 'width:' + Math.round(size * 0.5) + 'px;height:' + Math.round(size * 0.5) + 'px;color:' + tint) + '</span>';
}
function statTile(ic, tint, value, label, live, valueCls) {
  return '<div class="card-surface rounded-[18px] p-3.5 flex items-center gap-3 flex-1 min-w-0">' + iconChip(ic, tint) +
    '<div class="min-w-0"><p class="text-base font-bold font-mono truncate ' + (valueCls || '') + '"' + (live ? ' data-live="' + live + '"' : '') + '>' + esc(value) + '</p>' +
    '<p class="text-xs muted truncate">' + T(label) + '</p></div></div>';
}
function ring(progress, color, center, size) {
  size = size || 96;
  var r = (size - 8) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, progress || 0));
  return '<div class="relative mx-auto" style="width:' + size + 'px;height:' + size + 'px"><svg width="' + size + '" height="' + size + '" class="-rotate-90">' +
    '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--bg-card-2)" stroke-width="8"/>' +
    '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + c + '" stroke-dashoffset="' + c * (1 - p) + '"/></svg>' +
    '<div class="absolute inset-0 flex flex-col items-center justify-center text-center">' + center + '</div></div>';
}
function stackBar(parts, h, gap) {
  var total = JC.sum(parts, function (x) { return x[1]; });
  if (total <= 0) return '<div class="rounded-full card2" style="height:' + (h || 12) + 'px"></div>';
  return '<div class="flex rounded-full overflow-hidden" style="height:' + (h || 12) + 'px;gap:' + (gap || 0) + 'px">' + parts.filter(function (x) { return x[1] > 0; }).map(function (x) {
    return '<span style="flex:' + x[1] + ';background:' + JC.safeColor(x[0]) + '"></span>';
  }).join('') + '</div>';
}
function emptyState(text, action, fn) {
  return '<div class="card-surface rounded-[18px] p-5 text-center space-y-3"><p class="text-sm muted">' + T(text) + '</p>' + (action ? accentBtn(action, fn, 'plus') : '') + '</div>';
}
function field(id, value, oninput, placeholder, opts) {
  opts = opts || {};
  var common = (id ? 'id="' + id + '" ' : '') + 'placeholder="' + T(placeholder || '') + '" class="field w-full ' + (opts.cls || '') + '" ';
  var handler = (opts.change ? 'onchange' : 'oninput') + '="' + on(function (el) { oninput(el.value, el); }) + '"';
  if (opts.multi) return '<textarea ' + common + 'rows="' + (opts.rows || 3) + '" ' + handler + '>' + esc(value) + '</textarea>';
  return '<input type="' + (opts.type || 'text') + '" ' + (opts.inputmode ? 'inputmode="' + opts.inputmode + '" ' : '') + (opts.step ? 'step="' + opts.step + '" ' : '') + common + 'value="' + esc(value) + '" ' + handler + ' />';
}
function searchField(id, value, oninput, placeholder) {
  return '<div class="relative flex-1 min-w-0">' + icon('search', 'w-[18px] h-[18px] muted absolute top-1/2 -translate-y-1/2 start-3') +
    field(id, value, oninput, placeholder, { cls: 'ps-10 card-surface' }) + '</div>';
}
function numberField(value, fn, cls, decimals) {
  return '<input type="number" inputmode="' + (decimals === false ? 'numeric' : 'decimal') + '" step="' + (decimals === false ? '1' : 'any') + '" value="' + (value == null ? '' : esc(value)) + '" onchange="' + on(function (el) { fn(el.value === '' ? null : Number(el.value)); }) + '" class="field text-end font-mono ' + (cls || 'w-24') + '" />';
}
/** options: [{id, name, color}]. */
function dropdown(options, selected, fn, cls, placeholder) {
  var sel = options.find(function (o) { return o.id === selected; });
  return '<div class="relative ' + (cls || 'w-full') + '">' + (sel && sel.color ? '<span class="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none">' + dot(sel.color, 9) + '</span>' : '') +
    '<select onchange="' + on(function (el) { fn(el.value); }) + '" class="field w-full appearance-none font-semibold pe-8 ' + (sel && sel.color ? 'ps-7' : '') + '">' +
    (!sel ? '<option value="" selected disabled>' + T(placeholder || 'Choose') + '</option>' : '') +
    options.map(function (o) { return '<option value="' + esc(o.id) + '"' + (o.id === selected ? ' selected' : '') + '>' + (o.raw ? esc(o.name) : T(o.name)) + '</option>'; }).join('') +
    '</select>' + icon('chevron-down', 'w-4 h-4 muted absolute end-2.5 top-1/2 -translate-y-1/2 pointer-events-none') + '</div>';
}
function clientOptions(list) { return list.map(function (c) { return { id: c.id, name: c.name, color: colorOf(c), raw: true }; }); }
function timeChip(hm, fn) {
  return '<input type="time" value="' + esc(hm) + '" onchange="' + on(function (el) { if (JC.isHm(el.value)) fn(el.value); }) + '" class="field font-mono font-bold w-[112px] text-center" />';
}
function dateChip(iso, fn, cls) {
  return '<input type="date" value="' + esc(iso) + '" onchange="' + on(function (el) { if (JC.isValidIso(el.value)) fn(el.value); }) + '" class="field font-semibold ' + (cls || '') + '" />';
}
function entryCard(e, fn) {
  var c = JC.client(S, e.clientId);
  return '<button type="button" onclick="' + on(fn) + '" class="card-surface rounded-[18px] p-3.5 w-full text-start flex items-center gap-3">' + colorBar(colorOf(c), 44) +
    '<div class="flex-1 min-w-0"><div class="flex items-center gap-1.5"><p class="text-sm font-bold truncate">' + esc(JC.projectName(S, e.projectId)) + '</p>' +
    (e.useManualDuration ? tag('Adjusted', PAL.amber) : '') + (e.overtimeEnabled ? tag('OT', PAL.violet) : '') + '</div>' +
    '<p class="text-xs muted truncate">' + esc(JC.clientName(S, e.clientId)) + ' · ' + esc(JC.formatDateShort(e.date)) + ' ' +
    (JC.isAbsence(e) ? '· ' + T(JC.dayTypeLabel(e.dayType)) : '(' + esc(fmtTime(e.clockIn)) + '–' + esc(fmtTime(e.clockOut)) + ')') + '</p>' +
    (e.notes.trim() ? '<p class="text-[11px] faint truncate">' + esc(e.notes) + '</p>' : '') + '</div>' +
    '<div class="text-end shrink-0"><p class="text-sm font-bold">' + JC.formatMinutes(mins(e)) + '</p><p class="text-xs font-semibold accent-ink">' + money(JC.earnings(S, e)) + '</p></div></button>';
}
/** "In: 52.52001, 13.40495 ±12 m · at work location"; tapping it opens Maps. */
function placeLine(label, place, work, missing) {
  if (!place && !String(missing || '').trim()) return '';
  var text, warn = false;
  if (!place) { text = JC.fmt('{0}: no location ({1})', tr(label), missing); warn = true; }
  else {
    text = tr(label) + ': ' + JC.Geo.label(place);
    if (work) {
      var at = JC.Geo.isAt(place, work);
      text += ' · ' + (at ? tr('at work location') : JC.fmt('{0} from work location', JC.Geo.distanceLabel(JC.Geo.dist(place, work))));
      if (!at) warn = true;
    }
    if (place.mock) { text += ' · ' + tr('fake location app'); warn = true; }
  }
  var inner = icon(place ? 'map-pin' : 'map-pin-off', 'w-[13px] h-[13px] shrink-0') + '<span>' + esc(text) + '</span>';
  var cls = 'flex items-center gap-1.5 text-[11px] text-start ' + (warn ? 'text-amber-400' : 'muted');
  return place ? '<a href="' + esc(JC.Geo.mapUrl(place)) + '" target="_blank" rel="noopener" onclick="event.stopPropagation()" class="' + cls + '">' + inner + '</a>' : '<p class="' + cls + '">' + inner + '</p>';
}
function editRecords(records) {
  if (!records || !records.length) return '';
  return '<div class="space-y-1.5"><p class="text-xs muted font-semibold">' + T('Changes after punching in') + '</p>' + records.map(function (r) {
    return '<div><p class="text-xs font-semibold">' + esc(JC.EditLog.time(r.atMillis) + ' · ' + r.change) + '</p>' +
      (r.reason ? '<p class="text-xs muted">' + F('Why: {0}', r.reason) + '</p>' : '') +
      '<p class="text-[11px] faint">' + (r.place ? F('Where: {0}', JC.Geo.label(r.place)) : T('Where: not known')) + '</p></div>';
  }).join('') + '</div>';
}
function removableChip(label, onOpen, onRemove) {
  return '<span class="card2 rounded-full ps-2.5 pe-1 py-1 inline-flex items-center gap-1 text-xs font-medium max-w-[220px]">' +
    '<button type="button" onclick="' + on(onOpen || function () {}) + '" class="truncate">' + esc(label) + '</button>' +
    '<button type="button" onclick="' + on(onRemove) + '" aria-label="' + F('Remove {0}', label) + '" class="w-6 h-6 flex items-center justify-center muted">' + icon('x', 'w-3.5 h-3.5') + '</button></span>';
}
function shiftIconBadge(ic, color, size) {
  size = size || 36;
  var c = JC.safeColor(color, '#F472B6');
  return '<span class="rounded-[12px] flex items-center justify-center shrink-0" style="width:' + size + 'px;height:' + size + 'px;background:' + c + '30">' + icon(SHIFT_ICONS[ic] || 'sunrise', '', 'width:' + Math.round(size * 0.55) + 'px;height:' + Math.round(size * 0.55) + 'px;color:' + c) + '</span>';
}
var SHIFT_ICONS = { sunrise: 'sunrise', sun: 'sun', evening: 'sunset', night: 'moon', work: 'briefcase', site: 'hard-hat', shop: 'store', care: 'heart-pulse', school: 'graduation-cap', drive: 'car', cafe: 'coffee', home: 'home', star: 'star' };

// ---- location --------------------------------------------------------------------------------------

/** One position fix: { place } or { error: 'denied' | 'unavailable' | 'timeout' }. */
function locate(ms, maxAge) {
  return new Promise(function (resolve) {
    if (!navigator.geolocation) { resolve({ error: 'unavailable' }); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      resolve({ place: { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracyM: Math.round(pos.coords.accuracy || 0), atMillis: pos.timestamp || Date.now(), mock: false } });
    }, function (err) {
      resolve({ error: err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable' });
    }, { enableHighAccuracy: true, timeout: ms || 30000, maximumAge: maxAge || 0 });
  });
}
/** Whether location was allowed before (so it can be used without asking). */
function locationAllowed() {
  if (!navigator.permissions || !navigator.permissions.query) return Promise.resolve(false);
  return navigator.permissions.query({ name: 'geolocation' }).then(function (r) { return r.state === 'granted'; }, function () { return false; });
}

/** Adds where the phone is to the change made at [at], once found, if location is allowed. */
function placeEdit(at) {
  locationAllowed().then(function (ok) {
    if (!ok) return;
    locate(20000, 60000).then(function (r) {
      if (!r.place) return;
      S = JC.cp(S, {
        timer: JC.cp(S.timer, { edits: JC.EditLog.withPlace(S.timer.edits, at, r.place) }),
        entries: S.entries.map(function (e) { return e.edits.some(function (x) { return x.atMillis === at; }) ? JC.cp(e, { edits: JC.EditLog.withPlace(e.edits, at, r.place) }) : e; }),
      });
      save(); render();
    });
  });
}

// ---- punch in: find the location first, or say why there is none ---------------------------------

var punchReq = null;

function punchIn(req) {
  if (!activeClients().length) { toast(tr('Add a client first')); return; }
  if (S.timer.isRunning) { if (req && req.shiftId) toast(tr('A session is already running')); return; }
  punchReq = req || {};
  locateForPunch();
}
function startShift(shiftId) {
  if (!S.shifts.some(function (s) { return s.id === shiftId; })) return;
  if (S.timer.isRunning) { toast(tr('A session is already running')); return; }
  punchIn({ shiftId: shiftId });
}
function punchStepDialog(title, body, choices) {
  dialog({ title: title, body: body, onDismiss: cancelPunchIn, actions: choices });
}
var WITHOUT = function () { return { label: 'Punch in without location', tone: 'muted', fn: punchReasonStep }; };
var CANCEL_PUNCH = function () { return { label: 'Cancel', tone: 'muted', fn: cancelPunchIn }; };
function locateForPunch() {
  var req = punchReq;
  if (!req) return;
  dialog({ title: 'Finding your location', working: true,
    body: 'Punching in records where you are. Outdoors this takes a few seconds; indoors it can take up to half a minute.',
    actions: [CANCEL_PUNCH()] });
  locate(30000).then(function (r) {
    if (punchReq !== req) return;
    if (r.place) { closeDialog(); finishPunchIn(req, r.place, ''); return; }
    if (r.error === 'denied') {
      punchStepDialog("JiksChrono can't use your location",
        'Punching in records where you are. Allow location for JiksChrono in its app settings, or punch in without a location and say why.\n\n' +
        tr('On iPhone: Settings › Privacy & Security › Location Services › Safari Websites.'),
        [{ label: 'Try again', fn: locateForPunch }, WITHOUT(), CANCEL_PUNCH()]);
    } else {
      punchStepDialog('No location found', "Your phone couldn't find where you are. Move near a window or outside, then try again.",
        [{ label: 'Try again', fn: locateForPunch }, WITHOUT(), CANCEL_PUNCH()]);
    }
  });
}
function punchReasonStep() {
  dialog({ title: 'Punch in without location', body: 'The time card and your timesheet will show this reason instead of a location.',
    input: { placeholder: 'e.g. No GPS signal in the basement', required: true }, onDismiss: cancelPunchIn,
    actions: [CANCEL_PUNCH(), { label: 'Punch in', needsText: true, fn: function (reason) {
      var req = punchReq; if (!req) return;
      if (!reason) { toast(tr('Enter why there is no location')); return; }
      finishPunchIn(req, null, reason);
    } }] });
}
function cancelPunchIn() { punchReq = null; }
function finishPunchIn(req, place, reason) {
  punchReq = null;
  if (S.timer.isRunning) { toast(tr('A session is already running')); return; }
  var shift = req.shiftId ? S.shifts.find(function (s) { return s.id === req.shiftId; }) : null;
  update(function (d) {
    var started = shift ? JC.TimerOps.punchInForShift(d, shift)
      : req.clientId ? JC.TimerOps.punchIn(JC.cp(d, { timer: JC.cp(d.timer, { clientId: req.clientId, projectId: req.projectId || null, clockInTime: '' }) }))
        : JC.TimerOps.punchIn(d);
    return JC.TimerOps.withPunchInPlace(started, place, reason);
  });
  if (shift) V.tab = 'TIMECARD';
  render();
  toast(tr(place ? 'Clocked in. Your location is recorded' : 'Clocked in without a location'));
}

function togglePause() {
  var paused = update(function (d) { return JC.TimerOps.togglePause(d); }).timer.isPaused;
  toast(tr(paused ? 'Timer paused' : 'Timer resumed'));
}
/** Saves the session at once; the punch-out location is added when the phone finds it. */
function punchOut() {
  var saved = 0;
  var after = update(function (d) { var r = JC.TimerOps.punchOut(d, Date.now(), null); saved = r.minutes; return r.d; });
  if (saved <= 0) return;
  toast(JC.fmt('Saved {0} to time sheets', JC.formatMinutes(saved)));
  var entryId = after.entries[0] && after.entries[0].id;
  locationAllowed().then(function (ok) {
    if (!ok || !entryId) return;
    locate(20000, 120000).then(function (r) {
      if (!r.place) return;
      S = JC.cp(S, { entries: S.entries.map(function (e) { return e.id === entryId && !e.punchOutPlace ? JC.cp(e, { punchOutPlace: r.place }) : e; }) });
      save(); render();
    });
  });
}
/** A change to the running session, made after asking why. */
function editSession(title, change, apply) {
  askReason(title, change, function (reason) {
    var at = Date.now();
    update(function (d) { var n = apply(d); return JC.cp(n, { timer: JC.cp(n.timer, { edits: n.timer.edits.concat([{ atMillis: at, change: change, reason: reason, place: null }]) }) }); });
    placeEdit(at);
    toast(tr('Change saved with its reason'));
  });
}
function adjustElapsed(deltaMin) {
  if (!S.timer.isRunning) { update(function (d) { return JC.TimerOps.adjustElapsed(d, deltaMin * 60000); }); toast(tr('Session time adjusted')); return; }
  editSession('Change session time', 'Session time ' + (deltaMin > 0 ? '+' : '−') + JC.formatMinutes(Math.abs(deltaMin)), function (d) { return JC.TimerOps.adjustElapsed(d, deltaMin * 60000); });
}
function setTimerClockIn(hm) {
  var t = S.timer;
  if (!t.isRunning) { update(function (d) { return JC.TimerOps.setClockIn(d, hm); }); return; }
  if (hm === t.clockInTime) return;
  editSession('Change clock-in time', 'Clock in ' + t.clockInTime + ' → ' + hm, function (d) { return JC.TimerOps.setClockIn(d, hm); });
}
function setTimer(patch) { update(function (d) { return JC.cp(d, { timer: JC.cp(d.timer, patch) }); }); }

// ---- photos: taken with the camera, stamped with the time and place --------------------------------

var stampingPhoto = false;

function takePhoto(clientId, onDone) {
  pickFile('image/*', false, function (files) {
    stampingPhoto = true;
    render();
    var taken = Date.now();
    locate(15000, 60000).then(function (r) {
      return stampPhoto(files[0], taken, r.place || null, (JC.client(S, clientId) || {}).name).then(function (blob) {
        var id = JC.newId('f');
        return JStore.put('files', id, blob).then(function () {
          var stamp = JC.isoOf(new Date(taken)).replace(/-/g, '') + '_' + JC.hmOf(new Date(taken)).replace(':', '') + JC.pad(new Date(taken).getSeconds());
          toast(tr(r.place ? 'Photo saved with time and location' : 'Photo saved with the time. No location found'));
          onDone({ id: id, name: 'JiksChrono_' + stamp + '.jpg', uri: 'pwa:' + id, type: 'image/jpeg', size: blob.size, photo: true, takenAtMillis: taken, place: r.place || null });
        });
      });
    }).catch(function () { toast(tr("The photo couldn't be saved")); }).then(function () { stampingPhoto = false; render(); });
  }, 'environment');
}

/** Draws the time, place and client in a corner, like the Android app. */
function stampPhoto(file, taken, place, clientName) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var scale = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight));
      var w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var c = cv.getContext('2d');
      c.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      var d = new Date(taken);
      var off = -d.getTimezoneOffset();
      var zone = (off >= 0 ? '+' : '-') + JC.pad(Math.floor(Math.abs(off) / 60)) + ':' + JC.pad(Math.abs(off) % 60);
      var lines = [JC.isoOf(d) + '  ' + JC.hmOf(d) + ':' + JC.pad(d.getSeconds()) + '  ' + zone, place ? JC.Geo.label(place) : tr('Location unavailable')];
      if (clientName) lines.push(clientName);
      lines.push('JiksChrono');
      var size = Math.max(14, Math.min(w, h) / 26);
      c.font = 'bold ' + size + 'px -apple-system, sans-serif';
      var pad = size * 0.6, lineH = size * 1.25;
      var bw = Math.max.apply(null, lines.map(function (l) { return c.measureText(l).width; })) + pad * 2;
      var bh = lineH * lines.length + pad * 1.4, top = h - bh - pad;
      c.fillStyle = 'rgba(0,0,0,0.59)';
      roundRect(c, pad, top, bw, bh, size / 2); c.fill();
      c.fillStyle = '#fff'; c.shadowColor = '#000'; c.shadowBlur = size / 8;
      lines.forEach(function (l, i) { c.fillText(l, pad * 2, top + pad + lineH * (i + 0.8)); });
      cv.toBlob(function (b) { b ? resolve(b) : reject(new Error('encode')); }, 'image/jpeg', 0.9);
    };
    img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Not a photo')); };
    img.src = url;
  });
}
function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function takePhotoButton(clientId, onDone) {
  return '<div class="space-y-1.5">' + ghostBtn(stampingPhoto ? 'Adding time and location…' : 'Take photo', function () { if (!stampingPhoto) takePhoto(clientId, onDone); }, 'camera') +
    (stampingPhoto ? '<div class="h-1 rounded-full card2 overflow-hidden mx-1"><div class="h-full w-1/3 accent-bg rounded-full progress-slide"></div></div>' : '') + '</div>';
}

// ---- files: attachments, exports and backups ------------------------------------------------------

var MIME_BY_EXT = {
  csv: 'text/csv', txt: 'text/plain', json: 'application/json', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', ics: 'text/calendar',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** Keeps finished files and shows a sheet to share or save them (iPhone needs a fresh tap to share). */
function offerFiles(files, title) {
  V.pendingFiles = files;
  hideToast();
  openSheet(function () {
    return sheetHeader(title || 'File ready', null, 'Done', closeSheet) + sheetBody(
      files.map(function (f) {
        return '<div class="card-surface rounded-2xl p-4 flex items-center gap-3">' + icon('file-check-2', 'w-8 h-8 accent-ink shrink-0') +
          '<div class="min-w-0"><p class="text-sm font-bold truncate">' + esc(f.name) + '</p><p class="text-xs muted">' + Math.max(1, Math.round(f.blob.size / 1024)) + ' KB</p></div></div>';
      }).join('') +
      accentBtn(files.length > 1 ? 'Share or save all' : 'Share or save', function () { shareFiles(V.pendingFiles); }, 'share', 'w-full py-4') +
      '<p class="text-[11px] muted text-center">' + T('Choose "Save to Files" to keep it on your iPhone, or send it with Mail or Messages.') + '</p>');
  }, { short: true });
}
function offerFile(blob, name, title) { offerFiles([{ blob: blob, name: name }], title); }
function shareFiles(list) {
  var files = list.map(function (f) {
    var ext = (f.name.split('.').pop() || '').toLowerCase();
    return new File([f.blob], f.name, { type: MIME_BY_EXT[ext] || f.blob.type || 'application/octet-stream' });
  });
  if (navigator.canShare && navigator.canShare({ files: files })) {
    navigator.share({ files: files }).catch(function (err) { if (err && err.name !== 'AbortError') list.forEach(function (f) { downloadBlob(f.blob, f.name); }); });
  } else list.forEach(function (f) { downloadBlob(f.blob, f.name); });
}
function downloadBlob(blob, filename) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
}
function pickFile(accept, multiple, onFiles, capture) {
  var input = document.createElement('input');
  input.type = 'file';
  if (accept) input.accept = accept;
  if (capture) input.setAttribute('capture', capture);
  input.multiple = !!multiple;
  input.style.display = 'none';
  input.onchange = function () { var files = Array.prototype.slice.call(input.files || []); input.remove(); if (files.length) onFiles(files); };
  document.body.appendChild(input);
  input.click();
}
function addFileAttachment(onDone) {
  pickFile('', false, function (files) {
    var f = files[0], id = JC.newId('f');
    JStore.put('files', id, f).then(function () {
      onDone({ id: id, name: f.name || 'attachment', uri: 'pwa:' + id, type: f.type || '', size: f.size || 0, photo: false, takenAtMillis: 0, place: null });
    }).catch(function (err) { toast(tr('Could not attach') + ': ' + err.message, true); });
  });
}
function openAttachment(a) {
  if (!a.id) { toast(JC.fmt("Can't open {0}", a.name), true); return; }
  JStore.get('files', a.id).then(function (blob) {
    if (!blob) { toast(JC.fmt("Can't open {0}", a.name), true); return; }
    var url = URL.createObjectURL(blob);
    var image = /^image\//.test(a.type || blob.type);
    dialog({ title: a.name, bodyHtml: true, body: image ? '<img src="' + url + '" alt="" class="rounded-xl max-h-[60vh] mx-auto" />' : esc(tr('Tap Share to open it in another app.')),
      actions: [{ label: 'Close', tone: 'muted' }, { label: 'Share', fn: function () { shareFiles([{ blob: blob, name: a.name }]); } }] });
  });
}

// ---- backup and restore (the same file as the Android app's backup) -------------------------------

function blobToDataUrl(blob) {
  return new Promise(function (resolve, reject) { var r = new FileReader(); r.onload = function () { resolve(r.result); }; r.onerror = function () { reject(r.error); }; r.readAsDataURL(blob); });
}
function dataUrlToBlob(dataUrl) {
  var m = /^data:([^;,]*)(;base64)?,(.*)$/.exec(String(dataUrl || ''));
  if (!m || !m[2]) return null;
  try { var bin = atob(m[3]); var bytes = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes], { type: m[1] || 'application/octet-stream' }); } catch (e) { return null; }
}
function allAttachments(d) {
  var out = [];
  d.entries.forEach(function (e) { e.attachments.forEach(function (a) { out.push(a); }); });
  d.timer.attachments.forEach(function (a) { out.push(a); });
  return out.filter(function (a) { return a.id; });
}
/** The app data as the Android app writes it; attached files travel along under "pwaFiles". */
function backupData() {
  var list = allAttachments(S);
  Promise.all(list.map(function (a) {
    return JStore.get('files', a.id).then(function (blob) { return blob ? blobToDataUrl(blob).then(function (data) { return [a.id, { name: a.name, type: a.type, data: data }]; }) : null; });
  })).then(function (pairs) {
    var copy = JSON.parse(JSON.stringify(S));
    delete copy.reminders; // reminder settings belong to this phone and include its reminder key
    copy.pwaFiles = {};
    pairs.filter(Boolean).forEach(function (p) { copy.pwaFiles[p[0]] = p[1]; });
    var stamp = JC.todayIso().replace(/-/g, '');
    offerFile(new Blob([JSON.stringify(copy)], { type: 'application/json' }), 'JiksChrono-backup-' + JC.todayIso() + '.json', 'Backup ready');
  }).catch(function (err) { toast(tr('Backup failed') + ': ' + err.message, true); });
}
function restoreData() {
  pickFile('application/json,.json', false, function (files) {
    files[0].text().then(function (text) {
      var raw;
      try { raw = JSON.parse(text); } catch (e) { raw = null; }
      // Old iPhone backups wrapped the data; Android backups are the data itself.
      var state = raw && raw.app === 'JiksChrono' && raw.state ? raw.state : raw;
      var fileMap = (raw && (raw.files || raw.pwaFiles)) || (state && state.pwaFiles) || {};
      if (!state || typeof state !== 'object' || !state.settings || !Array.isArray(state.entries)) { toast(tr("This isn't a JiksChrono backup"), true); return; }
      var next = JC.normalize(state);
      dialog({ title: 'Restore this backup?',
        body: JC.fmt("Everything in the app is replaced by the backup: {0} entries, {1} clients and {2} shifts. Back up first if you may want today's data again.", next.entries.length, next.clients.length, next.shifts.length),
        actions: [{ label: 'Cancel', tone: 'muted' }, { label: 'Restore', fn: function () {
          next.reminders = S.reminders;
          JStore.clear('files').then(function () {
            return Promise.all(Object.keys(fileMap).filter(JC.safeId).map(function (id) {
              var b = dataUrlToBlob(fileMap[id].data);
              return b ? JStore.put('files', id, b).catch(function () {}) : null;
            }));
          }).then(function () {
            V.sheet = null;
            document.getElementById('modal-root').classList.add('hidden');
            commit(JC.ShiftOps.extendRepeats(next, JC.todayIso()));
            toast(tr('Backup restored'));
          });
        } }] });
    }).catch(function (err) { toast(tr('Could not restore') + ': ' + err.message, true); });
  });
}
function loadSample() {
  update(function (d) { return JC.sampleData(d, Date.now()); });
  closeSheet();
  toast(tr('Sample clients and entries loaded'));
}
function clearAll() {
  update(function (d) { var e = JC.emptyState(); e.settings = d.settings; e.reminders = d.reminders; return e; });
  JStore.clear('files').catch(function () {});
  closeSheet();
  toast(tr('All clients, projects and entries deleted'));
}

// ---- settings changes that need more than a value ---------------------------------------------------

function updateSettings(fn) {
  update(function (d) {
    var next = JC.cp(d, { settings: fn(d.settings) });
    if (next.settings.defaultClientId !== d.settings.defaultClientId) {
      var c = JC.defaultClient(next);
      V.overviewClient = c ? c.id : null;
      V.sheetClient = c ? c.id : null;
      return JC.withDefaultJob(next);
    }
    return next;
  });
}
function setSetting(k, v) { updateSettings(function (s) { var o = {}; o[k] = v; return JC.cp(s, o); }); }
function setAppLock(onIt) {
  if (onIt) askOwner('Turn on app lock', null, function () { setSetting('appLock', true); toast(tr('App lock is on')); }, null, false);
  else setSetting('appLock', false);
}
function setLockedUntil(iso) {
  if (!S.settings.lockedUntil && iso) {
    askOwner('Lock entries', null, function () {
      setSetting('lockedUntil', iso);
      toast(JC.fmt('Dates up to {0} are now locked', JC.formatDateShort(iso)));
    }, null, false);
  } else setSetting('lockedUntil', iso || '');
}
function setLockOnExport(onIt) {
  if (onIt) askOwner('Lock after export', null, function () { setSetting('lockOnExport', true); }, null, false);
  else setSetting('lockOnExport', false);
}

// ---- start ------------------------------------------------------------------------------------------

function boot() {
  JStore.get('kv', 'state').catch(function (err) { storageOk = false; console.error('load failed', err); return null; }).then(function (raw) {
    S = raw ? JC.normalize(raw) : JC.emptyState();
    S = JC.ShiftOps.extendRepeats(S, JC.todayIso());
    applyTheme();
    V = { tab: S.settings.startTab, overviewRange: 'MONTH', overviewClient: (JC.defaultClient(S) || {}).id || null, projectSearch: '', projectFilter: 'ALL',
      sheetSearch: '', sheetClient: (JC.defaultClient(S) || {}).id || null, calendarMode: false, calendarMonth: JC.todayIso().slice(0, 7), selectedDate: JC.todayIso(),
      shiftMonth: JC.todayIso().slice(0, 7) };
    var params = new URLSearchParams(location.search);
    var tab = (params.get('tab') || '').toUpperCase();
    if (TABS.some(function (t) { return t.id === tab; })) V.tab = tab;
    if (params.get('tab')) history.replaceState(null, '', location.pathname);
    if (S.settings.appLock) lockApp();
    render();
    setInterval(tick, 1000);
    if (!storageOk) toast(tr('This phone isn’t letting JiksChrono save. Private Browsing may be on.'), true);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    if (window.Reminders) Reminders.init();
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('./sw.js').then(function (reg) {
      reg.addEventListener('updatefound', function () {
        var w = reg.installing;
        if (w) w.addEventListener('statechange', function () { if (w.state === 'installed' && navigator.serviceWorker.controller) w.postMessage('SKIP_WAITING'); });
      });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reg.update().catch(function () {}); });
    }).catch(function (err) { console.warn('service worker', err); });
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) { hadController = true; return; }
      var reloadWhenIdle = function () {
        if (!V.sheet && !V.dialog) flushSave().then(function () { location.reload(); });
        else setTimeout(reloadWhenIdle, 2000);
      };
      reloadWhenIdle();
    });
    navigator.serviceWorker.addEventListener('message', function (ev) {
      var m = ev.data || {};
      if (m.type === 'open-tab' && S) switchTab(String(m.tab || '').toUpperCase());
    });
  }
}

document.addEventListener('DOMContentLoaded', boot);
