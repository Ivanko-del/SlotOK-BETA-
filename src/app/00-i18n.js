// ============================================================
// МОВИ: українська — в /, англійська — в /en/, німецька — в /de/
// ============================================================
// Тексти перекладає не браузер, а збірка: scripts/build-i18n.js робить із
// index.html, app.js і shared/*.js копії в en/ та de/ за словником
// src/i18n/dict.json. Тому в коді й далі пишемо просто українською.
//
// Тут — лише те, чого збірка зробити не може: перекласти текст, який
// приходить із сервера чи з бази (помилки, історія, питання вікторини).
// У збірці для en/de замість null нижче стоїть { d: {укр: переклад}, p: [[regex, переклад]], s: […] },
// де s — лише повідомлення, загорнуті в ukOnly().
const I18N_RT = null; /* i18n-runtime */
const APP_LANG = document.documentElement.lang || 'uk';

const _i18nCache = new Map();
const _I18N_CYR = /[А-Яа-яІіЇїЄєҐґ]/;
// Текст сервера або бази → мовою сторінки. Невідомий текст лишається як є.
function tr(text) {
  if(!I18N_RT || typeof text !== 'string' || !_I18N_CYR.test(text)) return text;
  if(!_i18nCache.has(text)) {
    if(_i18nCache.size > 2000) _i18nCache.clear();
    _i18nCache.set(text, _trPart(text, 0));
  }
  return _i18nCache.get(text);
}
function _trPart(text, depth) {
  if(!_I18N_CYR.test(text) || depth > 4) return text;
  // краї (емодзі, пробіли, крапка в кінці) у словник не входять — як і в збірці
  const m = /^([^\p{L}\p{N}«"„“]*)([\s\S]*?)([\s:.,!?…]*)$/u.exec(text);
  const core = m[2].replace(/\s+/g, ' ');
  let out = Object.hasOwn(I18N_RT.d, core) ? I18N_RT.d[core] : null;
  if(out === null) out = _trByPattern(I18N_RT.p, core, depth);
  // «Дощова скриня: +₴50» — шматками між розділовими знаками й сумами
  if(out === null) {
    const parts = m[2].split(/(\s*(?:[:·|()\n]|\s[—–-]\s|[+−-]?₴\s?\d[\d\s.,]*|[+−-]\d[\d.,]*)\s*)/);
    if(parts.length > 1) out = parts.map((p, i) => (i % 2 ? p : _trPart(p, depth + 1))).join('');
  }
  return out === null ? text : m[1] + out + m[3];
}

function _trByPattern(list, core, depth) {
  for(const [re, t] of list) {
    const g = re.exec(core);
    if(g) { let k = 1; return t.replace(/\{\d+\}/g, () => _trPart(g[k++], depth + 1)); }
  }
  return null;
}

// Навпаки: назва гри мовою сторінки → українська. Для спільних записів у базі
// (стрічка виграшів), які бачать гравці з будь-якою мовою.
let _i18nBack = null;
function ukText(text) {
  if(!I18N_RT) return text;
  if(!_i18nBack) {
    _i18nBack = new Map();
    for(const [uk, t] of Object.entries(I18N_RT.d)) if(!_i18nBack.has(t)) _i18nBack.set(t, uk);
  }
  return _i18nBack.get(text) || text;
}

// Текст, який піде в базу для ІНШИХ гравців (особисте повідомлення, спільний чат):
// збірка його не перекладає, а кожен отримувач бачить своєю мовою через tr().
const ukOnly = (text) => text;
// Повідомлення з чату чи листування. Слова самих гравців не перекладаємо, тож від
// гравця впізнаємо лише готові тексти з ukOnly(). Службовий відправник («🏦 SlotOK»)
// має в імені пробіл чи значок, яких у ніку бути не може.
function trMsg(text, sender) {
  if(!I18N_RT || typeof text !== 'string' || !_I18N_CYR.test(text)) return text;
  const m = /^([^\p{L}\p{N}«"„“]*)([\s\S]*?)([\s:.,!?…]*)$/u.exec(text);
  const out = _trByPattern(I18N_RT.s, m[2].replace(/\s+/g, ' '), 0);
  if(out !== null) return m[1] + out + m[3];
  return sender && /[^\p{L}\p{N}_-]/u.test(sender) ? tr(text) : text;
}

// ── Вибір мови ──────────────────────────────────────────────
// Вибір пам'ятає localStorage.slotok_lang; перше відкриття — за мовою браузера
// (короткий скрипт на початку <head> в index.html).
const APP_LANGS = { uk: 'Українська', en: 'English', de: 'Deutsch' };
function setAppLang(lang) {
  if(!APP_LANGS[lang] || lang === APP_LANG) return;
  try { localStorage.setItem('slotok_lang', lang); } catch(e) {}
  location.href = (lang === 'uk' ? '/' : '/' + lang + '/') + location.search + location.hash;
}
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-lang-select]').forEach(s => { s.value = APP_LANG; });
});
