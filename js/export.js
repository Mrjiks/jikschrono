/* Exports, as on Android: CSV, Excel, PDF report, PowerPoint, plain text, a PNG summary card and the
 * monthly timesheet PDF. One file per selected client. Every format also gives the pages the preview
 * shows, drawn by the same code that makes the file. */
'use strict';

var loadedScripts = {};
function loadScript(src) {
  if (!loadedScripts[src]) {
    loadedScripts[src] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { delete loadedScripts[src]; reject(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }
  return loadedScripts[src];
}

var FORMAT_INFO = {
  CSV: { ext: 'csv', mime: 'text/csv', title: 'CSV', sub: '.csv', icon: 'list', color: '#9CA3AF' },
  XLSX: { ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', title: 'Excel', sub: '.xlsx', icon: 'sheet', color: '#22C55E' },
  PDF: { ext: 'pdf', mime: 'application/pdf', title: 'PDF report', sub: 'Includes charts', icon: 'file-text', color: '#EF4444' },
  PPTX: { ext: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', title: 'PowerPoint', sub: '.pptx', icon: 'presentation', color: '#F97316' },
  TXT: { ext: 'txt', mime: 'text/plain', title: 'Plain text', sub: '.txt', icon: 'align-left', color: '#9CA3AF' },
  PNG: { ext: 'png', mime: 'image/png', title: 'Image', sub: '.png summary card', icon: 'image', color: '#60A5FA' },
  TIMESHEET: { ext: 'pdf', mime: 'application/pdf', title: 'Timesheet', sub: 'Monthly record, PDF', icon: 'calendar-range', color: '#A78BFA' },
};

// ---- the report ---------------------------------------------------------------------------------

var TWO_DECIMALS = { decimal: 1, rate: 1, earnings: 1 };

/** Everything one report needs, resolved once from the app state and export settings. */
function Report(d, today) {
  var prefs = d.export;
  var b = JC.rangeBounds(prefs.range, today || JC.todayIso(), d.settings, prefs.customStart, prefs.customEnd);
  var r = { d: d, prefs: prefs, start: b.start, end: b.end };
  r.entries = JC.ShiftOps.workedSoFar(d, null, Date.now()).filter(function (e) {
    return e.date >= b.start && e.date <= b.end && !JC.isAbsence(e) && prefs.excludedClientIds.indexOf(e.clientId) < 0 && prefs.excludedProjectIds.indexOf(e.projectId) < 0;
  }).sort(function (a, c) { return a.date === c.date ? (a.clockIn < c.clockIn ? -1 : 1) : a.date < c.date ? -1 : 1; });
  r.totalMinutes = JC.sum(r.entries, function (e) { return JC.minutes(d, e); });
  r.totalEarnings = JC.sum(r.entries, function (e) { return JC.earnings(d, e); });
  r.periodLabel = JC.formatDateShort(b.start) + ' – ' + JC.formatDateShort(b.end);
  r.clientCount = JC.uniq(r.entries.map(function (e) { return e.clientId; })).length;
  r.money = function (v) { return JC.formatMoney(v, d.settings); };
  r.decimalHours = function (m) { return (m / 60).toFixed(2); };
  r.columns = JC.Columns.tableChosen(prefs);
  if (!r.columns.length) r.columns = [JC.Columns.table[0]];
  r.has = function (id) { return r.columns.some(function (c) { return c.id === id; }); };
  var isTable = JC.Columns.tableFormats.indexOf(prefs.format) >= 0;
  r.showEarnings = isTable ? r.has('earnings') : prefs.includeEarnings;
  var ids = JC.uniq(r.entries.map(function (e) { return e.clientId; }));
  if (!ids.length) ids = d.clients.map(function (c) { return c.id; }).filter(function (id) { return JC.ExportFilter.isClientOn(d, id); });
  var clients = ids.map(function (id) { return JC.client(d, id); }).filter(Boolean);
  r.company = clients.length === 1 ? (clients[0].timesheet.employerName.trim() || clients[0].name) : clients.map(function (c) { return c.name; }).join(', ');
  r.person = JC.uniq(clients.map(function (c) { return (c.employeeName || '').trim(); }).filter(Boolean)).join(', ') || d.settings.yourName;
  r.heading = [['Timesheet', r.company], [r.person, r.periodLabel]];
  r.headers = r.columns.map(function (c) { return c.title; });
  r.cell = function (id, e) {
    var G = JC.Geo, inP = e.punchInPlace;
    switch (id) {
      case 'date': return e.date;
      case 'client': return JC.clientName(d, e.clientId);
      case 'project': return JC.projectName(d, e.projectId);
      case 'clockIn': return e.clockIn;
      case 'clockOut': return e.clockOut;
      case 'duration': return JC.formatMinutes(JC.minutes(d, e));
      case 'decimal': return Math.round(JC.minutes(d, e) / 60 * 100) / 100;
      case 'break': return e.breakMinutes;
      case 'rate': return e.hourlyRate;
      case 'overtime': return e.overtimeEnabled ? e.overtimeMultiplier + 'x' : 'No';
      case 'earnings': return Math.round(JC.earnings(d, e) * 100) / 100;
      case 'notes': return e.notes;
      case 'inPlace': return inP ? G.coords(inP) : '';
      case 'inAccuracy': return inP && inP.accuracyM > 0 ? Math.round(inP.accuracyM) : '';
      case 'distance': { var w = G.workPlaceFor(d, e.clientId, e.projectId); return inP && w ? Math.round(G.distanceM(inP, w)) : ''; }
      case 'outPlace': return e.punchOutPlace ? G.coords(e.punchOutPlace) : '';
      case 'noLocation': return e.noLocationReason;
      case 'fake': return (inP && inP.mock) || (e.punchOutPlace && e.punchOutPlace.mock) ? 'Yes' : '';
      case 'photos': return e.attachments.filter(function (a) { return a.photo; }).map(function (a) { return JC.EditLog.time(a.takenAtMillis) + (a.place ? ' · ' + G.coords(a.place) : ''); }).join('\n');
      case 'changes': return e.edits.length;
      case 'changeLog': return e.edits.map(JC.EditLog.line).join('\n');
      default: return '';
    }
  };
  r.rows = function () { return r.entries.map(function (e) { return r.columns.map(function (c) { return r.cell(c.id, e); }); }); };
  var group = function (key, name, color) {
    var m = {};
    r.entries.forEach(function (e) { (m[e[key]] = m[e[key]] || []).push(e); });
    return Object.keys(m).map(function (k) {
      var list = m[k];
      return { name: name(k, list), color: color(k), minutes: JC.sum(list, function (e) { return JC.minutes(d, e); }), earnings: JC.sum(list, function (e) { return JC.earnings(d, e); }) };
    }).sort(function (a, c) { return c.minutes - a.minutes; });
  };
  r.byProject = function () { return group('projectId', function (pid, list) { return JC.projectName(d, pid) + ' (' + JC.clientName(d, list[0].clientId) + ')'; }, function (pid) { return (JC.project(d, pid) || {}).color || '#9CA3AF'; }); };
  // Project ids, most hours first: the order projects get their own pages in.
  r.byProjectIds = function () {
    var m = {};
    r.entries.forEach(function (e) { m[e.projectId] = (m[e.projectId] || 0) + JC.minutes(d, e); });
    return Object.keys(m).sort(function (a, c) { return m[c] - m[a]; });
  };
  r.byClient = function () { return group('clientId', function (cid) { return JC.clientName(d, cid); }, function (cid) { return (JC.client(d, cid) || {}).color || '#9CA3AF'; }); };
  return r;
}

/** Each selected client with time in the range, with a copy of the data where only that client is switched on. */
function perClient(d) {
  var withTime = new Set(Report(d).entries.map(function (e) { return e.clientId; }));
  return d.clients.filter(function (c) { return withTime.has(c.id); }).map(function (c) {
    var others = d.clients.map(function (x) { return x.id; }).filter(function (id) { return id !== c.id; });
    return [c, JC.cp(d, { export: JC.cp(d.export, { excludedClientIds: JC.uniq(d.export.excludedClientIds.concat(others)) }) })];
  });
}
/**
 * One report per project that has time in [d]'s range (a single client's data), each with the project
 * in its heading, so every project gets its own pages. Empty when there is only one project.
 */
function perProject(d) {
  var r = Report(d);
  var ids = JC.uniq(r.entries.map(function (e) { return e.projectId; }));
  if (ids.length < 2) return [];
  return r.byProjectIds().map(function (pid) {
    var others = d.projects.map(function (x) { return x.id; }).filter(function (id) { return id !== pid; });
    var pr = Report(JC.cp(d, { export: JC.cp(d.export, { excludedProjectIds: JC.uniq(d.export.excludedProjectIds.concat(others)) }) }));
    pr.projectName = JC.projectName(d, pid);
    pr.heading = [[pr.heading[0][0] + ' · ' + pr.projectName, pr.heading[0][1]], pr.heading[1]];
    return pr;
  });
}
function fileTag(name) { return name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'Client'; }

// ---- drawing helpers (points, like Android's PDF canvas) -----------------------------------------

var FONT = 'Helvetica, Arial, "Geeza Pro", "Noto Sans Arabic", sans-serif';
var measureCtx = null;
function mctx() { if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d'); return measureCtx; }
function setFont(ctx, size, bold) { ctx.font = (bold ? 'bold ' : '') + size + 'px ' + FONT; }
function textW(text, size, bold) { var c = mctx(); setFont(c, size, bold); return c.measureText(text).width; }
function ellipsize(s, size, bold, max) {
  s = String(s);
  if (textW(s, size, bold) <= max) return s;
  var t = s;
  while (t.length && textW(t + '…', size, bold) > max) t = t.slice(0, -1);
  return t + '…';
}
function wrapWords(s, size, bold, max) {
  var out = [], line = '';
  String(s).split(' ').forEach(function (word) {
    var next = line ? line + ' ' + word : word;
    if (textW(next, size, bold) > max && line) { out.push(line); line = word; } else line = next;
  });
  if (line) out.push(line);
  return out;
}
function hexToRgb(hex) { var h = String(hex || '').replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&'); var n = parseInt(h.slice(0, 6), 16); return isNaN(n) ? [128, 128, 128] : [n >> 16 & 255, n >> 8 & 255, n & 255]; }
/** Bright accents (lime) are unreadable on white; darken them for print. */
function darken(hex) {
  var c = hexToRgb(hex), r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
  var max = Math.max(r, g, b), min = Math.min(r, g, b), s = max ? (max - min) / max : 0, h = 0, dd = max - min;
  if (dd) h = max === r ? ((g - b) / dd + 6) % 6 : max === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
  var v = Math.min(max, 0.55);
  var f = function (n) { var k = (n + h) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255); };
  return 'rgb(' + f(5) + ',' + f(3) + ',' + f(1) + ')';
}
function safeHex(c, fb) { return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : fb || '#9CA3AF'; }
function roundRect(c, x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2)); else c.rect(x, y, w, h); c.fill(); }

/** Draws a page onto a canvas [px] wide; the page draws in points. */
function renderPage(page, px) {
  var scale = px / page.w;
  var cv = document.createElement('canvas');
  cv.width = Math.round(page.w * scale); cv.height = Math.round(page.h * scale);
  var ctx = cv.getContext('2d');
  ctx.scale(scale, scale);
  ctx.textBaseline = 'alphabetic';
  page.draw(ctx);
  return cv;
}
function pagesToPdf(pages, title) {
  return loadScript('vendor/jspdf.umd.min.js').then(function () {
    var J = window.jspdf.jsPDF, doc = null;
    pages.forEach(function (p) {
      var orient = p.w > p.h ? 'landscape' : 'portrait';
      if (!doc) doc = new J({ unit: 'pt', format: [p.w, p.h], orientation: orient, compress: true });
      else doc.addPage([p.w, p.h], orient);
      var cv = renderPage(p, p.w * 2.6);
      doc.addImage(cv.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, p.w, p.h, undefined, 'FAST');
      cv.width = cv.height = 0;
    });
    doc.setProperties({ title: title, creator: 'JiksChrono' });
    return doc.output('blob');
  });
}

// ---- CSV and plain text --------------------------------------------------------------------------

function quote(s) { return '"' + String(s).replace(/"/g, '""') + '"'; }
function buildCsv(r) {
  var out = r.heading.map(function (h) { return quote(h[0]) + ',' + quote(h[1]); }).join('\r\n') + '\r\n\r\n';
  out += r.headers.map(quote).join(',') + '\r\n';
  r.rows().forEach(function (row) { out += row.map(function (v) { return quote(v == null ? '' : v); }).join(',') + '\r\n'; });
  return out;
}
function textGrid(headers, rows, maxWidth) {
  maxWidth = maxWidth || 28;
  var wrapText = function (s, w) {
    var out = [];
    s.split('\n').forEach(function (part) {
      var lines = [], line = '';
      part.split(' ').filter(Boolean).forEach(function (word) {
        while (word.length > w) { if (line) { lines.push(line); line = ''; } lines.push(word.slice(0, w)); word = word.slice(w); }
        if (!line) line = word;
        else if (line.length + 1 + word.length <= w) line = line + ' ' + word;
        else { lines.push(line); line = word; }
      });
      if (line || !lines.length) lines.push(line);
      out = out.concat(lines);
    });
    return out;
  };
  var longest = function (s) { return Math.max.apply(null, s.split('\n').map(function (x) { return x.length; })); };
  var widths = headers.map(function (h, i) {
    var headWord = Math.max.apply(null, h.split(' ').map(function (x) { return x.length; }));
    var content = Math.max.apply(null, [0].concat(rows.map(function (r) { return longest(r[i]); })));
    return Math.max(headWord, Math.min(maxWidth, Math.max(content, Math.min(h.length, maxWidth))), 1);
  });
  var border = '+' + widths.map(function (w) { return '-'.repeat(w + 2); }).join('+') + '+';
  var heavy = '+' + widths.map(function (w) { return '='.repeat(w + 2); }).join('+') + '+';
  var rowLines = function (row) {
    var wrapped = row.map(function (c, i) { return wrapText(c, widths[i]); });
    var height = Math.max.apply(null, wrapped.map(function (x) { return x.length; }));
    var out = [];
    for (var li = 0; li < height; li++) {
      out.push('| ' + wrapped.map(function (ls, i) { var t = ls[li] || '', left = Math.floor((widths[i] - t.length) / 2); return ' '.repeat(left) + t + ' '.repeat(widths[i] - t.length - left); }).join(' | ') + ' |');
    }
    return out;
  };
  var out = [border].concat(rowLines(headers), [heavy]);
  rows.forEach(function (r) { out = out.concat(rowLines(r), [border]); });
  return out;
}
function buildTxt(r) {
  var rule = '='.repeat(64), L = [];
  r.heading.forEach(function (h) { L.push(h[0] + ' '.repeat(Math.max(3, rule.length - h[0].length - h[1].length)) + h[1]); });
  L.push(rule, 'Total hours: ' + JC.formatMinutes(r.totalMinutes) + ' (' + r.decimalHours(r.totalMinutes) + 'h)');
  if (r.showEarnings) L.push('Total earnings: ' + r.money(r.totalEarnings));
  L.push('Entries: ' + r.entries.length, rule, '');
  if (r.prefs.breakdownByProject) {
    L.push('By project');
    r.byProject().forEach(function (g) { L.push('  ' + g.name + ': ' + JC.formatMinutes(g.minutes) + (r.showEarnings ? ' | ' + r.money(g.earnings) : '')); });
    L.push('');
  }
  var grid = function (rr) {
    var cells = rr.rows().map(function (row) { return row.map(function (v, i) { return typeof v === 'number' && TWO_DECIMALS[rr.columns[i].id] ? v.toFixed(2) : String(v == null ? '' : v); }); });
    return rr.headers.length ? textGrid(rr.headers, cells) : [];
  };
  var projects = perProject(r.d);
  if (!projects.length) L = L.concat(grid(r));
  projects.forEach(function (pr) {
    L.push(rule, pr.projectName + ' · ' + JC.formatMinutes(pr.totalMinutes) + (r.showEarnings ? ' · ' + r.money(pr.totalEarnings) : ''), rule);
    L = L.concat(grid(pr), ['']);
  });
  return L.join('\n') + '\n';
}

// ---- Excel ---------------------------------------------------------------------------------------

var CRC_TABLE = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { var c = 0xFFFFFFFF; for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
/** A zip of uncompressed (stored) files: all Office needs, without a compression library. */
function zipStored(files, mime) {
  var enc = new TextEncoder(), parts = [], central = [], offset = 0, cdSize = 0;
  var now = new Date();
  var time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  var date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  files.forEach(function (f) {
    var name = enc.encode(f[0]), data = typeof f[1] === 'string' ? enc.encode(f[1]) : f[1];
    var crc = crc32(data);
    var h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(h.buffer, name, data);
    var c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    cdSize += 46 + name.length;
    offset += 30 + name.length + data.length;
  });
  var e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  return new Blob(parts.concat(central, [e.buffer]), { type: mime });
}
function xmlEsc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]; }).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ''); }
function colName(i) { var n = i + 1, s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function xlsxWidth(h) { return h === 'Notes' ? 50 : h === 'Change log' ? 70 : h === 'Photos' ? 36 : /^(Punch-in location|Punch-out location|No location reason)$/.test(h) ? 24 : h === 'Client' || h === 'Project' ? 26 : 13; }
function range(a, b) { var o = []; for (var i = a; i < b; i++) o.push(i); return o; }

/** Excel sheet names: at most 31 characters, none of : \ / ? * [ ], and no two alike. */
function sheetNames(names) {
  var used = {};
  return names.map(function (n) {
    var base = String(n).replace(/[:\\\/?*\[\]]/g, ' ').trim().slice(0, 31) || 'Project', name = base, i = 2;
    while (used[name.toLowerCase()]) { var tag = ' (' + i++ + ')'; name = base.slice(0, 31 - tag.length) + tag; }
    used[name.toLowerCase()] = true;
    return name;
  });
}
/** The workbook's sheets, one "Timesheet" (or one per project when the client has several) and "Summary":
 *  what the file holds and the preview draws. */
function xlsxSheets(r) {
  var projects = perProject(r.d), summary = xlsxSummary(r, projects.length > 0);
  if (!projects.length) return [xlsxTable(r, 'Timesheet'), summary];
  var names = sheetNames(projects.map(function (pr) { return pr.projectName; }).concat(['Summary']));
  summary.name = names.pop();
  return projects.map(function (pr, i) { return xlsxTable(pr, names[i]); }).concat([summary]);
}
function xlsxTable(r, name) {
  var headers = r.headers, rows = r.rows();
  var last = Math.max(1, headers.length - 1);
  var heading = r.heading.map(function (h) { return range(0, last + 1).map(function (i) { return i === 0 ? h[0] : i === last ? h[1] : ''; }); });
  var tableStart = heading.length + 1;
  return { name: name, rows: heading.concat([[]], [headers], rows), widths: headers.map(xlsxWidth), bold: [0, 1, tableStart], grid: range(tableStart, tableStart + rows.length + 1), gridWidth: headers.length };
}
function xlsxSummary(r, split) {
  var byProject = split || r.prefs.breakdownByProject;
  var sr = [['JiksChrono report', ''], ['Period', r.periodLabel], ['Total time', JC.formatMinutes(r.totalMinutes)], ['Decimal hours', Math.round(r.totalMinutes / 60 * 100) / 100], ['Entries', r.entries.length]];
  if (r.showEarnings) sr.push(['Total earnings', Math.round(r.totalEarnings * 100) / 100]);
  sr.push(['', '']);
  var headerRow = sr.length;
  if (byProject) {
    sr.push(['Project', 'Hours', 'Earnings']);
    r.byProject().forEach(function (g) { sr.push([g.name, Math.round(g.minutes / 60 * 100) / 100, Math.round(g.earnings * 100) / 100]); });
  }
  return { name: 'Summary', rows: sr, widths: [36, 22, 14], bold: [0, headerRow], grid: range(1, headerRow - 1).concat(byProject ? range(headerRow, sr.length) : []), gridWidth: 0 };
}
function xlsxSheetXml(m) {
  var out = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>' +
    m.widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>';
  m.rows.forEach(function (orig, ri) {
    var grid = m.grid.indexOf(ri) >= 0, bold = m.bold.indexOf(ri) >= 0;
    var st = grid && bold ? ' s="3"' : grid ? ' s="2"' : bold ? ' s="1"' : '';
    var row = grid ? range(0, Math.max(m.gridWidth, orig.length)).map(function (i) { return orig[i] == null ? '' : orig[i]; }) : orig;
    out += '<row r="' + (ri + 1) + '">';
    row.forEach(function (v, ci) {
      var ref = colName(ci) + (ri + 1);
      if (typeof v === 'number') out += '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>';
      else if (String(v) !== '') out += '<c r="' + ref + '" t="inlineStr"' + st + '><is><t xml:space="preserve">' + xmlEsc(v) + '</t></is></c>';
      else if (grid) out += '<c r="' + ref + '"' + st + '/>';
    });
    out += '</row>';
  });
  return out + '</sheetData></worksheet>';
}
function buildXlsx(r) {
  var sheets = xlsxSheets(r);
  var H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  var SS = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  var REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  return zipStored([
    ['[Content_Types].xml', H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="' + SS + 'sheet.main+xml"/>' + sheets.map(function (m, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="' + SS + 'worksheet+xml"/>'; }).join('') + '<Override PartName="/xl/styles.xml" ContentType="' + SS + 'styles+xml"/></Types>'],
    ['_rels/.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + REL + 'officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', H + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + REL.slice(0, -1) + '"><sheets>' + sheets.map(function (m, i) { return '<sheet name="' + xmlEsc(m.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map(function (m, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + REL + 'worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="' + REL + 'styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', H + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E4E9"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF808590"/></left><right style="thin"><color rgb="FF808590"/></right><top style="thin"><color rgb="FF808590"/></top><bottom style="thin"><color rgb="FF808590"/></bottom><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
  ].concat(sheets.map(function (m, i) { return ['xl/worksheets/sheet' + (i + 1) + '.xml', xlsxSheetXml(m)]; })), FORMAT_INFO.XLSX.mime);
}
/** A look-alike of one worksheet for the preview. */
function xlsxPreviewHtml(m) {
  var width = Math.max.apply(null, [m.gridWidth, 2].concat(m.rows.map(function (r) { return r.length; })));
  var html = '<table class="xl-sheet"><tr><th></th>' + range(0, width).map(function (i) { return '<th style="min-width:' + Math.max(48, (m.widths[i] || 13) * 7) + 'px">' + colName(i) + '</th>'; }).join('') + '</tr>';
  m.rows.forEach(function (row, ri) {
    var grid = m.grid.indexOf(ri) >= 0, bold = m.bold.indexOf(ri) >= 0;
    html += '<tr><th>' + (ri + 1) + '</th>' + range(0, width).map(function (i) {
      var v = row[i] == null ? '' : row[i];
      var inGrid = grid && i < Math.max(m.gridWidth, row.length);
      return '<td class="' + (inGrid ? 'g' : '') + (bold ? ' b' : '') + (inGrid && bold ? ' h' : '') + '">' + esc(String(v)).replace(/\n/g, '<br>') + '</td>';
    }).join('') + '</tr>';
  });
  return html + '</table>';
}

// ---- PDF report ----------------------------------------------------------------------------------

function naturalWidth(id) {
  return { date: 58, client: 72, project: 72, clockIn: 34, clockOut: 34, decimal: 34, inAccuracy: 34, changes: 34, fake: 34, duration: 38, break: 38, rate: 38, overtime: 38,
    earnings: 46, distance: 46, notes: 110, noLocation: 110, inPlace: 86, outPlace: 86, photos: 110, changeLog: 170 }[id] || 50;
}
var WRAP_IDS = { client: 1, project: 1, notes: 1, noLocation: 1, photos: 1, changeLog: 1, inPlace: 1, outPlace: 1 };

function reportPdfPages(r, accentHex) {
  var cols = r.columns, margin = 40, pad = 3;
  var INK = '#111214', MUTED = '#60646E', RULE = '#A0A4AC', HEAD = '#E2E4E9';
  var printAccent = darken(accentHex);
  var pdfText = function (id, e) {
    if (id === 'date') return JC.formatDateShort(e.date);
    if (id === 'earnings') return r.money(JC.earnings(r.d, e));
    if (id === 'rate') return r.money(e.hourlyRate);
    if (id === 'decimal') return (JC.minutes(r.d, e) / 60).toFixed(2);
    return String(r.cell(id, e));
  };
  var texts = r.entries.map(function (e) { return cols.map(function (c) { return pdfText(c.id, e); }); });
  var totalTexts = null;
  if (r.entries.length) {
    var sums = cols.map(function (c) {
      return c.id === 'duration' ? JC.formatMinutes(r.totalMinutes) : c.id === 'decimal' ? (r.totalMinutes / 60).toFixed(2) :
        c.id === 'break' ? String(JC.sum(r.entries, function (e) { return e.breakMinutes; })) : c.id === 'earnings' ? r.money(r.totalEarnings) : null;
    });
    if (!sums.every(function (s) { return s == null; })) {
      var labelAt = sums.indexOf(null);
      totalTexts = sums.map(function (s, i) { return s != null ? s : i === labelAt ? 'Total' : ''; });
    }
  }
  var widthsFor = function (tableW, size) {
    var need = cols.map(function (col, i) {
      var headWord = Math.max.apply(null, col.title.split(' ').map(function (w) { return textW(w, size, true); }));
      var content = 0;
      if (WRAP_IDS[col.id]) texts.forEach(function (t) { t[i].split(/\s+/).forEach(function (w) { content = Math.max(content, Math.min(textW(w, size), 110 * size / 8)); }); });
      else { texts.forEach(function (t) { content = Math.max(content, textW(t[i], size)); }); if (totalTexts) content = Math.max(content, textW(totalTexts[i], size, true)); }
      return Math.max(headWord, content, WRAP_IDS[col.id] ? 40 * size / 8 : 0) + 2 * pad + 1;
    });
    var total = JC.sum(need, function (x) { return x; });
    if (total > tableW) return null;
    var extra = tableW - total;
    var growers = cols.map(function (c, i) { return WRAP_IDS[c.id] ? i : -1; }).filter(function (i) { return i >= 0; });
    if (!growers.length) growers = cols.map(function (c, i) { return i; });
    var weight = JC.sum(growers, function (i) { return naturalWidth(cols[i].id); });
    return need.map(function (n, i) { return growers.indexOf(i) >= 0 ? n + extra * naturalWidth(cols[i].id) / weight : n; });
  };
  var sizes = [8, 7.5, 7, 6.5], landscape = false, size = 8, colW = null;
  for (var a = 0; a < sizes.length && !colW; a++) { colW = widthsFor(595 - 2 * margin, sizes[a]); size = sizes[a]; }
  if (!colW) {
    landscape = true;
    var more = sizes.concat([6, 5.5]);
    for (var b = 0; b < more.length && !colW; b++) { colW = widthsFor(842 - 2 * margin, more[b]); size = more[b]; }
    if (!colW) { size = 5.5; var tot = JC.sum(cols, function (c) { return naturalWidth(c.id); }); colW = cols.map(function (c) { return naturalWidth(c.id) * (842 - 2 * margin) / tot; }); }
  }
  var w = landscape ? 842 : 595, h = landscape ? 595 : 842, tableW = w - 2 * margin, bottom = h - 52, lineH = size * 1.25;
  var lines = function (text, width, bold, wraps) {
    if (!wraps) return [text];
    var out = [];
    text.split('\n').forEach(function (part) { var l = wrapWords(part, size, bold, width); out = out.concat(l.length ? l : ['']); });
    return out.map(function (l) { return ellipsize(l, size, bold, width); });
  };
  var mkRow = function (cells, bold) { return { cells: cells, bold: bold, height: Math.max(1, Math.max.apply(null, cells.map(function (c) { return c.length; }))) * lineH + 6 }; };
  var heads = mkRow(cols.map(function (c, i) { return lines(c.title, colW[i] - 2 * pad, true, true); }), true);
  var rows = texts.map(function (t) { return mkRow(cols.map(function (c, i) { return lines(t[i], colW[i] - 2 * pad, false, !!WRAP_IDS[c.id]); }), false); });
  var totals = totalTexts ? mkRow(totalTexts.map(function (t) { return [t]; }), true) : null;
  var groups = r.prefs.breakdownByProject && !r.projectName && r.entries.length ? r.byProject() : [];
  var firstTop = 150 + (groups.length ? 18 + groups.length * 16 + 14 : 0), otherTop = margin + 10;
  var all = rows.concat(totals ? [totals] : []);
  var plan = [], current = [], y = firstTop + heads.height;
  all.forEach(function (row) {
    if (y + row.height > bottom && current.length) { plan.push(current); current = []; y = otherTop + heads.height; }
    current.push(row); y += row.height;
  });
  plan.push(current);
  var stamp = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

  var drawCell = function (c, text, x, yy, width, bold) {
    if (!text) return;
    var s = size;
    while (textW(text, s, bold) > width && s > 5) s -= 0.25;
    var t = ellipsize(text, s, bold, width);
    setFont(c, s, bold); c.fillStyle = INK;
    c.fillText(t, x + (width - c.measureText(t).width) / 2, yy);
  };
  var drawRow = function (c, row, top) {
    var x = margin;
    row.cells.forEach(function (cl, i) {
      var off = (row.height - 6 - cl.length * lineH) / 2;
      cl.forEach(function (text, li) { drawCell(c, text, x + pad, top + 3 + off + lineH * (li + 1) - 2, colW[i] - 2 * pad, row.bold); });
      x += colW[i];
    });
    return top + row.height;
  };
  var hline = function (c, x1, x2, yy, color, wd) { c.fillStyle = color; c.fillRect(x1, yy - wd / 2, x2 - x1, wd); };
  return plan.map(function (pageRows, pi) {
    return { w: w, h: h, label: 'Page {0}', args: [pi + 1], draw: function (c) {
      var pageNo = this.num || pi + 1, pageCount = this.total || plan.length;
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
      var top = otherTop;
      if (pi === 0) {
        var half = tableW / 2;
        var heading = function (text, sz, color, yy, right) {
          var s = sz;
          while (textW(text, s, true) > half - 6 && s > 7) s -= 0.5;
          var t = ellipsize(text, s, true, half - 6);
          setFont(c, s, true); c.fillStyle = color;
          c.fillText(t, right ? w - margin - c.measureText(t).width : margin, yy);
        };
        heading(r.projectName ? 'Timesheet · ' + r.projectName : 'Timesheet', 11, printAccent, 52, false);
        heading(r.company, 17, INK, 56, true);
        heading(r.person, 15, INK, 96, false);
        heading(r.periodLabel, 15, INK, 96, true);
        var summary = JC.formatMinutes(r.totalMinutes) + ' tracked' + (r.showEarnings ? '   ·   ' + r.money(r.totalEarnings) + ' earned' : '') + '   ·   ' + r.entries.length + ' ' + (r.entries.length === 1 ? 'entry' : 'entries');
        setFont(c, 9); c.fillStyle = MUTED; c.fillText(summary, margin, 124);
        var gy = 150;
        if (groups.length) {
          setFont(c, 10, true); c.fillStyle = INK; c.fillText('Hours by project', margin, gy);
          gy += 10;
          var max = Math.max(1, Math.max.apply(null, groups.map(function (g) { return g.minutes; })));
          var labelW = 180, barMax = tableW - labelW - 110;
          groups.forEach(function (g) {
            setFont(c, 9); c.fillStyle = MUTED; c.fillText(ellipsize(g.name, 9, false, labelW - 8), margin, gy + 9);
            var bw = barMax * g.minutes / max;
            c.fillStyle = safeHex(g.color); roundRect(c, margin + labelW, gy, bw, 11, 3);
            setFont(c, 9); c.fillStyle = MUTED;
            c.fillText(JC.formatMinutes(g.minutes) + (r.showEarnings ? '  ' + r.money(g.earnings) : ''), margin + labelW + bw + 6, gy + 9);
            gy += 16;
          });
        }
        top = firstTop;
      }
      c.fillStyle = HEAD; c.fillRect(margin, top, w - 2 * margin, heads.height);
      hline(c, margin, w - margin, top, RULE, 0.6);
      var yy = drawRow(c, heads, top);
      hline(c, margin, w - margin, yy, INK, 1.2);
      pageRows.forEach(function (row) {
        if (row.bold) hline(c, margin, w - margin, yy, INK, 1.2);
        yy = drawRow(c, row, yy);
        hline(c, margin, w - margin, yy, RULE, 0.6);
      });
      var vx = margin;
      c.fillStyle = RULE; c.fillRect(vx - 0.3, top, 0.6, yy - top);
      colW.forEach(function (cw) { vx += cw; c.fillRect(vx - 0.3, top, 0.6, yy - top); });
      if (!r.entries.length && pi === 0) { setFont(c, 9); c.fillStyle = MUTED; c.fillText('No entries in this range.', margin, yy + 16); }
      setFont(c, 7.5); c.fillStyle = MUTED;
      c.fillText('Created with JiksChrono', margin, h - 30);
      var right = stamp + ' | ' + pageNo + '/' + pageCount;
      c.fillText(right, w - margin - c.measureText(right).width, h - 30);
    } };
  });
}

// ---- PNG summary card ----------------------------------------------------------------------------

function pngPage(r, accentHex) {
  var w = 1080, groups = r.byClient().slice(0, 6), list = r.entries.slice(-6).reverse();
  var h = 520 + groups.length * 64 + list.length * 52 + 80;
  var accent = safeHex(accentHex, '#B8F226');
  return { w: w, h: h, label: 'Image', args: [], draw: function (c) {
    c.fillStyle = '#0D0E10'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#16181C'; roundRect(c, 48, 48, w - 96, h - 96, 48);
    var x = 104;
    setFont(c, 40, true); c.fillStyle = accent; c.fillText('JiksChrono summary', x, 150);
    setFont(c, 30); c.fillStyle = '#9CA3AF';
    c.fillText(ellipsize([r.person, r.periodLabel].filter(function (s) { return String(s).trim(); }).join('  ·  '), 30, false, w - 2 * x), x, 200);
    setFont(c, 96, true); c.fillStyle = '#F4F5F7'; c.fillText(JC.formatMinutes(r.totalMinutes), x, 320);
    setFont(c, 52, true); c.fillStyle = accent; c.fillText(r.prefs.includeEarnings ? r.money(r.totalEarnings) : r.entries.length + ' entries', x, 395);
    var y = 470, max = Math.max.apply(null, [1].concat(groups.map(function (g) { return g.minutes; }))), barMax = w - 2 * x - 260;
    groups.forEach(function (g) {
      setFont(c, 28); c.fillStyle = '#D1D5DB'; c.fillText(ellipsize(g.name, 28, false, 520), x, y);
      var t = JC.formatMinutes(g.minutes); c.fillStyle = '#9CA3AF'; c.fillText(t, w - x - c.measureText(t).width, y);
      c.fillStyle = '#262930'; roundRect(c, x, y + 14, barMax + 260, 16, 8);
      c.fillStyle = safeHex(g.color); roundRect(c, x, y + 14, (barMax + 260) * g.minutes / max, 16, 8);
      y += 64;
    });
    y += 30;
    list.forEach(function (e) {
      setFont(c, 26); c.fillStyle = '#9CA3AF';
      c.fillText(ellipsize(JC.formatDateShort(e.date) + '  ' + JC.clientName(r.d, e.clientId) + ' · ' + JC.projectName(r.d, e.projectId), 26, false, w - 2 * x - 170), x, y);
      var t = JC.formatMinutes(JC.minutes(r.d, e)); c.fillStyle = '#F4F5F7'; c.fillText(t, w - x - c.measureText(t).width, y);
      y += 52;
    });
  } };
}

// ---- PowerPoint ----------------------------------------------------------------------------------

/** The deck as shapes (inches; sizes in points): the file and the preview draw the same list. */
function pptxSlides(r, accentHex) {
  var accent = safeHex(accentHex, '#B8F226').slice(1).toUpperCase();
  var CARD = '16181C', TEXT = 'F4F5F7', MUTED = '9CA3AF', ROWS = 10;
  var slides = [];
  var t = function (x, y, w, h, text, size, bold, color) { return { t: 'text', x: x, y: y, w: w, h: h, text: String(text), size: size, bold: bold, color: color }; };
  var title = [t(0.7, 0.7, 11.9, 0.9, 'JiksChrono working hours report', 36, true, accent),
    t(0.7, 1.6, 11.9, 0.5, [r.person, r.periodLabel].filter(function (s) { return String(s).trim(); }).join('   ·   '), 18, false, MUTED),
    { t: 'rect', x: 0.7, y: 2.5, w: 11.9, h: 3.6, fill: CARD, round: true },
    t(1.1, 2.8, 5.5, 0.5, 'Total tracked', 16, false, MUTED), t(1.1, 3.3, 5.5, 1.1, JC.formatMinutes(r.totalMinutes), 54, true, TEXT)];
  if (r.prefs.includeEarnings) title.push(t(7.0, 2.8, 5.3, 0.5, 'Earnings', 16, false, MUTED), t(7.0, 3.3, 5.3, 1.1, r.money(r.totalEarnings), 54, true, accent));
  title.push(t(1.1, 4.9, 11.0, 0.6, r.entries.length + ' entries · ' + r.clientCount + ' clients · ' + r.decimalHours(r.totalMinutes) + ' decimal hours', 16, false, MUTED));
  slides.push(title);
  if (r.entries.length) {
    var split = r.prefs.breakdownByProject || perProject(r.d).length > 0;
    var groups = split ? r.byProject() : r.byClient();
    var s = [t(0.6, 0.4, 12.0, 0.7, split ? 'Hours by project' : 'Hours by client', 28, true, accent)];
    var shown = groups.slice(0, 8), max = Math.max(1, Math.max.apply(null, shown.map(function (g) { return g.minutes; }))), y = 1.4;
    shown.forEach(function (g) {
      var barW = 5.2 * g.minutes / max;
      s.push(t(0.6, y, 4.6, 0.5, g.name, 14, false, TEXT), { t: 'rect', x: 5.3, y: y + 0.12, w: Math.max(0.08, barW), h: 0.28, fill: safeHex(g.color).slice(1).toUpperCase(), round: true },
        t(5.4 + barW, y, 3.0, 0.5, JC.formatMinutes(g.minutes) + (r.prefs.includeEarnings ? '  ·  ' + r.money(g.earnings) : ''), 13, false, MUTED));
      y += 0.62;
    });
    slides.push(s);
  }
  var projects = perProject(r.d);
  (projects.length ? projects : [r]).forEach(function (pr) {
  var pages = Math.ceil(pr.entries.length / ROWS);
  var logTitle = pr.projectName ? pr.projectName + ' · ' + JC.formatMinutes(pr.totalMinutes) : 'Timesheet log';
  for (var i = 0; i < pages; i++) {
    var chunk = pr.entries.slice(i * ROWS, (i + 1) * ROWS);
    var header = ['Date', 'Client', 'Project', 'Hours'].concat(r.prefs.includeEarnings ? ['Earnings'] : []);
    var rows = chunk.map(function (e) {
      return [JC.formatDateShort(e.date), JC.clientName(r.d, e.clientId), JC.projectName(r.d, e.projectId), JC.formatMinutes(JC.minutes(r.d, e))].concat(r.prefs.includeEarnings ? [r.money(JC.earnings(r.d, e))] : []);
    });
    slides.push([t(0.5, 0.35, 12.3, 0.7, pages > 1 ? logTitle + ' (' + (i + 1) + ' of ' + pages + ')' : logTitle, 26, true, accent),
      { t: 'table', x: 0.5, y: 1.2, widths: r.prefs.includeEarnings ? [2.0, 3.2, 3.9, 1.6, 1.6] : [2.2, 3.8, 4.6, 1.7], header: header, rows: rows, accent: accent }]);
  }
  });
  return slides;
}
function slidePage(shapes, i) {
  var PX = 72; // points per inch
  return { w: 13.333 * PX, h: 7.5 * PX, label: 'Slide {0}', args: [i + 1], draw: function (c) {
    c.fillStyle = '#0D0E10'; c.fillRect(0, 0, 13.333 * PX, 7.5 * PX);
    shapes.forEach(function (s) {
      if (s.t === 'rect') { c.fillStyle = '#' + s.fill; if (s.round) roundRect(c, s.x * PX, s.y * PX, s.w * PX, s.h * PX, 12); else c.fillRect(s.x * PX, s.y * PX, s.w * PX, s.h * PX); }
      else if (s.t === 'text') {
        var size = s.size;
        while (textW(s.text, size, s.bold) > s.w * PX && size > 8) size -= 1;
        setFont(c, size, s.bold); c.fillStyle = '#' + s.color;
        c.fillText(ellipsize(s.text, size, s.bold, s.w * PX), s.x * PX, s.y * PX + s.h * PX / 2 + size * 0.35);
      } else if (s.t === 'table') {
        var rowH = 0.46 * PX, x0 = s.x * PX, y0 = s.y * PX, totalW = JC.sum(s.widths, function (w) { return w; }) * PX;
        [s.header].concat(s.rows).forEach(function (row, ri) {
          var y = y0 + ri * rowH, x = x0;
          c.fillStyle = ri === 0 ? '#16181C' : ri % 2 ? '#0D0E10' : '#111316'; c.fillRect(x0, y, totalW, rowH);
          row.forEach(function (cell, ci) {
            var w = s.widths[ci] * PX, sz = ri === 0 ? 12 : 11.5;
            setFont(c, sz, ri === 0); c.fillStyle = ri === 0 ? '#' + s.accent : '#F4F5F7';
            var txt = ellipsize(cell, sz, ri === 0, w - 8);
            c.fillText(txt, x + (w - c.measureText(txt).width) / 2, y + rowH / 2 + sz * 0.35);
            c.fillStyle = '#4B5058'; c.fillRect(x, y, 0.75, rowH);
            x += w;
          });
          c.fillStyle = '#4B5058'; c.fillRect(x, y, 0.75, rowH); c.fillRect(x0, y, totalW, 0.75);
        });
        c.fillStyle = '#4B5058'; c.fillRect(x0, y0 + (s.rows.length + 1) * rowH, totalW, 0.75);
      }
    });
  } };
}
function buildPptx(slides, title) {
  return loadScript('vendor/pptxgen.bundle.js').then(function () {
    var pres = new window.PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    pres.title = title;
    slides.forEach(function (shapes) {
      var sl = pres.addSlide();
      sl.background = { color: '0D0E10' };
      shapes.forEach(function (s) {
        if (s.t === 'rect') sl.addShape(s.round ? pres.ShapeType.roundRect : pres.ShapeType.rect, { x: s.x, y: s.y, w: s.w, h: s.h, fill: { color: s.fill }, line: { color: s.fill, width: 0 }, rectRadius: s.round ? 0.12 : undefined });
        else if (s.t === 'text') sl.addText(s.text, { x: s.x, y: s.y, w: s.w, h: s.h, fontSize: s.size, bold: s.bold, color: s.color, fontFace: 'Arial', valign: 'middle', margin: 0, fit: 'shrink' });
        else if (s.t === 'table') {
          var rows = [s.header.map(function (h) { return { text: h, options: { bold: true, color: s.accent, fill: { color: '16181C' }, fontSize: 12 } }; })].concat(
            s.rows.map(function (row) { return row.map(function (v) { return { text: v, options: { color: 'F4F5F7', fontSize: 11.5 } }; }); }));
          sl.addTable(rows, { x: s.x, y: s.y, colW: s.widths, rowH: 0.46, align: 'center', valign: 'middle', border: { type: 'solid', pt: 0.75, color: '4B5058' }, fontFace: 'Arial' });
        }
      });
    });
    return pres.write({ outputType: 'blob' });
  });
}

// ---- the monthly timesheet -----------------------------------------------------------------------

var TS_COLS = { date: 92, times: 74, break: 38, worked: 50, target: 44, day: 52, balance: 52, note: 111, location: 100 };

function timesheetPages(ts, accentHex) {
  var tx = JC.TSText(ts.language), rtl = tx.rtl;
  var W = 595, H = 842, M = 40, ROW = 16, SUMMARY_HEIGHT = 110, RECORDS_TOP = 100, RECORD_LINE = 12.5;
  var INK = '#111214', MUTED = '#60646E', SHADE = '#ECEDF0', GRID = '#A0A4AC', HEAD = '#E2E4E9';
  var accent = darken(accentHex);
  var chosen = ts.columns.filter(function (id) { return TS_COLS[id]; });
  if (!chosen.length) chosen = Object.keys(TS_COLS);
  var scale = (W - 2 * M) / JC.sum(chosen, function (id) { return TS_COLS[id]; });
  var cols = chosen.map(function (id) { return { id: id, width: TS_COLS[id] * scale }; });

  var recordLines = function () {
    if (!ts.records.length) return [];
    var G = JC.Geo, width = W - 2 * M - 12;
    var placeText = function (g, work) {
      var s = G.label(g);
      if (work) s += ' · ' + (G.isAt(g, work) ? tx.atWork : tx.fromWork(G.distanceLabel(G.distanceM(g, work))));
      if (g.mock) s += ' · ' + tx.fakeLocation;
      return s;
    };
    var out = [];
    ts.records.forEach(function (rec) {
      var e = rec.entry;
      out.push([tx.dayDate(e.date) + '   ' + e.clockIn + ' – ' + e.clockOut, true]);
      var details = [];
      if (ts.showLocations) {
        details.push(tx.punchedIn + ': ' + (e.punchInPlace ? placeText(e.punchInPlace, rec.work) : tx.noLocation(e.noLocationReason.trim() || '—')));
        if (e.punchOutPlace) details.push(tx.punchedOut + ': ' + placeText(e.punchOutPlace, rec.work));
        e.attachments.filter(function (a) { return a.photo; }).forEach(function (a) { details.push(tx.photo + ': ' + JC.EditLog.time(a.takenAtMillis) + (a.place ? ' · ' + G.label(a.place) : '')); });
      }
      if (ts.showChanges) e.edits.forEach(function (c) {
        details.push(tx.change + ': ' + JC.EditLog.time(c.atMillis) + ' · ' + c.change + (c.reason.trim() ? ' · ' + tx.why + ': ' + c.reason : '') + (c.place ? ' · ' + tx.where + ': ' + G.label(c.place) : ''));
      });
      details.forEach(function (dt) { wrapWords(dt, 8, false, width).forEach(function (l) { out.push([l, false]); }); });
      out.push(['', false]);
    });
    return out;
  };

  // A pen that mirrors x positions and alignment for right-to-left pages.
  var pen = function (c) {
    var p = {
      text: function (text, x, w, y, size, color, bold, alignEnd, center) {
        if (!text) return;
        var s = size;
        while (textW(text, s, bold) > w && s > 5.5) s -= 0.25;
        var t = ellipsize(text, s, bold, w);
        setFont(c, s, bold); c.fillStyle = color || INK;
        var width = c.measureText(t).width, left = rtl ? W - x - w : x, atEnd = !!alignEnd !== rtl;
        c.fillText(t, center ? left + (w - width) / 2 : atEnd ? left + w - width : left, y);
      },
      rect: function (x, y, w, h, color) { c.fillStyle = color; c.fillRect(rtl ? W - x - w : x, y, w, h); },
      line: function (x, y, w, color, stroke) { p.rect(x, y - (stroke || 0.6) / 2, w, stroke || 0.6, color); },
      vline: function (x, y1, y2, color) { p.rect(x - 0.3, y1, 0.6, y2 - y1, color); },
    };
    return p;
  };
  var cell = function (id, d) {
    switch (id) {
      case 'date': return tx.dayDate(d.date);
      case 'times': return d.hasTime ? d.clockIn + ' – ' + d.clockOut : '—';
      case 'break': return d.hasTime ? tx.hours(d.breakMinutes) : '—';
      case 'worked': return tx.hours(d.totalMinutes);
      case 'target': return tx.hours(d.targetMinutes);
      case 'day': return tx.signed(d.dayBalance);
      case 'balance': return tx.signed(d.runningBalance);
      case 'location': return d.location;
      default: return d.notes.map(tx.note).concat(d.text.trim() ? [d.text] : []).join(', ');
    }
  };
  var header = function (p) {
    var half = (W - 2 * M) / 2;
    p.text(tx.title, M, half, 52, 11, accent, true);
    p.text(ts.employer, M + half, half, 56, 17, INK, true, true);
    p.text(ts.person, M, half, 96, 15, INK, true);
    p.text(tx.period(ts.start, ts.end), M + half, half, 96, 15, INK, true, true);
    return 140;
  };
  var table = function (p, rows, top) {
    var headTop = top - ROW, x = M;
    p.rect(M, headTop, W - 2 * M, ROW, HEAD);
    cols.forEach(function (col) { p.text(tx.col[col.id], x + 3, col.width - 6, top - 5, 8.5, INK, true, false, true); x += col.width; });
    p.line(M, headTop, W - 2 * M, GRID);
    p.line(M, top, W - 2 * M, INK, 1.2);
    var y = top;
    rows.forEach(function (d) {
      if (d.isWeekendLike) p.rect(M, y, W - 2 * M, ROW, SHADE);
      x = M;
      cols.forEach(function (col) { p.text(cell(col.id, d), x + 3, col.width - 6, y + ROW - 5, 8.5, INK, false, false, true); x += col.width; });
      y += ROW;
      p.line(M, y, W - 2 * M, GRID);
    });
    x = M;
    p.vline(x, headTop, y, GRID);
    cols.forEach(function (col) { x += col.width; p.vline(x, headTop, y, GRID); });
    return y;
  };
  var summary = function (p, top) {
    var gap = 18, w = (W - 2 * M - 2 * gap) / 3;
    var block = function (i, title, lines) {
      var x = M + i * (w + gap);
      p.text(title + ':', x, w, top, 9.5, INK, true);
      var y = top + 16;
      lines.forEach(function (l) {
        p.text(l[0], x, w * 0.52, y, 8.5, INK);
        p.text(l[1], x + w * 0.5, w * 0.5, y, 8.5, INK, l[2], true);
        if (l[2]) p.line(x, y - 11, w, INK, 0.8);
        y += 15;
      });
    };
    var both = function (m) { return tx.hours(m) + '  ' + tx.decimal(m); };
    var dash = function (m) { return m === 0 ? '—' : both(m); };
    block(0, tx.workingTime, [[tx.recorded, both(ts.recorded)], [tx.holidays, dash(ts.holidayMinutes)], [tx.vacation(ts.vacationDays), dash(ts.vacationMinutes)],
      [tx.sick(ts.sickDays), dash(ts.sickMinutes)], [tx.totalWorked, both(ts.totalWorked), true]]);
    block(1, tx.timeAccount, [[tx.totalWorked, both(ts.totalWorked)], [tx.totalTarget, both(ts.totalTarget)], [tx.difference, both(ts.difference), true],
      [tx.opening, both(ts.openingBalance)], [tx.closing, both(ts.closingBalance), true]]);
    var v = ts.vacation;
    block(2, tx.vacationAccount, [[tx.entitlement(v.year), tx.days(v.entitlement)], [tx.carryOver, tx.days(v.carryOver)], [tx.taken, tx.days(v.taken)], [tx.remaining, tx.days(v.remaining), true]]);
    p.text(tx.sickInYear(v.year, ts.sickDaysInYear), M, W - 2 * M, top + 100, 9, INK);
  };

  var firstTop = 140, otherTop = 96, bottom = H - 48;
  var plan = [], remaining = ts.days.slice(), top = firstTop;
  while (remaining.length) {
    var fit = Math.max(1, Math.floor((bottom - top - ROW) / ROW));
    plan.push(remaining.slice(0, fit)); remaining = remaining.slice(fit); top = otherTop;
  }
  if (!plan.length) plan.push([]);
  var lastTop = plan.length === 1 ? firstTop : otherTop;
  var summaryOwnPage = lastTop + ROW * (plan[plan.length - 1].length + 1) + 20 + SUMMARY_HEIGHT > bottom;
  var rl = recordLines(), perPage = Math.floor((bottom - RECORDS_TOP) / RECORD_LINE), recordPages = [];
  for (var i = 0; i < rl.length; i += perPage) recordPages.push(rl.slice(i, i + perPage));
  var count = plan.length + (summaryOwnPage ? 1 : 0) + recordPages.length;
  var pages = [];
  var page = function (drawBody) {
    var no = pages.length + 1;
    pages.push({ w: W, h: H, label: 'Page {0}', args: [no], draw: function (c) {
      c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
      var p = pen(c), half = (W - 2 * M) / 2;
      p.text(tx.generatedWith, M, half, H - 30, 7.5, MUTED);
      p.text(tx.stamp(ts.generatedAt) + ' | ' + no + '/' + count, M + half, half, H - 30, 7.5, MUTED, false, true);
      drawBody(p);
    } });
  };
  plan.forEach(function (rows, idx) {
    page(function (p) {
      var y = idx === 0 ? header(p) : otherTop;
      y = table(p, rows, y);
      if (idx === plan.length - 1 && !summaryOwnPage) summary(p, y + 20);
    });
  });
  if (summaryOwnPage) page(function (p) { summary(p, otherTop); });
  recordPages.forEach(function (lines) {
    page(function (p) {
      p.text(tx.recordsTitle, M, W - 2 * M, 56, 13, INK, true);
      p.text(tx.recordsNote, M, W - 2 * M, 74, 8, MUTED);
      var y = RECORDS_TOP;
      lines.forEach(function (l) {
        p.text(l[0], l[1] ? M : M + 12, W - 2 * M - (l[1] ? 0 : 12), y, l[1] ? 9 : 8, l[1] ? INK : MUTED, l[1]);
        y += RECORD_LINE;
      });
    });
  });
  return pages;
}

// ---- putting it together -------------------------------------------------------------------------

/**
 * Every file of the export, one per selected client with time in the range (the timesheet is
 * always one file). Each: { name, mime, pages (for the preview), lookAlike, make() → Promise<Blob> }.
 */
function buildExport(d) {
  var fmt = d.export.format, info = FORMAT_INFO[fmt], accent = d.settings.accentHex;
  if (fmt === 'TIMESHEET') {
    var ts = JC.buildTimesheet(d);
    var tpages = timesheetPages(ts, accent);
    var tname = 'Timesheet_' + ts.start + '_to_' + ts.end + '.pdf';
    return [{ name: tname, mime: info.mime, pages: tpages, make: function () { return pagesToPdf(tpages, tname); } }];
  }
  var clients = perClient(d);
  var parts = clients.length ? clients : [[null, d]];
  return parts.map(function (part) {
    var r = Report(part[1]);
    var name = 'JiksChrono_Report' + (part[0] ? '_' + fileTag(part[0].name) : '') + '_' + r.start + '_to_' + r.end + '.' + info.ext;
    var file = { name: name, mime: info.mime };
    switch (fmt) {
      case 'CSV': { var csv = buildCsv(r); file.pages = [{ label: 'File', args: [], lines: csv.replace(/\r/g, '').split('\n') }]; file.make = function () { return Promise.resolve(new Blob(['﻿' + csv], { type: info.mime })); }; break; }
      case 'TXT': { var txt = buildTxt(r); file.pages = [{ label: 'File', args: [], lines: txt.split('\n') }]; file.make = function () { return Promise.resolve(new Blob([txt], { type: info.mime })); }; break; }
      case 'XLSX': file.pages = xlsxSheets(r).map(function (m) { return { label: 'Sheet: {0}', args: [m.name], html: xlsxPreviewHtml(m) }; }); file.lookAlike = true; file.make = function () { return Promise.resolve(buildXlsx(r)); }; break;
      case 'PDF': {
        // Each project of the client starts on a new page, with its own table and totals.
        var projects = perProject(part[1]);
        var pp = projects.length ? [].concat.apply([], projects.map(function (pr) { return reportPdfPages(pr, accent); })) : reportPdfPages(r, accent);
        pp.forEach(function (pg, i) { pg.num = i + 1; pg.total = pp.length; pg.args = [i + 1]; });
        file.pages = pp; file.make = function () { return pagesToPdf(pp, name); }; break; }
      case 'PNG': { var pg = pngPage(r, accent); file.pages = [pg]; file.make = function () { return new Promise(function (res) { renderPage(pg, pg.w).toBlob(res, 'image/png'); }); }; break; }
      case 'PPTX': { var slides = pptxSlides(r, accent); file.pages = slides.map(slidePage); file.lookAlike = true; file.make = function () { return buildPptx(slides, name); }; break; }
    }
    return file;
  });
}
