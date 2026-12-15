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
  };
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function buildTemplates() {
    templates = Object.keys(all()).filter((k) => k.indexOf('{0}') >= 0).map((key) => {
      const pattern = key.split(/\{\d\}/).map(escRe).join('(.+?)');
      return { re: new RegExp('^' + pattern + '$', 's'), tr: all()[key], weight: key.replace(/\{\d\}/g, '').length };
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
      let out = lang === 'EN' || !all()[key] ? key : pick(all()[key]);
      args.forEach((a, i) => { out = out.split('{' + i + '}').join(String(a)); });
      return out;
    },
  };
})(typeof self !== 'undefined' ? self : globalThis);
