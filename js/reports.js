/* The Reports tab, as on Android: range, planned vs actual, format, what to include (clients,
 * projects, columns), the timesheet options, a preview of every page, and Save / Export. */
'use strict';

function updateExport(fn) { update(function (d) { return JC.cp(d, { export: timesheetMonth(fn(d.export), d.settings) }); }); }

// ---- the timesheet covers exactly one calendar month ----------------------------------------------
// The current month is stored as range MONTH; an earlier or later month as a custom range from its
// 1st to its last day, so the saved data keeps the Android shape.

/** The month ("YYYY-MM-01") the timesheet covers for these export settings. */
function timesheetMonthOf(p, settings) {
  var b = JC.rangeBounds(p.range, JC.todayIso(), settings, p.customStart, p.customEnd);
  return JC.monthStart(b.end);
}
/** For the timesheet, turns any range into the whole month it ends in; other formats are left alone. */
function timesheetMonth(p, settings) {
  if (p.format !== 'TIMESHEET') return p;
  return withTimesheetMonth(p, timesheetMonthOf(p, settings));
}
function withTimesheetMonth(p, month) {
  var today = JC.todayIso();
  if (month === JC.monthStart(today)) return p.range === 'MONTH' ? p : JC.cp(p, { range: 'MONTH' });
  var end = JC.monthEnd(month);
  if (p.range === 'CUSTOM' && p.customStart === month && p.customEnd === end) return p;
  return JC.cp(p, { range: 'CUSTOM', customStart: month, customEnd: end });
}

/** Range for the timesheet: Month is the only choice, with arrows to step between months. */
function timesheetRange() {
  var month = timesheetMonthOf(S.export, S.settings);
  var thisMonth = JC.monthStart(JC.todayIso());
  var go = function (n) { updateExport(function (p) { return withTimesheetMonth(p, JC.monthStart(JC.addMonths(month, n))); }); };
  var locked = function () { toast(tr('A timesheet always covers one whole month')); };
  var nav = function (ic, label, n, disabled) {
    return '<button type="button" aria-label="' + T(label) + '" ' + (disabled ? 'disabled ' : '') + 'onclick="' + on(function () { go(n); }) + '" class="w-9 h-9 rounded-full card2 flex items-center justify-center shrink-0 disabled:opacity-30">' + icon(ic, 'w-4 h-4 rtl-flip') + '</button>';
  };
  var seg = '<div class="card-surface rounded-[14px] p-[3px] flex">' + RANGE_OPTIONS.map(function (o) {
    var isMonth = o[0] === 'MONTH';
    return '<button type="button" ' + (isMonth ? 'aria-current="true" ' : 'aria-disabled="true" ') + 'onclick="' + on(isMonth ? function () {} : locked) + '" class="flex-1 min-w-0 rounded-[11px] py-2 text-xs font-semibold truncate inline-flex items-center justify-center gap-1 ' + (isMonth ? 'accent-bg' : 'faint opacity-50') + '">' +
      (isMonth ? '' : icon('lock', 'w-3 h-3')) + '<span class="truncate">' + T(o[1]) + '</span></button>';
  }).join('') + '</div>';
  var b = { start: month, end: JC.monthEnd(month) };
  return '<div class="space-y-2">' + sectionLabel('Range') + seg +
    card('<div class="flex items-center gap-2">' + nav('chevron-left', 'Previous month', -1, false) +
      '<div class="flex-1 min-w-0 text-center"><p class="text-[15px] font-bold">' + esc(JC.monthYear(month)) + '</p>' +
      '<p class="text-[11px] muted">' + esc(JC.formatDateShort(b.start) + ' – ' + JC.formatDateShort(b.end)) + '</p></div>' +
      nav('chevron-right', 'Next month', 1, month >= thisMonth) + '</div>' +
      (month !== thisMonth ? '<div class="text-center">' + textAction('This month', function () { updateExport(function (p) { return withTimesheetMonth(p, thisMonth); }); }, 'text-xs accent-ink') + '</div>' : ''),
      { pad: 'px-3 py-2.5', cls: 'space-y-1' }) + '</div>';
}

/** Export records (the default) or the dashboard, as two tabs under the Reports header. */
function reportsTabs() {
  var cur = V.reportsTab === 'DASH' ? 'DASH' : 'EXPORT';
  var tab = function (id, ic, label) {
    var sel = cur === id;
    return '<button type="button" role="tab" aria-selected="' + sel + '" onclick="' + on(function () { if (V.reportsTab !== id) { V.reportsTab = id; render(); var sc = document.getElementById('screen-container'); if (sc) sc.scrollTop = 0; } }) + '" class="flex-1 rounded-[13px] py-2.5 text-[13px] font-bold inline-flex items-center justify-center gap-2 ' + (sel ? 'accent-bg' : 'muted') + '">' + icon(ic, 'w-4 h-4') + '<span>' + T(label) + '</span></button>';
  };
  return '<div role="tablist" class="card-surface rounded-[16px] p-1 flex gap-1">' + tab('EXPORT', 'file-down', 'Export records') + tab('DASH', 'layout-dashboard', 'Dashboard') + '</div>';
}

function renderReportsScreen() {
  if (V.reportsTab === 'DASH') return '<div class="p-4 space-y-4">' + screenHeader('Reports') + reportsTabs() + renderDashboard() + '</div>';
  // A timesheet saved with another range (or from an older version) snaps to its whole month.
  var fixed = timesheetMonth(S.export, S.settings);
  if (fixed !== S.export) { S = JC.cp(S, { export: fixed }); save(); }
  var prefs = S.export;
  var r = Report(S);
  var isTimesheet = prefs.format === 'TIMESHEET';
  var html = screenHeader('Reports', null, iconSquare('sliders-horizontal', 'Preview report', openExportPreview)) + reportsTabs();

  if (isTimesheet) html += timesheetRange();
  else html += '<div class="space-y-2">' + sectionLabel('Range') + segmented(RANGE_OPTIONS, prefs.range, function (v) { updateExport(function (p) { return JC.cp(p, { range: v }); }); }) +
    card(prefs.range === 'CUSTOM'
      ? '<div class="flex items-center gap-2 flex-wrap">' + dateChip(r.start, function (v) { updateExport(function (p) { return JC.cp(p, { customStart: v, customEnd: p.customEnd || r.end }); }); }) +
        '<span class="text-xs muted">' + T('to') + '</span>' + dateChip(r.end, function (v) { updateExport(function (p) { return JC.cp(p, { customEnd: v, customStart: p.customStart || r.start }); }); }) + '</div>'
      : '<div class="flex items-center gap-2"><p class="flex-1 text-[13px] font-semibold">' + esc(r.periodLabel) + '</p>' +
        textAction('Pick dates', function () { updateExport(function (p) { return JC.cp(p, { range: 'CUSTOM', customStart: r.start, customEnd: r.end }); }); }, 'text-sm accent-ink') + '</div>', { pad: 'px-3.5 py-2.5' }) + '</div>';

  html += plannedVsActual(r.start, r.end);

  var tsFor = JC.client(S, prefs.timesheetClientId) || S.clients[0];
  var formatCard = function (f, wide) {
    var info = FORMAT_INFO[f], sel = f === prefs.format;
    return '<button type="button" role="radio" aria-checked="' + sel + '" onclick="' + on(function () { updateExport(function (p) { return JC.cp(p, { format: f }); }); }) + '" class="card-surface rounded-[18px] ' + (wide ? 'p-3.5' : 'p-3') + ' flex items-center gap-2.5 text-start w-full"' +
      (sel ? ' style="border-color:var(--accent);background-image:linear-gradient(color-mix(in srgb, var(--accent) 6%, transparent),color-mix(in srgb, var(--accent) 6%, transparent))"' : '') + '>' +
      iconChip(info.icon, info.color, wide ? 42 : 36) + '<span class="flex-1 min-w-0"><span class="block ' + (wide ? 'text-sm' : 'text-[13px]') + ' font-bold truncate">' + T(info.title) + '</span><span class="block text-[11px] muted truncate">' + (wide && tsFor ? esc(tr('For') + ' ' + tsFor.name + ' · PDF') : T(info.sub)) +'</span></span>' +
      '<span class="w-[18px] h-[18px] rounded-full border-[1.5px] flex items-center justify-center shrink-0" style="border-color:' + (sel ? 'var(--accent)' : 'var(--text-faint)') + '">' + (sel ? '<span class="w-[9px] h-[9px] rounded-full accent-bg"></span>' : '') + '</span></button>';
  };
  var tsInfo = FORMAT_INFO.TIMESHEET;
  html += '<div class="space-y-2">' + sectionLabel('Format') +
    '<div class="grid grid-cols-2 gap-2.5">' + JC.FORMATS.filter(function (f) { return f !== 'TIMESHEET'; }).map(function (f) { return formatCard(f); }).join('') + '</div>' +
    // A soft rule with a labelled badge: the timesheet is its own kind of export, not another report.
    '<div class="format-divider" role="separator" style="--tint:' + tsInfo.color + '"><span class="format-divider-line"></span>' +
      '<span class="format-divider-badge">' + icon(tsInfo.icon, 'w-3.5 h-3.5') + '<span>' + T('Monthly record') + '</span></span>' +
      '<span class="format-divider-line flip"></span></div>' +
    formatCard('TIMESHEET', true) + '</div>';

  if (isTimesheet) html += timesheetOptions();
  else html += '<div class="space-y-2">' + sectionLabel('What to include') + includeCard(prefs) + '</div>';
  if (!isTimesheet && JC.Columns.tableFormats.indexOf(prefs.format) >= 0) {
    html += card(columnPicker('table', JC.Columns.tableOrder(prefs), JC.Columns.tableHidden(prefs),
      function (order, hidden) { updateExport(function (p) { return JC.cp(p, { tableColumns: order, tableHidden: hidden }); }); },
      function () { updateExport(function (p) { return JC.cp(p, { tableColumns: [], tableHidden: JC.Columns.defaultTableHidden.slice() }); }); }));
  }

  var previewText;
  if (isTimesheet) {
    var ts = null;
    try { ts = S.clients.length ? JC.buildTimesheet(S) : null; } catch (e) { ts = null; }
    previewText = ts ? ts.client.name + ' · ' + JC.formatDateShort(ts.start) + ' – ' + JC.formatDateShort(ts.end) : '';
  } else {
    previewText = JC.formatMinutes(r.totalMinutes) + ' · ' + (r.showEarnings ? r.money(r.totalEarnings) + ' · ' : '') +
      JC.fmt(r.entries.length === 1 ? '{0} entry' : '{0} entries', r.entries.length) + ' · ' + JC.fmt(r.clientCount === 1 ? '{0} client' : '{0} clients', r.clientCount);
  }
  html += '<button type="button" onclick="' + on(openExportPreview) + '" class="card-surface rounded-[18px] p-3.5 w-full text-start flex items-center gap-2"><span class="flex-1 min-w-0">' +
    '<span class="block text-[11px] muted font-semibold">' + T('Preview') + '</span><span class="block text-[13px] font-bold truncate">' + esc(previewText) + '</span>' +
    '<span class="block text-[11px] muted">' + T('See every page of the file before you export it') + '</span></span>' + icon('chevron-right', 'w-5 h-5 muted rtl-flip') + '</button>';

  var reason = exportEmptyReason(r);
  if (reason) html += '<div class="card-surface rounded-[18px] p-3.5 text-[13px] text-amber-400" style="border-color:#FBBF2480">' + esc(reason) + '</div>';
  html += exportButtons(reason);
  return '<div class="p-4 space-y-4">' + html + '</div>';
}

function exportEmptyReason(r) {
  if (S.export.format === 'TIMESHEET') return S.clients.length ? null : tr('Add a client and log some time to build a timesheet.');
  return JC.ExportFilter.emptyReason(S, r);
}
function exportButtons(reason) {
  var busy = V.exporting, title = FORMAT_INFO[S.export.format].title;
  return '<div class="flex gap-2.5">' +
    ghostBtn('Save to files', function () { if (reason) toast(reason); else runExport(); }, 'download', 'flex-[42] py-4') +
    '<button type="button" ' + (busy || reason ? 'disabled ' : '') + 'onclick="' + on(function () { runExport(); }) + '" class="accent-bg rounded-full py-4 text-sm font-bold inline-flex items-center justify-center gap-1.5 flex-[58] disabled:opacity-40">' +
    icon(busy ? 'loader-2' : 'share', 'w-4 h-4' + (busy ? ' animate-spin' : '')) + '<span>' + (busy ? T('Creating…') : F('Export {0}', tr(title))) + '</span></button></div>';
}

function includeCard(prefs) {
  if (!S.clients.length) return card('<p class="text-xs muted">' + T('Add clients and log time to build a report.') + '</p>');
  var EF = JC.ExportFilter;
  var included = S.clients.filter(function (c) { return EF.isClientOn(S, c.id); }).length;
  var allC = included === S.clients.filter(function (c) { return EF.hasProjects(S, c.id); }).length;
  var html = '<div class="flex items-center"><p class="flex-1 text-[13px] font-bold">' + F('Clients ({0} of {1})', included, S.clients.length) + '</p>' +
    textAction(allC ? 'Clear all' : 'Select all', function () { updateExport(function () { return EF.setAllClients(S, !allC); }); }, 'text-sm accent-ink') + '</div>' +
    '<div class="flex flex-wrap gap-1.5">' + S.clients.map(function (c) {
      return pill(c.name, EF.isClientOn(S, c.id), function () {
        if (EF.hasProjects(S, c.id)) updateExport(function () { return EF.toggleClient(S, c.id); });
        else toast(JC.fmt('{0} has no projects yet. Add a project to include it.', c.name));
      }, colorOf(c), false, true);
    }).join('') + '</div>';
  var visible = EF.visibleProjects(S);
  if (visible.length) {
    var on2 = visible.filter(function (p) { return EF.isProjectOn(prefs, p.id); }).length, allP = on2 === visible.length;
    html += '<div class="border-t border-subtle"></div><div class="flex items-center"><p class="flex-1 text-[13px] font-bold">' + F('Projects ({0} of {1})', on2, visible.length) + '</p>' +
      textAction(allP ? 'Clear all' : 'Select all', function () { updateExport(function () { return EF.setAllVisibleProjects(S, !allP); }); }, 'text-sm accent-ink') + '</div>' +
      '<div class="flex flex-wrap gap-1.5">' + visible.map(function (p) {
        return pill(p.name, EF.isProjectOn(prefs, p.id), function () { updateExport(function () { return EF.toggleProject(S, p.id); }); }, colorOf(p), false, true);
      }).join('') + '</div>';
  }
  if (JC.Columns.tableFormats.indexOf(prefs.format) < 0) {
    html += '<div class="border-t border-subtle"></div>' +
      switchRow('Hourly earnings', prefs.includeEarnings, null, function (v) { updateExport(function (p) { return JC.cp(p, { includeEarnings: v }); }); }) +
      switchRow('Breakdown by project', prefs.breakdownByProject, null, function (v) { updateExport(function (p) { return JC.cp(p, { breakdownByProject: v }); }); });
  }
  return card(html, { cls: 'space-y-2.5' });
}

/** Reports-screen options for the monthly timesheet: whose, which language, and a live summary. */
function timesheetOptions() {
  var prefs = S.export;
  var ts = null;
  try { ts = S.clients.length ? JC.buildTimesheet(S) : null; } catch (e) { ts = null; }
  var html = sectionLabel('Timesheet') + card(
    '<div class="flex items-center gap-2.5"><p class="flex-1 text-sm font-semibold">' + T('For') + '</p>' +
      dropdown(clientOptions(S.clients), ts ? ts.client.id : null, function (id) { updateExport(function (p) { return JC.cp(p, { timesheetClientId: id }); }); }, 'w-[200px]', 'Choose client') + '</div>' +
    '<p class="text-xs muted">' + T('Language') + '</p>' +
    '<div class="card-surface rounded-[14px] p-[3px] flex">' + [['EN', 'English'], ['DE', 'Deutsch'], ['AR', 'العربية']].map(function (o) {
      var sel = prefs.language === o[0];
      return '<button type="button" onclick="' + on(function () { updateExport(function (p) { return JC.cp(p, { language: o[0] }); }); }) + '" class="flex-1 rounded-[11px] py-2 text-xs font-semibold ' + (sel ? 'accent-bg' : 'muted') + '">' + esc(o[1]) + '</button>';
    }).join('') + '</div>' +
    switchRow('Notes from entries', prefs.includeNotes, tr('Adds your entry notes to the Note column'), function (v) { updateExport(function (p) { return JC.cp(p, { includeNotes: v }); }); }) +
    switchRow('Locations', prefs.includeLocations, tr('Adds a page with where each session was punched in and out, and its photos'), function (v) { updateExport(function (p) { return JC.cp(p, { includeLocations: v }); }); }) +
    switchRow('Change log', prefs.includeEditLog, tr('Adds each change after punching in: when, where, what and why'), function (v) { updateExport(function (p) { return JC.cp(p, { includeEditLog: v }); }); }),
    { cls: 'space-y-2.5' });
  html += card(columnPicker('sheet', JC.Columns.sheetOrder(prefs), prefs.sheetHidden,
    function (order, hidden) { updateExport(function (p) { return JC.cp(p, { sheetColumns: order, sheetHidden: hidden }); }); },
    function () { updateExport(function (p) { return JC.cp(p, { sheetColumns: [], sheetHidden: [] }); }); }));
  if (ts) {
    var en = JC.TSText(S.settings.appLanguage), s = ts.client.timesheet;
    var info = function (text, action, fn) { return '<div class="flex items-center gap-2.5"><p class="flex-1 text-xs muted">' + esc(text) + '</p>' + textAction(action, fn, 'text-sm accent-ink') + '</div>'; };
    var edit = function () { openClientEditor(ts.client.id); };
    var days = s.workDays.slice().sort().map(function (n) { return JC.dayName(n); }).join(', ');
    html += card('<p class="text-sm font-bold accent-ink">' + F('Worked {0} · Target {1} · Balance {2}', en.hours(ts.totalWorked), en.hours(ts.totalTarget), en.signed(ts.closingBalance)) + '</p>' +
      '<div class="border-t border-subtle"></div>' +
      (JC.hoursFromShifts(S, ts.client.id, null) ? '<p class="text-xs muted">' + T('Hours come from planned shifts.') + '</p>' : '') +
      (s.targetFromShifts ? '<p class="text-xs muted">' + T('Daily targets follow your planned shifts.') + '</p>' : '') +
      info(JC.fmt('Target {0} on {1}. Opening balance {2}', en.hours(s.dailyTargetMinutes), days, en.signed(s.openingBalanceMinutes)) + (s.openingBalanceDate ? ' ' + JC.fmt('on {0}', en.date(s.openingBalanceDate)) : '') + '.', 'Edit', edit) +
      info(JC.fmt('Company on the timesheet: {0}', ts.employer), 'Edit', edit) +
      info(ts.person.trim() ? JC.fmt('Employee Name: {0}', ts.person) : tr('No employee name is set for this client, so the timesheet has no name on it.'), ts.person.trim() ? 'Change' : 'Add', edit),
      { cls: 'space-y-2' });
  }
  return '<div class="space-y-2">' + html + '</div>';
}

// ---- column picker ------------------------------------------------------------------------------

var colDrag = null, colCommits = {};
/**
 * A checklist of export columns in their export order. Tick a column to include it; drag the
 * handle (or use the arrows) to move it. At least one column stays ticked.
 */
function columnPicker(kind, cols, hidden, onChange, onReset) {
  var shown = cols.filter(function (c) { return hidden.indexOf(c.id) < 0; }).length;
  var ids = cols.map(function (c) { return c.id; });
  var move = function (i, to) { var o = ids.slice(); o.splice(to, 0, o.splice(i, 1)[0]); onChange(o, hidden); };
  colCommits[kind] = function (order) { onChange(order, hidden); };
  return '<div class="flex items-center"><p class="flex-1 text-[13px] font-bold">' + F('Columns ({0} of {1})', shown, cols.length) + '</p>' + textAction('Reset', onReset, 'text-sm accent-ink') + '</div>' +
    '<p class="text-xs muted">' + T('Tick the columns to include. Drag the handle to change their order.') + '</p>' +
    '<div data-cols="' + kind + '">' + cols.map(function (c, i) {
      var onIt = hidden.indexOf(c.id) < 0;
      return '<div data-col="' + c.id + '" class="h-12 flex items-center gap-2 rounded-[10px] bg-[var(--bg-card)]">' +
        '<button type="button" role="checkbox" aria-checked="' + onIt + '" onclick="' + on(function () {
          if (onIt && shown <= 1) { toast(tr('Keep at least one column')); return; }
          onChange(ids, onIt ? hidden.concat([c.id]) : hidden.filter(function (x) { return x !== c.id; }));
        }) + '" class="flex items-center gap-3 flex-1 min-w-0 text-start py-2"><span class="w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ' + (onIt ? 'accent-bg border-transparent' : 'border-[var(--text-muted)]') + '">' + (onIt ? icon('check', 'w-3.5 h-3.5') : '') + '</span>' +
        '<span class="text-sm truncate ' + (onIt ? '' : 'muted') + '">' + T(c.title) + '</span></button>' +
        '<button type="button" class="sr-only" onclick="' + on(function () { if (i > 0) move(i, i - 1); }) + '">' + T('Move up') + '</button>' +
        '<button type="button" class="sr-only" onclick="' + on(function () { if (i < cols.length - 1) move(i, i + 1); }) + '">' + T('Move down') + '</button>' +
        '<span aria-label="' + F('Drag to move {0}', tr(c.title)) + '" onpointerdown="colDragStart(event)" class="w-11 h-11 flex items-center justify-center muted touch-none cursor-grab">' + icon('grip-vertical', 'w-5 h-5') + '</span></div>';
    }).join('') + '</div>';
}
function colDragStart(ev) {
  var row = ev.target.closest('[data-col]');
  if (!row) return;
  ev.preventDefault();
  colDrag = { row: row, list: row.parentNode, id: ev.pointerId, lastY: ev.clientY, offset: 0 };
  row.style.zIndex = 5; row.style.position = 'relative'; row.classList.add('card2');
}
window.addEventListener('pointermove', function (ev) {
  var g = colDrag;
  if (!g || ev.pointerId !== g.id) return;
  ev.preventDefault();
  g.offset += ev.clientY - g.lastY; g.lastY = ev.clientY;
  var h = g.row.offsetHeight || 48;
  while (g.offset > h / 2 && g.row.nextElementSibling) { g.list.insertBefore(g.row.nextElementSibling, g.row); g.offset -= h; }
  while (g.offset < -h / 2 && g.row.previousElementSibling) { g.list.insertBefore(g.row, g.row.previousElementSibling); g.offset += h; }
  g.row.style.transform = 'translateY(' + g.offset + 'px)';
}, { passive: false });
function colDragEnd(ev) {
  var g = colDrag;
  if (!g || ev.pointerId !== g.id) return;
  colDrag = null;
  g.row.style.transform = ''; g.row.style.zIndex = ''; g.row.classList.remove('card2');
  var commit = colCommits[g.list.getAttribute('data-cols')];
  if (commit) commit(Array.from(g.list.querySelectorAll('[data-col]')).map(function (x) { return x.getAttribute('data-col'); }));
}
window.addEventListener('pointerup', colDragEnd);
window.addEventListener('pointercancel', colDragEnd);

// ---- planned vs actual --------------------------------------------------------------------------

function plannedVsActual(start, end) {
  var rows = JC.ShiftOps.compare(S, start, end, Date.now());
  if (!rows.length) return '';
  var signed = function (m) { return (m > 0 ? '+' : m < 0 ? '−' : '±') + JC.formatMinutes(Math.abs(m)); };
  var planned = JC.sum(rows, function (x) { return x.plannedMinutes; }), actual = JC.sum(rows, function (x) { return x.actualMinutes; });
  var missed = rows.filter(function (x) { return x.missed; }).length, late = rows.filter(function (x) { return (x.lateBy || 0) > 5; }).length;
  var stat = function (value, label, color) { return '<div class="flex-1"><p class="text-[17px] font-extrabold" style="color:' + (color || 'var(--text-primary)') + '">' + esc(value) + '</p><p class="text-[11px] muted">' + T(label) + '</p></div>'; };
  var shown = rows.slice().reverse();
  if (!V.pvaAll) shown = shown.slice(0, 6);
  var html = '<div class="flex">' + stat(JC.formatMinutes(planned), 'Planned') + stat(JC.formatMinutes(actual), 'Recorded') + stat(signed(actual - planned), 'Difference', actual >= planned ? 'var(--accent-ink)' : PAL.danger) + '</div>' +
    '<p class="text-xs muted">' + esc([JC.fmt('Shifts: {0}', rows.length), missed ? JC.fmt('{0} with no time recorded', missed) : null, late ? JC.fmt('{0} started late', late) : null].filter(Boolean).join(' · ')) + '</p>' +
    '<div class="border-t border-subtle"></div>' + shown.map(function (x) {
      var s = x.shift;
      return '<button type="button" onclick="' + on(function () { openShiftEditor(s.id); }) + '" class="w-full flex items-center gap-2.5 py-1 text-start">' + shiftIconBadge(s.spec.icon, s.spec.color, 26) +
        '<span class="flex-1 min-w-0"><span class="block text-[13px] font-semibold truncate">' + esc(s.spec.title.trim() || tr('Shift')) + '</span>' +
        '<span class="block text-[11px] muted truncate">' + esc(JC.formatDateShort(s.date) + ' · ' + JC.formatMinutes(x.plannedMinutes) + ' → ' + JC.formatMinutes(x.actualMinutes) + ((x.lateBy || 0) > 5 ? ' · ' + JC.fmt('Late by {0}', JC.formatMinutes(x.lateBy)) : '')) + '</span></span>' +
        '<span class="w-[72px] text-end text-[13px] font-bold" style="color:' + (x.missed ? PAL.danger : x.difference < 0 ? PAL.amber : 'var(--accent-ink)') + '">' + esc(x.missed ? tr('Missed') : signed(x.difference)) + '</span></button>';
    }).join('') + (rows.length > 6 ? textAction(V.pvaAll ? 'Show fewer' : JC.fmt('Show all {0}', rows.length), function () { V.pvaAll = !V.pvaAll; render(); }, 'text-sm accent-ink') : '');
  return '<div class="space-y-2">' + sectionLabel('Planned vs actual') + card(html, { cls: 'space-y-2.5' }) + '</div>';
}

// ---- export and preview -------------------------------------------------------------------------

/** Makes the files (one per client) and offers them to share or save; then locks the dates if asked. */
function runExport() {
  if (V.exporting) return;
  var reason = exportEmptyReason(Report(S));
  if (reason) { toast(reason); return; }
  V.exporting = true;
  if (V.tab === 'REPORTS') render();
  var files;
  try { files = buildExport(S); } catch (err) { V.exporting = false; render(); toast(JC.fmt('Export failed: {0}', err && err.message || err), true); return; }
  Promise.all(files.map(function (f) { return f.make().then(function (blob) { return { blob: blob, name: f.name }; }); })).then(function (made) {
    V.exporting = false;
    offerFiles(made, made.length > 1 ? JC.fmt('{0} files, one per client', made.length) : 'File ready');
    lockExported();
  }).catch(function (err) {
    V.exporting = false; render();
    toast(JC.fmt('Export failed: {0}', err && err.message || err), true);
  });
}
function lockExported() {
  var s = S.settings;
  if (!s.lockOnExport) return;
  var p = S.export, today = JC.todayIso();
  var b = JC.rangeBounds(p.range, today, s, p.customStart, p.customEnd);
  var yesterday = JC.addDays(today, -1);
  var until = b.end < yesterday ? b.end : yesterday;
  if (!s.lockedUntil || until > s.lockedUntil) {
    S = JC.cp(S, { settings: JC.cp(S.settings, { lockedUntil: until }) });
    save();
    setTimeout(function () { toast(JC.fmt('Dates up to {0} are now locked', JC.formatDateShort(until))); }, 1200);
  }
}

/**
 * The whole export, page by page, as it will be sent (Excel and PowerPoint as close look-alikes),
 * with Save to files and Export at the bottom. Tap a page to see it larger.
 */
function openExportPreview() {
  var files = null, error = null;
  try { files = buildExport(S); } catch (e) { error = e; }
  var fmt = FORMAT_INFO[S.export.format];
  var pagesLabel = function (n) { var slides = S.export.format === 'PPTX'; return n === 1 ? tr(slides ? '1 slide' : '1 page') : JC.fmt(slides ? '{0} slides' : '{0} pages', n); };
  openSheet(function () {
    var sub = files && files.length > 1 ? F('{0} files, one per client', files.length) : files && files.length === 1 ? esc(files[0].name + '  ·  ' + pagesLabel(files[0].pages.length)) : '';
    var html = '';
    if (error) html += '<p class="text-[13px] text-amber-400 text-center p-6">' + F("Couldn't build the preview: {0}", error.message || String(error)) + '</p>';
    else {
      if (files.some(function (f) { return f.lookAlike; })) html += card('<p class="text-xs muted">' + T('Drawn by JiksChrono to match the file. Excel and PowerPoint may show fonts and spacing a little differently; the contents are the same.') + '</p>', { pad: 'p-3' });
      files.forEach(function (f, fi) {
        if (files.length > 1) html += '<div class="pt-2 border-t border-subtle"><p class="text-[15px] font-bold pt-2 break-all">' + esc(f.name) + '</p><p class="text-[11px] muted">' + esc(pagesLabel(f.pages.length)) + '</p></div>';
        f.pages.forEach(function (p, pi) {
          var label = '<p class="text-[11px] muted font-semibold">' + F(p.label, (p.args || [])[0]) + '</p>';
          if (p.lines) html += '<div class="space-y-1.5">' + label + '<div class="rounded-md bg-white overflow-x-auto p-3"><pre class="font-mono text-[11px] leading-[15px] text-[#1F2023] whitespace-pre" dir="ltr">' + esc(p.lines.join('\n')) + '</pre></div></div>';
          else if (p.html) html += '<div class="space-y-1.5">' + label + '<div class="rounded-md bg-white overflow-x-auto" dir="ltr">' + p.html + '</div></div>';
          else html += '<div class="space-y-1.5">' + label + '<button type="button" onclick="' + on(function () { zoomPage(p); }) + '" class="block w-full border border-subtle rounded-sm overflow-hidden"><canvas data-page="' + fi + ':' + pi + '" class="block w-full bg-white" style="aspect-ratio:' + p.w + '/' + p.h + '"></canvas></button></div>';
        });
      });
    }
    var reason = exportEmptyReason(Report(S));
    var foot = '<div class="border-t border-subtle p-3 space-y-2">' + (reason ? '<p class="text-xs text-amber-400 text-center">' + esc(reason) + '</p>' : '') + exportButtons(reason) + '</div>';
    V.afterRender = drawPreviewCanvases;
    setTimeout(drawPreviewCanvases, 0);
    return '<div class="flex items-center gap-2 px-3 py-2"><div class="flex-1">' + textAction('Close', closeSheet, 'text-sm muted') + '</div>' +
      '<div class="text-center min-w-0"><p class="text-base font-bold">' + F('{0} preview', tr(fmt.title)) + '</p><p class="text-[11px] muted truncate max-w-[240px]">' + sub + '</p></div><div class="flex-1"></div></div>' +
      '<div class="border-t border-subtle"></div>' + sheetBody(html, 'space-y-4') + foot;
  });
  function drawPreviewCanvases() {
    if (!files) return;
    var list = document.querySelectorAll('canvas[data-page]');
    var i = 0;
    // One page at a time, so a long report never holds the whole thing at once.
    (function next() {
      if (i >= list.length) return;
      var cv = list[i++], at = cv.getAttribute('data-page').split(':');
      var p = files[+at[0]] && files[+at[0]].pages[+at[1]];
      if (p && !cv.dataset.drawn) { cv.dataset.drawn = '1';
        var px = Math.round((cv.clientWidth || 340) * Math.min(2, window.devicePixelRatio || 1));
        var src = renderPage(p, px);
        cv.width = src.width; cv.height = src.height;
        cv.getContext('2d').drawImage(src, 0, 0);
      }
      setTimeout(next, 0);
    })();
  }
}
function zoomPage(p) {
  var el = document.createElement('div');
  el.className = 'fixed inset-0 z-[60] bg-[var(--bg)] flex flex-col';
  el.innerHTML = '<div class="flex items-center px-3 py-2 border-b border-subtle"><button type="button" class="text-sm muted flex-1 text-start">' + T('All pages') + '</button><p class="text-sm font-bold">' + F(p.label, (p.args || [])[0]) + '</p><span class="flex-1"></span></div>' +
    '<div class="flex-1 overflow-auto" style="touch-action:pan-x pan-y pinch-zoom"><div class="p-2" style="width:240%"></div></div>' +
    '<p class="text-[11px] muted text-center p-2.5">' + T('Scroll to move around the page') + '</p>';
  var holder = el.querySelector('.p-2');
  var cv = renderPage(p, Math.round(window.innerWidth * 2.4 * Math.min(2, window.devicePixelRatio || 1)));
  cv.style.width = '100%'; cv.style.height = 'auto'; cv.style.background = '#fff';
  holder.appendChild(cv);
  el.querySelector('button').onclick = function () { el.remove(); };
  document.getElementById('app').appendChild(el);
}
