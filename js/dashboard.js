/* Reports → Dashboard: compares hours, earnings, days off and targets across clients and within a
 * client's projects, for a period of its own (week, month, quarter, year or custom) against the
 * period before it. Charts are plain HTML and SVG, so they work offline and in every language. */
'use strict';

var DASH_RANGES = [['WEEK', 'Week'], ['MONTH', 'Month'], ['QUARTER', 'Quarter'], ['YEAR', 'Year'], ['CUSTOM', 'Custom']];
var DASH_ABSENCES = [['sick', 'Sick'], ['vacation', 'Vacation'], ['holiday', 'Public holiday'], ['overtime_off', 'Overtime off'], ['dayoff', 'Day off']];
var DASH_ABSENCE_COLOR = { sick: '#F43F5E', vacation: '#60A5FA', holiday: '#FBBF24', overtime_off: '#A78BFA', dayoff: '#9CA3AF' };

function dashState() {
  if (!V.dash) V.dash = { range: 'MONTH', offset: 0, customStart: null, customEnd: null, clientId: null, metric: 'HOURS' };
  return V.dash;
}
function setDash(patch) { V.dash = Object.assign({}, dashState(), patch); render(); }

// ---- periods --------------------------------------------------------------------------------------

/** The chosen period, the one just before it, and how the trend chart groups its days. */
function dashPeriod() {
  var st = dashState(), today = JC.todayIso(), o = st.offset, start, end;
  switch (st.range) {
    case 'WEEK': start = JC.addDays(JC.weekStart(today, S.settings), 7 * o); end = JC.addDays(start, 6); break;
    case 'QUARTER': {
      var q = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1;
      start = JC.addMonths(today.slice(0, 5) + JC.pad(q) + '-01', 3 * o); end = JC.monthEnd(JC.addMonths(start, 2)); break;
    }
    case 'YEAR': start = (Number(today.slice(0, 4)) + o) + '-01-01'; end = start.slice(0, 4) + '-12-31'; break;
    case 'CUSTOM': {
      start = st.customStart || JC.monthStart(today); end = st.customEnd || today;
      if (end < start) { var t = start; start = end; end = t; }
      break;
    }
    default: start = JC.addMonths(JC.monthStart(today), o); end = JC.monthEnd(start);
  }
  var days = JC.daysBetween(start, end) + 1, prevStart, prevEnd;
  if (st.range === 'MONTH' || st.range === 'QUARTER' || st.range === 'YEAR') {
    var months = st.range === 'MONTH' ? 1 : st.range === 'QUARTER' ? 3 : 12;
    prevStart = JC.addMonths(start, -months); prevEnd = JC.addDays(start, -1);
  } else { prevStart = JC.addDays(start, -days); prevEnd = JC.addDays(start, -1); }
  var bucket = days <= 31 && st.range !== 'MONTH' ? 'day' : days <= 125 ? 'week' : 'month';
  if (st.range === 'MONTH') bucket = 'week';
  var label = st.range === 'MONTH' ? JC.monthYear(start) : st.range === 'YEAR' ? start.slice(0, 4)
    : st.range === 'QUARTER' ? 'Q' + (Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1) + ' ' + start.slice(0, 4)
    : JC.formatDateShort(start) + ' – ' + JC.formatDateShort(end);
  return { start: start, end: end, prevStart: prevStart, prevEnd: prevEnd, days: days, bucket: bucket, label: label,
    yearStart: start.slice(0, 4) + '-01-01', lastYearStart: JC.addMonths(start, -12), lastYearEnd: JC.addMonths(end, -12) };
}

/** The buckets of the trend chart: [{start, end, label}]. */
function dashBuckets(p) {
  var out = [], d = p.start;
  if (p.bucket === 'day') {
    for (; d <= p.end; d = JC.addDays(d, 1)) out.push({ start: d, end: d, label: p.days <= 7 ? JC.weekdayShort(d) : String(Number(d.slice(8))) });
  } else if (p.bucket === 'week') {
    d = JC.weekStart(p.start, S.settings);
    for (; d <= p.end; d = JC.addDays(d, 7)) {
      var a = d < p.start ? p.start : d, b = JC.addDays(d, 6) > p.end ? p.end : JC.addDays(d, 6);
      out.push({ start: a, end: b, label: String(Number(a.slice(8))) + '.' });
    }
  } else {
    d = JC.monthStart(p.start);
    for (; d <= p.end; d = JC.addMonths(d, 1)) {
      var s = d < p.start ? p.start : d, e = JC.monthEnd(d) > p.end ? p.end : JC.monthEnd(d);
      out.push({ start: s, end: e, label: JC.monthName(d).slice(0, 3) });
    }
  }
  return out;
}

// ---- numbers --------------------------------------------------------------------------------------

function dashEntries(start, end, clientId) {
  return S.entries.filter(function (e) { return e.date >= start && e.date <= end && (clientId == null || e.clientId === clientId); });
}
function dashSum(list) {
  var work = list.filter(function (e) { return !JC.isAbsence(e); });
  var min = JC.totalMinutes(S, work), earn = JC.totalEarnings(S, work);
  var bill = JC.sum(work.filter(function (e) { return JC.isBillable(S, e.clientId, e.projectId); }), function (e) { return JC.minutes(S, e); });
  var days = JC.uniq(work.filter(function (e) { return JC.minutes(S, e) > 0; }).map(function (e) { return e.date; })).length;
  return { min: min, earn: earn, bill: bill, days: days, rate: bill > 0 ? earn / (bill / 60) : 0, billPct: min > 0 ? bill / min : 0 };
}
/** Days of each absence kind for one client: absence entries plus planned days off, each date once. */
function dashAbsences(clientId, start, end) {
  var out = {};
  DASH_ABSENCES.forEach(function (a) { out[a[0]] = {}; });
  S.entries.forEach(function (e) {
    if (e.clientId === clientId && e.date >= start && e.date <= end && JC.isAbsence(e) && out[e.dayType]) out[e.dayType][e.date] = 1;
  });
  JC.ShiftOps.dayOffDates(S, clientId).forEach(function (d) { if (d >= start && d <= end) out.dayoff[d] = 1; });
  var counts = {};
  Object.keys(out).forEach(function (k) { counts[k] = Object.keys(out[k]).length; });
  counts.total = JC.sum(Object.keys(out), function (k) { return counts[k]; });
  return counts;
}
var dashHours = function (m) { return JC.formatMinutes(Math.round(m)); };
var dashMoney = function (v) { return JC.formatMoney(v, S.settings); };
function dashValue(x, metric) { return metric === 'EARN' ? x.earn : x.min; }
function dashFmt(v, metric) { return metric === 'EARN' ? dashMoney(v) : dashHours(v); }

/** "+12%" / "−8%" against the previous period, coloured; or a dash when there is nothing to compare. */
function dashDelta(now, before, goodWhenUp) {
  if (!before && !now) return '<span class="faint">—</span>';
  if (!before) return '<span class="accent-ink">' + T('New') + '</span>';
  var pct = Math.round((now - before) / Math.abs(before) * 100);
  var up = pct >= 0, good = goodWhenUp === false ? !up : up;
  return '<span style="color:' + (pct === 0 ? 'var(--text-muted)' : good ? '#10B981' : PAL.danger) + '">' + (pct > 0 ? '▲ +' : pct < 0 ? '▼ −' : '') + Math.abs(pct) + '%</span>';
}

// ---- charts ---------------------------------------------------------------------------------------

/** Horizontal bars, each with a faint marker for the previous period. rows: [{label, sub, color, value, prev, text}] */
function hBars(rows, onTap) {
  var max = Math.max.apply(null, rows.map(function (r) { return Math.max(r.value, r.prev || 0); }).concat([1e-9]));
  return '<div class="space-y-2.5">' + rows.map(function (r, i) {
    var w = Math.max(r.value > 0 ? 2 : 0, r.value / max * 100), pw = (r.prev || 0) / max * 100;
    var inner = '<div class="flex items-baseline gap-2"><span class="flex-1 min-w-0 truncate text-[13px] font-semibold">' + esc(r.label) +
      (r.sub ? ' <span class="text-[11px] muted font-normal">' + esc(r.sub) + '</span>' : '') + '</span><span class="text-[13px] font-bold tabular-nums">' + esc(r.text) + '</span></div>' +
      '<div class="relative h-2.5 rounded-full card2 overflow-visible mt-1">' +
      '<div class="absolute inset-y-0 rounded-full" style="inset-inline-start:0;width:' + w + '%;background:' + r.color + '"></div>' +
      (r.prev != null && r.prev > 0 ? '<div class="absolute -top-0.5 -bottom-0.5 w-[2px] rounded" title="' + T('Previous period') + '" style="inset-inline-start:calc(' + pw + '% - 1px);background:var(--text-primary);opacity:.55"></div>' : '') + '</div>';
    return onTap ? '<button type="button" onclick="' + on(function () { onTap(r, i); }) + '" class="block w-full text-start">' + inner + '</button>' : '<div>' + inner + '</div>';
  }).join('') + '</div>';
}

/** A donut of shares with the total in the middle. parts: [{label, color, value}] */
function donut(parts, centerTop, centerBottom) {
  var total = JC.sum(parts, function (p) { return p.value; });
  var r = 42, c = 2 * Math.PI * r, at = 0;
  var rings = total > 0 ? parts.filter(function (p) { return p.value > 0; }).map(function (p) {
    var len = p.value / total * c, gap = parts.length > 1 ? Math.min(2, len * 0.3) : 0;
    var s = '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="' + p.color + '" stroke-width="16" stroke-dasharray="' + Math.max(0, len - gap) + ' ' + (c - len + gap) + '" stroke-dashoffset="' + (-at) + '" transform="rotate(-90 60 60)"/>';
    at += len; return s;
  }).join('') : '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="var(--border-subtle)" stroke-width="16"/>';
  var legend = parts.filter(function (p) { return p.value > 0; }).map(function (p) {
    return '<div class="flex items-center gap-2 text-xs"><span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:' + p.color + '"></span><span class="flex-1 min-w-0 truncate">' + esc(p.label) + '</span><span class="font-bold tabular-nums">' + Math.round(p.value / total * 100) + '%</span></div>';
  }).join('');
  return '<div class="flex items-center gap-4"><svg viewBox="0 0 120 120" class="w-[120px] h-[120px] shrink-0">' + rings +
    '<text x="60" y="58" text-anchor="middle" font-size="13" font-weight="800" fill="var(--text-primary)">' + esc(centerTop) + '</text>' +
    '<text x="60" y="73" text-anchor="middle" font-size="9" fill="var(--text-muted)">' + esc(centerBottom) + '</text></svg>' +
    '<div class="flex-1 min-w-0 space-y-1.5">' + (legend || '<p class="text-xs muted">' + T('No time recorded') + '</p>') + '</div></div>';
}

/** Stacked columns per bucket, with the previous period's totals as a dashed line. */
function stackedColumns(buckets, series, metric, prevTotals) {
  var W = 340, H = 170, padL = 34, padB = 20, padT = 8, n = buckets.length;
  var totals = buckets.map(function (_, i) { return JC.sum(series, function (s) { return s.values[i]; }); });
  var max = Math.max.apply(null, totals.concat(prevTotals || []).concat([metric === 'EARN' ? 1 : 60]));
  var step = metric === 'EARN' ? niceStep(max / 3) : Math.max(1, niceStep(max / 60 / 3)) * 60;
  max = Math.ceil(max / step) * step;
  var slot = (W - padL) / n, bw = Math.max(3, Math.min(26, slot * 0.62));
  var y = function (v) { return padT + (H - padT - padB) * (1 - v / max); };
  var grid = '';
  for (var g = 0; g <= max + 1e-9; g += step) {
    grid += '<line x1="' + padL + '" x2="' + W + '" y1="' + y(g) + '" y2="' + y(g) + '" stroke="var(--border-subtle)" stroke-width="1"/>' +
      '<text x="' + (padL - 4) + '" y="' + (y(g) + 3) + '" text-anchor="end" font-size="8" fill="var(--text-muted)">' + (metric === 'EARN' ? shortMoney(g) : Math.round(g / 60) + 'h') + '</text>';
  }
  var bars = '', labels = '', every = Math.ceil(n / 12);
  buckets.forEach(function (b, i) {
    var x = padL + slot * i + (slot - bw) / 2, acc = 0;
    series.forEach(function (s) {
      var v = s.values[i]; if (v <= 0) return;
      bars += '<rect x="' + x + '" y="' + y(acc + v) + '" width="' + bw + '" height="' + Math.max(0.5, y(acc) - y(acc + v)) + '" fill="' + s.color + '" rx="1.5"><title>' + esc(s.label + ': ' + dashFmt(v, metric)) + '</title></rect>';
      acc += v;
    });
    if (i % every === 0) labels += '<text x="' + (padL + slot * i + slot / 2) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="8" fill="var(--text-muted)">' + esc(b.label) + '</text>';
  });
  var line = '';
  if (prevTotals && prevTotals.some(function (v) { return v > 0; })) {
    line = '<polyline fill="none" stroke="var(--text-primary)" stroke-opacity=".55" stroke-width="1.5" stroke-dasharray="3 3" points="' +
      prevTotals.map(function (v, i) { return (padL + slot * i + slot / 2) + ',' + y(v); }).join(' ') + '"/>';
  }
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="w-full h-auto" dir="ltr">' + grid + bars + line + labels + '</svg>';
}
function niceStep(v) { var p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1)))); var m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; }
function shortMoney(v) { var c = (S.settings.currency != null ? S.settings.currency : '€'); return c + (v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : Math.round(v)); }
function legendRow(items) {
  return '<div class="flex flex-wrap gap-x-3 gap-y-1">' + items.map(function (it) {
    return '<span class="inline-flex items-center gap-1.5 text-[11px] muted">' + (it.tick ? '<span class="w-[2px] h-3 rounded" style="background:var(--text-primary);opacity:.55"></span>' : it.dashed ? '<span class="w-3 border-t-[1.5px] border-dashed" style="border-color:var(--text-primary);opacity:.6"></span>' : '<span class="w-2.5 h-2.5 rounded-sm" style="background:' + it.color + '"></span>') + esc(it.label) + '</span>';
  }).join('') + '</div>';
}

// ---- the screen -----------------------------------------------------------------------------------

function renderDashboard() {
  var st = dashState(), p = dashPeriod(), metric = st.metric;
  var focus = st.clientId ? JC.client(S, st.clientId) : null;
  var cid = focus ? focus.id : null;
  var html = '';

  // Period
  var arrows = st.range !== 'CUSTOM';
  html += '<div class="space-y-2">' + segmented(DASH_RANGES, st.range, function (v) { setDash({ range: v, offset: 0, customStart: v === 'CUSTOM' ? (st.customStart || p.start) : st.customStart, customEnd: v === 'CUSTOM' ? (st.customEnd || p.end) : st.customEnd }); }) +
    card(arrows
      ? '<div class="flex items-center gap-2">' + dashArrow('chevron-left', 'Previous', function () { setDash({ offset: st.offset - 1 }); }, false) +
        '<div class="flex-1 text-center"><p class="text-[15px] font-bold">' + esc(p.label) + '</p><p class="text-[11px] muted">' + esc(JC.formatDateShort(p.start) + ' – ' + JC.formatDateShort(p.end)) + ' · ' + T('vs previous') + '</p></div>' +
        dashArrow('chevron-right', 'Next', function () { setDash({ offset: st.offset + 1 }); }, st.offset >= 0) + '</div>'
      : '<div class="flex items-center gap-2 flex-wrap justify-center">' + dateChip(p.start, function (v) { setDash({ customStart: v }); }) + '<span class="text-xs muted">' + T('to') + '</span>' + dateChip(p.end, function (v) { setDash({ customEnd: v }); }) + '</div>',
      { pad: 'px-3 py-2.5' }) + '</div>';

  // Whose numbers
  var clients = S.clients.filter(function (c) { return !c.archived || dashEntries(p.prevStart, p.end, c.id).length; });
  html += pillRow(pill('All clients', !cid, function () { setDash({ clientId: null }); }) + clients.map(function (c) {
    return pill(c.name, cid === c.id, function () { setDash({ clientId: c.id }); }, colorOf(c), false, true);
  }).join(''));

  var cur = dashSum(dashEntries(p.start, p.end, cid)), prev = dashSum(dashEntries(p.prevStart, p.prevEnd, cid));
  var kpi = function (label, value, delta, sub) {
    return '<div class="card-surface rounded-[18px] p-3 min-w-0"><p class="text-[11px] muted font-semibold truncate">' + T(label) + '</p><p class="text-[19px] font-extrabold tabular-nums truncate">' + esc(value) + '</p>' +
      '<p class="text-[11px] font-semibold truncate">' + delta + (sub ? ' <span class="muted font-normal">' + esc(sub) + '</span>' : '') + '</p></div>';
  };
  html += '<div class="grid grid-cols-2 gap-2.5">' +
    kpi('Hours', dashHours(cur.min), dashDelta(cur.min, prev.min), dashFmtT(cur.days === 1 ? '{0} day' : '{0} days', cur.days)) +
    kpi('Earnings', dashMoney(cur.earn), dashDelta(cur.earn, prev.earn)) +
    kpi('Average hourly rate', cur.rate ? dashMoney(cur.rate) : '—', dashDelta(cur.rate, prev.rate)) +
    kpi('Billable', Math.round(cur.billPct * 100) + '%', dashDelta(cur.billPct, prev.billPct), dashHours(cur.bill)) + '</div>';

  html += '<div class="flex items-center gap-2"><div class="flex-1">' + sectionLabel('Compare by') + '</div>' +
    segmented([['HOURS', 'Hours'], ['EARN', 'Earnings']], metric, function (v) { setDash({ metric: v }); }, 'w-[190px]') + '</div>';

  if (!cid) html += dashAcrossClients(p, clients, metric);
  html += dashProjects(p, cid, metric);
  html += dashTrend(p, cid, clients, metric);
  html += dashDaysOff(p, cid, clients);
  html += dashTargets(p, cid, clients);
  return html;
}
function dashArrow(ic, label, fn, disabled) {
  return '<button type="button" aria-label="' + T(label) + '" ' + (disabled ? 'disabled ' : '') + 'onclick="' + on(fn) + '" class="w-9 h-9 rounded-full card2 flex items-center justify-center shrink-0 disabled:opacity-30">' + icon(ic, 'w-4 h-4 rtl-flip') + '</button>';
}
function dashSection(title, hint, body) {
  return '<div class="space-y-2">' + sectionLabel(title) + card((hint ? '<p class="text-[11px] muted">' + T(hint) + '</p>' : '') + body, { cls: 'space-y-3' }) + '</div>';
}

/** Clients side by side: bars against the previous period, and each one's share. */
function dashAcrossClients(p, clients, metric) {
  var rows = clients.map(function (c) {
    var a = dashSum(dashEntries(p.start, p.end, c.id)), b = dashSum(dashEntries(p.prevStart, p.prevEnd, c.id));
    return { id: c.id, label: c.name, color: colorOf(c), value: dashValue(a, metric), prev: dashValue(b, metric), text: dashFmt(dashValue(a, metric), metric), a: a };
  }).filter(function (r) { return r.value > 0 || r.prev > 0; }).sort(function (x, y) { return y.value - x.value; });
  if (!rows.length) return dashSection('Clients compared', null, '<p class="text-xs muted">' + T('No time recorded in this period.') + '</p>');
  var total = JC.sum(rows, function (r) { return r.value; });
  var body = donut(rows.map(function (r) { return { label: r.label, color: r.color, value: r.value }; }), dashFmt(total, metric).replace(/\.00$/, ''), tr(metric === 'EARN' ? 'Earnings' : 'Hours')) +
    '<div class="border-t border-subtle"></div>' + hBars(rows, function (r) { setDash({ clientId: r.id }); }) + legendRow([{ label: tr('This period'), color: 'linear-gradient(90deg,#A78BFA,#60A5FA,#FB923C)' }, { label: tr('Previous period'), tick: true }]) +
    '<div class="border-t border-subtle"></div>' + dashTable(['Client', 'Hours', 'Earnings', 'Rate'], rows.map(function (r) {
      return [{ dot: r.color, text: r.label }, dashHours(r.a.min), dashMoney(r.a.earn), r.a.rate ? dashMoney(r.a.rate) : '—'];
    }));
  return dashSection('Clients compared', 'Tap a client to see its projects. The thin mark shows the previous period.', body);
}

/** Projects of one client (or the busiest projects across all clients). */
function dashProjects(p, cid, metric) {
  var projects = S.projects.filter(function (x) { return cid == null || x.clientId === cid; });
  var rows = projects.map(function (x) {
    var list = dashEntries(p.start, p.end, x.clientId).filter(function (e) { return e.projectId === x.id; });
    var plist = dashEntries(p.prevStart, p.prevEnd, x.clientId).filter(function (e) { return e.projectId === x.id; });
    var a = dashSum(list), b = dashSum(plist), c = JC.client(S, x.clientId);
    return { label: x.name, sub: cid == null && c ? c.name : '', color: colorOf(x), value: dashValue(a, metric), prev: dashValue(b, metric), text: dashFmt(dashValue(a, metric), metric), a: a, b: b };
  }).filter(function (r) { return r.value > 0 || r.prev > 0; }).sort(function (x, y) { return y.value - x.value; });
  var title = cid == null ? 'Top projects across clients' : 'Projects compared';
  if (!rows.length) return dashSection(title, null, '<p class="text-xs muted">' + T('No project time in this period.') + '</p>');
  var shown = cid == null ? rows.slice(0, 8) : rows;
  var total = JC.sum(rows, function (r) { return r.a.min; });
  var body = hBars(shown) + legendRow([{ label: tr('This period'), color: 'linear-gradient(90deg,#A78BFA,#60A5FA,#FB923C)' }, { label: tr('Previous period'), tick: true }]) +
    '<div class="border-t border-subtle"></div>' + dashTable(['Project', 'Hours', 'Share', 'Earnings', 'Rate'], shown.map(function (r) {
      return [{ dot: r.color, text: r.label }, dashHours(r.a.min), total ? Math.round(r.a.min / total * 100) + '%' : '—', dashMoney(r.a.earn), r.a.rate ? dashMoney(r.a.rate) : '—'];
    }));
  return dashSection(title, cid == null ? null : 'Hours, share of the client’s time, earnings and the effective hourly rate of each project.', body);
}

/** How the work spread over the period, stacked by client (or project), against the period before. */
function dashTrend(p, cid, clients, metric) {
  var buckets = dashBuckets(p);
  var groups = cid == null
    ? clients.map(function (c) { return { label: c.name, color: colorOf(c), match: function (e) { return e.clientId === c.id; } }; })
    : S.projects.filter(function (x) { return x.clientId === cid; }).map(function (x) { return { label: x.name, color: colorOf(x), match: function (e) { return e.projectId === x.id; } }; });
  var all = dashEntries(p.start, p.end, cid);
  var series = groups.map(function (g) {
    return { label: g.label, color: g.color, values: buckets.map(function (b) { return dashValue(dashSum(all.filter(function (e) { return g.match(e) && e.date >= b.start && e.date <= b.end; })), metric); }) };
  }).filter(function (s) { return s.values.some(function (v) { return v > 0; }); });
  // The previous period, bucket for bucket (same position in the period).
  var shift = JC.daysBetween(p.prevStart, p.start);
  var prevList = dashEntries(p.prevStart, p.prevEnd, cid);
  var prevTotals = buckets.map(function (b) {
    var a = JC.addDays(b.start, -shift), z = JC.addDays(b.end, -shift);
    return dashValue(dashSum(prevList.filter(function (e) { return e.date >= a && e.date <= z; })), metric);
  });
  if (!series.length && !prevTotals.some(function (v) { return v > 0; })) return dashSection('Trend', null, '<p class="text-xs muted">' + T('No time recorded in this period.') + '</p>');
  var per = { day: 'Per day', week: 'Per week', month: 'Per month' }[p.bucket];
  return dashSection('Trend', per, stackedColumns(buckets, series, metric, prevTotals) +
    legendRow(series.map(function (s) { return { label: s.label, color: s.color }; }).concat([{ label: tr('Previous period'), dashed: true }])));
}

/** Sick days, vacation, public holidays, overtime off and planned days off, over several spans. */
function dashDaysOff(p, cid, clients) {
  var today = JC.todayIso();
  var spans = [['This period', p.start, p.end], ['Previous', p.prevStart, p.prevEnd], ['Last year', p.lastYearStart, p.lastYearEnd], ['Year to date', today.slice(0, 4) + '-01-01', today]];
  var body;
  if (cid != null) {
    var counts = spans.map(function (s) { return dashAbsences(cid, s[1], s[2]); });
    var used = DASH_ABSENCES.filter(function (a) { return counts.some(function (c) { return c[a[0]] > 0; }); });
    if (!used.length) return dashSection('Days off & absences', null, '<p class="text-xs muted">' + T('No sick days, vacation or days off in these periods.') + '</p>');
    var max = Math.max.apply(null, counts.map(function (c) { return c.total; }).concat([1]));
    body = '<div class="space-y-2.5">' + spans.map(function (s, i) {
      var c = counts[i];
      return '<div><div class="flex items-baseline"><span class="flex-1 text-[13px] font-semibold">' + T(s[0]) + '</span><span class="text-[13px] font-bold tabular-nums">' + dashFmtT(c.total === 1 ? '{0} day' : '{0} days', c.total) + '</span></div>' +
        '<div class="flex h-2.5 rounded-full card2 overflow-hidden mt-1" style="width:' + Math.max(c.total ? 4 : 0, c.total / max * 100) + '%">' +
        used.map(function (a) { return c[a[0]] ? '<div style="flex:' + c[a[0]] + ';background:' + DASH_ABSENCE_COLOR[a[0]] + '"></div>' : ''; }).join('') + '</div></div>';
    }).join('') + '</div>' + legendRow(used.map(function (a) { return { label: tr(a[1]), color: DASH_ABSENCE_COLOR[a[0]] }; })) +
      '<div class="border-t border-subtle"></div>' +
      dashTable([''].concat(spans.map(function (s) { return s[0]; })), used.map(function (a) {
        return [{ dot: DASH_ABSENCE_COLOR[a[0]], text: tr(a[1]) }].concat(counts.map(function (c) { return String(c[a[0]] || '–'); }));
      }));
    return dashSection('Days off & absences', 'Days per kind: this period, the one before, the same period last year and the year so far.', body);
  }
  var rows = clients.map(function (c) { return { c: c, now: dashAbsences(c.id, p.start, p.end), before: dashAbsences(c.id, p.prevStart, p.prevEnd) }; })
    .filter(function (r) { return r.now.total || r.before.total; });
  if (!rows.length) return dashSection('Days off & absences', null, '<p class="text-xs muted">' + T('No sick days, vacation or days off in these periods.') + '</p>');
  var used2 = DASH_ABSENCES.filter(function (a) { return rows.some(function (r) { return r.now[a[0]] || r.before[a[0]]; }); });
  var max2 = Math.max.apply(null, rows.map(function (r) { return Math.max(r.now.total, r.before.total); }).concat([1]));
  body = '<div class="space-y-3">' + rows.map(function (r) {
    var bar = function (c, faded) {
      return '<div class="flex h-2 rounded-full overflow-hidden' + (faded ? ' opacity-40' : '') + '" style="width:' + Math.max(c.total ? 4 : 0, c.total / max2 * 100) + '%">' +
        used2.map(function (a) { return c[a[0]] ? '<div style="flex:' + c[a[0]] + ';background:' + DASH_ABSENCE_COLOR[a[0]] + '"></div>' : ''; }).join('') + '</div>';
    };
    return '<button type="button" onclick="' + on(function () { setDash({ clientId: r.c.id }); }) + '" class="block w-full text-start space-y-1"><div class="flex items-baseline gap-2"><span class="w-2 h-2 rounded-full shrink-0" style="background:' + colorOf(r.c) + '"></span><span class="flex-1 min-w-0 truncate text-[13px] font-semibold">' + esc(r.c.name) + '</span>' +
      '<span class="text-xs font-bold tabular-nums">' + r.now.total + ' <span class="muted font-normal">/ ' + r.before.total + '</span></span></div>' + bar(r.now) + bar(r.before, true) + '</button>';
  }).join('') + '</div>' + legendRow(used2.map(function (a) { return { label: tr(a[1]), color: DASH_ABSENCE_COLOR[a[0]] }; }));
  return dashSection('Days off & absences', 'Days this period (top bar) and the period before (faded). Tap a client for more spans.', body);
}

/** Worked against each client's target so far, and planned shifts against recorded time. */
function dashTargets(p, cid, clients) {
  var today = JC.todayIso(), until = p.end < today ? p.end : today;
  var list = (cid ? [JC.client(S, cid)] : clients).filter(Boolean);
  var rows = list.map(function (c) {
    var t = JC.Targets(S, c), target = 0;
    if (p.start <= until) for (var d = p.start; d <= until; d = JC.addDays(d, 1)) target += t.on(d);
    var worked = dashSum(dashEntries(p.start, until, c.id)).min;
    // Sick days, vacation and public holidays count as their day's target, as on the timesheet.
    var credited = 0, seen = {};
    dashEntries(p.start, until, c.id).forEach(function (e) {
      if ((e.dayType === 'sick' || e.dayType === 'vacation' || e.dayType === 'holiday') && !seen[e.date]) { seen[e.date] = 1; credited += t.on(e.date); }
    });
    var cmp = JC.ShiftOps.compare(S, p.start, p.end, Date.now(), c.id);
    return { c: c, target: target, worked: worked, credited: credited, planned: JC.sum(cmp, function (x) { return x.plannedMinutes; }), actual: JC.sum(cmp, function (x) { return x.actualMinutes; }),
      shifts: cmp.length, missed: cmp.filter(function (x) { return x.missed; }).length, late: cmp.filter(function (x) { return (x.lateBy || 0) > 5; }).length };
  }).filter(function (r) { return r.target > 0 || r.worked > 0 || r.shifts > 0; });
  if (!rows.length) return '';
  var signed = function (m) { return (m > 0 ? '+' : m < 0 ? '−' : '±') + JC.formatMinutes(Math.abs(m)); };
  var body = rows.map(function (r, i) {
    var done = r.worked + r.credited;
    var pct = r.target ? Math.round(done / r.target * 100) : null;
    var scale = Math.max(r.target, done, 1);
    var col = pct == null ? colorOf(r.c) : pct >= 100 ? '#10B981' : pct >= 85 ? PAL.amber : PAL.danger;
    var bullet = '<div class="relative h-3 rounded-full card2 mt-1"><div class="absolute inset-y-0 rounded-full" style="inset-inline-start:0;width:' + (done / scale * 100) + '%;background:' + col + ';opacity:.45"></div>' +
      '<div class="absolute inset-y-0 rounded-full" style="inset-inline-start:0;width:' + (r.worked / scale * 100) + '%;background:' + col + '"></div>' +
      (r.target ? '<div class="absolute -top-1 -bottom-1 w-[2px] rounded" style="inset-inline-start:calc(' + (r.target / scale * 100) + '% - 1px);background:var(--text-primary)"></div>' : '') + '</div>';
    return (i ? '<div class="border-t border-subtle"></div>' : '') +
      '<div class="space-y-1.5"><div class="flex items-baseline gap-2"><span class="w-2 h-2 rounded-full shrink-0" style="background:' + colorOf(r.c) + '"></span><span class="flex-1 min-w-0 truncate text-[13px] font-semibold">' + esc(r.c.name) + '</span>' +
      (pct != null ? '<span class="text-[13px] font-bold" style="color:' + col + '">' + pct + '%</span>' : '') + '</div>' +
      (r.target ? bullet + '<p class="text-[11px] muted">' + esc(dashFmtT('Worked {0} of {1} target', dashHours(r.worked), dashHours(r.target)) + (r.credited ? ' · ' + dashFmtT('{0} credited for days off', dashHours(r.credited)) : '') + ' · ' + dashFmtT('Balance {0}', signed(done - r.target))) + '</p>' : '') +
      (r.shifts ? '<div class="grid grid-cols-3 gap-2 pt-0.5">' +
        dashMini('Planned', dashHours(r.planned)) + dashMini('Recorded', dashHours(r.actual)) + dashMini('Difference', signed(r.actual - r.planned), r.actual >= r.planned ? '#10B981' : PAL.danger) + '</div>' +
        '<p class="text-[11px] muted">' + esc([dashFmtT('Shifts: {0}', r.shifts), r.missed ? dashFmtT('{0} with no time recorded', r.missed) : null, r.late ? dashFmtT('{0} started late', r.late) : null].filter(Boolean).join(' · ')) + '</p>' : '') + '</div>';
  }).join('');
  return dashSection('Targets & planned vs actual', 'Worked so far against each client’s target (the dark mark), and planned shifts against recorded time.', body);
}
function dashMini(label, value, color) {
  return '<div class="rounded-xl card2 px-2.5 py-1.5 min-w-0"><p class="text-[10px] muted truncate">' + T(label) + '</p><p class="text-[13px] font-bold tabular-nums truncate"' + (color ? ' style="color:' + color + '"' : '') + '>' + esc(value) + '</p></div>';
}
/** A compact table: first cell may be {dot, text}. */
function dashTable(head, rows) {
  return '<div class="overflow-x-auto -mx-1"><table class="w-full text-xs"><thead><tr>' + head.map(function (h, i) {
    return '<th class="font-semibold muted py-1 px-1 ' + (i ? 'text-end' : 'text-start') + '">' + (h ? T(h) : '') + '</th>';
  }).join('') + '</tr></thead><tbody>' + rows.map(function (r) {
    return '<tr class="border-t border-subtle">' + r.map(function (c, i) {
      if (i === 0 && c && typeof c === 'object') return '<td class="py-1.5 px-1 max-w-[120px]"><span class="flex items-center gap-1.5 min-w-0"><span class="w-2 h-2 rounded-full shrink-0" style="background:' + c.dot + '"></span><span class="truncate font-semibold">' + esc(c.text) + '</span></span></td>';
      return '<td class="py-1.5 px-1 text-end tabular-nums whitespace-nowrap">' + esc(c) + '</td>';
    }).join('') + '</tr>';
  }).join('') + '</tbody></table></div>';
}
/** Fills in a phrase and translates the result. */
function dashFmtT() { return tr(JC.fmt.apply(null, arguments)); }
