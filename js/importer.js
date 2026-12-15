/* Spreadsheet import, as on Android: time entries from CSV, Excel or PDF files (Toggl, Clockify, Harvest,
 * an employer's timesheet, a clock-in app's PDF report…). Columns are matched by their headers and can be
 * corrected. A PDF is only read in memory to find its rows; the file itself is never kept. */
'use strict';

var Importer = (function () {
  var FIELDS = [
    { id: 'DATE', label: 'Date', exact: ['date', 'start date', 'day', 'work date', 'entry date', 'datum', 'spent date'], contains: ['date'], avoid: ['end', 'created', 'updated'] },
    { id: 'CLIENT', label: 'Client', exact: ['client', 'client name', 'customer', 'company', 'kunde'], contains: ['client', 'customer'], avoid: [] },
    { id: 'PROJECT', label: 'Project', exact: ['project', 'project name', 'job', 'projekt'], contains: ['project'], avoid: [] },
    { id: 'START', label: 'Start time', exact: ['clock in', 'start time', 'start', 'time in', 'from', 'begin', 'started at', 'started', 'kommen', 'beginn', 'arbeitsbeginn', 'von', 'clocked in', 'check in', 'punch in', 'in'], contains: ['clock in', 'start'], avoid: ['date'] },
    { id: 'END', label: 'End time', exact: ['clock out', 'end time', 'end', 'time out', 'to', 'finish', 'stop', 'ended at', 'ended', 'gehen', 'ende', 'arbeitsende', 'bis', 'clocked out', 'check out', 'punch out', 'out'], contains: ['clock out', 'end', 'stop', 'finish'], avoid: ['date'] },
    { id: 'DURATION', label: 'Duration', exact: ['duration', 'hours', 'duration h', 'duration decimal', 'decimal hours', 'total hours', 'hours worked', 'time spent', 'length', 'total', 'time', 'stunden', 'arbeitszeit', 'dauer', 'worked', 'net hours'], contains: ['duration', 'hours', 'length'], avoid: ['billable hours', 'break'] },
    { id: 'BREAK', label: 'Break', exact: ['break', 'break min', 'break minutes', 'pause', 'unpaid break'], contains: ['break', 'pause'], avoid: [] },
    { id: 'RATE', label: 'Hourly rate', exact: ['hourly rate', 'rate', 'billable rate', 'hourly', 'price per hour'], contains: ['rate'], avoid: ['cost'] },
    { id: 'NOTES', label: 'Notes', exact: ['notes', 'note', 'description', 'comment', 'comments', 'details', 'memo', 'activity', 'task', 'bemerkung', 'notiz', 'tätigkeit', 'position', 'job title'], contains: ['note', 'description', 'comment'], avoid: [] },
    { id: 'TAGS', label: 'Tags', exact: ['tags', 'tag', 'labels', 'label'], contains: ['tag'], avoid: [] },
  ];
  var DEFAULT_CLIENT = 'No client', DEFAULT_PROJECT = 'General';
  var PALETTE = ['#22D3EE', '#A78BFA', '#FB923C', '#60A5FA', '#F472B6', '#34D399', '#FBBF24', '#F87171', '#B8F226'];
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  var NUMERIC_DATE = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})/;
  /** A numeric date after other words, e.g. "Mon 01.12.2026" in a PDF report. */
  var DATE_INSIDE = /(?:^|[^\d.:/-])(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})(?![\d:])/;

  function norm(h) { return String(h).toLowerCase().replace(/\(.*?\)|\[.*?]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }

  function detectColumns(headers) {
    var n = headers.map(norm), used = {}, found = {};
    FIELDS.forEach(function (f) {
      for (var k = 0; k < f.exact.length; k++) {
        var i = n.findIndex(function (h, j) { return !used[j] && h === f.exact[k]; });
        if (i >= 0) { found[f.id] = i; used[i] = true; return; }
      }
    });
    FIELDS.forEach(function (f) {
      if (f.id in found) return;
      var i = n.findIndex(function (h, j) {
        return !used[j] && h && f.contains.some(function (c) { return h.indexOf(c) >= 0; }) && !f.avoid.some(function (a) { return h.indexOf(a) >= 0; });
      });
      if (i >= 0) { found[f.id] = i; used[i] = true; }
    });
    return found;
  }
  function detect(table) {
    var best = { headerRow: 0, columns: {} }, bestScore = -1;
    table.rows.slice(0, 30).forEach(function (row, i) {
      var cols = detectColumns(row);
      var usable = ('DATE' in cols || 'START' in cols) && ('DURATION' in cols || ('START' in cols && 'END' in cols));
      var score = Object.keys(cols).length + (usable ? 10 : 0);
      if (score > bestScore) { bestScore = score; best = { headerRow: i, columns: cols }; }
    });
    return best;
  }
  function bestTable(tables) {
    var best = 0, score = -1;
    tables.forEach(function (t, i) { var s = Object.keys(detect(t).columns).length * 1000 + Math.min(999, t.rows.length); if (s > score) { score = s; best = i; } });
    return best;
  }

  function serial(n) {
    var days = Math.floor(n), minutes = Math.round((n - days) * 1440);
    var d = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
    return { date: d.getUTCFullYear() + '-' + JC.pad(d.getUTCMonth() + 1) + '-' + JC.pad(d.getUTCDate()), hm: JC.pad(Math.floor(minutes / 60) % 24) + ':' + JC.pad(minutes % 60) };
  }
  function isoOrNull(y, m, d) { var iso = y + '-' + JC.pad(m) + '-' + JC.pad(d); return JC.isValidIso(iso) ? iso : null; }

  function parseDate(raw, dayFirst) {
    var s = String(raw || '').trim();
    if (!s) return null;
    if (/^-?\d+(\.\d+)?$/.test(s)) { var n = Number(s); return n >= 20000 && n <= 80000 ? serial(n).date : null; }
    var m = NUMERIC_DATE.exec(s) || DATE_INSIDE.exec(s);
    if (m) {
      var a = +m[1], b = +m[2], c = +m[3];
      if (m[1].length === 4) return isoOrNull(a, b, c);
      var year = m[3].length <= 2 ? 2000 + c : c;
      return dayFirst ? isoOrNull(year, b, a) : isoOrNull(year, a, b);
    }
    var words = s.toLowerCase().split(/[\s,.]+/).filter(Boolean);
    var month = -1;
    words.some(function (w) { var i = MONTHS.findIndex(function (x) { return w.indexOf(x) === 0; }); if (i >= 0) { month = i; return true; } return false; });
    if (month < 0) return null;
    var nums = words.map(function (w) { return parseInt(w.replace(/[stndrh]+$/, ''), 10); }).filter(function (x) { return !isNaN(x) && /^\d+$/.test(String(x)); });
    var y = nums.find(function (x) { return x >= 1900; }), d = nums.find(function (x) { return x >= 1 && x <= 31; });
    return y && d ? isoOrNull(y, month + 1, d) : null;
  }
  function guessDayFirst(values) {
    var dayFirst = false, monthFirst = false;
    values.forEach(function (v) {
      var m = NUMERIC_DATE.exec(String(v).trim()) || DATE_INSIDE.exec(String(v));
      if (!m || m[1].length === 4) return;
      if (+m[1] > 12) dayFirst = true;
      if (+m[2] > 12) monthFirst = true;
    });
    if (dayFirst !== monthFirst) return dayFirst;
    var today = JC.todayIso();
    var score = function (df) {
      var dates = values.map(function (v) { return parseDate(v, df); }).filter(Boolean).sort();
      if (!dates.length) return [0, 0];
      return [dates.filter(function (x) { return x > JC.addDays(today, 1); }).length, JC.daysBetween(dates[0], dates[dates.length - 1])];
    };
    var d = score(true), mo = score(false);
    if (d[0] !== mo[0]) return d[0] < mo[0];
    if (d[1] !== mo[1]) return d[1] < mo[1];
    return !/-(US|PH|CA|FM|PW|MH)$/i.test(navigator.language || 'en-GB');
  }
  function dateOrderIsAmbiguous(values) {
    var any = false;
    for (var i = 0; i < values.length; i++) {
      var m = NUMERIC_DATE.exec(String(values[i]).trim());
      if (!m || m[1].length === 4) continue;
      any = true;
      if (+m[1] > 12 || +m[2] > 12) return false;
    }
    return any;
  }
  function parseTime(raw) {
    var s = String(raw || '').trim().toLowerCase();
    if (!s) return null;
    if (/^-?\d+(\.\d+)?$/.test(s)) {
      var n = Number(s);
      if (n >= 0 && n < 1) { var mm = Math.round(n * 1440); return JC.pad(Math.floor(mm / 60) % 24) + ':' + JC.pad(mm % 60); }
      if (n >= 20000 && n <= 80000) return serial(n).hm;
    }
    var all = s.match(/\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?|\b\d{1,2}\s*(?:am|pm)\b/g);
    if (!all) return null;
    s = all[all.length - 1];
    var pm = /pm|p\.m\./.test(s), am = /am|a\.m\./.test(s);
    var nums = (s.match(/\d+/g) || []).map(Number);
    var h = nums[0], m = nums[1] || 0;
    if (h == null) return null;
    if (pm && h < 12) h += 12;
    if (am && h === 12) h = 0;
    if (h > 24 || m > 59) return null;
    return JC.pad(h % 24) + ':' + JC.pad(m);
  }
  function parseNumber(raw) {
    var s = String(raw || '').trim().replace(/[^0-9.,-]/g, '');
    if (!s || s === '-') return null;
    var lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    var clean = s;
    if (lastDot >= 0 && lastComma >= 0) clean = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lastComma >= 0) {
      var groups = s.replace(/^-/, '').split(',');
      var thousands = groups.length > 1 && groups.slice(1).every(function (g) { return g.length === 3; }) && groups[0].length >= 1 && groups[0].length <= 3 && groups[0] !== '0';
      clean = thousands ? s.replace(/,/g, '') : s.replace(',', '.');
    }
    var v = Number(clean);
    return Number.isFinite(v) ? v : null;
  }
  function parseDuration(raw) {
    var s = String(raw || '').trim().toLowerCase();
    if (!s) return null;
    var m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s);
    if (m) return +m[1] * 60 + +m[2] + ((+m[3] || 0) >= 30 ? 1 : 0);
    if (/[a-z]/.test(s)) {
      var total = 0, any = false, re = /(\d+(?:[.,]\d+)?)\s*(d|days?|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)\b/g, x;
      while ((x = re.exec(s))) {
        any = true;
        var n = Number(x[1].replace(',', '.')), u = x[2][0];
        total += u === 'd' ? n * 1440 : u === 'h' ? n * 60 : u === 'm' ? n : n / 60;
      }
      return any ? Math.round(total) : null;
    }
    var v = parseNumber(s);
    return v != null && v >= 0 ? Math.round(v * 60) : null;
  }

  var FOOTER = /^(grand )?(totals?|sum|summe|gesamt|total hours)\s*:?$/;
  function isFooter(r) {
    var filled = r.filter(function (c) { return String(c).trim(); });
    if (filled.some(function (c) { return FOOTER.test(String(c).trim().toLowerCase()); })) return true;
    return filled.length === 1 && /\p{L}/u.test(filled[0]) && parseDate(filled[0], true) == null;
  }

  function plan(d, session) {
    var table = session.tables[session.tableIndex], mapping = session.mapping;
    var rows = table.rows.slice(mapping.headerRow + 1);
    var cell = function (r, f) { var c = mapping.columns[f]; return c == null ? '' : String(r[c] == null ? '' : r[c]).trim(); };
    var clients = d.clients.slice(), projects = d.projects.slice();
    var newClients = [], newProjects = [], entries = [], issues = [], duplicates = 0, dataRows = 0;
    var key = function (e, m) { return [e.date, e.clientId, e.projectId, e.clockIn, e.clockOut, m].join('|'); };
    var loose = function (e, m) { return [e.date, e.clockIn, e.clockOut, m].join('|'); };
    var seen = new Set(d.entries.map(function (e) { return key(e, JC.minutes(d, e)); }));
    var seenLoose = new Set(d.entries.map(function (e) { return loose(e, JC.minutes(d, e)); }));
    rows.forEach(function (r, i) {
      var rowNo = mapping.headerRow + i + 2;
      if (r.every(function (c) { return !String(c).trim(); }) || isFooter(r)) return;
      dataRows++;
      var startRaw = cell(r, 'START'), endRaw = cell(r, 'END');
      var date = parseDate(cell(r, 'DATE'), session.dayFirst) || parseDate(startRaw, session.dayFirst);
      if (!date) { issues.push({ row: rowNo, message: !cell(r, 'DATE') && !startRaw ? 'No date' : 'Unreadable date "' + (cell(r, 'DATE') || startRaw) + '"' }); return; }
      var start = parseTime(startRaw), end = parseTime(endRaw);
      var b = cell(r, 'BREAK');
      var breakMins = !b ? 0 : (parseDuration(/\p{L}/u.test(b) || b.indexOf(':') >= 0 ? b : b + 'm') || 0);
      var duration = cell(r, 'DURATION') ? parseDuration(cell(r, 'DURATION')) : null;
      var fromClock = start && end ? Math.max(0, JC.spanMinutes(start, end) - breakMins) : null;
      var m = duration != null ? duration : fromClock != null ? fromClock : 0;
      if (m <= 0) { issues.push({ row: rowNo, message: cell(r, 'DURATION') ? 'Unreadable duration "' + cell(r, 'DURATION') + '"' : 'No duration or start and end times' }); return; }
      var clientName = cell(r, 'CLIENT') || session.defaultClient || DEFAULT_CLIENT;
      var rateRaw = cell(r, 'RATE') ? parseNumber(cell(r, 'RATE')) : null;
      var rate = rateRaw != null && rateRaw > 0 ? rateRaw : null;
      var client = clients.find(function (c) { return c.name.trim().toLowerCase() === clientName.toLowerCase(); });
      if (!client) {
        client = JC.normalizeClient({ id: JC.newId('c'), name: clientName, color: PALETTE[clients.length % PALETTE.length], hourlyRate: rate || 0, employeeName: d.settings.yourName });
        clients.push(client); newClients.push(client);
      }
      var projectName = cell(r, 'PROJECT') || session.defaultProject || DEFAULT_PROJECT;
      var project = projects.find(function (p) { return p.clientId === client.id && p.name.trim().toLowerCase() === projectName.toLowerCase(); });
      if (!project) {
        project = JC.normalizeProject({ id: JC.newId('p'), clientId: client.id, name: projectName, color: client.color, rateOverride: rate != null && rate !== client.hourlyRate ? rate : null });
        projects.push(project); newProjects.push(project);
      }
      var dd = JC.cp(d, { clients: clients, projects: projects });
      var rule = JC.autoBreakFor(dd, client.id, project.id);
      if (rule && start && end) {
        var span = JC.spanMinutes(start, end), min = JC.minimumFor(rule, span);
        if (breakMins < min && (duration == null || duration === span - breakMins)) { breakMins = min; m = Math.max(0, span - min); fromClock = m; }
      }
      var clockIn = start || '09:00';
      var clockOut = end || JC.minToHm(JC.parseHm(clockIn) + m + breakMins);
      var tags = cell(r, 'TAGS').split(/[,;|]/).map(function (x) { return x.trim(); }).filter(Boolean);
      var entry = JC.blankEntry({
        id: JC.newId('e'), date: date, clientId: client.id, projectId: project.id, clockIn: clockIn, clockOut: clockOut, breakMinutes: breakMins,
        useManualDuration: fromClock == null || fromClock !== m, manualDurationMinutes: m,
        hourlyRate: rate != null ? rate : (project.rateOverride != null ? project.rateOverride : client.hourlyRate),
        overtimeMultiplier: d.settings.defaultOvertimeMultiplier, notes: cell(r, 'NOTES'), tags: tags,
        history: ['Imported from ' + session.fileName + ' (' + JC.formatMinutes(m) + ')'],
      });
      var k = key(entry, m), l = loose(entry, m);
      if (seen.has(k) || (!cell(r, 'CLIENT') && seenLoose.has(l))) { duplicates++; return; }
      seen.add(k); seenLoose.add(l);
      entries.push(entry);
    });
    var usedC = new Set(entries.map(function (e) { return e.clientId; })), usedP = new Set(entries.map(function (e) { return e.projectId; }));
    return { entries: entries, newClients: newClients.filter(function (c) { return usedC.has(c.id); }), newProjects: newProjects.filter(function (p) { return usedP.has(p.id); }),
      duplicates: duplicates, issues: issues, dataRows: dataRows, totalMinutes: JC.sum(entries, function (e) { return e.manualDurationMinutes; }) };
  }
  function apply(d, p) { return JC.cp(d, { clients: d.clients.concat(p.newClients), projects: d.projects.concat(p.newProjects), entries: p.entries.concat(d.entries) }); }

  function session(fileName, tables, index) {
    if (index == null) index = bestTable(tables);
    var s = { fileName: fileName, tables: tables, tableIndex: index, mapping: detect(tables[index]), dayFirst: true, defaultClient: DEFAULT_CLIENT, defaultProject: DEFAULT_PROJECT };
    s.dayFirst = guessDayFirst(dateValues(s));
    return s;
  }
  function dateValues(s) {
    var col = s.mapping.columns.DATE != null ? s.mapping.columns.DATE : s.mapping.columns.START;
    if (col == null) return [];
    return s.tables[s.tableIndex].rows.slice(s.mapping.headerRow + 1).map(function (r) { return r[col]; }).filter(function (v) { return v != null; }).map(String);
  }

  // ---- PDF reports -------------------------------------------------------------------------------
  var DATE_IN_TEXT = /\b\d{1,4}[./-]\d{1,2}[./-]\d{1,4}\b|\b\d{1,2}(?:st|nd|rd|th)?\.?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+\d{4}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\b/i;
  var TIME_IN_TEXT = /\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?/gi;
  var HOURS_IN_TEXT = /(\d+(?:[.,]\d+)?)\s*(?:h|hrs?|hours|std|stunden)\b/i;
  var TOTAL_LINE = /(?:total|totals|sum|subtotal|summe|gesamt|insgesamt|overtime balance)/i;
  var WEEKDAYS = /^(?:mon|tue|wed|thu|fri|sat|sun|mo|di|mi|do|fr|sa|so)[a-z]*\.?$/i;

  /** The text of every page, as lines from top to bottom. Each line keeps its pieces with their
   *  left and right edges, and "cells": pieces close enough together to be one phrase. */
  function pdfLines(buffer) {
    return loadScript('vendor/pdf.min.js').then(function () {
      var lib = window.pdfjsLib;
      lib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
      return lib.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false }).promise;
    }).catch(function (err) {
      if (err && err.name === 'PasswordException') throw new Error(tr('This PDF is protected with a password.'));
      throw err;
    }).then(function (doc) {
      var all = [], chain = Promise.resolve();
      for (var n = 1; n <= doc.numPages; n++) {
        (function (n) {
          chain = chain.then(function () { return doc.getPage(n); }).then(function (page) { return page.getTextContent(); })
            .then(function (tc) { all = all.concat(pageLines(tc.items)); });
        })(n);
      }
      return chain.then(function () { doc.destroy(); return all; });
    });
  }
  function pageLines(items) {
    var pieces = items.filter(function (it) { return it.str && it.str.trim(); }).map(function (it) {
      var h = Math.abs(it.transform[3]) || it.height || 10;
      return { text: it.str.replace(/\s+/g, ' ').trim(), x0: it.transform[4], x1: it.transform[4] + (it.width || 0), y: it.transform[5], h: h };
    });
    pieces.sort(function (a, b) { return b.y - a.y || a.x0 - b.x0; });
    var lines = [];
    pieces.forEach(function (p) {
      var line = lines[lines.length - 1];
      if (line && Math.abs(line.y - p.y) <= Math.max(2, Math.min(line.h, p.h) * 0.5)) line.pieces.push(p);
      else lines.push({ y: p.y, h: p.h, pieces: [p] });
    });
    return lines.map(function (l) {
      l.pieces.sort(function (a, b) { return a.x0 - b.x0; });
      var cells = [];
      l.pieces.forEach(function (p) {
        var c = cells[cells.length - 1], gap = c ? p.x0 - c.x1 : Infinity;
        if (c && gap < Math.max(3, p.h * 0.9)) { c.text += (gap > p.h * 0.12 ? ' ' : '') + p.text; c.x1 = Math.max(c.x1, p.x1); }
        else cells.push({ text: p.text, x0: p.x0, x1: p.x1, h: p.h });
      });
      return { pieces: l.pieces, cells: cells };
    });
  }
  function usableColumns(cols) { return ('DATE' in cols || 'START' in cols) && ('DURATION' in cols || ('START' in cols && 'END' in cols)); }

  /** Rows under a header line: each piece of text goes to the header column it sits under. Lines with
   *  no date are left out (titles, totals, page numbers), except times under a date shown once for the
   *  day, and text that wrapped onto the next line of a notes or project column. */
  function alignToHeader(lines, hi) {
    var head = lines[hi].cells, headText = head.map(function (c) { return c.text; });
    var cols = detectColumns(headText);
    var dateCol = 'DATE' in cols ? cols.DATE : cols.START;
    var textCols = ['NOTES', 'PROJECT', 'CLIENT', 'TAGS'].map(function (k) { return cols[k]; }).filter(function (v) { return v != null; });
    var rows = [headText.slice()], lastDate = '';
    lines.slice(hi + 1).forEach(function (line) {
      if (line.cells.map(function (c) { return c.text; }).join('|').toLowerCase() === headText.join('|').toLowerCase()) return; // header again on the next page
      var row = head.map(function () { return ''; }), lastX = head.map(function () { return -Infinity; });
      line.pieces.forEach(function (p) {
        var best = 0, bestScore = -Infinity;
        head.forEach(function (a, k) {
          var overlap = Math.min(p.x1, a.x1) - Math.max(p.x0, a.x0);
          var score = overlap > 0 ? overlap : -Math.min(Math.abs((p.x0 + p.x1) / 2 - (a.x0 + a.x1) / 2), Math.abs(p.x0 - a.x0), Math.abs(p.x1 - a.x1));
          if (score > bestScore) { bestScore = score; best = k; }
        });
        row[best] = row[best] ? row[best] + (p.x0 - lastX[best] > p.h * 0.12 ? ' ' : '') + p.text : p.text;
        lastX[best] = p.x1;
      });
      var hasDate = !!parseDate(row[dateCol], true);
      var hasTime = row.some(function (v) { return /\d{1,2}:\d{2}/.test(v); });
      var filled = row.map(function (v, k) { return v ? k : -1; }).filter(function (k) { return k >= 0; });
      if (hasDate) { lastDate = row[dateCol]; rows.push(row); return; }
      if (hasTime && lastDate && 'DATE' in cols) { row[dateCol] = lastDate; rows.push(row); return; }
      if (rows.length > 1 && filled.length && filled.every(function (k) { return textCols.indexOf(k) >= 0; })) {
        var prev = rows[rows.length - 1];
        filled.forEach(function (k) { prev[k] = prev[k] ? prev[k] + ' ' + row[k] : row[k]; });
      }
    });
    return rows;
  }

  /** For reports that are not laid out as a table: every line with a date and times becomes a row. A
   *  date on a line of its own (a day heading) carries on to the lines below it. */
  function linesWithTimes(lines) {
    var out = [], lastDate = '';
    lines.forEach(function (line) {
      var text = line.cells.map(function (c) { return c.text; }).join('  ');
      var dm = DATE_IN_TEXT.exec(text), date = dm ? dm[0] : '';
      var rest = date ? text.replace(date, ' ') : text;
      var times = rest.match(TIME_IN_TEXT) || [], hours = HOURS_IN_TEXT.exec(rest);
      if (date && !times.length && !hours) { lastDate = date; return; }
      if (!date && !lastDate) return;
      if (TOTAL_LINE.test(text)) return;
      // A single time or number of hours is a duration only on a line with its own date.
      if (times.length < 2 && !(date && (hours || times.length === 1))) return;
      if (date) lastDate = date;
      var start = times.length >= 2 ? times[0] : '', end = times.length >= 2 ? times[1] : '';
      var duration = times.length >= 2 ? '' : hours ? hours[1].replace(',', '.') : times[0];
      var notes = rest.replace(TIME_IN_TEXT, ' ').replace(HOURS_IN_TEXT, ' ').replace(/[-–—|·•,;]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!/[a-z\u00C0-\u024F]{3,}/i.test(notes) || notes.split(' ').every(function (w) { return WEEKDAYS.test(w) || !/[a-z]/i.test(w); })) notes = '';
      out.push([date || lastDate, start, end, duration, notes]);
    });
    return out;
  }

  function readPdf(file, name) {
    return file.arrayBuffer().then(pdfLines).then(function (lines) {
      if (!lines.length) throw new Error(tr('This PDF has no text to read. It may be a scanned image.'));
      var tables = [];
      for (var i = 0; i < lines.length; i++) {
        if (usableColumns(detectColumns(lines[i].cells.map(function (c) { return c.text; })))) {
          var rows = alignToHeader(lines, i);
          if (rows.length > 1) { tables.push({ name: tr('Table in the PDF'), rows: rows }); break; }
        }
      }
      var found = linesWithTimes(lines);
      if (found.length) tables.push({ name: tr('Lines with dates and times'), rows: [['Date', 'Start', 'End', 'Duration', 'Notes']].concat(found) });
      tables.push({ name: tr('All text in the PDF'), rows: lines.map(function (l) { return l.cells.map(function (c) { return c.text; }); }) });
      return session(name, tables, 0);
    });
  }

  /** Reads CSV, TSV, Excel or PDF into tables of text cells. */
  function readFile(file) {
    if (file.size > 25 * 1024 * 1024) return Promise.reject(new Error(tr('The file is larger than 25 MB.')));
    var name = file.name || 'spreadsheet';
    if (/\.pdf$/i.test(name) || file.type === 'application/pdf') return readPdf(file, name);
    var text = /\.(csv|tsv|txt)$/i.test(name) || /^text\//.test(file.type);
    return loadScript('vendor/xlsx.full.min.js').then(function () { return text ? file.text() : file.arrayBuffer(); }).then(function (data) {
      var wb = text ? XLSX.read(data.replace(/^﻿/, ''), { type: 'string', raw: true }) : XLSX.read(new Uint8Array(data), { type: 'array', cellDates: false });
      var tables = wb.SheetNames.map(function (n) {
        var rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: true })
          .map(function (r) { return r.map(function (c) { return c == null ? '' : String(c); }); });
        while (rows.length && rows[rows.length - 1].every(function (c) { return !c.trim(); })) rows.pop();
        return { name: n, rows: rows };
      }).filter(function (t) { return t.rows.length; });
      if (!tables.length) throw new Error(tr('The file has no rows.'));
      return session(name, tables);
    });
  }

  return { FIELDS: FIELDS, DEFAULT_CLIENT: DEFAULT_CLIENT, DEFAULT_PROJECT: DEFAULT_PROJECT, detect: detect, bestTable: bestTable, plan: plan, apply: apply,
    session: session, dateValues: dateValues, dateOrderIsAmbiguous: dateOrderIsAmbiguous, guessDayFirst: guessDayFirst, readFile: readFile,
    pageLines: pageLines, alignToHeader: alignToHeader, linesWithTimes: linesWithTimes,
    parseDate: parseDate, parseTime: parseTime, parseDuration: parseDuration, parseNumber: parseNumber };
})();
