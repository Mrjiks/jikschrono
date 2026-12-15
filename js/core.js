/* JiksChrono core: the data model and every rule of the Android app (durations, earnings, the
 * punch timer, shifts and templates, absences, timesheets, holidays, locks, the change log).
 * No DOM here, so the same file runs in the app, in the service worker and in Node tests.
 * The state has the same shape and field names as the Android app's AppData, so a backup made on
 * either phone restores on the other. */
(function (root) {
  'use strict';

  const DAY_MS = 86400000;
  const tr = (s) => (root.I18N ? root.I18N.tr(s) : s);
  const fmt = (key, ...args) => (root.I18N ? root.I18N.format(key, ...args) : args.reduce((o, a, i) => o.split('{' + i + '}').join(a), key));

  // ---- small helpers -------------------------------------------------------------------------

  const pad = (n) => String(n).padStart(2, '0');
  const cp = (o, patch) => Object.assign({}, o, patch);
  const num = (v, fallback) => { const n = Number(v); return Number.isFinite(n) ? n : (fallback || 0); };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sum = (list, fn) => list.reduce((t, x) => t + (fn ? fn(x) : x), 0);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const uniq = (list) => Array.from(new Set(list));

  /** "e_lq3k9x2a7" like the Android app: a prefix, the time in base 36 and a random part. */
  function newId(prefix) {
    const bytes = new Uint8Array(4);
    (root.crypto || globalThis.crypto).getRandomValues(bytes);
    let r = '';
    for (let i = 0; i < bytes.length; i++) r += bytes[i].toString(36);
    return (prefix || 'x') + '_' + Date.now().toString(36) + r.slice(0, 5);
  }

  /** Text for HTML: every user-typed string goes through this before it reaches innerHTML. */
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  const safeColor = (c, fallback) => (/^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : (fallback || '#9CA3AF'));
  const safeId = (id) => (/^[A-Za-z0-9_:.-]{1,80}$/.test(String(id || '')) ? String(id) : null);

  // ---- dates (ISO yyyy-MM-dd strings in the phone's own time zone) --------------------------

  const isoOf = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  function dateOf(iso) {
    const p = String(iso).split('-').map(Number);
    return new Date(p[0], (p[1] || 1) - 1, p[2] || 1, 12, 0, 0, 0);
  }
  const todayIso = (now) => isoOf(new Date(now == null ? Date.now() : now));
  function addDays(iso, n) { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); }
  function addMonths(iso, n) {
    const d = dateOf(iso); const day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(day, daysInMonth(d.getFullYear(), d.getMonth() + 1)));
    return isoOf(d);
  }
  function isValidIso(iso) { return /^\d{4}-\d{2}-\d{2}$/.test(String(iso)) && isoOf(dateOf(iso)) === iso; }
  const parseDate = (iso) => (isValidIso(iso) ? iso : null);
  const daysInMonth = (year, month1) => new Date(year, month1, 0).getDate();
  /** ISO day of the week: 1 = Monday … 7 = Sunday. */
  const dow = (iso) => ((dateOf(iso).getDay() + 6) % 7) + 1;
  const yearOf = (iso) => Number(String(iso).slice(0, 4));
  const monthStart = (iso) => iso.slice(0, 8) + '01';
  const monthEnd = (iso) => iso.slice(0, 8) + pad(daysInMonth(yearOf(iso), Number(iso.slice(5, 7))));
  function daysBetween(a, b) { return Math.round((dateOf(b) - dateOf(a)) / DAY_MS); }
  function eachDay(a, b, fn) { for (let d = a; d <= b; d = addDays(d, 1)) fn(d); }

  function weekStart(iso, s) {
    const back = s && s.weekStartsOnSunday ? dow(iso) % 7 : dow(iso) - 1;
    return addDays(iso, -back);
  }

  /** The dates a range kind covers around [today], inclusive. Kinds as on Android: DAY…CUSTOM. */
  function rangeBounds(kind, today, s, customStart, customEnd) {
    switch (kind) {
      case 'DAY': return { start: today, end: today };
      case 'WEEK': { const w = weekStart(today, s); return { start: w, end: addDays(w, 6) }; }
      case 'MONTH': return { start: monthStart(today), end: monthEnd(today) };
      case 'YEAR': return { start: today.slice(0, 4) + '-01-01', end: today.slice(0, 4) + '-12-31' };
      default: {
        const a = parseDate(customStart) || monthStart(today);
        const b = parseDate(customEnd) || today;
        return b < a ? { start: b, end: a } : { start: a, end: b };
      }
    }
  }

  // ---- times and formatting ------------------------------------------------------------------

  function parseHm(hhmm) {
    const p = String(hhmm || '').split(':');
    if (p.length < 2) return 0;
    return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
  }
  const hmOf = (date) => pad(date.getHours()) + ':' + pad(date.getMinutes());
  const nowHm = () => hmOf(new Date());
  function minToHm(min) { const m = ((Math.round(min) % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  const isHm = (v) => /^\d{2}:\d{2}$/.test(String(v || ''));

  /** Milliseconds for a local date and HH:mm. */
  function localMs(iso, hhmm) {
    const d = dateOf(iso); const m = parseHm(hhmm);
    d.setHours(Math.floor(m / 60) % 24, m % 60, 0, 0);
    return d.getTime();
  }

  function formatMinutes(total) {
    const m = Math.max(0, Math.round(total || 0));
    return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'm';
  }
  function formatClock(totalSecs) {
    const s = Math.max(0, Math.floor(totalSecs));
    return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60);
  }
  function formatMoney(amount, s) {
    const v = num(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return ((s && s.currency) != null ? s.currency : '€') + v;
  }
  const formatRate = (a) => (a % 1 === 0 ? String(Math.trunc(a)) : a.toFixed(2));
  const formatHours = (h) => (h % 1 === 0 ? String(Math.trunc(h)) : h.toFixed(1));
  const formatHoursShort = (m) => (m % 60 === 0 ? Math.floor(m / 60) + 'h' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm');

  /** The app language's locale for day and month names; digits stay 0–9. */
  function locale() {
    const l = root.I18N ? root.I18N.lang() : 'EN';
    return l === 'DE' ? 'de-DE' : l === 'AR' ? 'ar-u-nu-latn' : 'en-US';
  }
  function dtf(opts) { try { return new Intl.DateTimeFormat(locale(), opts); } catch (e) { return new Intl.DateTimeFormat('en-US', opts); } }
  function formatTime(hhmm, s) {
    if (!s || s.timeFormat24h !== false) return hhmm;
    const m = parseHm(hhmm); const h = Math.floor(m / 60) % 24;
    return (h % 12 || 12) + ':' + pad(m % 60) + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  const formatDateLong = (iso) => (isValidIso(iso) ? dtf({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(dateOf(iso)) : iso);
  const formatDateShort = (iso) => (isValidIso(iso) ? dtf({ month: 'short', day: 'numeric', year: 'numeric' }).format(dateOf(iso)) : iso);
  const weekdayShort = (iso) => dtf({ weekday: 'short' }).format(dateOf(iso));
  const weekdayNarrow = (iso) => dtf({ weekday: 'narrow' }).format(dateOf(iso));
  const monthYear = (iso) => { const t = dtf({ month: 'long', year: 'numeric' }).format(dateOf(iso)); return t.charAt(0).toUpperCase() + t.slice(1); };
  const monthName = (iso) => { const t = dtf({ month: 'long' }).format(dateOf(iso)); return t.charAt(0).toUpperCase() + t.slice(1); };
  /** Short day name for ISO day 1..7. */
  const dayName = (d) => weekdayShort(addDays('2024-01-01', d - 1));

  // ---- day types -----------------------------------------------------------------------------

  const DayType = { WORK: 'work', SICK: 'sick', VACATION: 'vacation', HOLIDAY: 'holiday', OVERTIME_OFF: 'overtime_off' };
  DayType.absences = [DayType.SICK, DayType.VACATION, DayType.HOLIDAY, DayType.OVERTIME_OFF];
  const isAbsence = (e) => e.dayType && e.dayType !== DayType.WORK;
  /** Entries from before punch-ins were marked are known by their first history line. */
  const isPunched = (e) => e.punched || String((e.history || [])[0] || '').startsWith('Punched out');
  function dayTypeLabel(t) {
    return ({ work: 'Work', sick: 'Sick', vacation: 'Vacation', holiday: 'Public holiday', overtime_off: 'Overtime off' })[t] || 'Work';
  }

  // ---- durations and earnings ----------------------------------------------------------------

  function spanMinutes(clockIn, clockOut) {
    const a = parseHm(clockIn); let b = parseHm(clockOut);
    if (b < a) b += 1440;
    return b - a;
  }
  const rawMinutes = (e) => Math.max(0, spanMinutes(e.clockIn, e.clockOut) - num(e.breakMinutes));

  function effectiveMinutes(e, s) {
    if (isAbsence(e)) return 0;
    let m = e.useManualDuration ? Math.max(0, num(e.manualDurationMinutes)) : rawMinutes(e);
    const r = num(s && s.roundingMinutes);
    if (r > 0 && m > 0) m = Math.round(m / r) * r;
    return m;
  }

  const byId = (list, id) => (id == null ? null : list.find((x) => x.id === id) || null);
  const client = (d, id) => byId(d.clients, id);
  const project = (d, id) => byId(d.projects, id);
  const defaultClient = (d) => { const c = client(d, d.settings.defaultClientId); return c && !c.archived ? c : null; };
  const clientName = (d, id) => (client(d, id) || {}).name || tr('No client');
  const projectName = (d, id) => (project(d, id) || {}).name || tr('General');
  const minutes = (d, e) => effectiveMinutes(e, d.settings);
  const totalMinutes = (d, list) => sum(list, (e) => minutes(d, e));

  /** The time card's job reset to the default client and its first project, when one is chosen. */
  function withDefaultJob(d) {
    const c = defaultClient(d);
    if (!c || d.timer.isRunning) return d;
    const p = d.projects.find((x) => x.clientId === c.id && !x.archived);
    return cp(d, { timer: cp(d.timer, { clientId: c.id, projectId: p ? p.id : null }) });
  }

  function isBillable(d, clientId, projectId) {
    const p = project(d, projectId), c = client(d, clientId);
    return !((p && p.billingType === 'non-billable') || (c && c.nonBillable));
  }
  function earnings(d, e) {
    if (!isBillable(d, e.clientId, e.projectId)) return 0;
    const mult = e.overtimeEnabled ? (num(e.overtimeMultiplier) > 0 ? num(e.overtimeMultiplier) : 1.5) : 1;
    return minutes(d, e) / 60 * num(e.hourlyRate) * mult;
  }
  const totalEarnings = (d, list) => sum(list, (e) => earnings(d, e));

  /** The project's own rate wins, else the client's. */
  function rateFor(d, clientId, projectId) {
    const p = project(d, projectId);
    if (p && p.rateOverride != null) return num(p.rateOverride);
    const c = client(d, clientId);
    return c ? num(c.hourlyRate) : 0;
  }

  const minimumFor = (r, span) => (r && r.enabled && r.breakMinutes > 0 && span > r.afterMinutes ? r.breakMinutes : 0);
  /** The automatic-break rule for this client and project, or null when none applies. */
  function autoBreakFor(d, clientId, projectId) {
    const p = project(d, projectId);
    let rule;
    if (p && p.autoBreakMode === 'off') rule = null;
    else if (p && p.autoBreakMode === 'custom') rule = p.autoBreak;
    else rule = (client(d, clientId) || {}).autoBreak;
    return rule && rule.enabled && rule.breakMinutes > 0 ? rule : null;
  }
  /** Raises the break to the automatic minimum when the day is long enough (not for hand-set totals). */
  function withAutoBreak(d, e) {
    if (e.useManualDuration) return e;
    const min = minimumFor(autoBreakFor(d, e.clientId, e.projectId), spanMinutes(e.clockIn, e.clockOut));
    return e.breakMinutes < min ? cp(e, { breakMinutes: min }) : e;
  }
  const formatAutoBreak = (r) => r.breakMinutes + ' min after ' + formatHoursShort(r.afterMinutes);

  /** Whether timesheet hours for this client/project come from planned shifts instead of clock-ins. */
  function hoursFromShifts(d, clientId, projectId) {
    const p = project(d, projectId);
    if (p && p.hoursSource === 'shifts') return true;
    if (p && p.hoursSource === 'clock') return false;
    const c = client(d, clientId);
    return !!(c && c.timesheet.hoursFromShifts);
  }

  const inRange = (list, a, b) => list.filter((e) => e.date >= a && e.date <= b);

  // ---- location ------------------------------------------------------------------------------

  const Geo = {
    distanceM(lat1, lon1, lat2, lon2) {
      const rad = (x) => x * Math.PI / 180;
      const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
      return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    },
    dist(g, w) { return Geo.distanceM(g.lat, g.lon, w.lat, w.lon); },
    coords(g) { return g.lat.toFixed(5) + ', ' + g.lon.toFixed(5); },
    label(g) { return Geo.coords(g) + (g.accuracyM > 0 ? ' ±' + Math.round(g.accuracyM) + ' m' : ''); },
    distanceLabel(m) { return m < 1000 ? Math.round(m) + ' m' : m < 100000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 1000) + ' km'; },
    workPlaceFor(d, clientId, projectId) { const p = project(d, projectId); return (p && p.workPlace) || (client(d, clientId) || {}).workPlace || null; },
    isAt(g, w) { return Geo.dist(g, w) <= w.radiusM + Math.min(100, g.accuracyM || 0); },
    mapUrl(g) { return 'https://maps.apple.com/?ll=' + g.lat.toFixed(6) + ',' + g.lon.toFixed(6) + '&q=' + g.lat.toFixed(6) + ',' + g.lon.toFixed(6); },
    /** Coordinates typed or pasted in: "52.52, 13.40", a geo: link or a maps link. */
    parse(text) {
      const n = '(-?\\d{1,3}(?:\\.\\d+)?)';
      const res = [new RegExp('!3d' + n + '!4d' + n), new RegExp('@' + n + ',\\s*' + n), new RegExp('[?&](?:q|query|ll|destination|daddr)=' + n + '(?:,|%2C)\\s*' + n),
        new RegExp('geo:' + n + ',\\s*' + n), new RegExp('^\\s*' + n + '\\s*[,;\\s]\\s*' + n + '\\s*$')];
      const s = String(text || '').trim();
      for (const re of res) {
        const m = re.exec(s); if (!m) continue;
        const lat = Number(m[1]), lon = Number(m[2]);
        if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)) return { lat, lon };
      }
      return null;
    },
  };

  // ---- the change log ------------------------------------------------------------------------

  function stampTime(ms) { const d = new Date(ms); return isoOf(d) + ' ' + hmOf(d); }

  const EditLog = {
    /** What changed from [a] to [b], in words; empty when nothing that matters did. */
    describe(d, a, b) {
      const parts = [];
      const change = (label, x, y) => { if (x !== y) parts.push(label + ' ' + x + ' → ' + y); };
      change('Date', a.date, b.date);
      change('Day type', a.dayType, b.dayType);
      change('Client', clientName(d, a.clientId), clientName(d, b.clientId));
      change('Project', projectName(d, a.projectId), projectName(d, b.projectId));
      if (!isAbsence(b)) {
        change('Clock in', a.clockIn, b.clockIn);
        change('Clock out', a.clockOut, b.clockOut);
        change('Break', a.breakMinutes + 'm', b.breakMinutes + 'm');
        change('Duration', formatMinutes(minutes(d, a)), formatMinutes(minutes(d, b)));
        if (a.hourlyRate !== b.hourlyRate) parts.push('Rate ' + a.hourlyRate + ' → ' + b.hourlyRate);
        if (a.overtimeEnabled !== b.overtimeEnabled) parts.push(b.overtimeEnabled ? 'Overtime on' : 'Overtime off');
      }
      if (a.notes !== b.notes) parts.push('Notes changed');
      b.tags.filter((t) => a.tags.indexOf(t) < 0).forEach((t) => parts.push('Tag ' + t + ' added'));
      a.tags.filter((t) => b.tags.indexOf(t) < 0).forEach((t) => parts.push('Tag ' + t + ' removed'));
      const au = a.attachments.map((x) => x.uri), bu = b.attachments.map((x) => x.uri);
      b.attachments.filter((x) => au.indexOf(x.uri) < 0).forEach((x) => parts.push(x.photo ? 'Photo added' : 'File ' + x.name + ' added'));
      a.attachments.filter((x) => bu.indexOf(x.uri) < 0).forEach((x) => parts.push(x.photo ? 'Photo removed' : 'File ' + x.name + ' removed'));
      return parts.join('; ');
    },
    add(e, change, reason, at, place) {
      if (!String(change || '').trim()) return e;
      return cp(e, { edits: e.edits.concat([{ atMillis: at || Date.now(), change, reason: String(reason || '').trim(), place: place || null }]) });
    },
    withPlace(records, at, place) { return records.map((r) => (r.atMillis === at && !r.place ? cp(r, { place }) : r)); },
    time: stampTime,
    line(r) {
      return stampTime(r.atMillis) + ' · ' + r.change + (r.reason ? ' · Why: ' + r.reason : '') + (r.place ? ' · at ' + Geo.label(r.place) : '');
    },
  };

  // ---- the punch timer: timestamps, never a ticking counter ----------------------------------

  function elapsedMillis(t, now) {
    const live = t.isRunning && !t.isPaused ? Math.max(0, now - t.segmentStartMillis) : 0;
    return Math.max(0, t.accumulatedMillis + live);
  }

  const TimerOps = {
    punchIn(d, now) {
      now = now || Date.now();
      let c = client(d, d.timer.clientId);
      const clientId = c && !c.archived ? c.id : ((d.clients.find((x) => !x.archived) || {}).id || null);
      let p = project(d, d.timer.projectId);
      const projectId = p && p.clientId === clientId && !p.archived ? p.id : ((d.projects.find((x) => x.clientId === clientId && !x.archived) || {}).id || null);
      const started = cp(d, { timer: cp(d.timer, {
        isRunning: true, isPaused: false, clientId, projectId,
        startDate: todayIso(now), clockInTime: hmOf(new Date(now)),
        segmentStartMillis: now, accumulatedMillis: 0, breakMinutes: 0, shiftId: null,
        punchInPlace: null, noLocationReason: '', edits: [], attachments: [],
      }) });
      // A clock-in time picked before punching in means "I started earlier": count from it.
      const chosen = d.timer.clockInTime;
      return chosen ? TimerOps.setClockIn(started, chosen, now) : started;
    },
    withPunchInPlace(d, place, reason) {
      return cp(d, { timer: cp(d.timer, { punchInPlace: place || null, noLocationReason: place ? '' : String(reason || '').trim() }) });
    },
    punchInForShift(d, s, now) {
      const job = cp(d, { timer: cp(d.timer, {
        clientId: s.spec.clientId || d.timer.clientId, projectId: s.spec.projectId, clockInTime: '',
        notes: d.timer.notes || s.spec.title,
      }) });
      const started = TimerOps.punchIn(job, now);
      return cp(started, { timer: cp(started.timer, { shiftId: s.id }) });
    },
    /** Moves the clock-in time and the elapsed time with it; a time later than now means yesterday. */
    setClockIn(d, hm, now) {
      now = now || Date.now();
      const t = d.timer;
      if (!t.isRunning) return cp(d, { timer: cp(t, { clockInTime: hm }) });
      const today = todayIso(now);
      let newStart = localMs(today, hm);
      if (newStart > now) newStart = localMs(addDays(today, -1), hm);
      const oldStart = localMs(parseDate(t.startDate) || today, t.clockInTime || hmOf(new Date(now)));
      const shifted = TimerOps.adjustElapsed(d, oldStart - newStart, now);
      return cp(shifted, { timer: cp(shifted.timer, { clockInTime: hm, startDate: todayIso(newStart) }) });
    },
    togglePause(d, now) {
      now = now || Date.now();
      const t = d.timer;
      if (!t.isRunning) return d;
      return cp(d, { timer: t.isPaused ? cp(t, { isPaused: false, segmentStartMillis: now }) : cp(t, { isPaused: true, accumulatedMillis: elapsedMillis(t, now) }) });
    },
    adjustElapsed(d, deltaMs, now) {
      now = now || Date.now();
      const t = d.timer;
      const current = elapsedMillis(t, now);
      const applied = Math.max(0, current + deltaMs) - current;
      let timer = cp(t, { accumulatedMillis: t.accumulatedMillis + applied });
      if (t.isRunning && t.clockInTime) {
        const newStart = localMs(parseDate(t.startDate) || todayIso(now), t.clockInTime) - applied;
        timer = cp(timer, { clockInTime: hmOf(new Date(newStart)), startDate: todayIso(newStart) });
      }
      return cp(d, { timer });
    },
    breakMinutes(d, now) {
      const elapsed = Math.floor(elapsedMillis(d.timer, now || Date.now()) / 60000);
      return Math.max(d.timer.breakMinutes, minimumFor(autoBreakFor(d, d.timer.clientId, d.timer.projectId), elapsed));
    },
    netMinutes(d, now) {
      return Math.max(0, Math.floor(elapsedMillis(d.timer, now || Date.now()) / 60000) - TimerOps.breakMinutes(d, now));
    },
    /** Ends the session and saves it as an entry: { d, minutes }. */
    punchOut(d, now, place) {
      now = now || Date.now();
      const t = d.timer;
      if (!t.isRunning) return { d, minutes: 0 };
      const net = Math.max(1, TimerOps.netMinutes(d, now));
      const out = hmOf(new Date(now));
      const entry = blankEntry({
        id: newId('e'), date: t.startDate || todayIso(now), clientId: t.clientId || '', projectId: t.projectId || '',
        clockIn: t.clockInTime || out, clockOut: out, breakMinutes: TimerOps.breakMinutes(d, now),
        useManualDuration: true, manualDurationMinutes: net, hourlyRate: rateFor(d, t.clientId, t.projectId),
        overtimeMultiplier: d.settings.defaultOvertimeMultiplier, notes: t.notes || 'Tracked with the time card',
        tags: isBillable(d, t.clientId, t.projectId) ? t.tags.slice() : t.tags.filter((x) => x !== 'Billable'),
        history: ['Punched out at ' + out + ' (' + formatMinutes(net) + ')'],
        shiftId: t.shiftId, punched: true, punchInPlace: t.punchInPlace, punchOutPlace: place || null,
        noLocationReason: t.noLocationReason, edits: t.edits.slice(), attachments: t.attachments.slice(),
      });
      const cleared = cp(t, {
        isRunning: false, isPaused: false, accumulatedMillis: 0, segmentStartMillis: 0, breakMinutes: 0,
        notes: '', clockInTime: '', startDate: '', shiftId: null, punchInPlace: null, noLocationReason: '', edits: [], attachments: [],
      });
      return { d: withDefaultJob(cp(d, { entries: [entry].concat(d.entries), timer: cleared })), minutes: net };
    },
  };

  // ---- public holidays -----------------------------------------------------------------------

  const REGION_NAMES = {
    'DE-BW': 'Baden-Württemberg', 'DE-BY': 'Bayern', 'DE-BE': 'Berlin', 'DE-BB': 'Brandenburg', 'DE-HB': 'Bremen', 'DE-HH': 'Hamburg',
    'DE-HE': 'Hessen', 'DE-MV': 'Mecklenburg-Vorpommern', 'DE-NI': 'Niedersachsen', 'DE-NW': 'Nordrhein-Westfalen', 'DE-RP': 'Rheinland-Pfalz',
    'DE-SL': 'Saarland', 'DE-SN': 'Sachsen', 'DE-ST': 'Sachsen-Anhalt', 'DE-SH': 'Schleswig-Holstein', 'DE-TH': 'Thüringen',
    'AT-1': 'Burgenland', 'AT-2': 'Kärnten', 'AT-3': 'Niederösterreich', 'AT-4': 'Oberösterreich', 'AT-5': 'Salzburg', 'AT-6': 'Steiermark',
    'AT-7': 'Tirol', 'AT-8': 'Vorarlberg', 'AT-9': 'Wien',
  };
  const Holidays = {
    applies(h, region) { return !h.regions.length || h.regions.indexOf(region) >= 0; },
    on(d, iso) {
      const s = d.settings;
      if (!s.autoHolidays || !s.holidayCountry || !isValidIso(iso)) return null;
      const y = d.holidayCache.find((x) => x.country === s.holidayCountry && x.year === yearOf(iso));
      return (y && y.holidays.find((h) => h.date === iso && Holidays.applies(h, s.holidayRegion))) || null;
    },
    inYear(d, year) {
      const s = d.settings;
      const y = d.holidayCache.find((x) => x.country === s.holidayCountry && x.year === year);
      return y ? y.holidays.filter((h) => Holidays.applies(h, s.holidayRegion)).sort((a, b) => (a.date < b.date ? -1 : 1)) : [];
    },
    has(d, year) { return d.holidayCache.some((x) => x.country === d.settings.holidayCountry && x.year === year); },
    regions(d, country) { return uniq([].concat(...d.holidayCache.filter((y) => y.country === country).map((y) => [].concat(...y.holidays.map((h) => h.regions))))).sort(); },
    store(d, year) { return cp(d, { holidayCache: d.holidayCache.filter((y) => !(y.country === year.country && y.year === year.year)).concat([year]) }); },
    name(h, english) { return english || !h.localName ? h.name : h.localName; },
    regionName(code) { return REGION_NAMES[code] || code; },
    /** Reads the Nager.Date answer: only "Public" holidays count. */
    parse(country, year, list) {
      const out = [];
      (list || []).forEach((o) => {
        const types = o.types || [];
        if (types.length && types.indexOf('Public') < 0) return;
        const h = { date: String(o.date), name: String(o.name || ''), localName: String(o.localName || ''), regions: (o.counties || []).map(String) };
        if (!out.some((x) => x.date === h.date && same(x.regions, h.regions))) out.push(h);
      });
      return { country, year, holidays: out };
    },
  };

  // ---- locks ---------------------------------------------------------------------------------

  const Locks = {
    isLocked(d, date) { const u = d.settings.lockedUntil; return !!u && !!date && date <= u; },
    /** True when going from [a] to [b] changes something locked (or loosens the locks). */
    needsUnlock(a, b) {
      const so = a.settings, sn = b.settings;
      if (so.appLock && !sn.appLock) return true;
      if (so.appLock && sn.lockAfterSeconds > so.lockAfterSeconds) return true;
      const until = so.lockedUntil;
      if (!until) return false;
      if (!sn.lockedUntil || sn.lockedUntil < until) return true;
      const locked = (date) => !!date && date <= until;
      const unplaced = (e) => JSON.stringify(cp(e, { punchOutPlace: null, edits: e.edits.map((r) => cp(r, { place: null })) }));
      if (a.entries !== b.entries) {
        const before = new Map(a.entries.map((e) => [e.id, e])), after = new Map(b.entries.map((e) => [e.id, e]));
        const punchOut = a.timer.isRunning && !b.timer.isRunning;
        for (const [id, e] of before) {
          const n = after.get(id);
          if ((!n || unplaced(n) !== unplaced(e)) && (locked(e.date) || (n && locked(n.date)))) return true;
        }
        for (const [id, n] of after) if (!before.has(id) && locked(n.date) && !punchOut) return true;
      }
      if (a.shifts !== b.shifts) {
        const before = new Map(a.shifts.map((s) => [s.id, s])), after = new Map(b.shifts.map((s) => [s.id, s]));
        for (const [id, s] of before) {
          const n = after.get(id);
          if ((!n || !same(n, s)) && (locked(s.date) || (n && locked(n.date)))) return true;
        }
        for (const [id, n] of after) if (!before.has(id) && locked(n.date)) return true;
      }
      return false;
    },
  };

  // ---- client rate changes -------------------------------------------------------------------

  const RateOps = {
    overriding(d, clientId) { return d.projects.filter((p) => p.clientId === clientId && p.rateOverride != null); },
    withClient(d, c, clear) {
      return cp(d, {
        clients: d.clients.map((x) => (x.id === c.id ? c : x)),
        projects: !clear ? d.projects : d.projects.map((p) => (p.clientId === c.id && p.rateOverride != null ? cp(p, { rateOverride: null }) : p)),
      });
    },
    entriesToUpdate(d, c, clear, from) {
      const after = RateOps.withClient(d, c, clear);
      return d.entries.filter((e) => e.clientId === c.id && e.date >= from && !Locks.isLocked(d, e.date) && e.hourlyRate !== rateFor(after, e.clientId, e.projectId));
    },
    apply(d, c, clear, from, now) {
      const after = RateOps.withClient(d, c, clear);
      if (from == null) return after;
      const ids = new Set(RateOps.entriesToUpdate(d, c, clear, from).map((e) => e.id));
      if (!ids.size) return after;
      return cp(after, { entries: after.entries.map((e) => {
        if (!ids.has(e.id)) return e;
        const rate = rateFor(after, e.clientId, e.projectId);
        return EditLog.add(cp(e, { hourlyRate: rate }), 'Hourly rate ' + e.hourlyRate.toFixed(2) + ' → ' + rate.toFixed(2), 'Client rate changed', now);
      }) });
    },
  };

  // ---- shifts --------------------------------------------------------------------------------

  const SHIFT_ENTRY = 'shift_';
  const REPEAT_AHEAD_MONTHS = 12;

  const ShiftOps = {
    SHIFT_ENTRY,
    reminderChoices: [0, 15, 30, 45, 60, 90, 120, 180, 1440],
    applyTemplateEdit(d, t, today) {
      return cp(d, { shifts: d.shifts.map((s) => (s.templateId === t.id && s.date >= today ? cp(s, { spec: t.spec }) : s)) });
    },
    templateUse(d, id, today) {
      const from = d.shifts.filter((s) => s.templateId === id);
      const removed = from.filter((s) => s.fromRepeat && s.date >= today).length;
      return { kept: from.length - removed, removed, used: from.length > 0 };
    },
    absenceOn(d, date, clientId) {
      return d.entries.find((e) => isAbsence(e) && e.date === date && (clientId == null || !e.clientId || e.clientId === clientId)) || null;
    },
    absenceFor(d, s) { return ShiftOps.absenceOn(d, s.date, s.spec.clientId); },
    isOff(d, s) { return !!ShiftOps.absenceFor(d, s); },
    /** One client's (and optionally one project's) shifts, templates and time. */
    scope(d, clientId, projectId) {
      if (clientId == null) return cp(d, { shifts: [], shiftTemplates: [], entries: [] });
      const inScope = (c, p) => c === clientId && (projectId == null || p === projectId);
      return cp(d, {
        shifts: d.shifts.filter((s) => inScope(s.spec.clientId, s.spec.projectId)),
        shiftTemplates: d.shiftTemplates.filter((t) => t.spec.clientId === clientId && (projectId == null || t.spec.projectId == null || t.spec.projectId === projectId)),
        entries: d.entries.filter((e) => e.clientId === clientId && (projectId == null || isAbsence(e) || e.projectId === projectId)),
      });
    },
    sameJob(s, e) { return e.clientId === s.spec.clientId && (s.spec.projectId == null || e.projectId === s.spec.projectId); },
    fromTemplate(t, date) { return { id: newId('s'), date, templateId: t.id, spec: cp(t.spec, {}), notes: '', fromRepeat: false }; },
    repeatDates(t, until, after) {
      const out = [];
      if (!(t.repeatWeeks > 0) || !parseDate(t.repeatFrom)) return out;
      for (let x = t.repeatFrom; x <= until; x = addDays(x, 7 * t.repeatWeeks)) if (!after || x > after) out.push(x);
      return out;
    },
    applyRepeat(d, t, today) {
      const kept = d.shifts.filter((s) => !(s.templateId === t.id && s.fromRepeat && s.date >= today));
      if (!(t.repeatWeeks > 0) || !parseDate(t.repeatFrom)) {
        return cp(d, { shifts: kept, shiftTemplates: d.shiftTemplates.map((x) => (x.id === t.id ? cp(t, { repeatedUntil: '' }) : x)) });
      }
      const until = addMonths(today, REPEAT_AHEAD_MONTHS);
      const have = new Set(kept.filter((s) => s.templateId === t.id).map((s) => s.date));
      const added = ShiftOps.repeatDates(t, until).filter((x) => !have.has(x)).map((x) => cp(ShiftOps.fromTemplate(t, x), { fromRepeat: true }));
      return cp(d, { shifts: kept.concat(added), shiftTemplates: d.shiftTemplates.map((x) => (x.id === t.id ? cp(t, { repeatedUntil: until }) : x)) });
    },
    extendRepeats(d, today) {
      const until = addMonths(today, REPEAT_AHEAD_MONTHS);
      let out = d;
      d.shiftTemplates.filter((t) => t.repeatWeeks > 0).forEach((t) => {
        if (!parseDate(t.repeatFrom) || !parseDate(t.repeatedUntil) || t.repeatedUntil >= until) return;
        const added = ShiftOps.repeatDates(t, until, t.repeatedUntil).map((x) => cp(ShiftOps.fromTemplate(t, x), { fromRepeat: true }));
        out = cp(out, { shifts: out.shifts.concat(added), shiftTemplates: out.shiftTemplates.map((x) => (x.id === t.id ? cp(x, { repeatedUntil: until }) : x)) });
      });
      return out;
    },
    dayOffDates(d, clientId) { return new Set(d.shifts.filter((s) => s.spec.dayOff && s.spec.clientId === clientId).map((s) => s.date)); },
    absenceEntry(d, date, type, clientId) {
      const ts = (client(d, clientId) || {}).timesheet || defaultTimesheet();
      const p = d.projects.find((x) => x.clientId === clientId && !x.archived);
      return blankEntry({
        id: newId('e'), date, clientId, projectId: p ? p.id : '', clockIn: ts.usualStart, clockOut: ts.usualEnd, breakMinutes: 0,
        hourlyRate: rateFor(d, clientId, p && p.id), dayType: type, history: ['Marked on the shift calendar'], tags: [],
      });
    },
    toggleAbsence(d, date, type, clientId) {
      const ex = d.entries.find((e) => isAbsence(e) && e.date === date && e.clientId === clientId);
      if (!ex) return cp(d, { entries: [ShiftOps.absenceEntry(d, date, type, clientId)].concat(d.entries) });
      if (ex.dayType === type) return cp(d, { entries: d.entries.filter((e) => e !== ex) });
      return cp(d, { entries: d.entries.map((e) => (e.id === ex.id ? cp(e, { dayType: type }) : e)) });
    },
    setAbsence(d, date, type, clientId, on) {
      const ex = d.entries.find((e) => isAbsence(e) && e.date === date && e.clientId === clientId);
      if (on && (!ex || ex.dayType !== type)) return ShiftOps.toggleAbsence(d, date, type, clientId);
      if (!on && ex && ex.dayType === type) return cp(d, { entries: d.entries.filter((e) => e !== ex) });
      return d;
    },
    setShift(d, t, date, on) {
      const has = d.shifts.some((s) => s.date === date && s.templateId === t.id);
      return has !== on ? ShiftOps.toggle(d, t, date) : d;
    },
    fillAbsence(d, a, b, type, clientId) {
      const work = ((client(d, clientId) || {}).timesheet || defaultTimesheet()).workDays;
      let out = d;
      eachDay(a < b ? a : b, a < b ? b : a, (day) => {
        if (work.indexOf(dow(day)) < 0) return;
        const ex = out.entries.find((e) => isAbsence(e) && e.date === day && e.clientId === clientId);
        if (!ex || ex.dayType !== type) out = ShiftOps.toggleAbsence(out, day, type, clientId);
      });
      return out;
    },
    shiftsOn(d, date) { return d.shifts.filter((s) => s.date === date).sort((a, b) => ((a.spec.allDay ? '' : a.spec.start) < (b.spec.allDay ? '' : b.spec.start) ? -1 : 1)); },
    toggle(d, t, date) {
      const ex = d.shifts.find((s) => s.date === date && s.templateId === t.id);
      return ex ? cp(d, { shifts: d.shifts.filter((s) => s !== ex) }) : cp(d, { shifts: d.shifts.concat([ShiftOps.fromTemplate(t, date)]) });
    },
    clearDay(d, date, clientId, projectId) {
      const s = ShiftOps.scope(d, clientId, projectId);
      const shiftIds = new Set(s.shifts.filter((x) => x.date === date).map((x) => x.id));
      const entryIds = new Set(s.entries.filter((e) => e.date === date && isAbsence(e)).map((e) => e.id));
      return cp(d, { shifts: d.shifts.filter((x) => !shiftIds.has(x.id)), entries: d.entries.filter((e) => !entryIds.has(e.id)) });
    },
    /** Clock-in entries plus planned shifts for clients/projects whose hours come from shifts. */
    workEntries(d, clientId, counts, autoRaised) {
      const fromShifts = d.shifts.filter((s) => {
        const c = s.spec.clientId;
        return c && (clientId == null || c === clientId) && !s.spec.allDay && !s.spec.dayOff && client(d, c) &&
          hoursFromShifts(d, c, s.spec.projectId) && !ShiftOps.isOff(d, s) && counts(s);
      }).map((s) => {
        const id = SHIFT_ENTRY + s.id;
        const brk = ShiftOps.breakFor(d, s);
        if (autoRaised && brk > sum(s.spec.breaks)) autoRaised.add(id);
        return blankEntry({
          id, date: s.date, clientId: s.spec.clientId, projectId: s.spec.projectId || '', clockIn: s.spec.start, clockOut: s.spec.end,
          breakMinutes: brk, hourlyRate: rateFor(d, s.spec.clientId, s.spec.projectId),
          notes: [s.spec.title, s.notes].map((x) => String(x || '').trim()).filter(Boolean).join(' – '), tags: [],
        });
      });
      const days = new Set(fromShifts.map((e) => e.clientId + '|' + e.date));
      return d.entries.filter((e) => (clientId == null || e.clientId === clientId) &&
        (isAbsence(e) || !days.has(e.clientId + '|' + e.date) || !hoursFromShifts(d, e.clientId, e.projectId))).concat(fromShifts);
    },
    workedSoFar(d, clientId, now) {
      now = now || Date.now();
      return ShiftOps.workEntries(d, clientId == null ? null : clientId, (s) => ShiftOps.endMs(s) <= now);
    },
    shiftIdOf(e) { return String(e.id).startsWith(SHIFT_ENTRY) ? e.id.slice(SHIFT_ENTRY.length) : null; },
    ownEntries(d, clientId, projectId) { return d.entries.filter((e) => e.clientId === clientId && (projectId == null || e.projectId === projectId)); },
    holdings(d, clientId, projectId) {
      if (clientId == null) return { entries: 0, shifts: 0, templates: 0, isEmpty: true };
      const s = ShiftOps.scope(d, clientId, projectId);
      const templates = projectId == null ? s.shiftTemplates : s.shiftTemplates.filter((t) => t.spec.projectId === projectId);
      const h = { entries: ShiftOps.ownEntries(d, clientId, projectId).length, shifts: s.shifts.length, templates: templates.length };
      h.isEmpty = h.entries + h.shifts + h.templates === 0;
      return h;
    },
    deleteAll(d, clientId, projectId) {
      if (clientId == null) return d;
      const s = ShiftOps.scope(d, clientId, projectId);
      const shiftIds = new Set(s.shifts.map((x) => x.id));
      const tIds = new Set((projectId == null ? s.shiftTemplates : s.shiftTemplates.filter((t) => t.spec.projectId === projectId)).map((t) => t.id));
      const eIds = new Set(ShiftOps.ownEntries(d, clientId, projectId).map((e) => e.id));
      return cp(d, { shifts: d.shifts.filter((x) => !shiftIds.has(x.id)), shiftTemplates: d.shiftTemplates.filter((t) => !tIds.has(t.id)), entries: d.entries.filter((e) => !eIds.has(e.id)) });
    },
    startMs(s) { return s.spec.allDay ? localMs(s.date, '00:00') : localMs(s.date, s.spec.start); },
    endMs(s) {
      const start = ShiftOps.startMs(s);
      if (s.spec.allDay) return localMs(addDays(s.date, 1), '00:00');
      return start + spanMinutes(s.spec.start, s.spec.end) * 60000;
    },
    plannedMinutes(spec) { return spec.allDay ? 0 : Math.max(0, spanMinutes(spec.start, spec.end) - sum(spec.breaks)); },
    isLogged(d, s) {
      return d.entries.some((e) => e.shiftId === s.id) ||
        (s.spec.clientId != null && d.entries.some((e) => !isAbsence(e) && !e.shiftId && e.date === s.date && ShiftOps.sameJob(s, e)));
    },
    /** The shift the time card shows: today's (unrecorded first), or else the next one ahead. */
    timeCardShift(d, now, clientId) {
      const usable = d.shifts.filter((s) => !s.spec.allDay && !s.spec.dayOff && s.spec.clientId && client(d, s.spec.clientId) && (clientId == null || s.spec.clientId === clientId));
      const day = todayIso(now);
      const today = usable.filter((s) => s.date === day).sort((a, b) => (a.spec.start < b.spec.start ? -1 : 1));
      const open = today.find((s) => !ShiftOps.isLogged(d, s) && !ShiftOps.isOff(d, s));
      if (open) return open;
      if (today.length) return today[0];
      const ahead = usable.filter((s) => s.date > day && !ShiftOps.isOff(d, s)).sort((a, b) => (a.date + a.spec.start < b.date + b.spec.start ? -1 : 1));
      return ahead[0] || null;
    },
    recordedEntry(d, s) {
      return d.entries.find((e) => e.shiftId === s.id) || d.entries.find((e) => !isAbsence(e) && !e.shiftId && e.date === s.date && ShiftOps.sameJob(s, e)) || null;
    },
    breakFor(d, s) {
      return Math.max(sum(s.spec.breaks), minimumFor(autoBreakFor(d, s.spec.clientId, s.spec.projectId), spanMinutes(s.spec.start, s.spec.end)));
    },
    unloggedPast(d, now) {
      return d.shifts.filter((s) => !s.spec.allDay && s.spec.clientId && client(d, s.spec.clientId) && !ShiftOps.isOff(d, s))
        .filter((s) => ShiftOps.endMs(s) <= now && !ShiftOps.isLogged(d, s))
        .sort((a, b) => ShiftOps.endMs(a) - ShiftOps.endMs(b));
    },
    entryFor(d, s) {
      const clientId = s.spec.clientId || '';
      const projectId = (s.spec.projectId && project(d, s.spec.projectId) ? s.spec.projectId : ((d.projects.find((p) => p.clientId === clientId && !p.archived) || {}).id)) || '';
      return blankEntry({
        id: newId('e'), date: s.date, clientId, projectId, clockIn: s.spec.start, clockOut: s.spec.end, breakMinutes: ShiftOps.breakFor(d, s),
        hourlyRate: rateFor(d, clientId, projectId), overtimeMultiplier: d.settings.defaultOvertimeMultiplier,
        notes: [s.spec.title, s.notes].map((x) => String(x || '').trim()).filter(Boolean).join(' – '),
        tags: isBillable(d, clientId, projectId) ? ['Billable'] : [], history: ['Logged from the planned shift'], shiftId: s.id,
      });
    },
    logShifts(d, ids) {
      const set = new Set(ids);
      const add = d.shifts.filter((s) => set.has(s.id) && !s.spec.allDay && s.spec.clientId && !ShiftOps.isLogged(d, s) && !ShiftOps.isOff(d, s)).map((s) => ShiftOps.entryFor(d, s));
      return cp(d, { entries: add.concat(d.entries) });
    },
    sessionShift(d) {
      const t = d.timer;
      if (!t.isRunning) return null;
      return d.shifts.find((s) => s.id === t.shiftId) ||
        d.shifts.filter((s) => !s.spec.allDay && s.date === t.startDate && s.spec.clientId && s.spec.clientId === t.clientId).sort((a, b) => (a.spec.start < b.spec.start ? -1 : 1))[0] || null;
    },
    /** Planned against recorded time for shifts in the range that have ended. */
    compare(d, start, end, now, clientId) {
      const shifts = d.shifts.filter((s) => !s.spec.allDay && s.spec.clientId && (clientId == null || s.spec.clientId === clientId) && !ShiftOps.isOff(d, s))
        .filter((s) => s.date >= start && s.date <= end && ShiftOps.endMs(s) <= now)
        .sort((a, b) => (a.date + a.spec.start < b.date + b.spec.start ? -1 : 1));
      const linked = {};
      d.entries.filter((e) => !isAbsence(e) && e.shiftId).forEach((e) => { (linked[e.shiftId] = linked[e.shiftId] || []).push(e); });
      const first = new Set();
      return shifts.map((s) => {
        const own = (linked[s.id] || []).slice();
        const key = s.date + '|' + s.spec.clientId + '|' + s.spec.projectId;
        if (!first.has(key)) { first.add(key); own.push(...d.entries.filter((e) => !isAbsence(e) && !e.shiftId && e.date === s.date && ShiftOps.sameJob(s, e))); }
        const planned = ShiftOps.plannedMinutes(s.spec), actual = sum(own, (e) => minutes(d, e));
        const startHm = own.length ? own.map((e) => e.clockIn).sort()[0] : null;
        return { shift: s, plannedMinutes: planned, actualMinutes: actual, actualStart: startHm,
          difference: actual - planned, missed: actual === 0, lateBy: startHm == null ? null : parseHm(startHm) - parseHm(s.spec.start) };
      });
    },
    whenText(s, now) {
      const start = ShiftOps.startMs(s), end = ShiftOps.endMs(s);
      const today = todayIso(now);
      const time = s.spec.allDay ? tr('All day') : s.spec.start;
      if (now >= start && now < end) return s.spec.allDay ? tr('Today, all day') : fmt('Now, until {0}', s.spec.end);
      if (now >= end && s.date === today) return fmt('Today, ended at {0}', s.spec.end);
      if (s.date === today) return fmt('Today, in {0}', formatMinutes(Math.max(1, Math.round((start - now) / 60000))));
      if (s.date === addDays(today, 1)) return fmt('Tomorrow at {0}', time);
      return formatDateLong(s.date) + ' · ' + time;
    },
    reminderLabel(m) {
      if (m <= 0) return 'At start';
      if (m % 1440 === 0) return m / 1440 + (m / 1440 > 1 ? ' days before' : ' day before');
      if (m >= 60 && m % 60 === 0) return m / 60 + ' h before';
      if (m > 60) return Math.floor(m / 60) + ' h ' + (m % 60) + ' min before';
      return m + ' min before';
    },
    timeLabel(spec) { return spec.allDay ? 'All day' : spec.start + ' – ' + spec.end; },
  };

  // ---- the monthly timesheet -----------------------------------------------------------------

  /** A client's target per day: its hours on its work days, or its planned shifts once they begin. */
  function Targets(d, c) {
    const ts = c.timesheet;
    const byDate = {};
    d.shifts.filter((s) => s.spec.clientId === c.id).forEach((s) => { (byDate[s.date] = byDate[s.date] || []).push(s); });
    const keys = Object.keys(byDate).sort();
    const rosterStart = ts.targetFromShifts && keys.length ? keys[0] : null;
    return {
      on(date) {
        if (rosterStart == null || date < rosterStart) return ts.workDays.indexOf(dow(date)) >= 0 ? ts.dailyTargetMinutes : 0;
        return sum(byDate[date] || [], (s) => (s.spec.allDay || s.spec.dayOff ? ts.dailyTargetMinutes : ShiftOps.plannedMinutes(s.spec)));
      },
    };
  }

  const NOTE = { AUTO_BREAK: 'AUTO_BREAK', SICK: 'SICK', VACATION: 'VACATION', HOLIDAY: 'HOLIDAY', OVERTIME_OFF: 'OVERTIME_OFF' };

  function autoBreakApplied(d, e) {
    if (e.useManualDuration) return false;
    const min = minimumFor(autoBreakFor(d, e.clientId, e.projectId), spanMinutes(e.clockIn, e.clockOut));
    return min > 0 && e.breakMinutes === min;
  }

  /** Every calendar day of the range for one client: target, worked, balance, notes and vacation. */
  function buildTimesheet(d, today, now) {
    today = today || todayIso();
    now = now || Date.now();
    const prefs = d.export;
    const { start, end } = rangeBounds(prefs.range, today, d.settings, prefs.customStart, prefs.customEnd);
    let c = client(d, prefs.timesheetClientId);
    if (!c) {
      let best = null, most = -1;
      d.clients.forEach((x) => { const n = d.entries.filter((e) => e.clientId === x.id && e.date >= start && e.date <= end).length; if (n > most) { most = n; best = x; } });
      c = best || normalizeClient({ id: 'none', name: '' });
    }
    const ts = c.timesheet;
    const autoRaised = new Set();
    const own = ShiftOps.workEntries(d, c.id, (s) => s.date <= today, autoRaised);
    const byDate = {};
    own.forEach((e) => { (byDate[e.date] = byDate[e.date] || []).push(e); });
    const daysOff = ShiftOps.dayOffDates(d, c.id);
    const targets = Targets(d, c);

    function dayOf(date, running) {
      const list = byDate[date] || [];
      const work = list.filter((e) => !isAbsence(e)).sort((a, b) => (a.clockIn < b.clockIn ? -1 : 1));
      const dayOff = daysOff.has(date);
      const absences = dayOff ? [] : list.filter(isAbsence);
      const tgt = targets.on(date);
      const notes = [];
      if (dayOff) notes.push(NOTE.OVERTIME_OFF);
      let credited = 0;
      absences.forEach((a) => {
        if (a.dayType === 'sick') { notes.push(NOTE.SICK); credited += tgt; }
        else if (a.dayType === 'vacation') { notes.push(NOTE.VACATION); credited += tgt; }
        else if (a.dayType === 'holiday') { notes.push(NOTE.HOLIDAY); credited += tgt; }
        else if (a.dayType === 'overtime_off') notes.push(NOTE.OVERTIME_OFF);
      });
      const holiday = dayOff || absences.length ? null : Holidays.on(d, date);
      if (holiday && tgt > 0) { notes.push(NOTE.HOLIDAY); credited += tgt; }
      credited = Math.min(credited, Math.max(0, tgt));
      if (work.some((e) => (String(e.id).startsWith(SHIFT_ENTRY) ? autoRaised.has(e.id) : autoBreakApplied(d, e)))) notes.unshift(NOTE.AUTO_BREAK);
      const worked = sum(work, (e) => minutes(d, e));
      const texts = (holiday ? [Holidays.name(holiday, prefs.language === 'EN')] : [])
        .concat(prefs.includeNotes ? uniq(work.concat(absences).map((e) => e.notes.trim()).filter(Boolean)) : []);
      const placed = work.find((e) => e.punchInPlace);
      let location = '';
      if (placed) {
        const g = placed.punchInPlace, wp = Geo.workPlaceFor(d, placed.clientId, placed.projectId);
        location = wp && wp.address && Geo.isAt(g, wp) ? wp.address : Geo.coords(g);
      }
      const day = {
        date, clockIn: work.length ? work[0].clockIn : null, clockOut: work.length ? work[work.length - 1].clockOut : null,
        breakMinutes: sum(work, (e) => e.breakMinutes), workedMinutes: worked, creditedMinutes: credited, targetMinutes: tgt,
        notes, text: texts.join('; '), location,
      };
      day.totalMinutes = day.workedMinutes + day.creditedMinutes;
      day.dayBalance = day.totalMinutes - day.targetMinutes;
      day.hasTime = day.clockIn != null;
      day.isWeekendLike = day.targetMinutes === 0 && !day.hasTime && day.creditedMinutes === 0;
      day.runningBalance = running + day.dayBalance;
      return day;
    }

    const dates = own.map((e) => e.date).filter(isValidIso).sort();
    const from = parseDate(ts.openingBalanceDate) || dates[0] || start;
    let opening = ts.openingBalanceMinutes;
    for (let x = from; x < start; x = addDays(x, 1)) opening += dayOf(x, 0).dayBalance;
    const days = [];
    let running = opening;
    eachDay(start, end, (date) => {
      let row = dayOf(date, running);
      if (date < from) row = cp(row, { runningBalance: running });
      running = row.runningBalance;
      days.push(row);
    });

    const year = yearOf(end);
    const inYear = (type) => uniq(own.filter((e) => e.dayType === type && e.date.startsWith(year + '-') && !daysOff.has(e.date)).map((e) => e.date)).length;
    const elsewhere = ts.vacationTakenYear === year ? ts.vacationTakenBefore : 0;
    const vacation = { year, entitlement: ts.vacationDaysPerYear, carryOver: ts.vacationCarryOver, taken: inYear('vacation') + elsewhere };
    vacation.total = vacation.entitlement + vacation.carryOver;
    vacation.remaining = vacation.total - vacation.taken;

    const credited = (n) => sum(days.filter((x) => x.notes.indexOf(n) >= 0), (x) => x.creditedMinutes);
    const count = (n) => days.filter((x) => x.notes.indexOf(n) >= 0).length;
    const sheet = {
      client: c, employer: ts.employerName || c.name, person: (c.employeeName || '').trim() || d.settings.yourName,
      start, end, language: prefs.language, days, openingBalance: opening, vacation, sickDaysInYear: inYear('sick'), generatedAt: now,
      showLocations: prefs.includeLocations, showChanges: prefs.includeEditLog,
      columns: Columns.sheetChosen(prefs).map((x) => x.id),
      records: !prefs.includeLocations && !prefs.includeEditLog ? [] : own
        .filter((e) => e.date >= start && e.date <= end && !isAbsence(e))
        .filter((e) => (prefs.includeLocations && (e.punchInPlace || e.punchOutPlace || e.noLocationReason || e.attachments.some((a) => a.photo))) || (prefs.includeEditLog && e.edits.length))
        .sort((a, b) => (a.date + a.clockIn < b.date + b.clockIn ? -1 : 1))
        .map((e) => ({ entry: e, work: Geo.workPlaceFor(d, e.clientId, e.projectId) })),
    };
    if (!sheet.columns.length) sheet.columns = Columns.sheet.map((x) => x.id);
    sheet.recorded = sum(days, (x) => x.workedMinutes);
    sheet.holidayMinutes = credited(NOTE.HOLIDAY); sheet.holidayDays = count(NOTE.HOLIDAY);
    sheet.sickMinutes = credited(NOTE.SICK); sheet.sickDays = count(NOTE.SICK);
    sheet.vacationMinutes = credited(NOTE.VACATION); sheet.vacationDays = count(NOTE.VACATION);
    sheet.totalWorked = sum(days, (x) => x.totalMinutes);
    sheet.totalTarget = sum(days, (x) => x.targetMinutes);
    sheet.difference = sheet.totalWorked - sheet.totalTarget;
    sheet.closingBalance = opening + sheet.difference;
    return sheet;
  }

  // ---- export columns and filters ------------------------------------------------------------

  const col = (id, title) => ({ id, title });
  const LOCATION_IDS = ['inPlace', 'inAccuracy', 'distance', 'outPlace', 'noLocation', 'fake', 'photos'];
  const Columns = {
    table: [col('date', 'Date'), col('client', 'Client'), col('project', 'Project'), col('clockIn', 'Clock in'), col('clockOut', 'Clock out'),
      col('duration', 'Duration'), col('decimal', 'Decimal hours'), col('break', 'Break (min)'), col('rate', 'Hourly rate'), col('overtime', 'Overtime'),
      col('earnings', 'Earnings'), col('notes', 'Notes'), col('inPlace', 'Punch-in location'), col('inAccuracy', 'Punch-in accuracy (m)'),
      col('distance', 'Distance from work location (m)'), col('outPlace', 'Punch-out location'), col('noLocation', 'No location reason'),
      col('fake', 'Fake location'), col('photos', 'Photos'), col('changes', 'Changes'), col('changeLog', 'Change log')],
    sheet: [col('date', 'Date'), col('times', 'Start – End'), col('break', 'Break'), col('worked', 'Worked'), col('target', 'Target'),
      col('day', 'Day +/−'), col('balance', 'Balance'), col('note', 'Note'), col('location', 'Punch-in location')],
    tableFormats: ['CSV', 'XLSX', 'PDF', 'TXT'],
    defaultTableHidden: LOCATION_IDS.concat(['changes', 'changeLog']),
    ordered(all, stored) {
      const first = uniq(stored || []).map((id) => all.find((c) => c.id === id)).filter(Boolean);
      return first.concat(all.filter((c) => first.indexOf(c) < 0));
    },
    tableHidden(p) {
      if (p.tableHidden) return p.tableHidden;
      const h = [];
      if (!p.includeBreaks) h.push('break');
      if (!p.includeEarnings) h.push('rate', 'overtime', 'earnings');
      if (!p.includeNotes) h.push('notes');
      if (!p.includeLocations) h.push(...LOCATION_IDS);
      if (!p.includeEditLog) h.push('changes', 'changeLog');
      return h;
    },
    tableOrder(p) { return Columns.ordered(Columns.table, p.tableColumns); },
    sheetOrder(p) { return Columns.ordered(Columns.sheet, p.sheetColumns); },
    tableChosen(p) { const h = Columns.tableHidden(p); return Columns.tableOrder(p).filter((c) => h.indexOf(c.id) < 0); },
    sheetChosen(p) { return Columns.sheetOrder(p).filter((c) => p.sheetHidden.indexOf(c.id) < 0); },
  };

  const ExportFilter = {
    hasProjects(d, cid) { return d.projects.some((p) => p.clientId === cid); },
    isClientOn(d, cid) { return d.export.excludedClientIds.indexOf(cid) < 0 && ExportFilter.hasProjects(d, cid); },
    isProjectOn(p, pid) { return p.excludedProjectIds.indexOf(pid) < 0; },
    visibleProjects(d) { return d.projects.filter((p) => ExportFilter.isClientOn(d, p.clientId)); },
    toggleClient(d, cid) {
      const p = d.export;
      if (!ExportFilter.hasProjects(d, cid)) return p;
      if (ExportFilter.isClientOn(d, cid)) return cp(p, { excludedClientIds: uniq(p.excludedClientIds.concat([cid])) });
      const own = d.projects.filter((x) => x.clientId === cid).map((x) => x.id);
      return cp(p, { excludedClientIds: p.excludedClientIds.filter((x) => x !== cid), excludedProjectIds: p.excludedProjectIds.filter((x) => own.indexOf(x) < 0) });
    },
    setAllClients(d, on) { return on ? cp(d.export, { excludedClientIds: [], excludedProjectIds: [] }) : cp(d.export, { excludedClientIds: d.clients.map((c) => c.id) }); },
    toggleProject(d, pid) {
      const p = d.export;
      return cp(p, { excludedProjectIds: ExportFilter.isProjectOn(p, pid) ? p.excludedProjectIds.concat([pid]) : p.excludedProjectIds.filter((x) => x !== pid) });
    },
    setAllVisibleProjects(d, on) {
      const ids = ExportFilter.visibleProjects(d).map((p) => p.id), p = d.export;
      return cp(p, { excludedProjectIds: on ? p.excludedProjectIds.filter((x) => ids.indexOf(x) < 0) : uniq(p.excludedProjectIds.concat(ids)) });
    },
    clientsWithoutProject(d) {
      return d.clients.filter((c) => ExportFilter.isClientOn(d, c.id) && !d.projects.some((p) => p.clientId === c.id && ExportFilter.isProjectOn(d.export, p.id)));
    },
    emptyReason(d, r) {
      const missing = ExportFilter.clientsWithoutProject(d);
      if (missing.length) return fmt('Select at least one project for {0}, or untick the client.', missing.map((c) => c.name).join(', '));
      if (r.entries.length) return null;
      if (!d.clients.length) return tr('Add a client and log some time to build a report.');
      if (!d.clients.some((c) => ExportFilter.hasProjects(d, c.id))) return tr('Add a project to a client to build a report.');
      if (!d.clients.some((c) => ExportFilter.isClientOn(d, c.id))) return tr('No clients are selected. Pick at least one client below.');
      const vis = ExportFilter.visibleProjects(d);
      if (vis.length && !vis.some((p) => ExportFilter.isProjectOn(d.export, p.id))) return tr('All projects of the selected clients are switched off. Pick at least one project below.');
      return fmt('No time logged in {0} for the selected clients and projects. Try a wider range.', r.periodLabel);
    },
  };

  // ---- search --------------------------------------------------------------------------------

  const EntrySearch = {
    text(d, e, labels) {
      const parts = [clientName(d, e.clientId), projectName(d, e.projectId), e.notes, e.dayType.replace('_', ' ')]
        .concat(e.tags, e.tags.map((t) => '#' + t), labels || []);
      if (!isAbsence(e)) parts.push(e.clockIn, e.clockOut, formatTime(e.clockIn, d.settings), formatTime(e.clockOut, d.settings));
      if (isValidIso(e.date)) {
        const [y, m, dd] = e.date.split('-');
        const D = String(+dd), M = String(+m);
        parts.push(e.date, dd + '.' + m + '.' + y, D + '.' + M + '.' + y, dd + '.' + m + '.' + y.slice(2), dd + '/' + m + '/' + y, D + '/' + M + '/' + y,
          m + '/' + dd + '/' + y, M + '/' + D + '/' + y, dd + '-' + m + '-' + y, y + '/' + m + '/' + dd);
        const dt = dateOf(e.date);
        uniq(['en-US', locale()]).forEach((loc) => {
          const f = (o) => { try { return new Intl.DateTimeFormat(loc, o).format(dt); } catch (x) { return ''; } };
          const day = f({ weekday: 'long' }), dayS = f({ weekday: 'short' }), mon = f({ month: 'long' }), monS = f({ month: 'short' });
          parts.push(day + ' ' + dayS, mon + ' ' + D + ' ' + y, monS + ' ' + D + ' ' + y, D + ' ' + mon + ' ' + y, D + '. ' + mon + ' ' + y, D + ' ' + monS + ' ' + y, D + '. ' + monS + ' ' + y);
        });
        parts.push(formatDateLong(e.date));
      }
      return parts.filter((x) => String(x || '').trim()).join('\n').toLowerCase();
    },
    matches(d, e, query, labels) {
      const words = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.length) return true;
      const text = EntrySearch.text(d, e, labels);
      return words.every((w) => text.indexOf(w.replace(/,+$/, '')) >= 0);
    },
  };

  // ---- reminders: get-ready alerts, punch in/out and target reached --------------------------

  const PunchPlan = {
    IN_BEFORE: 5, IN_LATE: 10, OUT_BEFORE: 5, OUT_LATE: 15,
    remindersOn(d, c, today) {
      if (c.archived) return false;
      if (c.timesheet.punchReminders != null) return c.timesheet.punchReminders;
      const since = addDays(today, -30);
      return d.entries.some((e) => e.clientId === c.id && !isAbsence(e) && e.date >= since) ||
        d.shifts.some((s) => s.spec.clientId === c.id && !s.spec.dayOff && !s.spec.allDay && s.date >= today);
    },
    windows(d, date, today) {
      const out = [];
      d.clients.filter((c) => PunchPlan.remindersOn(d, c, today)).forEach((c) => {
        if (ShiftOps.dayOffDates(d, c.id).has(date) || ShiftOps.absenceOn(d, date, c.id) || Holidays.on(d, date)) return;
        const shifts = d.shifts.filter((s) => s.date === date && s.spec.clientId === c.id && !s.spec.allDay && !s.spec.dayOff && !ShiftOps.isOff(d, s));
        if (shifts.length) {
          shifts.forEach((s) => out.push({ clientId: c.id, projectId: s.spec.projectId, date, start: ShiftOps.startMs(s), end: ShiftOps.endMs(s), shiftId: s.id, title: s.spec.title, remindOut: s.spec.clockOutReminder }));
        } else {
          const t = c.timesheet;
          if (t.hoursFromShifts || t.targetFromShifts || t.workDays.indexOf(dow(date)) < 0) return;
          const span = spanMinutes(t.usualStart, t.usualEnd);
          if (span <= 0) return;
          const start = localMs(date, t.usualStart);
          out.push({ clientId: c.id, projectId: null, date, start, end: start + span * 60000, shiftId: null, title: '', remindOut: true });
        }
      });
      return out;
    },
    worked(d, w) {
      if (w.shiftId) { const s = d.shifts.find((x) => x.id === w.shiftId); if (s) return ShiftOps.isLogged(d, s); }
      return d.entries.some((e) => e.clientId === w.clientId && !isAbsence(e) && e.date === w.date);
    },
    targetLeft(d, c, now) {
      const today = todayIso(now);
      const target = Targets(d, c).on(today);
      if (target <= 0) return null;
      const done = sum(ShiftOps.workedSoFar(d, c.id, now).filter((e) => e.date === today && !isAbsence(e)), (e) => minutes(d, e));
      const live = d.timer.isRunning && d.timer.clientId === c.id ? TimerOps.netMinutes(d, now) : 0;
      return target - done - live;
    },
  };

  /**
   * Every reminder due in the next 35 days, soonest first, as the Android app gives them: get-ready
   * alerts before shifts, punch-out at a session's shift end, punch in/out around work windows, and
   * when today's target is reached. The text stays on the phone; only the times go to the server.
   */
  function reminderPlan(d, now) {
    const plan = [];
    const today = todayIso(now);
    const horizon = now + 35 * DAY_MS;
    const name = (id) => clientName(d, id);
    d.shifts.filter((s) => !ShiftOps.isOff(d, s) && !s.spec.dayOff).forEach((s) => {
      const start = ShiftOps.startMs(s);
      if (start > horizon + DAY_MS) return;
      const title = s.spec.title || tr('Shift');
      const body = [tr(ShiftOps.timeLabel(s.spec)), s.spec.clientId ? name(s.spec.clientId) : '', s.spec.location].filter(Boolean).join(' · ');
      uniq(s.spec.reminders).forEach((m) => {
        const at = start - m * 60000;
        if (at > now && at <= horizon) plan.push({ at, tag: 'shift-' + s.id + '-' + m, title: m === 0 ? fmt('{0} starts now', title) : fmt('{0}: {1}', title, tr(ShiftOps.reminderLabel(m))), body, tab: 'shifts' });
      });
    });
    const sess = ShiftOps.sessionShift(d);
    if (sess && sess.spec.clockOutReminder) {
      const end = ShiftOps.endMs(sess);
      if (end > now) plan.push({ at: end, tag: 'out-' + sess.id, title: tr('Time to punch out'), body: fmt('{0} ended at {1}', sess.spec.title || tr('Shift'), sess.spec.end), tab: 'timecard' });
    }
    // Punch in and out around today's and tomorrow's work windows.
    const s = d.settings;
    [today, addDays(today, 1)].forEach((date) => PunchPlan.windows(d, date, today).forEach((w) => {
      const who = name(w.clientId) + (w.title ? ' · ' + w.title : '');
      const running = d.timer.isRunning && d.timer.clientId === w.clientId;
      const worked = PunchPlan.worked(d, w);
      if (s.remindPunchIn && !running && !worked) {
        plan.push({ at: w.start - PunchPlan.IN_BEFORE * 60000, tag: 'in-soon-' + w.clientId + '-' + (w.shiftId || 'usual') + '-' + date, title: tr('Punch in soon'), body: fmt('{0} starts at {1}', who, hmOf(new Date(w.start))), tab: 'timecard', ifNotRunning: w.clientId });
        plan.push({ at: w.start + PunchPlan.IN_LATE * 60000, tag: 'in-late-' + w.clientId + '-' + (w.shiftId || 'usual') + '-' + date, title: tr('Did you forget to punch in?'), body: fmt('{0} started at {1}', who, hmOf(new Date(w.start))), tab: 'timecard', ifNotRunning: w.clientId });
      }
      if (s.remindPunchOut && w.remindOut && running) {
        plan.push({ at: w.end - PunchPlan.OUT_BEFORE * 60000, tag: 'out-soon-' + w.clientId + '-' + date, title: tr('Punch out soon'), body: fmt('{0} ends at {1}', who, hmOf(new Date(w.end))), tab: 'timecard', ifRunning: w.clientId });
        plan.push({ at: w.end + PunchPlan.OUT_LATE * 60000, tag: 'out-late-' + w.clientId + '-' + date, title: tr('Still clocked in'), body: fmt('{0} ended at {1}', who, hmOf(new Date(w.end))), tab: 'timecard', ifRunning: w.clientId });
      }
    }));
    // Daily target reached for the running session's client.
    const t = d.timer;
    if (t.isRunning && !t.isPaused && s.remindTarget) {
      const c = client(d, t.clientId);
      const left = c ? PunchPlan.targetLeft(d, c, now) : null;
      if (left != null && left > 0) plan.push({ at: now + left * 60000, tag: 'target-' + t.clientId + '-' + today, title: tr('Daily target reached'), body: fmt('You have worked your target for {0} today.', c.name), tab: 'timecard', ifRunning: t.clientId });
    }
    return plan.filter((r) => r.at > now && r.at <= horizon).sort((a, b) => a.at - b.at).slice(0, 200);
  }

  /** The reminders a push should show: due within the last 20 minutes (or the next one) and not shown yet. */
  function dueReminders(plan, shownTags, now) {
    const shown = shownTags || {};
    return (plan || []).filter((r) => r.at <= now + 60000 && r.at > now - 20 * 60000 && !shown[r.tag + '@' + r.at]);
  }

  // ---- the state: same shape as the Android app ---------------------------------------------

  const defaultAutoBreak = (enabled) => ({ enabled: !!enabled, afterMinutes: 300, breakMinutes: 15 });
  function defaultTimesheet() {
    return {
      employerName: '', dailyTargetMinutes: 480, workDays: [1, 2, 3, 4, 5], openingBalanceMinutes: 0, openingBalanceDate: '',
      vacationDaysPerYear: 30, vacationCarryOver: 0, vacationTakenBefore: 0, vacationTakenYear: 0,
      hoursFromShifts: false, targetFromShifts: false, punchReminders: null, usualStart: '09:00', usualEnd: '17:00',
    };
  }
  const DEFAULT_SETTINGS = {
    darkMode: true, accentHex: '#B8F226', currency: '€', timeFormat24h: true, dailyTargetHours: 8, weeklyTargetHours: 40,
    defaultBreakMinutes: 30, defaultOvertimeMultiplier: 1.5, weekStartsOnSunday: false, roundingMinutes: 0, yourName: '',
    autoHolidays: false, holidayCountry: '', holidayRegion: '', appLanguage: 'EN', startTab: 'OVERVIEW', defaultClientId: null,
    remindPunchIn: true, remindPunchOut: true, remindTarget: true, appLock: false, lockAfterSeconds: 60, lockedUntil: '',
    lockOnExport: false, remindNearby: true,
  };
  const DEFAULT_TIMER = {
    isRunning: false, isPaused: false, clientId: null, projectId: null, startDate: '', clockInTime: '', segmentStartMillis: 0,
    accumulatedMillis: 0, breakMinutes: 0, notes: '', tags: ['Billable'], shiftId: null, punchInPlace: null, noLocationReason: '',
    edits: [], attachments: [],
  };
  const DEFAULT_EXPORT = {
    range: 'MONTH', customStart: '', customEnd: '', format: 'XLSX', excludedClientIds: [], excludedProjectIds: [],
    includeEarnings: true, includeBreaks: true, includeNotes: true, includeLocations: false, includeEditLog: false,
    breakdownByProject: true, tableColumns: [], tableHidden: null, sheetColumns: [], sheetHidden: [], timesheetClientId: null, language: 'EN',
  };
  const DEFAULT_SPEC = {
    title: '', icon: 'sunrise', color: '#F472B6', allDay: false, start: '09:00', end: '17:00', breaks: [], reminders: [60],
    clockOutReminder: true, clientId: null, projectId: null, location: '', dayOff: false,
  };
  const RANGES = ['DAY', 'WEEK', 'MONTH', 'YEAR', 'CUSTOM'];
  const FORMATS = ['CSV', 'XLSX', 'PDF', 'PPTX', 'TXT', 'PNG', 'TIMESHEET'];
  const LANGS = ['EN', 'DE', 'AR'];
  const TABS = ['OVERVIEW', 'PROJECTS', 'SHIFTS', 'TIMECARD', 'TIMESHEETS', 'REPORTS'];

  function emptyState() {
    return {
      settings: cp(DEFAULT_SETTINGS, {}), timer: cp(DEFAULT_TIMER, { tags: ['Billable'], edits: [], attachments: [] }),
      clients: [], projects: [], entries: [], export: normalizeExport({}), shiftTemplates: [], shifts: [], holidayCache: [],
      reminders: { enabled: false, key: '', endpoint: '', lastSync: 0, lastError: '' },
    };
  }

  // Reading a backup or stored state: every value checked, anything unknown dropped.
  const str = (v, max, fallback) => (v == null ? (fallback || '') : String(v).slice(0, max || 500));
  const bool = (v, fallback) => (typeof v === 'boolean' ? v : !!fallback);
  const strList = (v, max) => (Array.isArray(v) ? v.map((x) => String(x).slice(0, 80)).slice(0, max || 200) : []);
  const idList = (v) => (Array.isArray(v) ? v.map(safeId).filter(Boolean) : []);
  const hm = (v, fb) => (isHm(v) ? v : fb);
  const iso = (v) => (isValidIso(v) ? v : '');
  const oneOf = (v, list, fb) => (list.indexOf(v) >= 0 ? v : fb);

  function geo(g) {
    if (!g || typeof g !== 'object' || !Number.isFinite(Number(g.lat)) || !Number.isFinite(Number(g.lon))) return null;
    return { lat: num(g.lat), lon: num(g.lon), accuracyM: Math.max(0, num(g.accuracyM)), atMillis: num(g.atMillis), mock: !!g.mock };
  }
  function workPlace(w) {
    if (!w || typeof w !== 'object' || !Number.isFinite(Number(w.lat)) || !Number.isFinite(Number(w.lon))) return null;
    return { lat: num(w.lat), lon: num(w.lon), radiusM: clamp(Math.round(num(w.radiusM, 150)), 25, 5000), address: str(w.address, 300) };
  }
  function autoBreak(a, enabledDefault) {
    const b = a && typeof a === 'object' ? a : {};
    return { enabled: bool(b.enabled, enabledDefault), afterMinutes: clamp(Math.round(num(b.afterMinutes, 300)), 0, 1440), breakMinutes: clamp(Math.round(num(b.breakMinutes, 15)), 0, 240) };
  }
  function edits(list) {
    return (Array.isArray(list) ? list : []).map((r) => (r && typeof r === 'object' ? { atMillis: num(r.atMillis), change: str(r.change, 1000), reason: str(r.reason, 1000), place: geo(r.place) } : null)).filter(Boolean).slice(-300);
  }
  function attachments(list) {
    return (Array.isArray(list) ? list : []).map((a) => {
      if (!a || typeof a !== 'object') return null;
      // Files live in the app's own storage under "pwa:<id>"; others came from another phone and have no file here.
      const id = safeId(a.id) || (String(a.uri || '').startsWith('pwa:') ? safeId(String(a.uri).slice(4)) : null);
      return { id: id || null, name: str(a.name, 160, 'file'), uri: id ? 'pwa:' + id : str(a.uri, 600), type: str(a.type, 100), size: num(a.size),
        photo: !!a.photo, takenAtMillis: num(a.takenAtMillis), place: geo(a.place) };
    }).filter(Boolean).slice(0, 50);
  }
  function normalizeTimesheet(t) {
    const x = t && typeof t === 'object' ? t : {};
    const dt = defaultTimesheet();
    return {
      employerName: str(x.employerName, 160), dailyTargetMinutes: clamp(Math.round(num(x.dailyTargetMinutes, dt.dailyTargetMinutes)), 0, 1440),
      workDays: Array.isArray(x.workDays) ? uniq(x.workDays.map(Number).filter((n) => n >= 1 && n <= 7)).sort() : dt.workDays,
      openingBalanceMinutes: Math.round(num(x.openingBalanceMinutes)), openingBalanceDate: iso(x.openingBalanceDate),
      vacationDaysPerYear: Math.max(0, num(x.vacationDaysPerYear, 30)), vacationCarryOver: Math.max(0, num(x.vacationCarryOver)),
      vacationTakenBefore: Math.max(0, num(x.vacationTakenBefore)), vacationTakenYear: Math.round(num(x.vacationTakenYear)),
      hoursFromShifts: !!x.hoursFromShifts, targetFromShifts: !!x.targetFromShifts,
      punchReminders: typeof x.punchReminders === 'boolean' ? x.punchReminders : null,
      usualStart: hm(x.usualStart, '09:00'), usualEnd: hm(x.usualEnd, '17:00'),
    };
  }
  function normalizeClient(c) {
    return {
      id: safeId(c.id), name: str(c.name, 120, 'Client'), color: safeColor(c.color, '#22D3EE'), hourlyRate: Math.max(0, num(c.hourlyRate, 75)),
      nonBillable: !!c.nonBillable, billingPeriod: str(c.billingPeriod, 40, 'Monthly (1st)'), notes: str(c.notes, 2000), archived: !!c.archived,
      autoBreak: autoBreak(c.autoBreak, false), timesheet: normalizeTimesheet(c.timesheet), workPlace: workPlace(c.workPlace), employeeName: str(c.employeeName, 120),
    };
  }
  function normalizeProject(p) {
    return {
      id: safeId(p.id), clientId: safeId(p.clientId), name: str(p.name, 120, 'Project'), color: safeColor(p.color, '#B8F226'),
      billingType: p.billingType === 'non-billable' ? 'non-billable' : 'hourly',
      rateOverride: p.rateOverride == null || p.rateOverride === '' ? null : Math.max(0, num(p.rateOverride)),
      targetHours: Math.max(0, num(p.targetHours, 40)), active: p.active !== false, archived: !!p.archived,
      autoBreakMode: oneOf(p.autoBreakMode, ['client', 'off', 'custom'], 'client'), autoBreak: autoBreak(p.autoBreak, true),
      hoursSource: oneOf(p.hoursSource, ['client', 'clock', 'shifts'], 'client'), workPlace: workPlace(p.workPlace),
    };
  }
  function blankEntry(e) {
    return Object.assign({
      id: newId('e'), date: todayIso(), clientId: '', projectId: '', clockIn: '09:00', clockOut: '17:00', breakMinutes: 30,
      useManualDuration: false, manualDurationMinutes: 0, hourlyRate: 0, overtimeEnabled: false, overtimeMultiplier: 1.5,
      notes: '', tags: [], attachments: [], history: [], dayType: 'work', shiftId: null, punched: false,
      punchInPlace: null, punchOutPlace: null, noLocationReason: '', edits: [],
    }, e);
  }
  function normalizeEntry(e) {
    return blankEntry({
      id: safeId(e.id), date: e.date, clientId: safeId(e.clientId) || '', projectId: safeId(e.projectId) || '',
      clockIn: hm(e.clockIn, '09:00'), clockOut: hm(e.clockOut, '17:00'), breakMinutes: Math.max(0, Math.round(num(e.breakMinutes))),
      useManualDuration: !!e.useManualDuration, manualDurationMinutes: Math.max(0, Math.round(num(e.manualDurationMinutes))),
      hourlyRate: Math.max(0, num(e.hourlyRate)), overtimeEnabled: !!e.overtimeEnabled, overtimeMultiplier: num(e.overtimeMultiplier, 1.5) || 1.5,
      notes: str(e.notes, 5000), tags: strList(e.tags, 20), attachments: attachments(e.attachments), history: strList(e.history, 100).map((h) => h),
      dayType: oneOf(e.dayType, ['work', 'sick', 'vacation', 'holiday', 'overtime_off'], 'work'), shiftId: safeId(e.shiftId),
      punched: !!e.punched, punchInPlace: geo(e.punchInPlace), punchOutPlace: geo(e.punchOutPlace), noLocationReason: str(e.noLocationReason, 500), edits: edits(e.edits),
    });
  }
  function normalizeSpec(sp) {
    const x = sp && typeof sp === 'object' ? sp : {};
    // Old iPhone shifts had one break length; Android keeps a list of breaks.
    const breaks = Array.isArray(x.breaks) ? x.breaks : (num(x.breakMinutes) > 0 ? [num(x.breakMinutes)] : []);
    return {
      title: str(x.title, 80), icon: str(x.icon, 20, 'sunrise'), color: safeColor(x.color, '#F472B6'), allDay: !!x.allDay,
      start: hm(x.start, '09:00'), end: hm(x.end, '17:00'), breaks: breaks.map((b) => clamp(Math.round(num(b)), 0, 600)).filter((b) => b > 0).slice(0, 8),
      reminders: uniq((Array.isArray(x.reminders) ? x.reminders : [60]).map(Number).filter((m) => Number.isFinite(m) && m >= 0 && m <= 10080)).slice(0, 8),
      clockOutReminder: x.clockOutReminder !== false, clientId: safeId(x.clientId), projectId: safeId(x.projectId), location: str(x.location, 200), dayOff: !!x.dayOff,
    };
  }
  function normalizeExport(p) {
    const x = p && typeof p === 'object' ? p : {};
    return {
      range: oneOf(String(x.range || '').toUpperCase(), RANGES, 'MONTH'), customStart: iso(x.customStart), customEnd: iso(x.customEnd),
      format: oneOf(String(x.format || '').toUpperCase(), FORMATS, 'XLSX'), excludedClientIds: idList(x.excludedClientIds), excludedProjectIds: idList(x.excludedProjectIds),
      includeEarnings: bool(x.includeEarnings, true), includeBreaks: bool(x.includeBreaks, true), includeNotes: bool(x.includeNotes, true),
      includeLocations: !!x.includeLocations, includeEditLog: !!x.includeEditLog, breakdownByProject: bool(x.breakdownByProject, true),
      tableColumns: strList(x.tableColumns, 40), tableHidden: Array.isArray(x.tableHidden) ? strList(x.tableHidden, 40) : null,
      sheetColumns: strList(x.sheetColumns, 20), sheetHidden: strList(x.sheetHidden, 20), timesheetClientId: safeId(x.timesheetClientId),
      language: oneOf(x.language, LANGS, 'EN'),
    };
  }

  /** Fills gaps and drops anything malformed, so a restored backup (from either phone) can't break the app. */
  function normalize(raw) {
    const s = emptyState();
    if (!raw || typeof raw !== 'object') return s;
    const rs = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    Object.keys(DEFAULT_SETTINGS).forEach((k) => {
      const want = DEFAULT_SETTINGS[k], v = rs[k];
      if (v !== undefined && (want === null || typeof v === typeof want)) s.settings[k] = v;
    });
    const st = s.settings;
    st.accentHex = safeColor(st.accentHex, '#B8F226');
    st.currency = String(st.currency).slice(0, 4);
    st.appLanguage = oneOf(st.appLanguage, LANGS, 'EN');
    st.startTab = oneOf(String(st.startTab).toUpperCase(), TABS, 'OVERVIEW');
    st.defaultClientId = safeId(rs.defaultClientId);
    st.lockedUntil = iso(st.lockedUntil);
    st.lockAfterSeconds = clamp(Math.round(num(st.lockAfterSeconds, 60)), 0, 86400);
    st.roundingMinutes = clamp(Math.round(num(st.roundingMinutes)), 0, 60);

    s.clients = (raw.clients || []).filter((c) => c && safeId(c.id)).map(normalizeClient);
    s.projects = (raw.projects || []).filter((p) => p && safeId(p.id) && safeId(p.clientId)).map(normalizeProject);
    s.entries = (raw.entries || []).filter((e) => e && safeId(e.id) && isValidIso(e.date)).map(normalizeEntry);
    s.shiftTemplates = (raw.shiftTemplates || []).filter((t) => t && safeId(t.id)).map((t) => ({
      id: t.id, spec: normalizeSpec(t.spec), repeatWeeks: clamp(Math.round(num(t.repeatWeeks)), 0, 8), repeatFrom: iso(t.repeatFrom), repeatedUntil: iso(t.repeatedUntil),
    }));
    s.shifts = (raw.shifts || []).filter((x) => x && safeId(x.id) && isValidIso(x.date)).map((x) => ({
      id: x.id, date: x.date, templateId: safeId(x.templateId), spec: normalizeSpec(x.spec), notes: str(x.notes, 2000), fromRepeat: !!x.fromRepeat,
    }));
    s.holidayCache = (raw.holidayCache || []).filter((y) => y && /^[A-Z]{2}$/.test(y.country) && Number.isInteger(y.year)).map((y) => ({
      country: y.country, year: y.year,
      holidays: (y.holidays || []).filter((h) => h && isValidIso(h.date)).map((h) => ({ date: h.date, name: str(h.name, 160), localName: str(h.localName, 160), regions: strList(h.regions, 60) })),
    }));
    s.export = normalizeExport(raw.export);

    const t = raw.timer && typeof raw.timer === 'object' ? raw.timer : {};
    s.timer = {
      isRunning: !!t.isRunning, isPaused: !!t.isPaused, clientId: safeId(t.clientId), projectId: safeId(t.projectId),
      startDate: iso(t.startDate), clockInTime: isHm(t.clockInTime) ? t.clockInTime : '', segmentStartMillis: num(t.segmentStartMillis),
      accumulatedMillis: num(t.accumulatedMillis), breakMinutes: Math.max(0, Math.round(num(t.breakMinutes))), notes: str(t.notes, 5000),
      tags: Array.isArray(t.tags) ? strList(t.tags, 20) : ['Billable'], shiftId: safeId(t.shiftId), punchInPlace: geo(t.punchInPlace),
      noLocationReason: str(t.noLocationReason, 500), edits: edits(t.edits), attachments: attachments(t.attachments),
    };
    if (s.timer.isRunning && (!s.timer.startDate || !s.timer.clockInTime)) s.timer = cp(DEFAULT_TIMER, { tags: ['Billable'], edits: [], attachments: [] });

    const r = raw.reminders || {};
    s.reminders = { enabled: !!r.enabled, key: str(r.key, 40), endpoint: str(r.endpoint, 1000), lastSync: num(r.lastSync), lastError: str(r.lastError, 200) };
    // Clients saved before the employee name existed get "Your name" from Settings.
    if (st.yourName) s.clients = s.clients.map((c) => (c.employeeName ? c : cp(c, { employeeName: st.yourName.trim() })));
    return s;
  }

  /** The Android app's demo clients and entries, dated relative to today. */
  function sampleData(base, now) {
    const today = todayIso(now);
    const C = (id, name, color, rate, nb, period, notes) => normalizeClient({ id, name, color, hourlyRate: rate, nonBillable: nb, billingPeriod: period, notes });
    const clients = [
      C('c1', 'Acme Corporation', '#A78BFA', 75, false, 'Monthly (1st)', 'Enterprise SaaS design & mobile revamp'),
      C('c2', 'Vertex Lab', '#60A5FA', 80, false, 'Bi-weekly', 'API architecture & strategy retainer'),
      C('c3', 'Stark & Co.', '#FB923C', 60, false, 'Monthly (1st)', 'Brand identity & marketing assets'),
      C('c4', 'Personal / Internal', '#9CA3AF', 0, true, 'Weekly', 'Admin, bookkeeping & skill building'),
    ];
    const P = (id, cid, name, color, o) => normalizeProject(Object.assign({ id, clientId: cid, name, color }, o));
    const projects = [
      P('p1', 'c1', 'UI/UX Redesign', '#B8F226', { targetHours: 60, active: true }),
      P('p2', 'c1', 'Mobile App Development', '#A78BFA', { rateOverride: 75, targetHours: 40, active: false }),
      P('p3', 'c2', 'Backend API Integration', '#60A5FA', { targetHours: 50, active: false }),
      P('p4', 'c2', 'Consulting & Strategy', '#38BDF8', { rateOverride: 95, targetHours: 20, active: false }),
      P('p5', 'c3', 'Brand Identity', '#FB923C', { targetHours: 25, active: false }),
      P('p6', 'c4', 'Admin & Learning', '#9CA3AF', { billingType: 'non-billable', rateOverride: 0, targetHours: 15, active: false }),
    ];
    const E = (id, off, c, p, a, b, brk, rate, notes, tags, manual, ot, history) => blankEntry({
      id, date: addDays(today, -off), clientId: c, projectId: p, clockIn: a, clockOut: b, breakMinutes: brk,
      useManualDuration: manual != null, manualDurationMinutes: manual || 0, hourlyRate: rate, overtimeEnabled: !!ot,
      overtimeMultiplier: 1.5, notes, tags, history: history || ['Logged with the time card'],
    });
    const entries = [
      E('s1', 2, 'c1', 'p1', '08:30', '17:15', 115, 65, 'Sprint 3 wireframes review & client presentation. Clock-in adjusted after a delayed remote meeting.',
        ['Billable', 'Design', 'Client Meeting'], 469, true, ['Created entry (6h 50m)', 'Adjusted total manually to 7h 49m & enabled 1.5x OT']),
      E('s2', 3, 'c2', 'p3', '06:49', '17:55', 0, 80, 'OAuth2 token refresh flow & PostgreSQL indexing optimization.', ['Billable', 'Backend']),
      E('s3', 7, 'c1', 'p2', '08:00', '18:50', 30, 75, 'Offline sync queue & dark mode token implementation.', ['Billable', 'Mobile']),
      E('s4', 9, 'c3', 'p5', '08:30', '19:18', 30, 60, 'Typography hierarchy and brand guidelines deck.', ['Billable', 'Branding']),
      E('s5', 10, 'c4', 'p6', '09:00', '17:27', 30, 0, 'Monthly tax prep, invoicing & Jetpack Compose architecture study.', ['Internal', 'Admin'], null, false, ['Logged manually']),
      E('s6', 14, 'c1', 'p1', '09:00', '18:00', 45, 75, 'Interactive component library & prototype handoff.', ['Billable', 'Design']),
      E('s7', 20, 'c2', 'p4', '10:00', '18:30', 30, 95, 'Q1 technical roadmap workshop with stakeholders.', ['Billable', 'Strategy']),
      E('s8', 26, 'c1', 'p2', '08:30', '17:30', 30, 75, 'Biometric authentication & local storage encryption.', ['Billable', 'Mobile']),
      E('s9', 32, 'c3', 'p5', '09:00', '16:45', 30, 60, 'Logo vector refinement and social media kit.', ['Billable', 'Branding']),
    ];
    const keep = (list, mine) => list.filter((x) => !mine.some((m) => m.id === x.id));
    return cp(base, {
      clients: clients.concat(keep(base.clients, clients)),
      projects: projects.concat(keep(base.projects, projects)),
      entries: entries.concat(keep(base.entries, entries)).sort((a, b) => (a.date < b.date ? 1 : -1)),
      timer: base.timer.isRunning ? base.timer : cp(base.timer, { clientId: 'c1', projectId: 'p1' }),
    });
  }

  // ---- timesheet words, in the timesheet's own language --------------------------------------

  function TSText(lang) {
    const t = (en, de, ar) => (lang === 'DE' ? de : lang === 'AR' ? ar : en);
    const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const date = (iso) => { const [y, m, d] = iso.split('-'); return lang === 'DE' ? d + '.' + m + '.' + y : lang === 'AR' ? d + '/' + m + '/' + y : d + ' ' + MON_EN[+m - 1] + ' ' + y; };
    const hours = (m) => { const a = Math.abs(Math.round(m)); const s = pad(Math.floor(a / 60)) + ':' + pad(a % 60); return m < 0 ? '−' + s : s; };
    const dec = (s) => (lang === 'DE' ? s.replace('.', ',') : s);
    const weekdays = t(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'], ['الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد']);
    return {
      lang, rtl: lang === 'AR',
      title: t('Timesheet', 'Stundennachweis', 'كشف ساعات العمل'),
      col: {
        date: t('Date', 'Datum', 'التاريخ'), times: t('Start – End', 'Beginn – Ende', 'البداية – النهاية'), break: t('Break', 'Pause', 'الاستراحة'),
        worked: t('Worked', 'Arbeitszeit', 'وقت العمل'), target: t('Target', 'Sollzeit', 'المطلوب'), day: t('Day +/−', 'Tagessaldo', 'رصيد اليوم'),
        balance: t('Balance', 'Saldo', 'الرصيد'), note: t('Note', 'Hinweis', 'ملاحظة'), location: t('Punch-in location', 'Standort beim Einstempeln', 'موقع تسجيل الدخول'),
      },
      note: (n) => ({
        AUTO_BREAK: t('Automatic break applied', 'Automatische Pause angewandt', 'تم تطبيق الاستراحة التلقائية'), SICK: t('Sick', 'Krank', 'إجازة مرضية'),
        VACATION: t('Vacation', 'Urlaub', 'إجازة'), HOLIDAY: t('Public holiday', 'Feiertag', 'عطلة رسمية'), OVERTIME_OFF: t('Overtime off', 'Überstundenabbau', 'تعويض ساعات إضافية'),
      })[n],
      workingTime: t('Working time', 'Arbeitszeit', 'وقت العمل'), recorded: t('Recorded', 'Buchungen', 'المسجّل'), holidays: t('Public holidays', 'Feiertage', 'العطل الرسمية'),
      vacation: (n) => t('Vacation (' + n + ')', 'Urlaub (' + n + ')', 'الإجازات (' + n + ')'),
      sick: (n) => t('Sick leave (' + n + ')', 'Krankenstand (' + n + ')', 'الإجازات المرضية (' + n + ')'),
      totalWorked: t('Total working time', 'Gesamt-Arbeitszeit', 'إجمالي وقت العمل'), timeAccount: t('Time account', 'Zeitkonto', 'حساب الوقت'),
      totalTarget: t('Total target', 'Gesamt-Sollzeit', 'إجمالي المطلوب'), difference: t('Difference', 'Differenz', 'الفرق'),
      opening: t('Opening balance', 'Anfangssaldo', 'الرصيد الافتتاحي'), closing: t('Closing balance', 'Endsaldo', 'الرصيد الختامي'),
      vacationAccount: t('Vacation account', 'Urlaubskonto', 'رصيد الإجازات'), entitlement: (y) => t('Entitlement ' + y, 'Anspruch ' + y, 'الاستحقاق ' + y),
      carryOver: t('Carry-over', 'Übertrag', 'المرحَّل'), taken: t('Taken', 'Genommen', 'المأخوذ'), remaining: t('Remaining', 'Restanspruch', 'المتبقي'),
      sickInYear: (y, n) => t('Sick days in ' + y + ': ' + n, 'Krankentage im Jahr ' + y + ': ' + n, 'أيام المرض في ' + y + ': ' + n),
      recordsTitle: t('Locations and changes', 'Standorte und Änderungen', 'المواقع والتعديلات'),
      recordsNote: t('Where each session was punched in and out, photos taken, and changes made after punching in, with their reasons.',
        'Wo jede Sitzung ein- und ausgestempelt wurde, aufgenommene Fotos und Änderungen nach dem Einstempeln mit ihren Gründen.',
        'أماكن تسجيل الدخول والخروج لكل جلسة، والصور الملتقطة، والتعديلات بعد تسجيل الدخول مع أسبابها.'),
      punchedIn: t('In', 'Ein', 'دخول'), punchedOut: t('Out', 'Aus', 'خروج'),
      fromWork: (d) => t(d + ' from work location', d + ' vom Arbeitsort', d + ' من موقع العمل'), atWork: t('at work location', 'am Arbeitsort', 'في موقع العمل'),
      noLocation: (r) => t('no location: ' + r, 'kein Standort: ' + r, 'بلا موقع: ' + r), fakeLocation: t('fake location app', 'App für falsche Standorte', 'تطبيق موقع مزيف'),
      photo: t('Photo', 'Foto', 'صورة'), change: t('Change', 'Änderung', 'تعديل'), why: t('Why', 'Grund', 'السبب'), where: t('Where', 'Ort', 'المكان'),
      generatedWith: t('Created with JiksChrono', 'Erstellt mit JiksChrono', 'أُنشئ باستخدام JiksChrono'),
      date, dayDate: (iso) => weekdays[dow(iso) - 1] + ', ' + date(iso), period: (a, b) => date(a) + ' – ' + date(b),
      stamp: (ms) => { const d = new Date(ms); return date(isoOf(d)) + ', ' + hmOf(d); },
      hours, signed: (m) => (m < 0 ? hours(m) : '+' + hours(m)),
      decimal: (m) => '(' + (m < 0 ? '−' : '') + dec((Math.abs(m) / 60).toFixed(2)) + ')',
      days: (v) => dec(Number(v).toFixed(1)),
    };
  }

  /** "−20:03", "+2:43", "5", "-0:30" → signed minutes; null when unreadable. */
  function parseSignedHm(raw) {
    const s = String(raw || '').trim().replace(/[−–]/g, '-');
    if (!s) return 0;
    const m = /^([+-])?\s*(\d{1,4})(?:[:.,](\d{1,2}))?$/.exec(s);
    if (!m) return null;
    const v = Number(m[2]) * 60 + (Number(m[3]) || 0);
    return m[1] === '-' ? -v : v;
  }

  root.JC = {
    TSText, parseSignedHm,
    DAY_MS, tr, fmt, pad, cp, num, clamp, sum, same, uniq, newId, uid: newId, esc, safeColor, safeId,
    isoOf, dateOf, todayIso, addDays, addMonths, isValidIso, parseDate, daysInMonth, dow, yearOf, monthStart, monthEnd, daysBetween, eachDay,
    weekStart, rangeBounds, parseHm, toMin: parseHm, hmOf, nowHm, minToHm, isHm, localMs,
    formatMinutes, fmtMinutes: formatMinutes, formatClock, formatMoney, formatRate, formatHours, formatHoursShort, formatTime,
    formatDateLong, formatDateShort, weekdayShort, weekdayNarrow, monthYear, monthName, dayName, locale,
    DayType, isAbsence, isPunched, dayTypeLabel,
    spanMinutes, rawMinutes, effectiveMinutes, client, project, defaultClient, clientName, projectName, minutes, totalMinutes,
    withDefaultJob, isBillable, earnings, totalEarnings, rateFor, minimumFor, autoBreakFor, withAutoBreak, formatAutoBreak, hoursFromShifts, inRange,
    Geo, EditLog, elapsedMillis, TimerOps, Holidays, Locks, RateOps, ShiftOps, Targets, NOTE, buildTimesheet, Columns, ExportFilter, EntrySearch,
    PunchPlan, reminderPlan, dueReminders,
    defaultAutoBreak, defaultTimesheet, DEFAULT_SETTINGS, DEFAULT_TIMER, DEFAULT_SPEC, DEFAULT_EXPORT, RANGES, FORMATS, LANGS, TABS,
    emptyState, normalize, normalizeClient, normalizeProject, normalizeEntry, normalizeSpec, blankEntry, sampleData,
  };
})(typeof self !== 'undefined' ? self : globalThis);
