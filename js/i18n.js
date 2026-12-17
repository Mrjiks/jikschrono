/* The app language, as on Android: English text is looked up in the German and Arabic tables
 * (js/strings.js, generated from the Android app). Exact phrases first, then templates such as
 * "Saved {0} to time sheets" whose parts are kept, and translated too when they are known phrases. */
(function (root) {
  'use strict';
  let lang = 'EN';
  let cache = new Map();
  let templates = null;
  const all = () => root.JC_STRINGS || {};
  // Phrases only the iPhone app uses (not in the Android Strings.kt).
  const EXTRA = {
    'Monthly record': ['Monatsnachweis', 'سجل شهري'],
    'A timesheet always covers one whole month': ['Ein Stundennachweis umfasst immer einen ganzen Monat', 'يغطي كشف الساعات دائمًا شهرًا كاملًا'],
    'This month': ['Dieser Monat', 'هذا الشهر'],
    "Hide": ["Ausblenden", "إخفاء"],
    "Sky blue": ["Himmelblau", "أزرق سماوي"],
    "Ocean blue": ["Ozeanblau", "أزرق محيطي"],
    "Orchid": ["Orchidee", "أوركيدي"],
    "Hot pink": ["Pink", "وردي فاقع"],
    "Tangerine": ["Mandarine", "يوسفي"],
    "Emerald": ["Smaragd", "زمردي"],
    "Teal": ["Petrol", "أزرق مخضر"],
    "Clients and projects to export": ["Zu exportierende Kunden und Projekte", "العملاء والمشاريع المراد تصديرها"],
    "Export preview": ["Exportvorschau", "معاينة التصدير"],
    "Report columns": ["Berichtsspalten", "أعمدة التقرير"],
    "{0} of {1} columns included": ["{0} von {1} Spalten enthalten", "{0} من {1} أعمدة مضمّنة"],
    "Import time entries": ["Zeiteinträge importieren", "استيراد إدخالات الوقت"],
    "From a CSV, Excel or PDF file, e.g. from Toggl, Clockify, Harvest or a clock-in app": ["Aus einer CSV-, Excel- oder PDF-Datei, z. B. von Toggl, Clockify, Harvest oder einer Stempel-App", "من ملف CSV أو Excel أو PDF، مثل Toggl أو Clockify أو Harvest أو تطبيق تسجيل الحضور"],
    "Import time entries adds entries from a CSV, Excel or PDF file. A PDF is only read; the file itself is not kept.": ["„Zeiteinträge importieren“ fügt Einträge aus einer CSV-, Excel- oder PDF-Datei hinzu. Ein PDF wird nur gelesen; die Datei selbst wird nicht gespeichert.", "«استيراد إدخالات الوقت» يضيف إدخالات من ملف CSV أو Excel أو PDF. يُقرأ ملف PDF فقط ولا يُحفظ الملف نفسه."],
    "Import PDF": ["PDF importieren", "استيراد PDF"],
    "Table in the PDF": ["Tabelle im PDF", "الجدول في ملف PDF"],
    "Lines with dates and times": ["Zeilen mit Datum und Uhrzeit", "أسطر بها تواريخ وأوقات"],
    "All text in the PDF": ["Gesamter Text im PDF", "كل النص في ملف PDF"],
    "This PDF is protected with a password.": ["Dieses PDF ist mit einem Passwort geschützt.", "ملف PDF هذا محمي بكلمة مرور."],
    "This PDF has no text to read. It may be a scanned image.": ["Dieses PDF enthält keinen lesbaren Text. Es ist vielleicht ein eingescanntes Bild.", "لا يحتوي ملف PDF هذا على نص قابل للقراءة. قد يكون صورة ممسوحة ضوئيًا."],
    "{0} day": ["{0} Tag", "{0} يوم"],
    "{0} days": ["{0} Tage", "{0} أيام"],
    "New": ["Neu","جديد"],
    "Previous period": ["Vorheriger Zeitraum","الفترة السابقة"],
    "No time recorded": ["Keine Zeit erfasst","لم يُسجَّل وقت"],
    "vs previous": ["im Vergleich zum Vorzeitraum","مقارنةً بالفترة السابقة"],
    "Average hourly rate": ["Durchschnittlicher Stundensatz","متوسط الأجر بالساعة"],
    "Compare by": ["Vergleichen nach","المقارنة حسب"],
    "Clients compared": ["Kunden im Vergleich","مقارنة العملاء"],
    "No time recorded in this period.": ["In diesem Zeitraum wurde keine Zeit erfasst.","لم يُسجَّل وقت في هذه الفترة."],
    "This period": ["Dieser Zeitraum","هذه الفترة"],
    "No project time in this period.": ["Keine Projektzeit in diesem Zeitraum.","لا وقت للمشاريع في هذه الفترة."],
    "Trend": ["Verlauf","الاتجاه"],
    "Days off & absences": ["Freie Tage & Abwesenheiten","أيام الإجازة والغياب"],
    "No sick days, vacation or days off in these periods.": ["Keine Krankheits-, Urlaubs- oder freien Tage in diesen Zeiträumen.","لا أيام مرض أو إجازة أو عطلة في هذه الفترات."],
    "Worked {0} of {1} target": ["{0} von {1} Soll gearbeitet","عملت {0} من هدف {1}"],
    "{0} credited for days off": ["{0} für freie Tage angerechnet","{0} محتسبة لأيام الإجازة"],
    "Balance {0}": ["Saldo {0}","الرصيد {0}"],
    "Targets & planned vs actual": ["Soll & Geplant vs. Ist","الأهداف والمخطط مقابل الفعلي"],
    "Quarter": ["Quartal","ربع سنة"],
    "Previous": ["Vorher","السابق"],
    "Last year": ["Vorjahr","العام الماضي"],
    "Year to date": ["Jahr bis heute","منذ بداية العام"],
    "Rate": ["Satz","الأجر"],
    "Share": ["Anteil","الحصة"],
    "Export records": ["Datensätze exportieren","تصدير السجلات"],
    "Dashboard": ["Dashboard","لوحة المعلومات"],
    "Next": ["Weiter","التالي"],
    "Import into client": ["Import für Kunde","الاستيراد إلى العميل"],
    "Every row goes to this client": ["Jede Zeile geht an diesen Kunden","كل الصفوف تذهب إلى هذا العميل"],
    "Choose a client first": ["Zuerst einen Kunden wählen","اختر عميلًا أولًا"],
    "Use this client": ["Diesen Kunden verwenden","استخدم هذا العميل"],
    "The imported hours go to this client.": ["Die importierten Stunden gehen an diesen Kunden.","تذهب الساعات المستوردة إلى هذا العميل."],
    "Per day": ["Pro Tag","يوميًا"],
    "Per week": ["Pro Woche","أسبوعيًا"],
    "Per month": ["Pro Monat","شهريًا"],
    "Top projects across clients": ["Top-Projekte aller Kunden","أهم المشاريع عبر العملاء"],
    "Projects compared": ["Projekte im Vergleich","مقارنة المشاريع"],
    "Tap a client to see its projects. The thin mark shows the previous period.": ["Tippe auf einen Kunden, um seine Projekte zu sehen. Die dünne Markierung zeigt den Vorzeitraum.","اضغط على عميل لرؤية مشاريعه. العلامة الرفيعة تُظهر الفترة السابقة."],
    "Hours, share of the client’s time, earnings and the effective hourly rate of each project.": ["Stunden, Anteil an der Zeit des Kunden, Einnahmen und effektiver Stundensatz je Projekt.","الساعات وحصة وقت العميل والأرباح والأجر الفعلي بالساعة لكل مشروع."],
    "Days per kind: this period, the one before, the same period last year and the year so far.": ["Tage je Art: dieser Zeitraum, der vorige, derselbe Zeitraum im Vorjahr und das Jahr bisher.","الأيام حسب النوع: هذه الفترة والسابقة ونفس الفترة من العام الماضي والعام حتى الآن."],
    "Days this period (top bar) and the period before (faded). Tap a client for more spans.": ["Tage in diesem Zeitraum (oberer Balken) und im vorigen (blass). Tippe auf einen Kunden für mehr Zeiträume.","أيام هذه الفترة (الشريط العلوي) والفترة السابقة (باهت). اضغط على عميل لمزيد من الفترات."],
    "Worked so far against each client’s target (the dark mark), and planned shifts against recorded time.": ["Bisher gearbeitet im Vergleich zum Soll jedes Kunden (dunkle Markierung) und geplante Schichten im Vergleich zur erfassten Zeit.","ما عملته حتى الآن مقابل هدف كل عميل (العلامة الداكنة)، والورديات المخططة مقابل الوقت المسجّل."],
  };
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function buildTemplates() {
    const src = Object.assign({}, EXTRA, all());
    templates = Object.keys(src).filter((k) => k.indexOf('{0}') >= 0).map((key) => {
      const pattern = key.split(/\{\d\}/).map(escRe).join('(.+?)');
      return { re: new RegExp('^' + pattern + '$', 's'), tr: src[key], weight: key.replace(/\{\d\}/g, '').length };
    }).sort((a, b) => b.weight - a.weight);
  }
  const pick = (pair) => (lang === 'DE' ? pair[0] : pair[1]);

  function translate(text) {
    const hit = all()[text] || EXTRA[text];
    if (hit && text.indexOf('{0}') < 0) return pick(hit);
    if (!templates) buildTemplates();
    for (const t of templates) {
      const m = t.re.exec(text);
      if (!m) continue;
      let out = pick(t.tr);
      m.slice(1).forEach((part, i) => {
        const known = all()[part] && part.indexOf('{0}') < 0 ? pick(all()[part]) : null;
        out = out.split('{' + i + '}').join(known || part);
      });
      return out;
    }
    return text;
  }

  root.I18N = {
    lang: () => lang,
    rtl: () => lang === 'AR',
    use(l) { if (l !== lang) { lang = l === 'DE' || l === 'AR' ? l : 'EN'; cache = new Map(); } },
    tr(text) {
      if (lang === 'EN' || text == null || !String(text).trim()) return text == null ? '' : String(text);
      text = String(text);
      if (cache.size > 3000) cache.clear();
      if (!cache.has(text)) cache.set(text, translate(text));
      return cache.get(text);
    },
    /** A known phrase with {0}, {1}… filled in, e.g. format("Starts at {0}", "07:00"). */
    format(key, ...args) {
      const pair = all()[key] || EXTRA[key];
      let out = lang === 'EN' || !pair ? key : pick(pair);
      args.forEach((a, i) => { out = out.split('{' + i + '}').join(String(a)); });
      return out;
    },
  };
})(typeof self !== 'undefined' ? self : globalThis);
