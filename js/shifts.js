/* The Shifts tab, as on Android: a month calendar for one client, shift templates, adding a template
 * (or vacation, sick…) to many days by tapping or swiping, one day's sheet, and the shift editors. */
'use strict';

var ABSENCE = 'absence:', ERASE = 'erase';
var ABSENCE_TYPES = [['vacation', 'Vacation'], ['sick', 'Sick'], ['holiday', 'Public holiday'], ['overtime_off', 'Overtime off']];
var ABSENCE_COLOR = { sick: PAL.danger, vacation: PAL.blue, holiday: PAL.amber, overtime_off: PAL.violet };
function absenceColor(type) { return ABSENCE_COLOR[type] || PAL.violet; }

/** Which client (and project) the Shifts tab shows. */
function shiftScope() {
  var active = activeClients();
  var has = function (id) { return id && active.some(function (c) { return c.id === id; }); };
  var c = has(V.shiftClientId) ? V.shiftClientId : (JC.defaultClient(S) || {}).id || (has(S.timer.clientId) ? S.timer.clientId : (active[0] || {}).id) || null;
  var p = V.shiftProjectId && S.projects.some(function (x) { return x.id === V.shiftProjectId && x.clientId === c; }) ? V.shiftProjectId : null;
  return [c, p];
}
function scoped() { var sc = shiftScope(); return JC.ShiftOps.scope(S, sc[0], sc[1]); }
function shiftTitle(spec) { return spec.title.trim() || tr('Shift'); }

function startPaint() {
  V.paintMode = true;
  V.paintAnchor = null;
  var mine = scoped().shiftTemplates, id = V.paintTemplateId;
  if (!id || (id !== ERASE && id.indexOf(ABSENCE) !== 0 && !mine.some(function (t) { return t.id === id; }))) {
    V.paintTemplateId = mine[0] ? mine[0].id : ABSENCE + 'vacation';
  }
}
function paintTemplate() {
  var sc = shiftScope();
  var t = S.shiftTemplates.find(function (x) { return x.id === V.paintTemplateId && x.spec.clientId === sc[0]; });
  if (t && sc[1] && !t.spec.projectId) t = JC.cp(t, { spec: JC.cp(t.spec, { projectId: sc[1] }) });
  return t || null;
}
function paintClientOrToast() {
  var c = shiftScope()[0];
  if (!c) toast(tr(activeClients().length ? 'Choose a client for these days first' : 'Add a client first'));
  return c;
}
function paintDay(date) {
  var id = V.paintTemplateId;
  if (!id) return;
  if (id.indexOf(ABSENCE) === 0) {
    var c = paintClientOrToast();
    if (!c) return;
    V.paintAnchor = date;
    update(function (d) { return JC.ShiftOps.toggleAbsence(d, date, id.slice(ABSENCE.length), c); });
    return;
  }
  var sc = shiftScope();
  if (id === ERASE) { update(function (d) { return JC.ShiftOps.clearDay(d, date, sc[0], sc[1]); }); return; }
  var t = paintTemplate();
  if (!t) return;
  var after = update(function (d) { return JC.ShiftOps.toggle(d, t, date); });
  if (after.shifts.some(function (s) { return s.date === date && s.templateId === t.id; })) {
    var a = JC.ShiftOps.absenceOn(after, date, t.spec.clientId);
    if (a) toast(JC.fmt("Added, but you're marked as {0} that day", tr(JC.dayTypeLabel(a.dayType))));
  }
}
/** Long-press: marks every work day from the last tapped day to [date]. */
function paintRange(date) {
  var id = V.paintTemplateId;
  if (!id || id.indexOf(ABSENCE) !== 0 || !V.paintAnchor) { paintDay(date); return; }
  var c = paintClientOrToast();
  if (!c) return;
  var from = V.paintAnchor;
  update(function (d) { return JC.ShiftOps.fillAbsence(d, from, date, id.slice(ABSENCE.length), c); });
  V.paintAnchor = date;
  toast(tr('Work days in between marked'));
}
function isPainted(date) {
  var id = V.paintTemplateId;
  if (!id || id === ERASE) return false;
  if (id.indexOf(ABSENCE) === 0) return S.entries.some(function (e) { return JC.isAbsence(e) && e.date === date && e.clientId === shiftScope()[0] && e.dayType === id.slice(ABSENCE.length); });
  return S.shifts.some(function (s) { return s.date === date && s.templateId === id; });
}
function strokeOver(date, adds) {
  var id = V.paintTemplateId;
  if (!id) return;
  var sc = shiftScope();
  if (id === ERASE) update(function (d) { return JC.ShiftOps.clearDay(d, date, sc[0], sc[1]); });
  else if (id.indexOf(ABSENCE) === 0) {
    var c = paintClientOrToast();
    if (!c) return;
    V.paintAnchor = date;
    update(function (d) { return JC.ShiftOps.setAbsence(d, date, id.slice(ABSENCE.length), c, adds); });
  } else {
    var t = paintTemplate();
    if (t) update(function (d) { return JC.ShiftOps.setShift(d, t, date, adds); });
  }
}

// Tapping, swiping across and long-pressing days in multi-add mode.
var paintGesture = null;
function dayUnder(x, y) { var el = document.elementFromPoint(x, y); el = el && el.closest ? el.closest('[data-day]') : null; return el ? el.getAttribute('data-day') : null; }
function paintPointerDown(ev) {
  if (!V.paintMode) return;
  var day = dayUnder(ev.clientX, ev.clientY);
  if (!day) return;
  paintGesture = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, start: day, last: null, swiping: false, long: false, adds: true };
  paintGesture.timer = setTimeout(function () {
    if (paintGesture && !paintGesture.swiping) { paintGesture.long = true; if (navigator.vibrate) navigator.vibrate(15); paintRange(day); }
  }, 550);
}
window.addEventListener('pointermove', function (ev) {
  var g = paintGesture;
  if (!g || ev.pointerId !== g.id) return;
  if (!g.swiping) {
    if (Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 10) return;
    if (g.long) return;
    g.swiping = true; clearTimeout(g.timer);
    g.adds = V.paintTemplateId === ERASE || !isPainted(g.start);
    strokeOver(g.start, g.adds); g.last = g.start;
  }
  ev.preventDefault();
  var day = dayUnder(ev.clientX, ev.clientY);
  if (!day || day === g.last) return;
  // A quick swipe can skip a day in the same row: fill the gap.
  var gap = JC.daysBetween(g.last, day);
  if (Math.abs(gap) <= 6) {
    var a = document.querySelector('[data-day="' + g.last + '"]'), b = document.querySelector('[data-day="' + day + '"]');
    if (a && b && Math.abs(a.getBoundingClientRect().top - b.getBoundingClientRect().top) < 2) {
      for (var x = JC.addDays(g.last, gap > 0 ? 1 : -1); x !== day; x = JC.addDays(x, gap > 0 ? 1 : -1)) strokeOver(x, g.adds);
    }
  }
  strokeOver(day, g.adds);
  g.last = day;
}, { passive: false });
function endPaint(ev) {
  var g = paintGesture;
  if (!g || ev.pointerId !== g.id) return;
  clearTimeout(g.timer);
  paintGesture = null;
  if (!g.swiping && !g.long && ev.type === 'pointerup') paintDay(g.start);
}
window.addEventListener('pointerup', endPaint);
window.addEventListener('pointercancel', endPaint);

// ---- screen -------------------------------------------------------------------------------------

function renderShiftsScreen() {
  var sc = shiftScope(), d = scoped();
  var now = Date.now();
  var html = screenHeader('Shifts', null,
    iconSquare('calendar-check', 'Today', function () { V.shiftMonth = JC.todayIso().slice(0, 7); render(); }) +
    iconSquare('layers', 'Shift templates', openShiftTemplates) +
    iconSquare('share', 'Share to calendar', shareShiftCalendar));
  html += shiftScopeBar(sc);
  if (!V.paintMode) {
    var unlogged = JC.ShiftOps.unloggedPast(d, now);
    if (unlogged.length) html += card('<p class="text-sm font-bold">' + (unlogged.length === 1 ? T('1 past shift has no time recorded') : F('{0} past shifts have no time recorded', unlogged.length)) + '</p>' +
      '<p class="text-xs muted">' + F('Logging adds {0} to your time sheets. You can still edit each entry.', JC.formatMinutes(JC.sum(unlogged, function (s) { return JC.ShiftOps.plannedMinutes(s.spec); }))) + '</p>' +
      accentBtn('Log as worked', function () { logShifts(unlogged.map(function (s) { return s.id; })); }, 'check', 'w-full'), { cls: 'space-y-2.5' });
  }
  html += shiftMonthCalendar(d);
  if (V.paintMode) {
    html += '<p class="text-xs muted pe-[76px]">' + T(V.paintTemplateId && V.paintTemplateId.indexOf(ABSENCE) === 0
      ? 'Tap or swipe across days to mark them; tap again to unmark. Long-press a day to mark every work day since the last day you tapped.'
      : 'Pick a shift below, then tap or swipe across days to add it. Tap a day again to remove it.') + '</p>';
  } else {
    html += upcomingShifts(d, now) + deleteAllForScope(sc);
  }
  var fabLabel = V.paintMode ? 'Done' : 'Add shifts to many days';
  var fab = '<div class="flex justify-end pe-1 pb-3"><button type="button" onclick="' + on(function () { if (V.paintMode) V.paintMode = false; else startPaint(); render(); }) + '" aria-label="' + T(fabLabel) + '" class="pointer-events-auto w-[58px] h-[58px] rounded-full shadow-xl flex items-center justify-center ' + (V.paintMode ? 'accent-bg' : 'bg-[var(--text-primary)] text-[var(--bg)]') + '">' +
    icon(V.paintMode ? 'check' : 'pencil', 'w-6 h-6') + '</button></div>';
  return '<div class="p-4 space-y-3.5">' + html + '</div>' +
    '<div class="sticky bottom-0 z-20 pointer-events-none px-4">' + fab + (V.paintMode ? paintPanel(d) : '') + '</div>';
}

function shiftScopeBar(sc) {
  var active = activeClients();
  if (!active.length) return emptyState('Shifts belong to a client. Add one first.', 'Add client', function () { openClientEditor(null); });
  var projects = projectsOf(sc[0]);
  var reset = function () { V.paintTemplateId = null; if (V.paintMode) startPaint(); render(); };
  return '<div class="flex items-center gap-2"><div class="flex-1 min-w-0 flex gap-2 overflow-x-auto no-scrollbar">' + active.map(function (c) {
    return pill(c.name, c.id === sc[0], function () { V.shiftClientId = c.id; V.shiftProjectId = null; reset(); }, colorOf(c), false, true);
  }).join('') + '</div>' + (projects.length > 1 ? dropdown([{ id: '', name: 'All projects' }].concat(clientOptions(projects)), sc[1] || '', function (v) { V.shiftProjectId = v || null; reset(); }, 'w-[150px]') : '') + '</div>';
}

function shiftMonthCalendar(d) {
  var month = V.shiftMonth || JC.todayIso().slice(0, 7);
  var first = month + '-01';
  var sunday = S.settings.weekStartsOnSunday;
  var offset = (JC.dow(first) - (sunday ? 7 : 1) + 7) % 7;
  var days = JC.daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
  var today = JC.todayIso();
  var byDate = {}, absences = {}, worked = {};
  d.shifts.forEach(function (s) { (byDate[s.date] = byDate[s.date] || []).push(s); });
  d.entries.forEach(function (e) {
    if (JC.isAbsence(e)) absences[e.date] = e;
    else worked[e.date] = (worked[e.date] || 0) + JC.minutes(d, e);
  });
  var nav = function (ic, label, delta) {
    return '<button type="button" onclick="' + on(function () { V.shiftMonth = JC.addMonths(first, delta).slice(0, 7); render(); }) + '" aria-label="' + T(label) + '" class="w-9 h-9 rounded-full flex items-center justify-center">' + icon(ic, 'w-5 h-5 rtl-flip') + '</button>';
  };
  var heads = [];
  for (var i = 0; i < 7; i++) heads.push('<p class="text-center text-xs font-bold muted pb-1">' + esc(JC.weekdayNarrow(JC.addDays(sunday ? '2023-12-31' : '2024-01-01', i))) + '</p>');
  var cells = [];
  for (var k = 0; k < offset; k++) cells.push('<div></div>');
  for (var n = 1; n <= days; n++) {
    var date = month + '-' + JC.pad(n);
    cells.push(shiftDayCell(date, (byDate[date] || []).slice().sort(function (a, b) { return (a.spec.allDay ? '' : a.spec.start) < (b.spec.allDay ? '' : b.spec.start) ? -1 : 1; }),
      absences[date], worked[date], date === today, JC.dow(date) >= 6));
  }
  return card('<div class="flex items-center pb-1.5">' + nav('chevron-left', 'Previous month', -1) +
    '<p class="flex-1 text-center text-lg font-extrabold">' + esc(JC.monthYear(first)) + '</p>' + nav('chevron-right', 'Next month', 1) + '</div>' +
    '<div class="grid grid-cols-7">' + heads.join('') + '</div>' +
    '<div class="grid grid-cols-7' + (V.paintMode ? ' touch-none select-none' : '') + '" onpointerdown="paintPointerDown(event)">' + cells.join('') + '</div>', { pad: 'p-2', cls: '' });
}

function shiftDayCell(date, shifts, absence, workedMinutes, isToday, weekend) {
  var paintedNow = V.paintMode && shifts.some(function (s) { return s.templateId === V.paintTemplateId; });
  var anchor = V.paintMode && V.paintAnchor === date && V.paintTemplateId && V.paintTemplateId.indexOf(ABSENCE) === 0;
  var dayOff = shifts.some(function (s) { return s.spec.dayOff; });
  var border = paintedNow || anchor ? 'var(--accent)' : absence && shifts.length ? PAL.amber : 'transparent';
  var inner = '<span class="text-xs font-bold rounded-lg px-1.5 ' + (isToday ? 'bg-[var(--text-primary)] text-[var(--bg)]' : '') + '">' + Number(date.slice(8)) + '</span>';
  if (absence) {
    var c = absenceColor(absence.dayType);
    inner += '<span class="w-full rounded-[5px] border text-[8px] leading-[11px] font-bold text-center truncate px-0.5' + (dayOff ? ' opacity-40 line-through' : '') + '" style="color:' + c + ';border-color:' + c + ';background:' + c + '38">' + T(JC.dayTypeLabel(absence.dayType)) + '</span>';
  }
  var slots = absence || workedMinutes != null ? 1 : 2;
  shifts.slice().sort(function (a, b) { return (b.spec.dayOff ? 1 : 0) - (a.spec.dayOff ? 1 : 0); }).slice(0, slots).forEach(function (s) {
    var col = JC.safeColor(s.spec.color, '#F472B6');
    inner += '<span class="w-full rounded-[5px] overflow-hidden' + (absence && !s.spec.dayOff ? ' opacity-45' : '') + '" style="background:' + col + '47">' +
      '<span class="block text-[8px] leading-[10px] font-bold text-center truncate px-0.5 text-[#0D0E10]" style="background:' + col + '">' + esc(shiftTitle(s.spec)) + '</span>' +
      '<span class="block text-[9px] leading-[11px] font-semibold text-center">' + esc(s.spec.allDay ? tr('All day') : s.spec.start) + '</span></span>';
  });
  if (workedMinutes != null) inner += '<span class="w-full rounded-[5px] accent-soft accent-ink text-[8px] leading-[11px] font-bold text-center truncate">✓ ' + esc(JC.formatMinutes(workedMinutes).replace(/m/g, '').replace(/ /g, '')) + '</span>';
  if (shifts.length > slots) inner += '<span class="text-[9px] font-bold muted">+' + (shifts.length - slots) + '</span>';
  var attrs = V.paintMode ? '' : ' onclick="' + on(function () { openShiftDay(date); }) + '"';
  return '<div class="p-[1.5px]"><button type="button" data-day="' + date + '"' + attrs + ' aria-label="' + esc(JC.formatDateLong(date)) + '" class="w-full h-[84px] rounded-[10px] border-[1.5px] flex flex-col items-center gap-0.5 px-0.5 py-[3px] overflow-hidden ' + (weekend ? 'bg-[var(--bg-card-2)]/55' : 'card2') + '" style="border-color:' + border + '">' + inner + '</button></div>';
}

function shiftRow(d, s, showDate, fn) {
  var spec = s.spec;
  var meta = [showDate ? JC.formatDateLong(s.date) : null, tr(JC.ShiftOps.timeLabel(spec)), spec.clientId ? JC.clientName(d, spec.clientId) : null].filter(Boolean).join(' · ');
  return '<button type="button" onclick="' + on(fn) + '" class="card-surface rounded-[16px] p-3 w-full text-start flex items-center gap-3">' + shiftIconBadge(spec.icon, spec.color) +
    '<div class="flex-1 min-w-0"><p class="text-sm font-bold truncate">' + esc(shiftTitle(spec)) + '</p><p class="text-xs muted truncate">' + esc(meta) + '</p></div>' +
    '<div class="text-end shrink-0 flex flex-col items-end">' + (!spec.allDay ? '<p class="text-[13px] font-bold">' + JC.formatMinutes(JC.ShiftOps.plannedMinutes(spec)) + '</p>' : '') +
    (spec.reminders.length ? icon('bell-ring', 'w-3.5 h-3.5 muted') : '') + '</div></button>';
}

function upcomingShifts(d, now) {
  var start = JC.localMs(JC.todayIso(), '00:00');
  var next = d.shifts.filter(function (s) { return JC.ShiftOps.startMs(s) >= start; }).sort(function (a, b) { return JC.ShiftOps.startMs(a) - JC.ShiftOps.startMs(b); }).slice(0, 6);
  var html = sectionLabel('Upcoming shifts');
  if (!next.length) html += emptyState(d.shiftTemplates.length ? 'No shifts planned. Tap a day, or use the edit button to add shifts to many days.'
    : 'Create shift templates such as Morning or Night, then add them to your calendar with the edit button.', d.shiftTemplates.length ? null : 'New shift template', function () { openTemplateEditor(null, false); });
  else html += next.map(function (s) { return shiftRow(d, s, true, function () { openShiftEditor(s.id); }); }).join('');
  return '<div class="space-y-2">' + html + '</div>';
}

function deleteAllForScope(sc) {
  if (!sc[0]) return '';
  var h = JC.ShiftOps.holdings(S, sc[0], sc[1]);
  if (h.isEmpty) return '';
  var name = sc[1] ? JC.projectName(S, sc[1]) : JC.clientName(S, sc[0]);
  return '<div class="pt-2">' + dangerButton(JC.fmt('Delete all for {0}', name), function () {
    confirmDialog(JC.fmt('Delete all for {0}?', name),
      JC.fmt("{0} time entries (including sick and vacation days), {1} shifts and {2} shift templates will be removed. They also leave Time sheets, Reports and exports. The client stays. This can't be undone.", h.entries, h.shifts, h.templates),
      'Delete all', function () {
        var t = S.timer;
        if (t.isRunning && t.clientId === sc[0] && (!sc[1] || t.projectId === sc[1])) { toast(tr('Punch out first: a session for this client is running')); return; }
        update(function (d) { return JC.ShiftOps.deleteAll(d, sc[0], sc[1]); });
        V.paintMode = false;
        if (!lastBlocked) toast(tr('Deleted'));
      });
  }) + '</div>';
}

function paintPanel(d) {
  var chip = function (onIt, color, fn, inner, label) {
    return '<button type="button" onclick="' + on(fn) + '" role="radio" aria-checked="' + onIt + '"' + (label ? ' aria-label="' + esc(label) + '"' : '') + ' class="shrink-0 rounded-[14px] border-[1.5px] flex items-center gap-2 px-2.5 py-2" style="border-color:' + (onIt ? color : 'var(--border)') + ';background:' + (onIt ? color + '40' : 'var(--bg-card-2)') + '">' + inner + '</button>';
  };
  var items = d.shiftTemplates.map(function (t) {
    return chip(V.paintTemplateId === t.id, JC.safeColor(t.spec.color), function () { V.paintTemplateId = t.id; render(); },
      shiftIconBadge(t.spec.icon, t.spec.color, 26) + '<span class="text-start"><span class="block text-[13px] font-bold whitespace-nowrap">' + esc(shiftTitle(t.spec)) + '</span><span class="block text-[11px] muted whitespace-nowrap">' + esc(tr(JC.ShiftOps.timeLabel(t.spec))) + '</span></span>');
  });
  ABSENCE_TYPES.forEach(function (a) {
    var id = ABSENCE + a[0], c = absenceColor(a[0]), onIt = V.paintTemplateId === id;
    items.push(chip(onIt, c, function () { V.paintTemplateId = id; V.paintAnchor = null; render(); }, '<span class="text-[13px] font-semibold py-1.5 px-1 whitespace-nowrap" style="color:' + (onIt ? c : 'var(--text-primary)') + '">' + T(a[1]) + '</span>'));
  });
  var erase = V.paintTemplateId === ERASE;
  items.push(chip(erase, PAL.danger, function () { V.paintTemplateId = ERASE; render(); }, icon('eraser', 'w-[18px] h-[18px]', 'color:' + (erase ? PAL.danger : 'var(--text-muted)')) +
    '<span class="text-[13px] font-semibold py-1 whitespace-nowrap" style="color:' + (erase ? PAL.danger : 'var(--text-primary)') + '">' + T('Clear day') + '</span>'));
  return '<div class="pointer-events-auto card-surface -mx-4 border-t pt-2.5 pb-3 space-y-2"><div class="flex items-center px-4"><p class="flex-1 text-sm font-bold">' +
    T(V.paintTemplateId && V.paintTemplateId.indexOf(ABSENCE) === 0 ? 'Mark days' : 'Add shifts') + '</p>' + textAction('New template', function () { openTemplateEditor(null, false); }, 'text-sm accent-ink') + '</div>' +
    '<div class="flex gap-2 overflow-x-auto no-scrollbar px-4">' + items.join('') + '</div></div>';
}

// ---- calendar file ------------------------------------------------------------------------------

function icsEsc(t) { return String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsFold(line) {
  var out = '', bytes = 0;
  Array.from(line).forEach(function (ch) {
    var n = new TextEncoder().encode(ch).length;
    if (bytes + n > 75) { out += '\r\n '; bytes = 1; }
    out += ch; bytes += n;
  });
  return out;
}
function icsLocal(ms) { var t = new Date(ms); return t.getFullYear() + JC.pad(t.getMonth() + 1) + JC.pad(t.getDate()) + 'T' + JC.pad(t.getHours()) + JC.pad(t.getMinutes()) + '00'; }
/** Planned shifts as an iCalendar file that Apple, Google and Outlook calendars can import. */
function buildShiftCalendar(d, from) {
  var u = new Date(), stamp = u.getUTCFullYear() + JC.pad(u.getUTCMonth() + 1) + JC.pad(u.getUTCDate()) + 'T' + JC.pad(u.getUTCHours()) + JC.pad(u.getUTCMinutes()) + JC.pad(u.getUTCSeconds()) + 'Z';
  var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JiksChrono//Shifts//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Shifts'];
  d.shifts.filter(function (s) { return (!from || s.date >= from) && !JC.ShiftOps.isOff(d, s) && JC.isValidIso(s.date); })
    .sort(function (a, b) { return a.date === b.date ? (a.spec.start < b.spec.start ? -1 : 1) : a.date < b.date ? -1 : 1; })
    .forEach(function (s) {
      var spec = s.spec, title = spec.title.trim() || 'Shift';
      lines.push('BEGIN:VEVENT', 'UID:' + s.id + '@jikschrono', 'DTSTAMP:' + stamp);
      if (spec.allDay) lines.push('DTSTART;VALUE=DATE:' + s.date.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + JC.addDays(s.date, 1).replace(/-/g, ''));
      else lines.push('DTSTART:' + icsLocal(JC.ShiftOps.startMs(s)), 'DTEND:' + icsLocal(JC.ShiftOps.endMs(s)));
      lines.push('SUMMARY:' + icsEsc(title));
      if (spec.location.trim()) lines.push('LOCATION:' + icsEsc(spec.location));
      var details = [spec.clientId ? JC.clientName(d, spec.clientId) : null, spec.projectId ? JC.projectName(d, spec.projectId) : null,
        spec.breaks.length ? 'Breaks: ' + spec.breaks.map(function (b) { return b + ' min'; }).join(', ') : null, s.notes.trim() || null].filter(Boolean);
      if (details.length) lines.push('DESCRIPTION:' + icsEsc(details.join('\n')));
      JC.uniq(spec.reminders).sort(function (a, b) { return a - b; }).forEach(function (m) {
        lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(title), 'TRIGGER:-PT' + m + 'M', 'END:VALARM');
      });
      lines.push('END:VEVENT');
    });
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
function shareShiftCalendar() {
  var sc = shiftScope(), d = scoped();
  if (!d.shifts.length) { toast(tr('No shifts to share yet')); return; }
  var name = (JC.client(S, sc[0]) || { name: 'Shifts' }).name.replace(/[^A-Za-z0-9]+/g, '_');
  offerFile(new Blob([buildShiftCalendar(d, JC.addDays(JC.todayIso(), -30))], { type: 'text/calendar' }), 'Shifts_' + name + '.ics', 'Calendar file ready');
}

// ---- one day ------------------------------------------------------------------------------------

function openShiftDay(date) {
  openSheet(function () {
    var d = scoped();
    var shifts = JC.ShiftOps.shiftsOn(d, date);
    var html = '';
    var a = JC.ShiftOps.absenceOn(d, date);
    if (a) {
      var c = absenceColor(a.dayType), label = tr(JC.dayTypeLabel(a.dayType));
      var msg = shifts.some(function (s) { return s.spec.dayOff; }) ? "Marked as {0}, but this is a planned day off: it counts as Overtime off, and the {0} isn't counted."
        : !shifts.length ? 'Marked as {0} on this day.' : "Marked as {0} on this day. Shifts here get no alerts and don't count as worked.";
      html += '<button type="button" onclick="' + on(function () { openEntryEditor(a.id); }) + '" class="w-full text-start rounded-[14px] p-3 text-[13px] font-semibold" style="color:' + c + ';background:' + c + '24">' + F(msg, label) + '</button>';
    }
    html += !shifts.length ? '<p class="text-[13px] muted">' + T('No shifts on this day.') + '</p>' : shifts.map(function (s) { return shiftRow(d, s, false, function () { openShiftEditor(s.id); }); }).join('');
    var recorded = d.entries.filter(function (e) { return e.date === date && !JC.isAbsence(e); }).sort(function (x, y) { return x.clockIn < y.clockIn ? -1 : 1; });
    if (recorded.length) html += sectionLabel('Recorded time') + recorded.map(function (e) {
      return '<button type="button" onclick="' + on(function () { openEntryEditor(e.id); }) + '" class="card-surface rounded-[16px] p-3 w-full text-start flex items-center gap-3">' + dot(clientColor(e.clientId), 10) +
        '<div class="flex-1 min-w-0"><p class="text-sm font-bold">' + esc(fmtTime(e.clockIn) + ' – ' + fmtTime(e.clockOut)) + '</p><p class="text-xs muted truncate">' + esc(JC.clientName(S, e.clientId) + ' · ' + JC.projectName(S, e.projectId)) + '</p></div>' +
        '<p class="text-[13px] font-bold">' + JC.formatMinutes(JC.minutes(S, e)) + '</p></button>';
    }).join('');
    html += sectionLabel('Add a shift') + d.shiftTemplates.map(function (t) {
      return '<button type="button" onclick="' + on(function () {
        update(function (x) { return JC.cp(x, { shifts: x.shifts.concat([JC.ShiftOps.fromTemplate(t, date)]) }); });
        if (!lastBlocked) { closeSheet(); toast(tr('Shift added')); }
      }) + '" class="card-surface rounded-[16px] p-3 w-full text-start flex items-center gap-3">' + shiftIconBadge(t.spec.icon, t.spec.color) +
        '<div class="flex-1 min-w-0"><p class="text-sm font-bold">' + esc(shiftTitle(t.spec)) + '</p><p class="text-xs muted">' + esc(tr(JC.ShiftOps.timeLabel(t.spec))) + '</p></div>' + icon('plus', 'w-5 h-5 accent-ink') + '</button>';
    }).join('');
    html += '<div class="flex gap-2.5">' + ghostBtn('Other shift', function () { openShiftEditor(null, date); }, 'calendar-plus', 'flex-1') + ghostBtn('Time entry', function () { openEntryEditor(null, date); }, 'plus', 'flex-1') + '</div>';
    return sheetHeader(JC.formatDateLong(date), null, 'Done', closeSheet, null, true) + sheetBody(html, 'space-y-2.5');
  });
}

// ---- templates ----------------------------------------------------------------------------------

function askTemplateDelete(t, after) {
  var today = JC.todayIso();
  var use = JC.ShiftOps.templateUse(S, t.id, today);
  var go = function () {
    update(function (d) { return JC.cp(d, { shiftTemplates: d.shiftTemplates.filter(function (x) { return x.id !== t.id; }), shifts: d.shifts.filter(function (s) { return !(s.templateId === t.id && s.fromRepeat && s.date >= today); }) }); });
    if (lastBlocked) return;
    if (V.paintTemplateId === t.id) V.paintTemplateId = null;
    openShiftTemplates();
    toast(tr('Shift template deleted'));
  };
  if (!use.used) { go(); return; }
  var parts = [];
  if (use.kept > 0) parts.push(JC.fmt('{0} shifts on the calendar came from this template. They stay, with their times.', use.kept));
  if (use.removed > 0) parts.push(JC.fmt('{0} repeats planned from today on are removed with it.', use.removed));
  parts.push(tr("This can't be undone."));
  confirmDialog(JC.fmt('Delete {0}?', shiftTitle(t.spec)), parts.join(' '), 'Delete', go);
}

function openShiftTemplates() {
  openSheet(function () {
    var d = scoped();
    var html = '<p class="text-xs muted">' + T('Templates are the shifts you work often. Add them to days one at a time, or to many days with the edit button on the calendar.') + '</p>';
    if (!d.shiftTemplates.length) html += emptyState('No shift templates yet.');
    html += d.shiftTemplates.map(function (t) {
      var meta = [tr(JC.ShiftOps.timeLabel(t.spec)), t.spec.clientId ? JC.clientName(S, t.spec.clientId) : null].filter(Boolean).join(' · ');
      return '<div class="card-surface rounded-[16px] p-3 flex items-center gap-3"><button type="button" onclick="' + on(function () { openTemplateEditor(t.id, true); }) + '" class="flex-1 min-w-0 flex items-center gap-3 text-start">' + shiftIconBadge(t.spec.icon, t.spec.color) +
        '<span class="flex-1 min-w-0"><span class="block text-sm font-bold truncate">' + esc(shiftTitle(t.spec)) + '</span><span class="block text-xs muted truncate">' + esc(meta) + '</span></span>' +
        (!t.spec.allDay ? '<span class="text-[13px] font-bold">' + JC.formatMinutes(JC.ShiftOps.plannedMinutes(t.spec)) + '</span>' : '') + '</button>' +
        '<button type="button" onclick="' + on(function () { askTemplateDelete(t); }) + '" aria-label="' + T('Delete template') + '" class="w-9 h-9 rounded-full flex items-center justify-center muted">' + icon('trash-2', 'w-5 h-5') + '</button></div>';
    }).join('');
    html += accentBtn('New shift template', function () { openTemplateEditor(null, true); }, 'plus', 'w-full');
    return sheetHeader('Shift templates', null, 'Done', closeSheet) + sheetBody(html, 'space-y-2.5');
  });
}

function remindersHint(spec) {
  if (spec.reminders.length && !(S.reminders && S.reminders.enabled)) setTimeout(function () { toast(tr('Set up reminders in Settings to get these alerts on your iPhone')); }, 1800);
}

function openTemplateEditor(templateId, backToList) {
  var existing = templateId ? S.shiftTemplates.find(function (t) { return t.id === templateId; }) : null;
  var sc = shiftScope();
  var firstProject = function (cid) { return (projectsOf(cid)[0] || {}).id || null; };
  var st = { t: existing ? JSON.parse(JSON.stringify(existing)) : {
    id: JC.newId('st'), repeatWeeks: 0, repeatFrom: '', repeatedUntil: '',
    spec: JC.normalizeSpec({ color: SWATCHES[(S.shiftTemplates.length + 6) % SWATCHES.length], clientId: sc[0], projectId: sc[1] || firstProject(sc[0]) }),
  } };
  var back = function () { if (backToList) openShiftTemplates(); else closeSheet(); };
  openSheet(function () {
    var t = st.t;
    var html = shiftFields(t.spec, function (spec) { st.t = JC.cp(st.t, { spec: spec }); refreshSheet(); }, function (spec) { st.t.spec = spec; });
    html += sectionLabel('Repeat') + segmented([[0, 'Off'], [1, 'Weekly'], [2, '2 weeks'], [4, '4 weeks']], t.repeatWeeks, function (w) {
      st.t = JC.cp(st.t, { repeatWeeks: w, repeatFrom: st.t.repeatFrom || JC.todayIso() }); refreshSheet();
    });
    if (t.repeatWeeks > 0) html += groupCard([labeledRow('First day', tr('Planned a year ahead, and kept planned as time goes on'),
      dateChip(JC.isValidIso(t.repeatFrom) ? t.repeatFrom : JC.todayIso(), function (v) { st.t = JC.cp(st.t, { repeatFrom: v }); refreshSheet(); }))]) +
      '<p class="text-xs muted">' + T('Remove a single day on the calendar if it changes; the rest stay planned.') + '</p>';
    if (existing) html += '<p class="text-xs muted">' + T("Changes apply to this template's shifts from today on. Past shifts keep their times. Deleting it keeps its shifts and removes its repeats planned ahead.") + '</p>' +
      ghostBtn('Delete template', function () { askTemplateDelete(st.t); }, 'trash-2', 'w-full');
    return sheetHeader(existing ? 'Edit shift template' : 'New shift template', back, 'Save', function () {
      var tt = st.t;
      if (!tt.spec.title.trim()) { toast(tr('Enter a shift title')); return; }
      if (!tt.spec.clientId) { toast(tr('Choose a client for this shift')); return; }
      tt = JC.cp(tt, { spec: JC.cp(tt.spec, { title: tt.spec.title.trim() }) });
      var today = JC.todayIso();
      update(function (d) {
        var before = d.shiftTemplates.find(function (x) { return x.id === tt.id; });
        var saved = JC.cp(d, { shiftTemplates: before ? d.shiftTemplates.map(function (x) { return x.id === tt.id ? tt : x; }) : d.shiftTemplates.concat([tt]) });
        var repeated = tt.repeatWeeks > 0 || (before && before.repeatWeeks > 0) ? JC.ShiftOps.applyRepeat(saved, tt, today) : saved;
        return JC.ShiftOps.applyTemplateEdit(repeated, tt, today);
      });
      if (lastBlocked) return;
      if (V.paintMode && !V.paintTemplateId) V.paintTemplateId = tt.id;
      if (backToList) openShiftTemplates(); else closeSheet();
      toast(tr('Shift template saved'));
      remindersHint(tt.spec);
    }) + sheetBody(html, 'space-y-3');
  });
}

// ---- one planned shift --------------------------------------------------------------------------

function openShiftEditor(shiftId, presetDate) {
  var existing = shiftId ? S.shifts.find(function (s) { return s.id === shiftId; }) : null;
  if (shiftId && !existing) { toast(tr('That shift no longer exists')); return; }
  var sc = shiftScope();
  var st = { s: existing ? JSON.parse(JSON.stringify(existing)) : {
    id: JC.newId('s'), date: presetDate || JC.todayIso(), templateId: null, notes: '', fromRepeat: false,
    spec: JC.normalizeSpec({ color: SWATCHES[6], clientId: sc[0], projectId: sc[1] || (projectsOf(sc[0])[0] || {}).id || null }),
  } };
  var saveShift = function (s) { update(function (d) { return JC.cp(d, { shifts: d.shifts.some(function (x) { return x.id === s.id; }) ? d.shifts.map(function (x) { return x.id === s.id ? s : x; }) : d.shifts.concat([s]) }); }); };
  openSheet(function () {
    var s = st.s;
    var html = groupCard([labeledRow('Date', null, dateChip(s.date, function (v) { st.s = JC.cp(st.s, { date: v }); refreshSheet(); }))]);
    html += shiftFields(s.spec, function (spec) { st.s = JC.cp(st.s, { spec: spec }); refreshSheet(); }, function (spec) { st.s.spec = spec; });
    html += sectionLabel('Notes') + field('shift-notes', s.notes, function (v) { st.s.notes = v; }, 'e.g. Bring safety boots', { multi: true, rows: 2 });
    if (existing && JC.ShiftOps.unloggedPast(S, Date.now()).some(function (x) { return x.id === existing.id; })) {
      html += accentBtn('Log as worked', function () {
        if (JSON.stringify(st.s) !== JSON.stringify(existing)) saveShift(st.s);
        var id = logShifts([st.s.id]);
        if (id) openEntryEditor(id); else closeSheet();
      }, 'plus', 'w-full');
    }
    if (existing) html += ghostBtn('Delete shift', function () {
      update(function (d) { return JC.cp(d, { shifts: d.shifts.filter(function (x) { return x.id !== st.s.id; }) }); });
      if (!lastBlocked) { closeSheet(); toast(tr('Shift deleted')); }
    }, 'trash-2', 'w-full');
    return sheetHeader(existing ? 'Edit shift' : 'New shift', closeSheet, 'Save', function () {
      if (!st.s.spec.clientId) { toast(tr('Choose a client for this shift')); return; }
      var out = JC.cp(st.s, { spec: JC.cp(st.s.spec, { title: st.s.spec.title.trim() }) });
      saveShift(out);
      if (lastBlocked) return;
      closeSheet();
      toast(tr('Shift saved'));
      remindersHint(out.spec);
    }) + sheetBody(html, 'space-y-3');
  });
}

/** Fields shared by templates and shifts. [set] redraws; [quiet] keeps typing without a redraw. */
function shiftFields(spec, set, quiet) {
  var ch = function (patch) { set(JC.cp(spec, patch)); };
  var html = sectionLabel('Title') + field('shift-title', spec.title, function (v) { quiet(JC.cp(spec, { title: v })); spec = JC.cp(spec, { title: v }); }, 'e.g. Morning shift');
  html += sectionLabel('Icon and color') + '<div class="flex flex-wrap gap-2">' + Object.keys(SHIFT_ICONS).map(function (key) {
    var onIt = spec.icon === key;
    return '<button type="button" onclick="' + on(function () { ch({ icon: key }); }) + '" role="radio" aria-checked="' + onIt + '" aria-label="' + key + '" class="w-10 h-10 rounded-full border-[1.5px] flex items-center justify-center" style="background:' + (onIt ? JC.safeColor(spec.color) : 'var(--bg-card-2)') + ';border-color:' + (onIt ? 'var(--text-primary)' : 'var(--border)') + '">' +
      icon(SHIFT_ICONS[key], 'w-5 h-5', 'color:' + (onIt ? '#0D0E10' : 'var(--text-muted)')) + '</button>';
  }).join('') + '</div>' + colorSwatches(spec.color, function (c) { ch({ color: c }); });
  html += sectionLabel('Kind') + segmented([[false, 'Shift'], [true, 'Day off']], spec.dayOff, function (off) {
    ch(off ? { dayOff: true, allDay: true, breaks: [], reminders: [], clockOutReminder: false, title: spec.title.trim() || tr('Day off'), icon: 'home' }
      : { dayOff: false, allDay: false, reminders: [60], clockOutReminder: true });
  });
  if (spec.dayOff) html += '<p class="text-xs muted">' + T("A day off paid from overtime: the day keeps its target, you work 0 hours, and the balance covers it. It shows as Overtime off on the timesheet, and vacation or sickness that day isn't counted.") + '</p>';
  else {
    var rows = [switchRow('All day', spec.allDay, null, function (v) { ch({ allDay: v }); })];
    if (!spec.allDay) {
      rows.push(labeledRow('Start', null, timeChip(spec.start, function (v) { ch({ start: v }); })));
      rows.push(labeledRow('End', JC.parseHm(spec.end) < JC.parseHm(spec.start) ? tr('Ends the next day') : null, timeChip(spec.end, function (v) { ch({ end: v }); })));
    }
    html += sectionLabel('Time') + groupCard(rows);
    if (!spec.allDay) {
      var brows = spec.breaks.map(function (m, i) {
        return '<div class="flex items-center gap-2"><button type="button" onclick="' + on(function () { ch({ breaks: spec.breaks.filter(function (_, j) { return j !== i; }) }); }) + '" aria-label="' + T('Remove break') + '" class="p-1 muted">' + icon('trash-2', 'w-4 h-4') + '</button>' +
          '<span class="flex-1 text-sm font-semibold">' + T('Break') + '</span>' +
          stepper(JC.formatMinutes(m), function () { ch({ breaks: spec.breaks.map(function (x, j) { return j === i ? Math.max(5, x - 5) : x; }) }); }, function () { ch({ breaks: spec.breaks.map(function (x, j) { return j === i ? Math.min(240, x + 5) : x; }) }); }) + '</div>';
      });
      brows.push(textAction('+ Break', function () { ch({ breaks: spec.breaks.concat([15]) }); }));
      html += sectionLabel('Breaks') + groupCard(brows) + '<p class="text-xs muted ps-1">' + F('Planned work: {0}', JC.formatMinutes(JC.ShiftOps.plannedMinutes(spec))) + '</p>';
    }
    var rem = spec.reminders.slice().sort(function (a, b) { return b - a; }).map(function (m) {
      return '<div class="flex items-center gap-2"><button type="button" onclick="' + on(function () { ch({ reminders: spec.reminders.filter(function (x) { return x !== m; }) }); }) + '" aria-label="' + T('Remove reminder') + '" class="p-1 muted">' + icon('trash-2', 'w-4 h-4') + '</button>' +
        '<span class="flex-1 text-sm font-semibold">' + T(JC.ShiftOps.reminderLabel(m)) + '</span></div>';
    });
    var left = JC.ShiftOps.reminderChoices.filter(function (m) { return spec.reminders.indexOf(m) < 0; });
    if (left.length) rem.push('<div class="flex items-center"><span class="flex-1 text-sm font-semibold accent-ink">' + T('+ Reminder') + '</span>' +
      dropdown(left.map(function (m) { return { id: String(m), name: JC.ShiftOps.reminderLabel(m) }; }), null, function (v) { ch({ reminders: spec.reminders.concat([Number(v)]) }); }, 'w-[170px]', 'Choose') + '</div>');
    html += sectionLabel('Get-ready reminders') + groupCard(rem) +
      groupCard([switchRow('Punch-out reminder', spec.clockOutReminder, tr("If you're still clocked in when the shift ends"), function (v) { ch({ clockOutReminder: v }); })]);
  }
  html += sectionLabel('Job') + groupCard([
    labeledRow('Client', null, dropdown(clientOptions(S.clients.filter(function (c) { return !c.archived || c.id === spec.clientId; })), spec.clientId, function (cid) { ch({ clientId: cid, projectId: (projectsOf(cid)[0] || {}).id || null }); }, 'w-[190px]', 'Choose client')),
    labeledRow('Project', null, dropdown(clientOptions(S.projects.filter(function (p) { return p.clientId === spec.clientId && (!p.archived || p.id === spec.projectId); })), spec.projectId, function (pid) { ch({ projectId: pid }); }, 'w-[190px]', 'No projects')),
  ]);
  html += sectionLabel('Location') + field('shift-location', spec.location, function (v) { quiet(JC.cp(spec, { location: v })); spec = JC.cp(spec, { location: v }); }, 'e.g. Site office, Hamburg');
  return html;
}
