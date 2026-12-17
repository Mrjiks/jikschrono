/* Editors and settings, as on Android: time entry, client (with timesheet, work location and break
 * rules), project, client rates, settings, the guide, About, and the spreadsheet import review. */
'use strict';

var DAY_TYPES = [['work', 'Work'], ['sick', 'Sick'], ['vacation', 'Vacation'], ['holiday', 'Public holiday'], ['overtime_off', 'Overtime off']];
var BILLING_PERIODS = ['Weekly', 'Bi-weekly', 'Monthly (1st)', 'Monthly (end)'];

function fieldLabel(text) { return '<p class="text-xs muted">' + T(text) + '</p>'; }
function dangerButton(text, fn) {
  return '<button type="button" onclick="' + on(fn) + '" class="w-full card-surface rounded-[18px] p-3.5 text-sm font-bold text-rose-500 text-center" style="border-color:#F43F5E66">' + T(text) + '</button>';
}
function colorSwatches(selected, fn) {
  return '<div class="flex flex-wrap gap-2.5">' + SWATCHES.map(function (hex) {
    var onIt = hex.toLowerCase() === String(selected).toLowerCase();
    return '<button type="button" onclick="' + on(function () { fn(hex); }) + '" aria-label="' + hex + '" class="w-[34px] h-[34px] rounded-full flex items-center justify-center border-2" style="background:' + hex + ';border-color:' + (onIt ? 'var(--text-primary)' : 'transparent') + '">' +
      (onIt ? icon('check', 'w-[18px] h-[18px] text-[#0D0E10]') : '') + '</button>';
  }).join('') + '</div>';
}

// ---- time entry -----------------------------------------------------------------------------------

function openEntryEditor(entryId, presetDate) {
  var existing = entryId ? S.entries.find(function (e) { return e.id === entryId; }) : null;
  var isNew = !existing;
  if (isNew && !activeClients().length) {
    openSheet(function () { return sheetHeader('New time entry', closeSheet) + sheetBody(emptyState('Time entries belong to a client. Add one first.', 'Add client', function () { openClientEditor(null); })); }, { short: true });
    return;
  }
  var original = existing;
  if (!original) {
    var c = JC.defaultClient(S) || activeClients().find(function (x) { return x.id === S.timer.clientId; }) || activeClients()[0];
    var p = projectsOf(c.id)[0];
    original = JC.blankEntry({
      date: presetDate || JC.todayIso(), clientId: c.id, projectId: p ? p.id : '', breakMinutes: S.settings.defaultBreakMinutes,
      hourlyRate: JC.rateFor(S, c.id, p && p.id), overtimeMultiplier: S.settings.defaultOvertimeMultiplier,
      tags: JC.isBillable(S, c.id, p && p.id) ? ['Billable'] : [], history: ['Created entry'],
    });
  }
  var st = { e: JSON.parse(JSON.stringify(original)), reason: '', newTag: '', added: [] };
  var originalMinutes = mins(original);
  var set = function (patch) { st.e = JC.cp(st.e, patch); refreshSheet(); };
  var cancel = function () { st.added.forEach(function (id) { JStore.del('files', id).catch(function () {}); }); closeSheet(); };

  openSheet(function () {
    var e = st.e, s = S.settings;
    var absence = JC.isAbsence(e);
    var ruled = JC.withAutoBreak(S, e), rule = JC.autoBreakFor(S, e.clientId, e.projectId);
    var effective = JC.minutes(S, ruled), raw = JC.rawMinutes(e);
    var cps = S.projects.filter(function (p) { return p.clientId === e.clientId && (!p.archived || p.id === e.projectId); });
    var html = '';
    html += card('<div class="flex items-center gap-3"><div class="flex-1 space-y-1.5"><p class="text-[11px] muted font-semibold">' + T('Date') + '</p>' + dateChip(e.date, function (v) { set({ date: v }); }) + '</div>' +
      '<div class="text-end"><p class="text-xl font-extrabold">' + (absence ? T(JC.dayTypeLabel(e.dayType)) : JC.formatMinutes(effective)) + '</p>' +
      (!absence ? '<p class="text-[11px] ' + (e.useManualDuration ? 'text-amber-400' : 'muted') + '">' + (e.useManualDuration ? F('Adjusted from {0}', JC.formatMinutes(raw)) : T('From clock times')) + '</p>' : '') + '</div></div>', { pad: 'p-3.5' });
    if (!isNew) {
      var punched = JC.isPunched(original);
      html += card('<p class="text-xs font-semibold ' + (punched ? 'text-amber-400' : 'muted') + '">' + T(punched ? 'Reason for changes (required)' : 'Reason for changes (optional)') + '</p>' +
        field('entry-reason', st.reason, function (v) { st.reason = v; }, 'Why are you changing this entry?', { multi: true, rows: 2 }) +
        '<p class="text-[11px] faint">' + T('Saved with the time of the change and where you are.') + '</p>', { pad: 'p-3.5', cls: 'space-y-2' });
    }
    if (e.punchInPlace || e.punchOutPlace || e.noLocationReason.trim()) {
      var work = JC.Geo.workPlaceFor(S, e.clientId, e.projectId);
      html += card('<p class="text-xs muted font-semibold">' + T('Location') + '</p>' + placeLine('Punched in', e.punchInPlace, work, e.noLocationReason) + placeLine('Punched out', e.punchOutPlace, work), { pad: 'p-3.5', cls: 'space-y-1.5' });
    }
    html += '<div class="space-y-1.5">' + sectionLabel('Client & project') + groupCard([
      labeledRow('Client', null, dropdown(clientOptions(S.clients.filter(function (c) { return !c.archived || c.id === e.clientId; })), e.clientId, function (cid) {
        var pid = (projectsOf(cid)[0] || {}).id || '';
        set({ clientId: cid, projectId: pid, hourlyRate: JC.rateFor(S, cid, pid) });
      }, 'w-[200px]')),
      labeledRow('Project', null, dropdown(clientOptions(cps), e.projectId, function (pid) { set({ projectId: pid, hourlyRate: JC.rateFor(S, st.e.clientId, pid) }); }, 'w-[200px]', 'No projects')),
    ]) + (!cps.length ? '<button type="button" onclick="' + on(function () { openProjectEditor(null, e.clientId); }) + '" class="text-xs font-semibold accent-ink ps-1">' + T('+ Add a project for this client') + '</button>' : '') + '</div>';

    html += '<div class="space-y-1.5">' + sectionLabel('Day type') + '<div class="flex flex-wrap gap-1.5">' + DAY_TYPES.map(function (d) {
      return pill(d[1], e.dayType === d[0], function () {
        var usual = (JC.client(S, st.e.clientId) || {}).timesheet;
        if (d[0] !== 'work' && !JC.isAbsence(st.e) && usual) set({ dayType: d[0], clockIn: usual.usualStart, clockOut: usual.usualEnd, breakMinutes: 0 });
        else set({ dayType: d[0] });
      });
    }).join('') + '</div>' + (absence ? '<p class="text-xs muted ps-1">' + T(e.dayType === 'overtime_off' ? "Counts 0 hours worked; the day's target is taken from your balance." : "Counts as the day's target hours on timesheets. Not billed.") + '</p>' : '') + '</div>';

    if (!absence) {
      var brkSub = !rule || e.useManualDuration ? null : ruled.breakMinutes > e.breakMinutes
        ? JC.fmt('Automatic: at least {0}m on days over {1}', rule.breakMinutes, JC.formatHoursShort(rule.afterMinutes)) : tr('Automatic break') + ': ' + JC.formatAutoBreak(rule);
      html += '<div class="space-y-1.5">' + sectionLabel('Time & duration') + groupCard([
        labeledRow('Clock in', null, timeChip(e.clockIn, function (v) { set({ clockIn: v }); })),
        labeledRow('Clock out', JC.parseHm(e.clockOut) < JC.parseHm(e.clockIn) ? tr('Ends the next day') : null, timeChip(e.clockOut, function (v) { set({ clockOut: v }); })),
        labeledRow('Break', brkSub, stepper(JC.formatMinutes(ruled.breakMinutes), function () { set({ breakMinutes: Math.max(0, ruled.breakMinutes - 5) }); }, function () { set({ breakMinutes: ruled.breakMinutes + 5 }); })),
        labeledRow('Total duration', null, '<div class="text-end"><p class="text-sm font-extrabold">' + JC.formatMinutes(effective) + '</p>' +
          textAction(e.useManualDuration ? 'Use clock times' : 'Set total by hand', function () {
            set(st.e.useManualDuration ? { useManualDuration: false } : { useManualDuration: true, manualDurationMinutes: JC.rawMinutes(st.e) });
          }, 'text-xs accent-ink') + '</div>') +
        (e.useManualDuration ? '<div class="card2 rounded-[12px] p-2.5 flex items-center gap-1.5 mt-2"><span class="text-xs muted flex-1">' + T('Override') + '</span>' +
          numberField(Math.floor(e.manualDurationMinutes / 60), function (v) { set({ manualDurationMinutes: JC.clamp(Math.trunc(v || 0), 0, 99) * 60 + st.e.manualDurationMinutes % 60 }); }, 'w-16', false) + '<span class="text-xs muted">h</span>' +
          numberField(e.manualDurationMinutes % 60, function (v) { set({ manualDurationMinutes: Math.floor(st.e.manualDurationMinutes / 60) * 60 + JC.clamp(Math.trunc(v || 0), 0, 59) }); }, 'w-16', false) + '<span class="text-xs muted">m</span></div>' : ''),
      ]) + '</div>';
      html += '<div class="space-y-1.5">' + sectionLabel('Rate & earnings') + groupCard([
        labeledRow('Hourly rate', null, '<span class="text-xs muted">' + esc(s.currency) + '</span>' + numberField(e.hourlyRate, function (v) { set({ hourlyRate: Math.max(0, v || 0) }); }) + '<span class="text-xs muted">' + T('/ hr') + '</span>'),
        labeledRow('Overtime', e.overtimeMultiplier + 'x (' + JC.formatMoney(e.hourlyRate * e.overtimeMultiplier, s) + '/hr)',
          numberField(e.overtimeMultiplier, function (v) { set({ overtimeMultiplier: JC.clamp(v == null ? 1.5 : v, 1, 5) }); }, 'w-16') + toggle(e.overtimeEnabled, function () { set({ overtimeEnabled: !st.e.overtimeEnabled }); })),
        labeledRow('Estimated earnings', null, '<span class="text-base font-extrabold accent-ink">' + money(JC.earnings(S, ruled)) + '</span>'),
      ]) + '</div>';
    }

    html += '<div class="space-y-1.5">' + sectionLabel('Details') + card(
      fieldLabel('Notes') + field('entry-notes', e.notes, function (v) { st.e.notes = v; }, 'What did you work on, or why was it adjusted?', { multi: true, rows: 3 }) +
      fieldLabel('Tags') + (e.tags.length ? '<div class="flex flex-wrap gap-1.5">' + e.tags.map(function (t) { return removableChip(t, null, function () { set({ tags: st.e.tags.filter(function (x) { return x !== t; }) }); }); }).join('') + '</div>' : '') +
      '<div class="flex gap-1.5 items-center">' + field('entry-tag', st.newTag, function (v) { st.newTag = v; }, 'Add a tag, e.g. Design', { cls: 'flex-1' }) +
      ghostBtn('Add', function () { var t = st.newTag.trim().slice(0, 40); st.newTag = ''; if (t && st.e.tags.indexOf(t) < 0) set({ tags: st.e.tags.concat([t]) }); else refreshSheet(); }) + '</div>' +
      fieldLabel('Attachments') + '<div class="flex flex-wrap gap-1.5 items-center">' + e.attachments.map(function (a) {
        return removableChip(a.name, function () { openAttachment(a); }, function () { set({ attachments: st.e.attachments.filter(function (x) { return x.uri !== a.uri; }) }); });
      }).join('') + ghostBtn('Attach file', function () { addFileAttachment(function (a) { st.added.push(a.id); set({ attachments: st.e.attachments.concat([a]) }); }); }, 'paperclip') + '</div>' +
      takePhotoButton(e.clientId, function (a) { st.added.push(a.id); set({ attachments: st.e.attachments.concat([a]) }); }), { pad: 'p-3.5' }) + '</div>';

    if (e.history.length) html += card('<p class="text-xs muted font-semibold">' + T('Edit history') + '</p>' + e.history.map(function (h) { return '<p class="text-xs muted">• ' + esc(h) + '</p>'; }).join(''), { pad: 'p-3.5', cls: 'space-y-1' });
    if (e.edits.length) html += card(editRecords(e.edits), { pad: 'p-3.5' });
    if (!isNew) html += dangerButton('Delete entry', function () {
      confirmDialog('Delete this entry?', JC.fmt("{0} on {1} will be removed. This can't be undone.", JC.formatMinutes(effective), JC.formatDateLong(st.e.date)), 'Delete', function () { deleteEntry(st.e.id); }, 'Keep');
    });

    return sheetHeader(isNew ? 'New time entry' : 'Edit time entry', cancel, 'Save', function () {
      var en = st.e;
      var change = isNew ? '' : JC.EditLog.describe(S, original, JC.isAbsence(en) ? JC.cp(en, { breakMinutes: 0 }) : JC.withAutoBreak(S, en));
      if (!en.projectId) toast(tr('Choose a project first'));
      else if (change && JC.isPunched(original) && !st.reason.trim()) toast(tr('Enter why you made this change'));
      else saveEntry(en, isNew, originalMinutes, st.reason);
    }) + sheetBody(html);
  });
}

/** Saves an entry; a change to an existing one is recorded with when, where, what and why. */
function saveEntry(entry, isNew, originalMinutes, reason) {
  var at = Date.now(), recorded = false;
  update(function (d) {
    var ruled = JC.isAbsence(entry) ? JC.cp(entry, { breakMinutes: 0 }) : JC.withAutoBreak(d, entry);
    var auto = ruled.breakMinutes !== entry.breakMinutes ? ['Automatic break of ' + ruled.breakMinutes + ' min applied'] : [];
    var newMins = JC.minutes(d, ruled);
    var withHistory = JC.cp(ruled, { history: ruled.history.concat(auto, !isNew && newMins !== originalMinutes ? ['Edited duration from ' + JC.formatMinutes(originalMinutes) + ' to ' + JC.formatMinutes(newMins)] : []) });
    var before = isNew ? null : d.entries.find(function (x) { return x.id === entry.id; });
    var change = before ? JC.EditLog.describe(d, before, withHistory) : '';
    var logged = JC.EditLog.add(withHistory, change, reason, at);
    recorded = !!change;
    var entries = isNew ? [logged].concat(d.entries) : d.entries.map(function (x) { return x.id === entry.id ? logged : x; });
    if (JC.isAbsence(logged)) entries = entries.filter(function (x) { return !(x.id !== logged.id && JC.isAbsence(x) && x.date === logged.date && x.clientId === logged.clientId); });
    return JC.cp(d, { entries: entries });
  });
  if (lastBlocked) return;
  if (recorded) placeEdit(at);
  closeSheet();
  toast(tr(isNew ? 'Time entry added' : 'Time entry saved'));
}
function deleteEntry(id) {
  var e = S.entries.find(function (x) { return x.id === id; });
  update(function (d) { return JC.cp(d, { entries: d.entries.filter(function (x) { return x.id !== id; }) }); });
  if (lastBlocked) return;
  (e ? e.attachments : []).forEach(function (a) { if (a.id) JStore.del('files', a.id).catch(function () {}); });
  closeSheet();
  toast(tr('Time entry deleted'));
}

// ---- work location ------------------------------------------------------------------------------

function workPlaceFields(place, inherited, onChange, st) {
  var html = '<div class="flex items-center gap-1.5">' + icon('map-pin', 'w-4 h-4 shrink-0 ' + (place ? 'accent-ink' : 'muted')) + '<div class="flex-1 min-w-0">' +
    '<p class="text-[13px] ' + (place ? 'font-semibold' : 'muted') + '">' + esc(place ? (place.address || JC.fmt('{0} · within {1} m', JC.Geo.coords(place), place.radiusM)) : (inherited || tr('Not set'))) + '</p>' +
    (place && place.address ? '<p class="text-xs muted">' + F('{0} · within {1} m', JC.Geo.coords(place), place.radiusM) + '</p>' : '') + '</div>' +
    (place ? textAction('Remove', function () { onChange(null); }, 'muted') : '') + '</div>';
  if (place) html += segmented([[50, '50 m'], [100, '100 m'], [150, '150 m'], [300, '300 m']], place.radiusM, function (v) { onChange(JC.cp(place, { radiusM: v })); });
  html += ghostBtn(st.finding ? 'Finding your location…' : 'Use where I am now', function () {
    if (st.finding) return;
    st.finding = true; refreshSheet();
    locate(30000).then(function (r) {
      st.finding = false;
      if (!r.place) { toast(tr(r.error === 'denied' ? 'Allow location for JiksChrono to use where you are' : 'No location found. Try again outside or near a window')); refreshSheet(); return; }
      onChange({ lat: r.place.lat, lon: r.place.lon, radiusM: place ? place.radiusM : 150, address: '' });
      toast(tr('Work location set to where you are'));
    });
  }, 'locate-fixed', 'w-full');
  html += '<div class="flex gap-1.5 items-center">' + field(null, st.pasted || '', function (v) { st.pasted = v; }, 'Coordinates or a maps link', { cls: 'flex-1' }) +
    ghostBtn('Set', function () {
      var g = JC.Geo.parse(st.pasted);
      if (!g) { toast(tr("Couldn't read a place from that. Paste coordinates such as 52.52, 13.40 or a maps link."), true); return; }
      st.pasted = '';
      onChange({ lat: g.lat, lon: g.lon, radiusM: place ? place.radiusM : 150, address: '' });
      toast(tr('Work location set'));
    }) + '</div>';
  html += '<p class="text-xs muted">' + T('Punch-ins show how far they were from here.') + '</p>';
  return html;
}

function autoBreakFields(rule, onChange) {
  return '<div class="flex gap-3"><div class="flex-1 space-y-1.5">' + fieldLabel('Days longer than (hours)') +
    numberField(rule.afterMinutes / 60, function (h) { onChange(JC.cp(rule, { afterMinutes: JC.clamp(Math.round((h || 0) * 60), 0, 1440) })); }, 'w-full') + '</div>' +
    '<div class="flex-1 space-y-1.5">' + fieldLabel('Break (minutes)') + numberField(rule.breakMinutes, function (m) { onChange(JC.cp(rule, { breakMinutes: JC.clamp(Math.round(m || 0), 0, 480) })); }, 'w-full') + '</div></div>' +
    '<p class="text-xs muted">' + F('A day from clock-in to clock-out longer than {0} gets at least {1} min break. A longer break you enter is kept.', JC.formatHoursShort(rule.afterMinutes), rule.breakMinutes) + '</p>';
}

// ---- client -------------------------------------------------------------------------------------

function openClientEditor(clientId) {
  var existing = clientId ? JC.client(S, clientId) : null;
  var isNew = !existing;
  var st = { c: existing ? JSON.parse(JSON.stringify(existing)) : JC.normalizeClient({ id: JC.newId('c'), name: '', color: SWATCHES[S.clients.length % SWATCHES.length], employeeName: S.settings.yourName.trim() }),
    wp: {}, obText: null };
  var set = function (patch) { st.c = JC.cp(st.c, patch); refreshSheet(); };
  var setTs = function (patch) { set({ timesheet: JC.cp(st.c.timesheet, patch) }); };
  var cleaned = function () { return JC.cp(st.c, { name: st.c.name.trim(), employeeName: st.c.employeeName.trim() }); };

  openSheet(function () {
    var c = st.c, t = c.timesheet;
    var en = JC.TSText(S.settings.appLanguage);
    if (st.obText == null) st.obText = en.signed(t.openingBalanceMinutes);
    var html = fieldLabel('Client name') + field('client-name', c.name, function (v) { st.c.name = v; }, 'e.g. Wayne Enterprises') +
      fieldLabel('Employee name (required)') + field('client-employee', c.employeeName, function (v) { st.c.employeeName = v; }, 'e.g. Alex Morgan', { change: true }) +
      '<p class="text-xs ' + (!c.employeeName.trim() ? 'text-amber-400' : 'muted') + '">' + T(!c.employeeName.trim() ? 'Required. Enter the name of the person who does this work.' : "Shown as the employee on every export of this client's hours.") + '</p>' +
      '<div class="flex gap-3"><div class="flex-1 space-y-1.5">' + fieldLabel(JC.fmt('Default rate ({0}/hr)', S.settings.currency)) + numberField(c.hourlyRate, function (v) { st.c.hourlyRate = Math.max(0, v || 0); }, 'w-full') + '</div>' +
      '<div class="flex-1 space-y-1.5">' + fieldLabel('Billing period') + dropdown(BILLING_PERIODS.map(function (b) { return { id: b, name: b }; }), c.billingPeriod, function (v) { st.c.billingPeriod = v; }) + '</div></div>' +
      fieldLabel('Color') + colorSwatches(c.color, function (v) { set({ color: v }); }) +
      fieldLabel('Notes') + field('client-notes', c.notes, function (v) { st.c.notes = v; }, 'Contract, contact or scope notes', { multi: true, rows: 2 }) +
      fieldLabel('Work location') + card(workPlaceFields(c.workPlace, null, function (w) { set({ workPlace: w }); }, st.wp)) +
      fieldLabel('Automatic break') + card(switchRow('Deduct a break on long days', c.autoBreak.enabled, tr("Applies to all of this client's projects"), function (v) { set({ autoBreak: JC.cp(st.c.autoBreak, { enabled: v }) }); }) +
        (c.autoBreak.enabled ? autoBreakFields(c.autoBreak, function (r) { set({ autoBreak: r }); }) : '')) +
      fieldLabel('Timesheet') + card(
        fieldLabel('Working hours come from') + segmented([[false, 'Clock in'], [true, 'Shifts']], t.hoursFromShifts, function (v) { setTs({ hoursFromShifts: v }); }) +
        '<p class="text-xs muted">' + T(t.hoursFromShifts ? 'Days with a planned shift use the shift, up to today. Days without one keep their clock-in time.' : 'Timesheets use the time you clock in and out, or enter by hand.') + '</p>' +
        '<div class="border-t border-subtle"></div>' +
        fieldLabel('Company name on the timesheet') + '<input type="text" value="' + esc(t.employerName) + '" placeholder="' + esc(c.name.trim() || tr('Same as client name')) + '" oninput="' + on(function (el) { st.c.timesheet.employerName = el.value; }) + '" class="field w-full" />' +
        '<p class="text-xs muted">' + T('Your employer or the client you work for. Leave it empty to use the client name.') + '</p>' +
        '<div class="flex gap-3"><div class="flex-1 space-y-1.5">' + fieldLabel('Target per work day (hours)') + numberField(t.dailyTargetMinutes / 60, function (h) { setTs({ dailyTargetMinutes: JC.clamp(Math.round((h || 0) * 60), 0, 1440) }); }, 'w-full') + '</div>' +
        '<div class="flex-1 space-y-1.5">' + fieldLabel('Vacation days per year') + numberField(t.vacationDaysPerYear, function (v) { setTs({ vacationDaysPerYear: Math.max(0, v || 0) }); }, 'w-full') + '</div></div>' +
        labeledRow('Usual working hours', tr('Used for sick and vacation days, and for punch reminders on days without a shift'), '') +
        '<div class="flex items-center gap-2">' + timeChip(t.usualStart, function (v) { setTs({ usualStart: v }); }) + '<span class="muted">–</span>' + timeChip(t.usualEnd, function (v) { setTs({ usualEnd: v }); }) + '</div>' +
        fieldLabel('Punch reminders') + segmented([['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], t.punchReminders == null ? 'auto' : t.punchReminders ? 'on' : 'off', function (v) { setTs({ punchReminders: v === 'on' ? true : v === 'off' ? false : null }); }) +
        '<p class="text-xs muted">' + T('Auto reminds you for this client when it had time in the last 30 days or has a shift coming up.') + '</p>' +
        switchRow('Daily target from shifts', t.targetFromShifts, tr('From your first planned shift on, each day\'s target is its planned time. Days without a shift have no target.'), function (v) { setTs({ targetFromShifts: v }); }) +
        fieldLabel(t.targetFromShifts ? 'Work days (before your first shift)' : 'Work days') +
        '<div class="flex flex-wrap gap-1.5">' + [1, 2, 3, 4, 5, 6, 7].map(function (day) {
          var onIt = t.workDays.indexOf(day) >= 0;
          return pill(JC.dayName(day), onIt, function () { setTs({ workDays: onIt ? st.c.timesheet.workDays.filter(function (x) { return x !== day; }) : st.c.timesheet.workDays.concat([day]).sort() }); }, null, false, true);
        }).join('') + '</div>' +
        '<div class="border-t border-subtle"></div>' +
        fieldLabel('Opening balance (hours:minutes, e.g. −20:03)') +
        '<div class="flex gap-2.5 items-center">' + field('client-ob', st.obText, function (v) { st.obText = v; var m = JC.parseSignedHm(v); if (m != null) st.c.timesheet.openingBalanceMinutes = m; }, '+00:00', { cls: 'flex-1' }) +
        dateChip(t.openingBalanceDate || JC.monthStart(JC.todayIso()), function (v) { setTs({ openingBalanceDate: v }); }) +
        (JC.parseSignedHm(st.obText) == null ? '<span class="text-amber-400 font-bold">?</span>' : '') + '</div>' +
        '<p class="text-xs muted">' + T("The balance carried in from before this date, e.g. from your employer's last statement. Later months add up from here.") + '</p>' +
        '<div class="flex gap-3"><div class="flex-1 space-y-1.5">' + fieldLabel('Vacation carried over (days)') + numberField(t.vacationCarryOver, function (v) { setTs({ vacationCarryOver: Math.max(0, v || 0) }); }, 'w-full') + '</div>' +
        '<div class="flex-1 space-y-1.5">' + fieldLabel(JC.fmt('Vacation already taken in {0} (days)', new Date().getFullYear())) +
        numberField(t.vacationTakenYear === new Date().getFullYear() ? t.vacationTakenBefore : 0, function (v) { setTs({ vacationTakenBefore: Math.max(0, v || 0), vacationTakenYear: new Date().getFullYear() }); }, 'w-full') + '</div></div>' +
        '<p class="text-xs muted">' + T("Days used this year that aren't logged here, e.g. from your employer's statement. Days you log as Vacation are added to it.") + '</p>', { cls: 'space-y-2.5' }) +
      groupCard([switchRow('Non-billable client', c.nonBillable, tr('Hours are tracked but earn nothing'), function (v) { set({ nonBillable: v }); }),
        switchRow('Archived', c.archived, tr('Hidden from pickers; history is kept'), function (v) { set({ archived: v }); })]);
    if (!isNew) {
      var count = S.entries.filter(function (e) { return e.clientId === c.id; }).length;
      html += count === 0 ? dangerButton('Delete client', function () {
        confirmDialog(JC.fmt('Delete {0}?', st.c.name), "The client and its projects will be removed. This can't be undone.", 'Delete', function () { deleteClient(st.c.id); });
      }) : '<p class="text-xs muted">' + F('{0} time entries use this client, so it can be archived but not deleted.', count) + '</p>';
    }
    return sheetHeader(isNew ? 'New client' : 'Edit client', closeSheet, 'Save', function () {
      var c2 = cleaned();
      if (!c2.name) toast(tr('Enter a client name'));
      else if (!c2.employeeName) toast(tr('Enter the employee name'));
      else if (existing && existing.hourlyRate !== c2.hourlyRate && (JC.RateOps.overriding(S, c2.id).length || S.entries.some(function (e) { return e.clientId === c2.id; }))) rateChangeDialog(existing.hourlyRate, c2);
      else saveClient(c2, isNew);
    }) + sheetBody(html, 'space-y-3');
  });
}

/** Asked when a client's rate changes: also update projects with their own rate, and past entries? */
function rateChangeDialog(oldRate, c) {
  var overriding = JC.RateOps.overriding(S, c.id);
  var st = { clear: overriding.length > 0, entries: false, from: JC.monthStart(JC.todayIso()) };
  var draw = function () {
    var count = JC.RateOps.entriesToUpdate(S, c, st.clear, st.from).length;
    var check = function (onIt, fn) { return '<button type="button" onclick="' + on(fn) + '" class="w-6 h-6 rounded-md border-2 flex items-center justify-center shrink-0 ' + (onIt ? 'accent-bg border-transparent' : 'border-gray-500') + '">' + (onIt ? icon('check', 'w-4 h-4') : '') + '</button>'; };
    dialog({ title: 'Update the rate elsewhere too?', bodyHtml: true,
      body: esc(JC.fmt("{0}'s rate changes from {1} to {2}. New time uses the new rate.", c.name, JC.formatMoney(oldRate, S.settings), JC.formatMoney(c.hourlyRate, S.settings))) +
        (overriding.length ? '<span class="flex items-center gap-2 mt-3 text-[var(--text-primary)]">' + check(st.clear, function () { st.clear = !st.clear; draw(); }) +
          '<span>' + F('Use it for projects with their own rate: {0}', overriding.map(function (p) { return p.name + ' (' + JC.formatMoney(p.rateOverride || 0, S.settings) + ')'; }).join(', ')) + '</span></span>' : '') +
        '<span class="flex items-center gap-2 mt-3 text-[var(--text-primary)]">' + check(st.entries, function () { st.entries = !st.entries; draw(); }) + '<span class="flex-1">' + T('Update past entries from') + '</span>' +
        dateChip(st.from, function (v) { st.from = v; draw(); }) + '</span>' +
        (st.entries ? '<span class="block mt-2 text-xs">' + F('{0} entries will change. Entries on locked dates stay as they are.', count) + '</span>' : ''),
      actions: [{ label: 'Cancel', tone: 'muted' }, { label: 'Save', fn: function () { saveClient(c, false, st.clear && overriding.length > 0, st.entries ? st.from : null); } }] });
  };
  draw();
}

function saveClient(c, isNew, clearOverrides, entriesFrom) {
  var updated = !isNew && (clearOverrides || entriesFrom) ? JC.RateOps.entriesToUpdate(S, c, !!clearOverrides, entriesFrom || '9999').length : 0;
  update(function (d) { return isNew ? JC.cp(d, { clients: d.clients.concat([c]) }) : JC.RateOps.apply(d, c, !!clearOverrides, entriesFrom || null); });
  if (lastBlocked) return;
  closeSheet();
  toast(isNew ? tr('Client added') : updated > 0 ? JC.fmt('Client saved. {0} entries updated', updated) : tr('Client saved'));
}
function deleteClient(id) {
  if (S.entries.some(function (e) { return e.clientId === id; })) { toast(tr('This client has time entries. Archive it instead.')); return; }
  update(function (d) { return JC.cp(d, { clients: d.clients.filter(function (c) { return c.id !== id; }), projects: d.projects.filter(function (p) { return p.clientId !== id; }) }); });
  closeSheet();
  toast(tr('Client deleted'));
}

// ---- project ------------------------------------------------------------------------------------

function openProjectEditor(projectId, presetClientId) {
  var existing = projectId ? JC.project(S, projectId) : null;
  var isNew = !existing;
  if (isNew && !S.clients.length) {
    openSheet(function () { return sheetHeader('New project', closeSheet) + sheetBody('<p class="text-[13px] muted">' + T('Projects belong to a client. Add a client first.') + '</p>' + accentBtn('Add client', function () { openClientEditor(null); })); }, { short: true });
    return;
  }
  var st = { p: existing ? JSON.parse(JSON.stringify(existing)) : JC.normalizeProject({ id: JC.newId('p'), clientId: presetClientId || (activeClients()[0] || S.clients[0]).id, name: '', color: SWATCHES[(S.projects.length + 3) % SWATCHES.length] }), wp: {} };
  var set = function (patch) { st.p = JC.cp(st.p, patch); refreshSheet(); };
  openSheet(function () {
    var p = st.p;
    var tracked = JC.totalMinutes(S, S.entries.filter(function (e) { return e.projectId === p.id; }));
    var cl = JC.client(S, p.clientId) || {};
    var html = fieldLabel('Client') + dropdown(clientOptions(S.clients.filter(function (c) { return !c.archived || c.id === p.clientId; })), p.clientId, function (v) { set({ clientId: v }); }) +
      fieldLabel('Project name') + field('project-name', p.name, function (v) { st.p.name = v; }, 'e.g. Design system v3') +
      '<div class="flex gap-3"><div class="flex-1 space-y-1.5">' + fieldLabel(JC.fmt('Rate override ({0}/hr)', S.settings.currency)) +
      '<input type="number" inputmode="decimal" step="any" value="' + (p.rateOverride == null ? '' : p.rateOverride) + '" placeholder="' + T('Client rate') + '" onchange="' + on(function (el) { st.p.rateOverride = el.value === '' ? null : Math.max(0, Number(el.value) || 0); }) + '" class="field w-full text-end font-mono" /></div>' +
      '<div class="flex-1 space-y-1.5">' + fieldLabel('Target hours') + numberField(p.targetHours, function (v) { set({ targetHours: Math.max(0, v || 0) }); }, 'w-full') + '</div></div>';
    if (!isNew && p.targetHours > 0) {
      var prog = tracked / 60 / p.targetHours;
      html += '<p class="text-xs muted">' + F('{0} of {1}h target', JC.formatMinutes(tracked), Math.trunc(p.targetHours)) + '</p><div class="h-1.5 rounded-full card2 overflow-hidden"><div class="h-full rounded-full" style="width:' + Math.min(100, prog * 100) + '%;background:' + (prog > 1 ? PAL.amber : 'var(--accent)') + '"></div></div>';
    }
    html += fieldLabel('Color') + colorSwatches(p.color, function (v) { set({ color: v }); }) +
      fieldLabel('Work location') + card(workPlaceFields(p.workPlace, cl.workPlace ? JC.fmt('Same as the client: {0}', cl.workPlace.address || JC.Geo.coords(cl.workPlace)) : tr("Not set. Set one here if this project's work is somewhere else."), function (w) { set({ workPlace: w }); }, st.wp)) +
      fieldLabel('Working hours come from') + card(segmented([['client', "Client's"], ['clock', 'Clock in'], ['shifts', 'Shifts']], p.hoursSource, function (v) { set({ hoursSource: v }); }) +
        '<p class="text-xs muted">' + T(p.hoursSource === 'shifts' ? "Timesheets use this project's planned shifts." : p.hoursSource === 'clock' ? 'Timesheets use clock-in entries for this project.' : cl.timesheet && cl.timesheet.hoursFromShifts ? "Client's setting: planned shifts." : "Client's setting: clock in.") + '</p>') +
      fieldLabel('Automatic break') + card(segmented([['client', "Client's"], ['off', 'Off'], ['custom', 'Own rule']], p.autoBreakMode, function (v) { set({ autoBreakMode: v }); }) +
        '<p class="text-xs muted">' + (p.autoBreakMode === 'off' ? T('No automatic break on this project.') : p.autoBreakMode === 'custom' ? T('This project uses its own rule below.') :
          cl.autoBreak && cl.autoBreak.enabled ? F("Client's rule: {0}.", JC.formatAutoBreak(cl.autoBreak)) : T('The client has no automatic break.')) + '</p>' +
        (p.autoBreakMode === 'custom' ? autoBreakFields(JC.cp(p.autoBreak, { enabled: true }), function (r) { set({ autoBreak: r }); }) : '')) +
      groupCard([switchRow('Non-billable', p.billingType === 'non-billable', tr('Time on this project earns nothing'), function (v) { set({ billingType: v ? 'non-billable' : 'hourly' }); }),
        switchRow('Show as active', p.active, tr("Marks the project you're working on now"), function (v) { set({ active: v }); }),
        switchRow('Archived', p.archived, tr('Hidden from pickers; history is kept'), function (v) { set({ archived: v }); })]);
    if (!isNew) {
      html += !S.entries.some(function (e) { return e.projectId === p.id; }) ? dangerButton('Delete project', function () {
        confirmDialog(JC.fmt('Delete {0}?', st.p.name), "This can't be undone.", 'Delete', function () { deleteProject(st.p.id); });
      }) : '<p class="text-xs muted">' + T('This project has time entries, so it can be archived but not deleted.') + '</p>';
    }
    return sheetHeader(isNew ? 'New project' : 'Edit project', closeSheet, 'Save', function () {
      if (!st.p.name.trim()) { toast(tr('Enter a project name')); return; }
      var pr = JC.cp(st.p, { name: st.p.name.trim() });
      update(function (d) { return JC.cp(d, { projects: isNew ? d.projects.concat([pr]) : d.projects.map(function (x) { return x.id === pr.id ? pr : x; }) }); });
      closeSheet();
      toast(tr(isNew ? 'Project added' : 'Project saved'));
    }) + sheetBody(html, 'space-y-3');
  });
}
function deleteProject(id) {
  if (S.entries.some(function (e) { return e.projectId === id; })) { toast(tr('This project has time entries. Archive it instead.')); return; }
  update(function (d) { return JC.cp(d, { projects: d.projects.filter(function (p) { return p.id !== id; }) }); });
  closeSheet();
  toast(tr('Project deleted'));
}

// ---- client rates -------------------------------------------------------------------------------

function openRatesSheet() {
  openSheet(function () {
    return sheetHeader('Client rates', null, 'Done', function () { closeSheet(); toast(tr('Rates saved')); }) + sheetBody(
      (!S.clients.length ? '<p class="text-[13px] muted">' + T('No clients yet.') + '</p>' : '') +
      S.clients.map(function (c) {
        return card('<div class="flex items-center gap-2">' + dot(colorOf(c), 12) + '<span class="flex-1 text-sm font-bold truncate">' + esc(c.name) + '</span><span class="text-xs muted">' + esc(S.settings.currency) + '</span>' +
          numberField(c.hourlyRate, function (v) { update(function (d) { return JC.cp(d, { clients: d.clients.map(function (x) { return x.id === c.id ? JC.cp(x, { hourlyRate: Math.max(0, v || 0) }) : x; }) }); }); }, 'w-[90px]') +
          '<span class="text-xs muted">/hr</span></div>', { pad: 'p-3.5' });
      }).join('') + '<p class="text-xs muted">' + T('Rates apply to new entries. Existing entries keep the rate they were logged with.') + '</p>', 'space-y-2.5');
  });
}

// ---- settings -----------------------------------------------------------------------------------

var holidayState = { countries: null, loading: false, failed: false };
function loadHolidayCountries() {
  if (holidayState.countries || holidayState.loadingCountries) return;
  holidayState.loadingCountries = true;
  fetch('https://date.nager.at/api/v3/AvailableCountries', { referrerPolicy: 'no-referrer', credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (list) {
    holidayState.countries = list.map(function (c) { return [String(c.countryCode).toUpperCase(), String(c.name)]; }).filter(function (c) { return /^[A-Z]{2}$/.test(c[0]); }).sort(function (a, b) { return a[1] < b[1] ? -1 : 1; });
    refreshSheet();
  }).catch(function () { holidayState.failed = true; refreshSheet(); }).then(function () { holidayState.loadingCountries = false; });
}
/** Downloads last, this and next year's holidays for the country when missing (or all, if [force]). */
function refreshHolidays(force) {
  var s = S.settings;
  if (!s.autoHolidays || !s.holidayCountry || holidayState.loading) return;
  var now = new Date().getFullYear();
  var years = [now - 1, now, now + 1].filter(function (y) { return force || !JC.Holidays.has(S, y); });
  if (!years.length) { holidayState.failed = false; return; }
  holidayState.loading = true;
  var country = s.holidayCountry, failed = false;
  Promise.all(years.map(function (y) {
    return fetch('https://date.nager.at/api/v3/PublicHolidays/' + y + '/' + encodeURIComponent(country), { referrerPolicy: 'no-referrer', credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (list) { S = JC.Holidays.store(S, JC.Holidays.parse(country, y, list)); })
      .catch(function () { failed = true; });
  })).then(function () { holidayState.loading = false; holidayState.failed = failed; save(); render(); });
  if (V.sheet) refreshSheet();
}
function setHolidays(onIt, country, region) {
  updateSettings(function (s) { return JC.cp(s, { autoHolidays: onIt, holidayCountry: country, holidayRegion: region }); });
  holidayState.failed = false;
  refreshHolidays();
}
function holidaySettings() {
  var s = S.settings;
  var html = switchRow('Detect public holidays', s.autoHolidays, tr('They count as days off on timesheets and in Overview'), function (v) {
    var country = s.holidayCountry || ((navigator.language || '').split('-')[1] || '').toUpperCase();
    setHolidays(v, /^[A-Z]{2}$/.test(country) ? country : 'DE', s.holidayRegion);
  });
  if (s.autoHolidays) {
    loadHolidayCountries();
    var countries = holidayState.countries || [[s.holidayCountry, s.holidayCountry]];
    html += fieldLabel('Country') + dropdown(countries.map(function (c) { return { id: c[0], name: c[1], raw: true }; }), s.holidayCountry, function (v) { if (v !== s.holidayCountry) setHolidays(true, v, ''); });
    var regions = JC.Holidays.regions(S, s.holidayCountry);
    if (regions.length) {
      html += fieldLabel('State or region') + dropdown([{ id: '', name: 'Nationwide holidays only' }].concat(regions.map(function (r) { return { id: r, name: JC.Holidays.regionName(r), raw: true }; })), s.holidayRegion, function (v) { setHolidays(true, s.holidayCountry, v); });
      if (!s.holidayRegion) html += '<p class="text-xs text-amber-400">' + T('Choose your state or region to include its own holidays.') + '</p>';
    }
    var y = new Date().getFullYear(), today = JC.todayIso();
    var upcoming = JC.Holidays.inYear(S, y).concat(JC.Holidays.inYear(S, y + 1)).find(function (h) { return h.date >= today; });
    if (holidayState.loading) html += '<p class="text-xs muted">' + T('Downloading holidays…') + '</p>';
    else if (holidayState.failed) html += '<div class="flex items-center gap-2"><p class="flex-1 text-xs text-amber-400">' + T("Couldn't download holidays. Check your internet connection.") + '</p>' + textAction('Try again', function () { holidayState.failed = false; refreshHolidays(true); }) + '</div>';
    else if (upcoming) html += '<p class="text-xs muted">' + F('{0} holidays this year. Next: {1}, {2}', JC.Holidays.inYear(S, y).length, JC.Holidays.name(upcoming, s.appLanguage === 'EN'), JC.formatDateShort(upcoming.date)) + '</p>';
    html += '<p class="text-xs muted">' + T('The holiday list comes from date.nager.at. Only the country and year are sent.') + '</p>';
  }
  return card(html, { cls: 'space-y-2' });
}

function openSettings() {
  openSheet(function () {
    var s = S.settings;
    var standalone = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    var html = '';
    if (!standalone) html += card('<p class="text-sm font-bold flex items-center gap-2">' + icon('smartphone', 'w-4 h-4 accent-ink') + T('Install on your iPhone') + '</p>' +
      '<p class="text-xs muted">' + T('In Safari, tap Share, then “Add to Home Screen”. Open JiksChrono from the Home Screen: reminders and Face ID only work there.') + '</p>', { border: 'var(--accent)', cls: 'space-y-1' });
    html += sectionLabel('Help') + groupCard([
      labeledRow('How to use JiksChrono', tr('A short guide to each part of the app'), textAction('Open', openGuide)),
      labeledRow('About', tr('Version, and where your data is kept'), textAction('Open', openAbout)),
    ]);
    html += sectionLabel('You') + card(fieldLabel('Your name') + field('settings-name', s.yourName, function (v) { setSetting('yourName', v.slice(0, 80)); }, 'e.g. Alex Morgan', { change: true }) +
      '<p class="text-xs muted">' + T("Filled in as the employee name of new clients. Each client's employee name is the one shown on exports.") + '</p>', { cls: 'space-y-1.5' });
    html += sectionLabel('Public holidays') + holidaySettings();
    html += sectionLabel('App language') + segmented([['EN', 'English'], ['DE', 'Deutsch'], ['AR', 'العربية']], s.appLanguage, function (v) { setSetting('appLanguage', v); });
    html += sectionLabel('Default client') + dropdown([{ id: '', name: 'Last used' }].concat(clientOptions(activeClients())), s.defaultClientId && JC.defaultClient(S) ? s.defaultClientId : '', function (v) { setSetting('defaultClientId', v || null); }) +
      '<p class="text-xs muted">' + T('The time card, new entries, the Shifts tab, the Overview statistics and Time sheets start on this client.') + '</p>';
    html += sectionLabel('Open the app on') + dropdown(TABS.map(function (t) { return { id: t.id, name: t.label }; }), s.startTab, function (v) { setSetting('startTab', v); });
    html += sectionLabel('Appearance') + card(switchRow('Dark mode', s.darkMode, null, function (v) { setSetting('darkMode', v); }) +
      '<p class="text-xs muted">' + T('Accent color') + '</p><div class="flex flex-wrap gap-3">' + ACCENT_PRESETS.map(function (p) {
        var onIt = p[1].toLowerCase() === s.accentHex.toLowerCase();
        return '<button type="button" onclick="' + on(function () { setSetting('accentHex', p[1]); }) + '" aria-label="' + T(p[0]) + '" class="w-[38px] h-[38px] rounded-full border-2 flex items-center justify-center" style="background:' + p[1] + ';border-color:' + (onIt ? 'var(--text-primary)' : 'transparent') + '">' + (onIt ? icon('check', 'w-[18px] h-[18px] text-[#0D0E10]') : '') + '</button>';
      }).join('') + '</div>');
    html += sectionLabel('Rules') + '<p class="text-xs muted">' + T('Daily targets and work days are set for each client, in its client editor under Timesheet.') + '</p>' + groupCard([
      labeledRow('Currency', null, dropdown(['€', '$', '£', '¥', '₦', 'CHF '].map(function (c) { return { id: c, name: c.trim(), raw: true }; }), s.currency, function (v) { setSetting('currency', v); }, 'w-24')),
      switchRow('24-hour clock', s.timeFormat24h, null, function (v) { setSetting('timeFormat24h', v); }),
      switchRow('Week starts on Sunday', s.weekStartsOnSunday, null, function (v) { setSetting('weekStartsOnSunday', v); }),
      labeledRow('Default break (minutes)', null, numberField(s.defaultBreakMinutes, function (v) { if (v != null) setSetting('defaultBreakMinutes', Math.max(0, Math.trunc(v))); }, 'w-20', false)),
      labeledRow('Default overtime multiplier', null, numberField(s.defaultOvertimeMultiplier, function (v) { if (v != null) setSetting('defaultOvertimeMultiplier', JC.clamp(v, 1, 5)); }, 'w-20')),
      labeledRow('Round durations', null, dropdown([['0', 'Exact'], ['5', '5 min'], ['15', '15 min'], ['30', '30 min']].map(function (o) { return { id: o[0], name: o[1] }; }), String(s.roundingMinutes), function (v) { setSetting('roundingMinutes', Number(v)); }, 'w-[110px]')),
    ]);
    html += sectionLabel('Reminders') + card('<p class="text-xs muted">' + (window.Reminders ? esc(Reminders.statusText()) : '') + '</p>' +
      ghostBtn(S.reminders.enabled ? 'Manage reminders' : 'Set up reminders', function () { Reminders.openSheet(); }, 'bell', 'w-full'), { cls: 'space-y-2' }) + groupCard([
      switchRow('Punch in', s.remindPunchIn, tr("5 min before the start, and 10 min after if you haven't punched in"), function (v) { setSetting('remindPunchIn', v); }),
      switchRow('Punch out', s.remindPunchOut, tr("5 min before the end, and 15 min after if you're still clocked in"), function (v) { setSetting('remindPunchOut', v); }),
      switchRow('Daily target reached', s.remindTarget, tr("While you're clocked in, when today's time for that client reaches its daily target"), function (v) { setSetting('remindTarget', v); }),
    ]) + '<p class="text-xs muted">' + T("Start and end come from today's shift, or else the client's usual working hours on its work days. Turn reminders off for one client in its client editor.") + '</p>';
    var yesterday = JC.addDays(JC.todayIso(), -1);
    var rows = [switchRow('App lock', s.appLock, tr('Ask for Face ID or your passcode to open JiksChrono'), setAppLock)];
    if (s.appLock) rows.push(labeledRow('Lock again after', tr('Time away from the app before it asks again'),
      dropdown([['0', 'Straight away'], ['60', '1 minute'], ['300', '5 minutes'], ['900', '15 minutes']].map(function (o) { return { id: o[0], name: o[1] }; }), String(s.lockAfterSeconds), function (v) { setSetting('lockAfterSeconds', Number(v)); }, 'w-[150px]')));
    rows.push(labeledRow('Lock entries up to', tr(s.lockedUntil ? 'Entries, shifts and days off on or before this date need Face ID or your passcode to change' : 'Off: every date can be changed'),
      dateChip(s.lockedUntil || yesterday, setLockedUntil, s.lockedUntil ? '' : 'opacity-60') + (s.lockedUntil ? textAction('Off', function () { setLockedUntil(''); }, 'muted') : '')));
    rows.push(switchRow('Lock after export', s.lockOnExport, tr('Exporting a timesheet locks its dates, up to yesterday'), setLockOnExport));
    html += sectionLabel('Security') + groupCard(rows) + '<p class="text-xs muted">' + T('Unlocking a locked date keeps it open for 5 minutes, or until you leave the app. Punching out always saves your session.') + '</p>';
    html += sectionLabel('Data') + groupCard([
      labeledRow('Back up all data', tr('Saves clients, entries, shifts and settings to one file you keep'), textAction('Save', backupData)),
      labeledRow('Restore from backup', tr('Replaces everything with a backup file'), textAction('Choose file', restoreData)),
      labeledRow('Import time entries', tr('From a CSV, Excel or PDF file, e.g. from Toggl, Clockify, Harvest or a clock-in app'), textAction(V.readingImport ? 'Reading…' : 'Choose file', pickImport)),
      labeledRow('Sample data', tr('Adds the demo clients, projects and entries'), textAction('Load', loadSample)),
    ]);
    html += '<p id="storage-status" class="text-[11px] faint"></p>';
    html += dangerButton('Delete all clients, projects and entries', function () {
      confirmDialog('Delete all data?', JC.fmt("{0} clients, {1} projects and {2} entries will be removed from this device. Export a report first if you need a copy. This can't be undone.", S.clients.length, S.projects.length, S.entries.length), 'Delete all', clearAll);
    });
    html += '<p class="text-[11px] faint text-center">' + F('JiksChrono {0} · Data is stored only on this device, and in the backups you save.', JC_CONFIG.version) + '</p>';
    V.afterRender = showStorageStatus;
    setTimeout(showStorageStatus, 0);
    return sheetHeader('Settings', null, 'Done', function () { closeSheet(); toast(tr('Settings saved')); }) + sheetBody(html, 'space-y-3');
  });
}
function showStorageStatus() {
  var el = document.getElementById('storage-status');
  if (!el) return;
  if (!storageOk) { el.textContent = tr('Saving is failing on this phone. Back up your data now.'); return; }
  if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(function (p) {
    el.textContent = tr(p ? 'Storage: kept by the phone, not cleared automatically.' : 'Storage: the phone may clear it if space runs low. Keep a backup.');
  });
}

// ---- guide and about ----------------------------------------------------------------------------

var GUIDE = [
  ['Getting started', 'flag', ['Open Projects and tap + to add a client with its hourly rate and the employee name (required).', 'Add one or more projects under each client.',
    "In each client's editor, under Timesheet, set its work days, daily target and usual working hours.", "Put your name in Settings, so it's printed on your timesheets."]],
  ['Time card', 'clock', ['Pick the client and project, then tap Punch in.', 'Started late with the app? Pick an earlier clock-in time before punching in.',
    'Use the break buttons and Adjust session time if you need to correct the session.', 'Tap Punch out to save the session as a time entry.']],
  ['Location and photos', 'map-pin', ["Punching in records where you are, with the phone's GPS. Without a location, you punch in by saying why.", 'Punching out also records where you are, when the phone can tell.',
    'Changing the clock-in or session time after punching in asks why. The time, place and reason are kept.',
    'Take photo, on the time card or in an entry, prints the time and place on the photo and saves them inside the file.',
    "Set a work location in a client's editor: each punch in shows how far from it you were."]],
  ['Entries', 'file-pen-line', ['Tap Add entry (on Overview or Time sheets) to log past hours by hand.', 'Tap any entry to change it: date, times, break, rate, notes or day type.',
    'Day type marks a day as work, sick, vacation, public holiday or overtime off.', "Automatic breaks follow each client's break rule.",
    'Changing a punched entry asks why. Its changes are listed with when and where they were made.']],
  ['Shifts', 'calendar-days', ['Open Shifts and pick the client at the top.', 'Use the templates button to make shift templates, such as Morning Shift 09:00–11:00.',
    'Tap a day to plan a shift, or choose a template and swipe across several days to add it to all of them.', 'A template can repeat every week, 2 weeks or 4 weeks from a first day.',
    "Clear day removes the chosen client's shifts and absences on a day; Delete all removes all of them."]],
  ['Shift-based clients', 'briefcase', ['In the client editor, under Timesheet, take the hours from planned shifts.',
    "The Time card then shows that client's shift card, with Start, Log as worked and Edit recorded time.", 'Past shifts count as worked time in Overview, Time sheets and exports.']],
  ['Vacation, sick and days off', 'umbrella', ['Mark vacation or sick days on the Shifts calendar, or set an entry\'s day type.', "These days cover that client's daily target.",
    'A Day off shift template marks days off paid from overtime, such as every other Friday: the target stays, so overtime pays for it.']],
  ['Overview', 'bar-chart-3', ['Pick a client and a period (Day, Week, Month, Year or Custom) at the top.', "The first ring shows hours worked against the period's full target.",
    'So far compares your hours with the target up to today, and shows how far ahead or behind you are.', 'Below are your hours, earnings, a split by client and your recent entries.']],
  ['Time sheets', 'file-text', ['Switch between List and Calendar at the top.', 'Pick a client to see only its entries.', 'In Calendar, tap a day to see its entries, or Add on this day.',
    'Search by date (such as 24.12 or Dec 24), client, project, tag, note or day type.', 'Punched entries show where you punched in and out. Tap a location to open it in your maps app.']],
  ['Reports and export', 'share', ['Open Reports to see totals for a period and client.', 'Export a timesheet as a file you can share, such as a PDF or a spreadsheet.',
    'Set Employee Name and the timesheet options before you export.',
    'Under Columns, tick the columns you want and drag the handle to change their order. Excel, CSV, PDF report, Plain text and the monthly Timesheet each keep their own choice.',
    'Spreadsheet and report files start with the same heading as the monthly Timesheet: company, employee name and the period.',
    "The employee name on every export comes from the client's Employee name. Change it in the client editor.",
    'For the monthly Timesheet, turn on Locations and Change log to add a page with punch locations, photos and changes.',
    "The monthly Timesheet's Punch-in location column shows where each day started: the work address when you punched in there, otherwise the coordinates.",
    'Turn on Detect public holidays in Settings and choose your country and state. Holidays on your work days count as days off, like an entered public holiday.']],
  ['Reminders', 'bell', ['The app reminds you to punch in 5 minutes before you start, and 10 minutes after if you haven\'t.',
    "It reminds you to punch out 5 minutes before the end, and 15 minutes after if you're still clocked in.", "While you're clocked in, it tells you when the day's target is reached.",
    'Turn each reminder on or off in Settings, or for one client in its editor.', 'On iPhone, reminders come from the JiksChrono reminder server: set them up in Settings, with the app added to the Home Screen.']],
  ['Settings', 'settings', ['Default client: the client the app starts on everywhere.', 'Open the app on: the screen the app opens with.', 'Also set the language, colours, currency, clock, default break and rounding here.']],
  ['Security', 'lock', ['Set up Face ID or a passcode on your iPhone first.', 'App lock asks for Face ID or your passcode to open the app.',
    'Lock entries up to protects earlier dates: changing them asks for Face ID or your passcode.', "Lock after export locks a timesheet's dates once you export it."]],
  ['Backup and import', 'history', ['Back up all data saves everything to one file; keep it somewhere safe.', 'Restore from backup replaces everything in the app with a backup file.',
    'Backups from the Android app restore here, and backups from here restore on Android.', 'Import time entries adds entries from a CSV, Excel or PDF file. A PDF is only read; the file itself is not kept.']],
];
function openGuide() {
  var open = {};
  openSheet(function () {
    var all = GUIDE.every(function (g) { return open[g[0]]; });
    return sheetHeader('How to use', openSettings, 'Done', closeSheet, 'Back') + sheetBody(
      '<p class="text-[13px] muted">' + T('Tap a part of the app to see how to use it.') + '</p>' +
      '<div class="flex justify-end">' + textAction(all ? 'Close all' : 'Open all', function () { GUIDE.forEach(function (g) { open[g[0]] = !all; }); refreshSheet(); }) + '</div>' +
      GUIDE.map(function (g) {
        var ex = !!open[g[0]];
        return '<div class="card-surface rounded-[18px] overflow-hidden"><button type="button" onclick="' + on(function () { open[g[0]] = !ex; refreshSheet(); }) + '" class="w-full flex items-center gap-3 p-3.5 text-start">' +
          '<span class="w-[34px] h-[34px] rounded-full accent-soft flex items-center justify-center">' + icon(g[1], 'w-[18px] h-[18px] accent-ink') + '</span>' +
          '<span class="flex-1 text-[15px] font-semibold">' + T(g[0]) + '</span>' + icon('chevron-down', 'w-[22px] h-[22px] muted transition ' + (ex ? 'rotate-180' : '')) + '</button>' +
          (ex ? '<div class="border-t border-subtle px-3.5 pt-3 pb-3.5 space-y-2.5">' + g[2].map(function (step, i) {
            return '<div class="flex gap-2.5"><span class="w-5 h-5 mt-0.5 rounded-full bg-subtle flex items-center justify-center text-[11px] font-bold shrink-0">' + (i + 1) + '</span><p class="text-sm leading-5">' + T(step) + '</p></div>';
          }).join('') + '</div>' : '') + '</div>';
      }).join(''), 'space-y-2.5');
  });
}
function openAbout() {
  openSheet(function () {
    return sheetHeader('About', openSettings, 'Done', closeSheet, 'Back') + sheetBody(
      '<div class="flex flex-col items-center py-2"><span class="w-16 h-16 rounded-[18px] accent-bg flex items-center justify-center">' + icon('clock', 'w-9 h-9') + '</span>' +
      '<p class="text-[22px] font-bold mt-3">JiksChrono</p><p class="text-[13px] muted">' + F('Version {0}', JC_CONFIG.version) + '</p></div>' +
      '<p class="text-sm leading-5">' + T('Track your working time for each client: punch in and out, plan shifts, and keep vacation, sick days and days off in one place. Then check your hours against your targets and export timesheets.') + '</p>' +
      sectionLabel('Your data') + card('<p class="text-[13px] leading-[19px]">' + T('Everything stays on this phone, your punch locations and photos too. JiksChrono has no account, no ads and no tracking. It uses the internet only for things you choose: downloading public holidays (only the country and year are sent to date.nager.at), and reminders (only the reminder times are sent to the JiksChrono reminder server). Your location comes from the phone itself.') + '</p>' +
        '<p class="text-[13px] leading-[19px]">' + T('Your data only leaves the phone in files you export or back up yourself.') + '</p>', { cls: 'space-y-2' }) +
      sectionLabel('On iPhone') + card('<p class="text-[13px] leading-[19px]">' + T('Some things work differently from the Android app: there is no ongoing notification with a timer, no reminder when you arrive at work, and reminders come by push from the reminder server rather than as alarms. Photos get the time and place printed on them, but not saved inside the file.') + '</p>') +
      sectionLabel('Languages') + card('<p class="text-[13px]">English, Deutsch, العربية</p>') +
      sectionLabel('Help') + card('<div class="flex items-center gap-2"><p class="flex-1 text-[13px]">' + T('New to the app? The guide explains each part step by step.') + '</p>' + textAction('Open guide', openGuide) + '</div>'), 'space-y-3');
  });
}

// ---- spreadsheet import -------------------------------------------------------------------------

function pickImport() {
  if (V.readingImport) return;
  pickFile('.csv,.tsv,.txt,.xlsx,.xls,.pdf,application/pdf,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel', false, function (files) {
    V.readingImport = true; refreshSheet();
    Importer.readFile(files[0]).then(openImport).catch(function (err) { toast(tr('Could not read the file') + ': ' + (err && err.message || err), true); })
      .then(function () { V.readingImport = false; if (V.sheet) refreshSheet(); });
  });
}
function columnLetter(i) { var n = i + 1, s = ''; while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }

function openImport(session) {
  var cols0 = Object.assign({}, session.mapping.columns); delete cols0.CLIENT;
  var s = Object.assign({}, session, { mapping: { headerRow: session.mapping.headerRow, columns: cols0 }, defaultClient: null });
  var setS = function (patch) { s = Object.assign({}, s, patch); refreshSheet(); };
  openSheet(function () {
    var chosen = !!s.defaultClient;
    // Until a client is picked the counts are worked out against a stand-in name, and Import stays off.
    var plan = Importer.plan(S, chosen ? s : Object.assign({}, s, { defaultClient: Importer.DEFAULT_CLIENT }));
    var table = s.tables[s.tableIndex];
    var headers = table.rows[s.mapping.headerRow] || [];
    var dataRows = table.rows.slice(s.mapping.headerRow + 1);
    var width = Math.max.apply(null, table.rows.map(function (r) { return r.length; }).concat([0]));
    var canImport = chosen && plan.entries.length > 0;
    var n = plan.entries.length;
    var confirm = function () {
      if (!chosen) { toast(tr('Choose a client first'), true); return; }
      if (!plan.entries.length) { toast(tr('There are no new entries to import')); return; }
      update(function (d) { return Importer.apply(d, plan); });
      closeSheet();
      V.tab = 'TIMESHEETS'; V.calendarMode = false; render();
      toast(JC.fmt(n === 1 ? 'Imported {0} entry ({1})' : 'Imported {0} entries ({1})', n, JC.formatMinutes(plan.totalMinutes)));
    };
    var newClient = function () {
      dialog({ title: 'New client', body: 'The imported hours go to this client.', input: { placeholder: 'Client name', required: true },
        actions: [{ label: 'Cancel', tone: 'muted' }, { label: 'Use this client', needsText: true, fn: function (name) { name = String(name || '').trim(); if (name) setS({ defaultClient: name, defaultProject: Importer.DEFAULT_PROJECT }); } }] });
    };
    var pickClient = function () {
      var copts = activeClients().map(function (c) { return { id: c.name, name: c.name, color: colorOf(c), raw: true }; });
      var known = S.clients.some(function (c) { return chosen && c.name.toLowerCase() === String(s.defaultClient).toLowerCase(); });
      if (chosen && !known) copts.push({ id: s.defaultClient, name: JC.fmt('New client “{0}”', s.defaultClient), raw: true });
      return '<div class="card-surface rounded-[18px] p-3.5 space-y-2.5"' + (chosen ? '' : ' style="border-color:#FBBF24"') + '>' +
        '<div class="flex items-center gap-2">' + iconChip('user-round', chosen ? PAL.green : PAL.amber, 32) +
        '<div class="flex-1 min-w-0"><p class="text-sm font-bold">' + T('Import into client') + '</p><p class="text-xs ' + (chosen ? 'muted' : 'text-amber-400') + '">' +
        T(chosen ? 'Every row goes to this client' : 'Choose a client first') + '</p></div></div>' +
        '<div class="flex items-center gap-2">' + (copts.length ? dropdown(copts, s.defaultClient, function (v) { setS({ defaultClient: v, defaultProject: Importer.DEFAULT_PROJECT }); }, 'flex-1', 'Choose client') : '') +
        textAction('New client', newClient, 'text-sm accent-ink shrink-0') + '</div></div>';
    };
    var summary = function (label, value) { return '<div class="flex gap-2 text-[13px]"><span class="muted min-w-[96px]">' + T(label) + '</span><span class="font-semibold flex-1">' + esc(value) + '</span></div>'; };
    var html = pickClient() + card('<p class="text-[15px] font-bold line-clamp-2">' + esc(s.fileName) + '</p><p class="text-xs muted">' + F('{0} rows · headers on row {1}', plan.dataRows, s.mapping.headerRow + 1) + (s.tables.length > 1 ? ' · ' + esc(table.name) : '') + '</p>' +
      (s.tables.length > 1 ? dropdown(s.tables.map(function (t, i) { return { id: String(i), name: t.name + ' (' + t.rows.length + ')', raw: true }; }), String(s.tableIndex), function (v) { s = Importer.session(s.fileName, s.tables, Number(v)); refreshSheet(); }) : ''), { cls: 'space-y-1' });
    html += card('<p class="text-lg font-bold ' + (canImport ? 'accent-ink' : '') + '">' + (n > 0 ? F(n === 1 ? '{0} new entry · {1}' : '{0} new entries · {1}', n, JC.formatMinutes(plan.totalMinutes)) : T('No new entries')) + '</p>' +
      (chosen && plan.newClients.length ? summary('New clients', plan.newClients.map(function (c) { return c.name; }).join(', ')) : '') +
      (chosen && plan.newProjects.length ? summary('New projects', plan.newProjects.map(function (p) { var c = plan.newClients.concat(S.clients).find(function (x) { return x.id === p.clientId; }); return p.name + ' (' + (c ? c.name : '') + ')'; }).join(', ')) : '') +
      (plan.duplicates ? summary('Skipped', JC.fmt(plan.duplicates === 1 ? '{0} row is already in JiksChrono' : '{0} rows are already in JiksChrono', plan.duplicates)) : '') +
      (plan.issues.length ? '<div class="border-t border-subtle"></div><p class="text-[13px] text-amber-400 font-semibold">' + F(plan.issues.length === 1 ? "{0} row can't be read and will be left out" : "{0} rows can't be read and will be left out", plan.issues.length) + '</p>' +
        plan.issues.slice(0, 5).map(function (x) { return '<p class="text-xs muted">' + esc(JC.fmt('Row {0}', x.row) + ': ' + x.message) + '</p>'; }).join('') +
        (plan.issues.length > 5 ? '<p class="text-xs faint">' + F('…and {0} more', plan.issues.length - 5) + '</p>' : '') : ''), { cls: 'space-y-1.5' });
    if (Importer.dateOrderIsAmbiguous(Importer.dateValues(s))) {
      html += sectionLabel('How are dates written?') + segmented([[true, 'Day first (31/12)'], [false, 'Month first (12/31)']], s.dayFirst, function (v) { setS({ dayFirst: v }); });
    }
    var noClient = false, noProject = s.mapping.columns.PROJECT == null;
    if (chosen && noProject) {
      var rows = '';
      var existing = S.clients.find(function (c) { return c.name.toLowerCase() === String(s.defaultClient).toLowerCase(); });
      if (noClient) {
        var opts = activeClients().map(function (c) { return { id: c.name, name: c.name, color: colorOf(c), raw: true }; });
        if (!S.clients.some(function (c) { return c.name.toLowerCase() === Importer.DEFAULT_CLIENT.toLowerCase(); })) opts.push({ id: Importer.DEFAULT_CLIENT, name: JC.fmt('New client “{0}”', tr(Importer.DEFAULT_CLIENT)), raw: true });
        rows += labeledRow('Client', tr('The file has no client column'), dropdown(opts, s.defaultClient, function (v) { setS({ defaultClient: v, defaultProject: Importer.DEFAULT_PROJECT }); }, 'w-[180px]'));
      }
      if (noProject) {
        var own = existing ? projectsOf(existing.id) : [];
        var popts = own.map(function (p) { return { id: p.name, name: p.name, color: colorOf(p), raw: true }; });
        if (!own.some(function (p) { return p.name.toLowerCase() === Importer.DEFAULT_PROJECT.toLowerCase(); })) popts.push({ id: Importer.DEFAULT_PROJECT, name: JC.fmt('New project “{0}”', tr(Importer.DEFAULT_PROJECT)), raw: true });
        rows += (noClient ? '<div class="border-t border-subtle"></div>' : '') + labeledRow('Project', tr(noClient ? 'The file has no project column' : 'For rows without a project'), dropdown(popts, s.defaultProject, function (v) { setS({ defaultProject: v }); }, 'w-[180px]'));
      }
      html += sectionLabel('Add these hours to') + card(rows, { cls: 'space-y-2.5' });
    }
    var colOpts = [{ id: 'none', name: 'Not in file' }];
    for (var i = 0; i < width; i++) colOpts.push({ id: String(i), name: columnLetter(i) + ' · ' + (String(headers[i] || '').trim() || tr('(no header)')), raw: true });
    html += sectionLabel('Columns') + '<p class="text-xs muted">' + T('Needs a date, plus a duration or start and end times. Correct any column that was matched wrongly.') + '</p>' +
      card(Importer.FIELDS.filter(function (f) { return f.id !== 'CLIENT'; }).map(function (f, idx) {
        var col = s.mapping.columns[f.id];
        var sample = col == null ? null : (dataRows.map(function (r) { return String(r[col] || '').trim(); }).find(Boolean) || null);
        return (idx ? '<div class="border-t border-subtle"></div>' : '') + labeledRow(f.label, sample ? JC.fmt('e.g. {0}', sample) : tr(col == null ? 'Not used' : 'Empty'),
          dropdown(colOpts, col == null ? 'none' : String(col), function (v) {
            var cols = Object.assign({}, s.mapping.columns);
            var c = v === 'none' ? null : Number(v);
            Object.keys(cols).forEach(function (k) { if (cols[k] === c) delete cols[k]; });
            if (c == null) delete cols[f.id]; else cols[f.id] = c;
            setS({ mapping: { headerRow: s.mapping.headerRow, columns: cols } });
          }, 'w-[180px]'));
      }).join(''), { cls: 'space-y-2.5' });
    if (plan.entries.length) {
      html += sectionLabel('Preview') + plan.entries.slice(0, 5).map(function (e) {
        var c = plan.newClients.concat(S.clients).find(function (x) { return x.id === e.clientId; }) || {};
        var p = plan.newProjects.concat(S.projects).find(function (x) { return x.id === e.projectId; }) || {};
        return card('<div class="flex"><p class="flex-1 text-xs font-bold">' + esc(JC.formatDateShort(e.date) + ' · ' + (c.name || '')) + '</p><p class="text-xs font-bold" style="color:' + JC.safeColor(c.color, 'var(--accent)') + '">' + JC.formatMinutes(e.manualDurationMinutes) + '</p></div>' +
          '<p class="text-xs muted">' + esc((p.name || '') + ' (' + e.clockIn + '–' + e.clockOut + ')' + (e.breakMinutes > 0 ? ' · ' + JC.fmt('break {0}m', e.breakMinutes) : '')) + '</p>' +
          (e.notes ? '<p class="text-xs faint line-clamp-2">' + esc(e.notes) + '</p>' : ''), { pad: 'p-3', cls: 'space-y-0.5' });
      }).join('') + (plan.entries.length > 5 ? '<p class="text-xs faint">' + F('…and {0} more', plan.entries.length - 5) + '</p>' : '');
    }
    html += !chosen ? '<p class="text-center text-sm text-amber-400 py-3">' + T('Choose a client first') + '</p>' : canImport ? accentBtn(n === 1 ? JC.fmt('Import {0} entry', n) : JC.fmt('Import {0} entries', n), confirm, 'download', 'w-full py-3.5')
      : '<p class="text-center text-sm muted py-3">' + T('Nothing to import') + '</p>';
    return sheetHeader(/\.pdf$/i.test(s.fileName) ? 'Import PDF' : 'Import spreadsheet', closeSheet, 'Import', confirm) + sheetBody(html, 'space-y-3');
  });
}
