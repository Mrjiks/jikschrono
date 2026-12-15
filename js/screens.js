/* The Overview, Projects, Time card and Time sheets tabs, laid out as in the Android app. */
'use strict';

var RANGE_OPTIONS = [['DAY', 'Day'], ['WEEK', 'Week'], ['MONTH', 'Month'], ['YEAR', 'Year'], ['CUSTOM', 'Custom']];

/** Opens an entry, or the shift it was made from. */
function openWorked(e) {
  var sid = JC.ShiftOps.shiftIdOf(e);
  if (sid) openShiftEditor(sid); else openEntryEditor(e.id);
}

function sortNewest(list) {
  return list.slice().sort(function (a, b) { return a.date !== b.date ? (a.date < b.date ? 1 : -1) : (a.clockIn < b.clockIn ? 1 : -1); });
}

// ---- Overview -----------------------------------------------------------------------------------

function renderOverviewScreen() {
  var s = S.settings, now = Date.now(), today = JC.todayIso(now);
  var b = JC.rangeBounds(V.overviewRange, today, s, V.overviewCustomStart, V.overviewCustomEnd);
  var start = b.start, end = b.end;
  var chosen = V.overviewClient && JC.client(S, V.overviewClient) ? V.overviewClient : null;
  var work = JC.ShiftOps.workedSoFar(S, chosen, now);
  var filtered = sortNewest(JC.inRange(work, start, end));
  var totalMins = JC.totalMinutes(S, filtered), totalEarn = JC.totalEarnings(S, filtered);
  var billable = JC.sum(filtered.filter(function (e) { return JC.earnings(S, e) > 0; }), mins);
  var billablePct = totalMins > 0 ? Math.floor(billable * 100 / totalMins) : 0;
  var t = S.timer;
  var live = t.isRunning && (chosen == null || t.clientId === chosen);
  var liveMins = live ? JC.TimerOps.netMinutes(S, now) : 0;
  var liveEarn = live && JC.isBillable(S, t.clientId, t.projectId) ? liveMins / 60 * JC.rateFor(S, t.clientId, t.projectId) : 0;
  var todayIn = today >= start && today <= end;
  var periodMins = totalMins + (todayIn ? liveMins : 0), periodEarn = totalEarn + (todayIn ? liveEarn : 0);

  // Rings: worked against each client's own target. Sick, vacation and holidays cover the day's target.
  var ringClients = S.clients.filter(function (c) { return chosen ? c.id === chosen : !c.archived; });
  var rangeEntries = JC.inRange(work, start, end);
  var fullTarget = 0, soFarTarget = 0, offDays = 0, offType = null, plannedDayOff = false;
  ringClients.forEach(function (c) {
    var targets = JC.Targets(S, c);
    var plannedOff = JC.ShiftOps.dayOffDates(S, c.id);
    var covered = {};
    rangeEntries.forEach(function (e) { if (e.clientId === c.id && JC.isAbsence(e) && e.dayType !== 'overtime_off' && !plannedOff.has(e.date)) covered[e.date] = e; });
    JC.eachDay(start, end, function (day) {
      var tg = targets.on(day);
      var holiday = tg > 0 && !covered[day] && !plannedOff.has(day) && JC.Holidays.on(S, day);
      var off = covered[day] || plannedOff.has(day) || holiday;
      if (!off) { fullTarget += tg; if (day <= today) soFarTarget += tg; }
      else if (tg > 0 || plannedOff.has(day)) {
        offDays++;
        if (covered[day]) offType = offType || covered[day].dayType;
        if (holiday) offType = offType || 'holiday';
        if (plannedOff.has(day)) plannedDayOff = true;
      }
    });
  });
  var ahead = periodMins - soFarTarget;
  var single = V.overviewRange === 'DAY';
  var periodTitle = ({ DAY: start === today ? tr('Today') : JC.formatDateShort(start), WEEK: tr(todayIn ? 'This week' : 'Week'),
    MONTH: JC.monthName(start), YEAR: start.slice(0, 4), CUSTOM: tr('Selected period') })[V.overviewRange];
  var allOff = fullTarget === 0 && offDays > 0;
  var offLabel = !allOff ? null : single ? (offType ? JC.dayTypeLabel(offType) : plannedDayOff ? 'Day off' : 'Days off') : 'Days off';
  var breakdown = S.clients.map(function (c) {
    var l = filtered.filter(function (e) { return e.clientId === c.id; });
    return [c, JC.totalMinutes(S, l), JC.totalEarnings(S, l)];
  }).filter(function (x) { return x[1] > 0; }).sort(function (a, b2) { return b2[1] - a[1]; });

  var html = screenHeader('Overview', 'JiksChrono', accentBtn('Add entry', function () { openEntryEditor(null); }, 'plus') + iconSquare('settings', 'Settings', openSettings));

  if (!S.clients.length) {
    html += card('<p class="text-base font-bold">' + T('Welcome to JiksChrono') + '</p><p class="text-[13px] muted">' + T('Add your first client and project, then punch in on the time card. Or load the sample data to look around first.') + '</p>' +
      '<div class="flex gap-2 flex-wrap">' + accentBtn('Add client', function () { openClientEditor(null); }, 'plus') + ghostBtn('Load sample data', loadSample) + '</div>', { border: 'var(--accent)' });
  }
  if (t.isRunning) {
    html += card('<div class="flex items-center gap-3">' + dot(t.isPaused ? PAL.amber : 'var(--accent)', 12) +
      '<div class="flex-1 min-w-0"><p class="text-xs font-semibold ' + (t.isPaused ? 'text-amber-400' : 'accent-ink') + '">' + T(t.isPaused ? 'Session paused' : 'Session running') + '</p>' +
      '<p class="text-sm font-bold truncate">' + esc(JC.projectName(S, t.projectId) + ' · ' + JC.clientName(S, t.clientId)) + '</p></div>' +
      '<div class="text-end"><p class="text-sm font-bold font-mono" data-live="clock">' + JC.formatClock(JC.elapsedMillis(t, now) / 1000) + '</p><p class="text-[11px] muted">' + T('Tap to adjust') + '</p></div></div>',
    { border: 'var(--accent)', pad: 'p-3.5', onclick: function () { switchTab('TIMECARD'); } });
  }
  var filters = '';
  if (S.clients.length) {
    filters += pillRow(pill('All clients', !V.overviewClient, function () { V.overviewClient = null; render(); }) + activeClients().map(function (c) {
      return pill(c.name, V.overviewClient === c.id, function () { V.overviewClient = c.id; render(); }, colorOf(c), false, true);
    }).join(''));
  }
  filters += segmented(RANGE_OPTIONS, V.overviewRange, function (v) { V.overviewRange = v; render(); });
  if (V.overviewRange === 'CUSTOM') {
    filters += '<div class="flex items-center gap-2">' + dateChip(start, function (v) { V.overviewCustomStart = v; if (!V.overviewCustomEnd) V.overviewCustomEnd = end; render(); }, 'flex-1') +
      '<span class="text-xs muted">' + T('to') + '</span>' + dateChip(end, function (v) { V.overviewCustomEnd = v; if (!V.overviewCustomStart) V.overviewCustomStart = start; render(); }, 'flex-1') + '</div>';
  }
  html += '<div class="space-y-2.5">' + filters + '</div>';

  var soFarLabel = allOff ? null : start > today ? 'Not started' : soFarTarget === 0 ? 'No target yet' : null;
  html += '<div class="flex gap-3">' +
    ringCard(periodTitle, 'calendar-days', PAL.violet, periodMins, fullTarget, money(periodEarn), offLabel, fullTarget === 0 && !allOff ? 'No target' : null) +
    ringCard(tr('So far'), 'calendar-range', 'var(--accent)', periodMins, soFarTarget,
      soFarTarget === 0 ? '' : ahead >= 0 ? F('{0} ahead', '+' + JC.formatMinutes(ahead)) : F('{0} behind', '−' + JC.formatMinutes(-ahead)),
      offLabel, soFarLabel, ahead >= 0 ? 'accent-ink' : 'text-rose-500') + '</div>';

  html += '<div class="flex gap-3">' +
    card('<p class="text-xs muted">' + T('Hours') + '</p><p class="text-xl font-bold">' + JC.formatMinutes(totalMins) + '</p><p class="text-[11px] muted">' + F('{0}% billable', billablePct) + '</p>', { pad: 'p-3.5', cls: 'space-y-1 flex-1 min-w-0' }) +
    card('<p class="text-xs muted">' + T('Earnings') + '</p><p class="text-xl font-bold accent-ink truncate">' + money(totalEarn) + '</p><p class="text-[11px] muted">' + F('{0} sessions', filtered.length) + '</p>', { pad: 'p-3.5', cls: 'space-y-1 flex-1 min-w-0' }) + '</div>';

  html += card('<div class="flex items-center"><p class="text-sm font-bold flex-1">' + T('By client') + '</p>' + textAction('Export', function () { switchTab('REPORTS'); }) + '</div>' +
    (!breakdown.length ? '<p class="text-xs muted">' + T('No hours logged in this range.') + '</p>'
      : stackBar(breakdown.map(function (x) { return [colorOf(x[0]), x[1]]; })) + breakdown.map(function (x) {
        return '<div class="flex items-center gap-2 text-xs">' + dot(colorOf(x[0])) + '<span class="flex-1 font-medium truncate">' + esc(x[0].name) + '</span><span class="muted">' + JC.formatMinutes(x[1]) + '</span><span class="w-[30%] text-end font-semibold">' + money(x[2]) + '</span></div>';
      }).join('')));

  html += '<div class="flex items-center"><p class="text-sm font-bold flex-1">' + T('Recent entries') + '</p>' + textAction('See all', function () { switchTab('TIMESHEETS'); }, 'muted') + '</div>';
  html += !filtered.length ? '<p class="text-xs muted">' + T('Nothing logged in this range yet. Tap an entry to edit it once you have some.') + '</p>'
    : filtered.slice(0, 30).map(function (e) { return entryCard(e, function () { openWorked(e); }); }).join('');
  return '<div class="p-4 space-y-3.5">' + html + '</div>';
}

function ringCard(title, ic, color, minutes, targetMin, moneyText, offLabel, targetLabel, moneyCls) {
  var progress = offLabel ? 1 : targetLabel ? (minutes > 0 ? 1 : 0) : minutes / Math.max(1, targetMin);
  var main = offLabel && minutes === 0 ? T(offLabel) : JC.formatMinutes(minutes);
  var sub = offLabel ? T(minutes === 0 ? 'Day off' : offLabel) : targetLabel ? T(targetLabel) : F('of {0}h', JC.formatHours(targetMin / 60));
  return card('<div class="flex items-center gap-2">' + iconChip(ic, color, 26) + '<p class="text-xs font-semibold muted truncate">' + esc(title) + '</p></div>' +
    ring(progress, offLabel ? PAL.blue : color, '<p class="text-sm font-bold">' + main + '</p><p class="text-[10px] muted">' + sub + '</p>') +
    '<p class="text-xs font-semibold text-center ' + (moneyCls || 'accent-ink') + '">' + moneyText + '</p>',
  { radius: 'rounded-[24px]', cls: 'space-y-2.5 flex-1 min-w-0', onclick: function () { switchTab('TIMESHEETS'); } });
}

// ---- Projects & clients -------------------------------------------------------------------------

var PROJECT_FILTERS = [['ALL', 'All'], ['BILLABLE', 'Billable'], ['NON_BILLABLE', 'Non-billable'], ['ARCHIVED', 'Archived']];

function renderProjectsScreen() {
  var s = S.settings;
  var search = V.projectSearch.trim().toLowerCase(), filter = V.projectFilter;
  var nonBill = function (p) { return p.billingType === 'non-billable'; };
  var visible = S.clients.filter(function (c) {
    var archivedOk = filter === 'ARCHIVED' ? c.archived || S.projects.some(function (p) { return p.clientId === c.id && p.archived; }) : !c.archived;
    var billOk = filter === 'BILLABLE' ? !c.nonBillable : filter === 'NON_BILLABLE' ? c.nonBillable || S.projects.some(function (p) { return p.clientId === c.id && nonBill(p); }) : true;
    var searchOk = !search || c.name.toLowerCase().indexOf(search) >= 0 || S.projects.some(function (p) { return p.clientId === c.id && p.name.toLowerCase().indexOf(search) >= 0; });
    return archivedOk && billOk && searchOk;
  });
  var activeProjects = S.projects.filter(function (p) { return !p.archived; });
  var html = screenHeader('Projects & clients', null, iconSquare('plus', 'Add project', function () { openProjectEditor(null); }, true));
  html += card('<p class="text-xs font-semibold">' + F('{0} active clients · {1} projects · {2}h total', activeClients().length, activeProjects.length, Math.floor(JC.totalMinutes(S, S.entries) / 60)) + '</p>' +
    stackBar(activeClients().map(function (c) { return [colorOf(c), JC.totalMinutes(S, S.entries.filter(function (e) { return e.clientId === c.id; }))]; }), 8, 2), { cls: 'space-y-2.5' });
  html += '<div class="space-y-2">' + searchField('project-search', V.projectSearch, function (v) { V.projectSearch = v; render(); }, 'Search clients or projects') +
    pillRow(PROJECT_FILTERS.map(function (f) { return pill(f[1], filter === f[0], function () { V.projectFilter = f[0]; render(); }, null, true); }).join('')) + '</div>';

  if (!S.clients.length) html += emptyState('No clients yet. Add one to start tracking time against it.', 'Add client', function () { openClientEditor(null); });
  else if (!visible.length) html += emptyState('Nothing matches this search or filter.');
  visible.forEach(function (c) {
    var projects = S.projects.filter(function (p) { return p.clientId === c.id && (filter === 'ARCHIVED' || !p.archived); })
      .filter(function (p) { return !search || c.name.toLowerCase().indexOf(search) >= 0 || p.name.toLowerCase().indexOf(search) >= 0; });
    var rows = projects.map(function (p) {
      var list = S.entries.filter(function (e) { return e.projectId === p.id; });
      var m = JC.totalMinutes(S, list), earn = JC.totalEarnings(S, list);
      return '<button type="button" onclick="' + on(function () { openProjectEditor(p.id); }) + '" class="w-full text-start py-2.5 flex items-center gap-2">' + dot(colorOf(p), 8) +
        '<div class="flex-1 min-w-0"><p class="text-sm font-semibold truncate">' + esc(p.name) + '</p><p class="text-[11px] muted">' +
        esc(JC.formatMinutes(m) + ' ' + tr('tracked') + (p.targetHours > 0 ? ' ' + JC.fmt('of {0}h target', Math.trunc(p.targetHours)) : '')) + '</p></div>' +
        (earn > 0 ? '<span class="text-xs font-bold">' + money(earn) + '</span>' : '') +
        (p.archived ? tag('Archived', PAL.amber) : p.active ? '<span class="flex items-center gap-1 text-[11px] font-semibold accent-ink">' + dot('var(--accent)', 7) + T('Active') + '</span>' : '') + '</button>';
    }).join('');
    html += card('<div class="flex items-center gap-2.5"><button type="button" onclick="' + on(function () { openClientEditor(c.id); }) + '" class="flex-1 min-w-0 flex items-center gap-2.5 text-start">' +
      colorBar(colorOf(c), 24) + '<span class="text-base font-bold truncate">' + esc(c.name) + '</span>' +
      (c.nonBillable ? tag('Non-billable', 'var(--text-secondary)') : tag(s.currency + JC.formatRate(c.hourlyRate) + '/hr', colorOf(c), true)) + (c.archived ? tag('Archived', PAL.amber) : '') + '</button>' +
      '<button type="button" onclick="' + on(function () { openClientEditor(c.id); }) + '" aria-label="' + F('Edit {0}', c.name) + '" class="muted">' + icon('more-horizontal', 'w-6 h-6') + '</button></div>' +
      '<div class="divide">' + rows + '</div>' +
      (!projects.length ? '<p class="text-xs faint py-1.5">' + T('No projects yet.') + '</p>' : '') +
      '<button type="button" onclick="' + on(function () { openProjectEditor(null, c.id); }) + '" class="text-xs font-semibold accent-ink">' + T('+ Add project') + '</button>', { cls: 'space-y-2' });
  });
  html += '<div class="flex gap-2">' + quickTile('user-plus', 'Add client', function () { openClientEditor(null); }) + quickTile('wallet', 'Client rates', openRatesSheet) + quickTile('palette', 'Colors & settings', openSettings) + '</div>';
  html += '<div class="flex gap-2.5">' + ghostBtn('New client', function () { openClientEditor(null); }, 'plus', 'flex-1 py-3.5') + accentBtn('New project', function () { openProjectEditor(null); }, 'plus', 'flex-1 py-3.5') + '</div>';
  return '<div class="p-4 space-y-3.5">' + html + '</div>';
}
function quickTile(ic, label, fn) {
  return '<button type="button" onclick="' + on(fn) + '" class="card-surface rounded-[18px] flex-1 py-3 px-1.5 flex flex-col items-center gap-1.5">' + icon(ic, 'w-[22px] h-[22px] accent-ink') + '<span class="text-[11px] font-semibold text-center">' + T(label) + '</span></button>';
}

// ---- Time card ----------------------------------------------------------------------------------

function renderTimeCardScreen() {
  var s = S.settings, t = S.timer, now = Date.now();
  var clients = activeClients();
  var clientId = t.clientId && clients.some(function (c) { return c.id === t.clientId; }) ? t.clientId : (clients[0] || {}).id || null;
  var cps = projectsOf(clientId);
  var projectId = t.projectId && cps.some(function (p) { return p.id === t.projectId; }) ? t.projectId : (cps[0] || {}).id || null;
  var rate = JC.rateFor(S, clientId, projectId);
  var net = t.isRunning ? JC.TimerOps.netMinutes(S, now) : 0;
  var liveEarn = JC.isBillable(S, clientId, projectId) ? net / 60 * rate : 0;

  var html = screenHeader('Time card', null, ghostBtn('Manual entry', function () { openEntryEditor(null); }, 'file-plus'));
  html += '<div class="flex gap-3">' + statTile('clock', PAL.violet, JC.formatClock(JC.elapsedMillis(t, now) / 1000), t.isPaused ? 'Paused' : 'Session time', 'clock') +
    statTile('banknote', 'var(--accent)', JC.formatMoney(liveEarn, s), 'Session earnings', 'earn', 'accent-ink') + '</div>';

  if (t.isRunning) {
    var sh = S.shifts.find(function (x) { return x.id === t.shiftId; });
    if (sh) html += '<p class="text-xs muted">' + F('Started from shift: {0}, {1}', sh.spec.title || tr('Shift'), tr(JC.ShiftOps.timeLabel(sh.spec))) + '</p>';
  } else {
    var cl = clients.find(function (c) { return c.id === clientId; });
    if (cl && cl.timesheet.hoursFromShifts) html += timeCardShiftCard(now, clientId);
  }

  if (!clients.length) {
    html += emptyState('Add a client before you punch in. Time is always tracked against a client and project.', 'Add client', function () { openClientEditor(null); });
    return '<div class="p-4 space-y-3.5">' + html + '</div>';
  }

  var auto = JC.autoBreakFor(S, t.clientId, t.projectId);
  var hm = t.clockInTime || JC.nowHm();
  html += card('<div class="flex gap-2.5"><div class="flex-1 min-w-0 space-y-1"><p class="text-[11px] muted font-semibold">' + T('Client') + '</p>' +
      dropdown(clientOptions(clients), clientId, function (cid) { var fp = projectsOf(cid)[0]; setTimer({ clientId: cid, projectId: fp ? fp.id : null }); }) + '</div>' +
    '<div class="flex-1 min-w-0 space-y-1"><p class="text-[11px] muted font-semibold">' + T('Project') + '</p>' +
      dropdown(clientOptions(cps), projectId, function (pid) { setTimer({ projectId: pid }); }, null, 'No projects') + '</div></div>' +
    (!cps.length ? '<button type="button" onclick="' + on(function () { openProjectEditor(null, clientId); }) + '" class="text-xs font-semibold accent-ink">' + F('+ Add a project for {0}', JC.clientName(S, clientId)) + '</button>' : '') +
    '<div class="border-t border-subtle"></div>' +
    labeledRow('Clock-in time', tr(t.isRunning ? 'Changing it updates the session time' : !t.clockInTime ? 'Now, unless you pick an earlier time' : 'Timer will count from this time'), timeChip(hm, setTimerClockIn)) +
    labeledRow('Break', auto ? tr('Automatic') + ': ' + JC.formatAutoBreak(auto) : null,
      stepper(t.breakMinutes + 'm', function () { setTimer({ breakMinutes: Math.max(0, S.timer.breakMinutes - 5) }); }, function () { setTimer({ breakMinutes: S.timer.breakMinutes + 5 }); }, '−5', '+5')) +
    labeledRow('Adjust session time', null, stepBtn('−15m', function () { adjustElapsed(-15); }) + stepBtn('+15m', function () { adjustElapsed(15); }) + stepBtn('+1h', function () { adjustElapsed(60); })) +
    field('timer-notes', t.notes, function (v) { S.timer.notes = v; save(); }, 'Session notes', { change: false }));

  if (!t.isRunning) {
    html += '<button type="button" onclick="' + on(function () { punchIn(); }) + '" class="accent-bg w-full rounded-[28px] py-7 px-5 flex flex-col items-center gap-2">' +
      '<span class="w-16 h-16 rounded-full bg-black/10 flex items-center justify-center">' + icon('play', 'w-9 h-9 fill-current') + '</span>' +
      '<span class="text-[26px] font-extrabold">' + T('Punch in') + '</span>' +
      '<span class="text-xs font-semibold opacity-80 text-center">' + esc(JC.clientName(S, clientId) + ' · ' + JC.projectName(S, projectId) + ' (' + s.currency + JC.formatRate(rate) + '/hr)') + '</span></button>';
  } else {
    html += '<div class="flex gap-3">' +
      '<button type="button" onclick="' + on(togglePause) + '" class="flex-1 card2 rounded-[28px] py-5 flex flex-col items-center gap-1.5 text-amber-400 border" style="border-color:#FBBF2466">' + icon(t.isPaused ? 'play' : 'pause', 'w-[30px] h-[30px]') + '<span class="text-sm font-bold">' + T(t.isPaused ? 'Resume' : 'Pause') + '</span></button>' +
      '<button type="button" onclick="' + on(punchOut) + '" class="flex-1 bg-rose-500 text-white rounded-[28px] py-5 flex flex-col items-center gap-1.5">' + icon('square', 'w-[30px] h-[30px] fill-current') + '<span class="text-sm font-bold">' + T('Punch out & save') + '</span></button></div>';
    html += card('<p class="text-xs muted font-semibold">' + T('This session') + '</p>' +
      placeLine('Punched in', t.punchInPlace, JC.Geo.workPlaceFor(S, t.clientId, t.projectId), t.noLocationReason) +
      (t.attachments.length ? '<div class="flex flex-wrap gap-1.5">' + t.attachments.map(function (a) {
        return removableChip(a.name, function () { openAttachment(a); }, function () { update(function (d) { return JC.cp(d, { timer: JC.cp(d.timer, { attachments: d.timer.attachments.filter(function (x) { return x.uri !== a.uri; }) }) }); }); });
      }).join('') + '</div>' : '') +
      takePhotoButton(t.clientId, function (a) { update(function (d) { return JC.cp(d, { timer: JC.cp(d.timer, { attachments: d.timer.attachments.concat([a]) }) }); }); }) +
      '<p class="text-xs muted">' + T('Photos show where you are: the time and location are printed on them and saved inside the file.') + '</p>' +
      editRecords(t.edits), { cls: 'space-y-2.5' });
  }
  html += '<div class="flex items-center gap-3"><span class="flex-1 h-px bg-subtle"></span><span class="text-xs faint font-bold">' + T('or') + '</span><span class="flex-1 h-px bg-subtle"></span></div>';
  html += '<button type="button" onclick="' + on(function () { openEntryEditor(null); }) + '" class="w-full rounded-[28px] py-[22px] flex flex-col items-center gap-1 text-[#0D0E10]" style="background:#A78BFAE6">' +
    '<span class="flex items-center gap-2 text-xl font-extrabold">' + icon('plus', 'w-6 h-6') + T('Add entry') + '</span><span class="text-xs font-semibold opacity-80">' + T('Log past hours or an adjusted shift') + '</span></button>';
  return '<div class="p-4 space-y-3.5">' + html + '</div>';
}

/** A planned shift as a highlighted card. */
function shiftHighlightCard(sh, now, onOpen, extra) {
  var c = JC.safeColor(sh.spec.color, '#F472B6');
  var meta = [tr(JC.ShiftOps.timeLabel(sh.spec)), sh.spec.clientId ? JC.clientName(S, sh.spec.clientId) : null, sh.spec.projectId ? JC.projectName(S, sh.spec.projectId) : null, sh.spec.location || null].filter(Boolean).join(' · ');
  return '<div class="rounded-[22px] p-3.5 space-y-3 border" style="background:' + c + '21;border-color:' + c + '73">' +
    '<button type="button" onclick="' + on(onOpen) + '" class="w-full text-start flex items-center gap-3">' + shiftIconBadge(sh.spec.icon, c, 44) +
    '<div class="flex-1 min-w-0"><p class="text-xs font-bold" style="color:' + c + '">' + esc(JC.ShiftOps.whenText(sh, now)) + '</p>' +
    '<p class="text-[17px] font-extrabold truncate">' + esc(sh.spec.title || tr('Shift')) + '</p><p class="text-xs muted line-clamp-2">' + esc(meta) + '</p></div></button>' + (extra || '') + '</div>';
}

/** Start or log today's shift, edit its recorded time, or plan one. */
function timeCardShiftCard(now, clientId) {
  var sh = JC.ShiftOps.timeCardShift(S, now, clientId);
  if (!sh) {
    return '<div class="card-surface rounded-[18px] px-3.5 py-2.5 flex items-center gap-2.5"><span class="flex-1 text-[13px] muted">' + T('No shift planned') + '</span>' +
      textAction('Plan a shift', function () { openShiftEditor(null, JC.todayIso(now)); }) + '</div>';
  }
  var isToday = sh.date === JC.todayIso(now);
  var rec = JC.ShiftOps.recordedEntry(S, sh), absence = JC.ShiftOps.absenceFor(S, sh);
  var extra = '';
  if (absence) extra += '<p class="text-xs muted">' + F("You're marked as {0} that day.", tr(JC.dayTypeLabel(absence.dayType))) + '</p>';
  if (rec) extra += '<p class="text-xs font-semibold accent-ink">' + F('Recorded: {0} – {1} · {2}', fmtTime(rec.clockIn), fmtTime(rec.clockOut), JC.formatMinutes(mins(rec))) + '</p>';
  if (!isToday) extra += ghostBtn('Edit shift', function () { openShiftEditor(sh.id); }, 'pencil', 'w-full');
  else if (rec) extra += '<div class="flex gap-2">' + accentBtn('Edit recorded time', function () { openEntryEditor(rec.id); }, 'pencil', 'flex-1') + ghostBtn('Start again', function () { startShift(sh.id); }, 'play', 'flex-1') + '</div>';
  else extra += '<div class="flex gap-2">' + accentBtn('Start shift', function () { startShift(sh.id); }, 'play', 'flex-1') +
    (!absence ? ghostBtn('Log as worked', function () { var id = logShifts([sh.id]); if (id) openEntryEditor(id); }, 'check', 'flex-1') : '') + '</div>';
  return shiftHighlightCard(sh, now, function () { openShiftEditor(sh.id); }, extra);
}

/** Logs past shifts as worked; gives the entry id when exactly one was made. */
function logShifts(ids) {
  var before = new Set(S.entries.map(function (e) { return e.id; }));
  var after = update(function (d) { return JC.ShiftOps.logShifts(d, ids); });
  var made = after.entries.filter(function (e) { return !before.has(e.id); });
  toast(made.length === 1 ? tr('Shift logged as worked') : JC.fmt('{0} shifts logged as worked', made.length));
  return made.length === 1 ? made[0].id : null;
}

// ---- Time sheets --------------------------------------------------------------------------------

function searchLabels(e) {
  var words = [JC.dayTypeLabel(e.dayType)];
  if (JC.ShiftOps.shiftIdOf(e)) words.push('Shift');
  if (e.useManualDuration) words.push('Edited');
  if (e.edits.length) words.push('Changed');
  if (!e.punchInPlace && e.noLocationReason.trim()) words.push('No location');
  return words.concat(words.map(tr));
}

function renderTimeSheetsScreen() {
  var cal = V.calendarMode;
  var mode = function (ic, label, onIt, fn) {
    return '<button type="button" onclick="' + on(fn) + '" class="rounded-[11px] px-2.5 py-[7px] flex items-center gap-1 text-xs font-semibold ' + (onIt ? 'accent-bg' : 'muted') + '">' + icon(ic, 'w-[15px] h-[15px]') + T(label) + '</button>';
  };
  var html = screenHeader(cal ? 'Calendar' : 'Time sheets', null,
    '<div class="card-surface rounded-[14px] p-[3px] flex">' + mode('list', 'List', !cal, function () { V.calendarMode = false; render(); }) + mode('calendar-days', 'Calendar', cal, function () { V.calendarMode = true; render(); }) + '</div>' +
    iconSquare('plus', 'New entry', function () { openEntryEditor(null, cal ? V.selectedDate : null); }, true));
  html += cal ? timeSheetCalendar() : timeSheetList();
  return '<div class="p-4 space-y-3">' + html + '</div>';
}

function clientFilterDropdown(cls) {
  return dropdown([{ id: 'all', name: 'All clients' }].concat(clientOptions(S.clients)), V.sheetClient || 'all', function (v) { V.sheetClient = v === 'all' ? null : v; render(); }, cls);
}

function timeSheetList() {
  var all = JC.ShiftOps.workedSoFar(S, null, Date.now());
  var filtered = sortNewest(all.filter(function (e) {
    return (!V.sheetClient || e.clientId === V.sheetClient) && (!V.sheetSearch.trim() || JC.EntrySearch.matches(S, e, V.sheetSearch, searchLabels(e)));
  }));
  var days = JC.uniq(filtered.filter(function (e) { return !JC.isAbsence(e); }).map(function (e) { return e.date; })).length;
  var html = '<div class="flex gap-3">' + statTile('calendar-check', PAL.blue, String(days), 'Days worked') + statTile('clock', PAL.violet, JC.formatMinutes(JC.totalMinutes(S, filtered)), 'Total time') + '</div>' +
    card('<div class="flex items-center gap-3">' + iconChip('wallet', 'var(--accent)') + '<div class="flex-1"><p class="text-base font-bold accent-ink">' + money(JC.totalEarnings(S, filtered)) + '</p><p class="text-xs muted">' + T('Billable earnings') + '</p></div>' +
      textAction('Export', function () { switchTab('REPORTS'); }) + '</div>', { pad: 'p-3.5' }) +
    '<div class="flex gap-2 items-center">' + searchField('sheet-search', V.sheetSearch, function (v) { V.sheetSearch = v; render(); }, 'Search by date, client, tag or note') + clientFilterDropdown('w-[40%]') + '</div>';
  if (!filtered.length) {
    html += all.length ? emptyState('No entries match.') : emptyState('No time logged yet. Punch in on the time card or add an entry by hand.', 'Add entry', function () { openEntryEditor(null); });
  }
  return html + filtered.map(sheetEntryCard).join('');
}

function sheetEntryCard(e) {
  var fromShift = !!JC.ShiftOps.shiftIdOf(e);
  var work = JC.Geo.workPlaceFor(S, e.clientId, e.projectId);
  var html = '<button type="button" onclick="' + on(function () { openWorked(e); }) + '" class="w-full text-start flex items-center gap-3">' +
    '<span class="w-[46px] h-[46px] rounded-full card2 flex flex-col items-center justify-center shrink-0"><span class="text-[9px] font-bold muted">' + esc(JC.weekdayShort(e.date)) + '</span><span class="text-[15px] font-extrabold leading-none">' + Number(e.date.slice(8)) + '</span></span>' +
    '<div class="flex-1 min-w-0 space-y-0.5"><div class="flex items-center gap-1.5 flex-wrap"><span class="text-sm font-bold">' + (JC.isAbsence(e) ? T(JC.dayTypeLabel(e.dayType)) : esc(fmtTime(e.clockIn) + ' – ' + fmtTime(e.clockOut))) + '</span>' +
    (e.useManualDuration ? tag('Edited', PAL.amber) : '') + (fromShift ? tag('Shift', PAL.violet) : '') + (e.edits.length ? tag('Changed', PAL.blue) : '') + '</div>' +
    '<p class="flex items-center gap-1.5 text-xs muted truncate">' + dot(clientColor(e.clientId), 7) + '<span class="truncate">' + esc(JC.clientName(S, e.clientId) + ' · ' + JC.projectName(S, e.projectId)) + '</span></p>' +
    placeLine('In', e.punchInPlace, work, e.noLocationReason) + placeLine('Out', e.punchOutPlace, work) + '</div>' +
    '<div class="text-end shrink-0"><p class="text-sm font-bold">' + JC.formatMinutes(mins(e)) + '</p><p class="text-xs font-semibold accent-ink">' + money(JC.earnings(S, e)) + '</p></div></button>';
  if (!JC.isAbsence(e) && !fromShift) {
    html += '<div class="border-t border-subtle"></div><div class="flex items-center gap-1.5">' + stepBtn('−15m', function () { nudgeEntry(e.id, -15); }) + stepBtn('+15m', function () { nudgeEntry(e.id, 15); }) +
      '<span class="flex-1"></span><button type="button" onclick="' + on(function () { openEntryEditor(e.id); }) + '" class="flex items-center gap-1 text-xs font-semibold accent-ink p-1">' + icon('pencil', 'w-3.5 h-3.5') + T('Edit all fields') + '</button></div>';
  }
  return card(html, { pad: 'p-3.5', cls: 'space-y-2.5' });
}

/** −15m / +15m on the list. A punched entry asks why first. */
function nudgeEntry(id, delta) {
  var e = S.entries.find(function (x) { return x.id === id; });
  if (!e) return;
  var prev = mins(e), next = Math.max(5, prev + delta);
  if (next === prev) return;
  var change = 'Duration ' + JC.formatMinutes(prev) + ' → ' + JC.formatMinutes(next);
  var apply = function (reason) {
    var at = Date.now();
    update(function (d) {
      return JC.cp(d, { entries: d.entries.map(function (x) {
        if (x.id !== id) return x;
        return JC.EditLog.add(JC.cp(x, { useManualDuration: true, manualDurationMinutes: next,
          history: x.history.concat(['Quick adjusted from ' + JC.formatMinutes(JC.minutes(d, x)) + ' to ' + JC.formatMinutes(next)]) }), change, reason, at);
      }) });
    });
    if (lastBlocked) return;
    placeEdit(at);
    toast(JC.fmt('Adjusted to {0}', JC.formatMinutes(next)));
  };
  if (JC.isPunched(e)) askReason('Change duration', change, apply); else apply('');
}

function timeSheetCalendar() {
  var month = V.calendarMonth;
  var first = month + '-01';
  var offset = S.settings.weekStartsOnSunday ? JC.dow(first) % 7 : JC.dow(first) - 1;
  var n = JC.daysInMonth(JC.yearOf(first), Number(month.slice(5)));
  var byDate = {};
  JC.ShiftOps.workedSoFar(S, null, Date.now()).filter(function (e) { return !V.sheetClient || e.clientId === V.sheetClient; }).forEach(function (e) { (byDate[e.date] = byDate[e.date] || []).push(e); });
  var today = JC.todayIso(), sel = V.selectedDate;
  var cells = '';
  for (var i = 0; i < offset; i++) cells += '<span></span>';
  for (var d = 1; d <= n; d++) {
    (function (iso) {
      var list = byDate[iso] || [], m = JC.totalMinutes(S, list);
      var color = list[0] ? clientColor(list[0].clientId) : S.settings.accentHex;
      var selected = iso === sel;
      cells += '<button type="button" onclick="' + on(function () { V.selectedDate = iso; render(); }) + '" class="h-14 rounded-[12px] p-[3px] flex flex-col items-center justify-between border ' +
        (selected ? 'accent-soft accent-border' : 'card2') + '" style="' + (!selected && iso === today ? 'border-color:#10B98199' : !selected ? 'border-color:transparent' : '') + '">' +
        '<span class="text-xs font-bold ' + (selected ? 'accent-ink' : '') + '">' + Number(iso.slice(8)) + '</span>' +
        (m > 0 ? '<span class="w-full rounded-[5px] text-[9px] font-bold text-center text-[#0D0E10] leading-[14px]" style="background:' + JC.safeColor(color) + '">' + JC.formatMinutes(m).replace(' ', '') + '</span>' : '') + '</button>';
    })(month + '-' + JC.pad(d));
  }
  var heads = '';
  for (var k = 0; k < 7; k++) heads += '<span class="text-center text-[11px] font-bold muted">' + esc(JC.weekdayNarrow(JC.addDays(JC.weekStart(today, S.settings), k))) + '</span>';
  var dayEntries = (byDate[sel] || []).slice().sort(function (a, b) { return a.clockIn < b.clockIn ? -1 : 1; });
  return clientFilterDropdown() +
    card('<div class="flex items-center"><button type="button" onclick="' + on(function () { V.calendarMonth = JC.addMonths(first, -1).slice(0, 7); render(); }) + '" class="p-1.5" aria-label="' + T('Previous month') + '">' + icon('chevron-left', 'w-5 h-5 rtl-flip') + '</button>' +
      '<p class="flex-1 text-center text-[15px] font-bold">' + esc(JC.monthYear(first)) + '</p>' +
      '<button type="button" onclick="' + on(function () { V.calendarMonth = JC.addMonths(first, 1).slice(0, 7); render(); }) + '" class="p-1.5" aria-label="' + T('Next month') + '">' + icon('chevron-right', 'w-5 h-5 rtl-flip') + '</button></div>' +
      '<div class="grid grid-cols-7 gap-1">' + heads + cells + '</div>', { pad: 'p-3', cls: 'space-y-2' }) +
    '<div class="flex items-center gap-2"><p class="flex-1 text-sm font-bold">' + esc(JC.formatDateLong(sel)) + '</p>' + accentBtn('Add on this day', function () { openEntryEditor(null, sel); }, 'plus') + '</div>' +
    (dayEntries.length ? dayEntries.map(function (e) { return entryCard(e, function () { openWorked(e); }); }).join('') : emptyState('No hours tracked on this date.'));
}
