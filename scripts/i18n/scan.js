// ============================================================
// Пошук і заміна українських текстів у JS та HTML — для мовних збірок
// (scripts/build-i18n.js). Без залежностей.
//
// Одиниця перекладу — шматок тексту між HTML-тегами. Вставки ${…} і
// 'a' + x + 'b' стають {0}, {1}…; у перекладі вони мають іти в тому ж порядку.
// Прості теги без атрибутів (<b>, <br>…) лишаються всередині одиниці.
// ============================================================
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const PH0 = 0xe000;                       // вставка №k у тексті — символ U+E000+k
const isPh = (c) => c >= "\ue000" && c <= "\uf8ff";

// ── Лексер JS ──────────────────────────────────────────────
const REGEX_AFTER_WORD = new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "instanceof", "await", "yield"]);

function cook(raw) {
  return raw.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r?\n|[\s\S])/g, (_, e) => {
    if (e[0] === "u") return String.fromCodePoint(parseInt(e.replace(/[u{}]/g, ""), 16));
    if (e[0] === "x" && e.length === 3) return String.fromCharCode(parseInt(e.slice(1), 16));
    if (/^\r?\n$/.test(e)) return "";
    return { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" }[e] ?? e;
  });
}
function uncook(s, quote) {
  s = s.replace(/\\/g, "\\\\");
  if (quote === "`") return s.replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
  return s.replace(/\n/g, "\\n").replace(/\r/g, "\\r").split(quote).join("\\" + quote);
}

// Токени: {t:'str', a,b (межі вмісту), q}, {t:'tpl', parts:[str|expr…]}, {t:'p', v}, {t:'w', v}
function lex(src, from = 0, untilBrace = false) {
  const out = [];
  let i = from, depth = 0;
  const prevAllowsRegex = () => {
    const p = out[out.length - 1];
    if (!p) return true;
    if (p.t === "w") return REGEX_AFTER_WORD.has(p.v);
    if (p.t === "p") return ![")", "]", "}"].includes(p.v);
    return false;
  };
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && d === "/") { i = src.indexOf("\n", i); if (i < 0) i = src.length; continue; }
    if (c === "/" && d === "*") { i = src.indexOf("*/", i + 2) + 2; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out.push({ t: "str", q: c, a: i + 1, b: j, start: i, end: j + 1 });
      i = j + 1; continue;
    }
    if (c === "`") {
      const tok = { t: "tpl", parts: [], start: i };
      let j = i + 1, a = j;
      for (;;) {
        if (src[j] === "\\") { j += 2; continue; }
        if (src[j] === "`") { tok.parts.push({ t: "str", q: "`", a, b: j }); break; }
        if (src[j] === "$" && src[j + 1] === "{") {
          tok.parts.push({ t: "str", q: "`", a, b: j });
          const inner = lex(src, j + 2, true);
          tok.parts.push({ t: "expr", a: j + 2, b: inner.end, tokens: inner.tokens });
          j = inner.end + 1; a = j; continue;
        }
        j++;
      }
      tok.end = j + 1; out.push(tok); i = j + 1; continue;
    }
    if (c === "/" && prevAllowsRegex()) {
      let j = i + 1, cls = false;
      while (src[j] !== "/" || cls) { if (src[j] === "\\") j++; else if (src[j] === "[") cls = true; else if (src[j] === "]") cls = false; j++; }
      j++; while (/[a-z]/i.test(src[j] || "")) j++;
      out.push({ t: "re", start: i, end: j }); i = j; continue;
    }
    if (/[\p{L}\p{N}_$#]/u.test(c)) {
      let j = i; while (j < src.length && /[\p{L}\p{N}_$#]/u.test(src[j])) j++;
      if (/\d/.test(c) && src[j] === ".") { j++; while (/[\w]/.test(src[j])) j++; }
      out.push({ t: "w", v: src.slice(i, j), start: i, end: j }); i = j; continue;
    }
    if (untilBrace) { if (c === "{") depth++; if (c === "}" && depth-- === 0) return { tokens: out, end: i }; }
    const two = src.slice(i, i + 2);
    const v = ["=>", "==", "!=", "<=", ">=", "&&", "||", "??", "++", "--", "+=", "-=", "**", "?."].includes(two) ? two : c;
    out.push({ t: "p", v, start: i, end: i + v.length }); i += v.length;
  }
  return { tokens: out, end: i };
}

// ── Повідомлення: рядок або ланцюжок 'a' + x + 'b' ─────────
// Повертає [{ parts: [{t:'str',a,b,q} | {t:'expr'}] , ctx }]
const OPEN = { "(": ")", "[": "]", "{": "}" };
const STOP = new Set([",", ";", ")", "]", "}", "?", ":", "&&", "||", "??", "=>", "=", "+=", "-=", "==", "!=", "<", ">", "<=", ">=", "-", "*", "/", "%"]);
function messages(src, tokens, out = []) {
  const isStr = (t) => t && (t.t === "str" || t.t === "tpl");
  const push = (t, parts) => { if (t.t === "tpl") parts.push(...t.parts); else parts.push(t); };
  const inner = (list) => list && list.length && messages(src, list, out);
  const insideTpl = (t) => { if (t.t === "tpl") t.parts.forEach((p) => inner(p.tokens)); };
  // рядок, за яким іде «+», кінець виразу чи новий вираз, — ланка ланцюжка; 'а'.split(…) — ні
  const isLink = (i) => isStr(tokens[i]) && (!tokens[i + 1] || tokens[i + 1].t !== "p" || tokens[i + 1].v === "+" || STOP.has(tokens[i + 1].v));
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (!isStr(t)) { i++; continue; }
    const parts = [], first = i;
    if (!isLink(i)) { push(t, parts); insideTpl(t); i++; }
    else for (;;) {
      if (isLink(i)) { push(tokens[i], parts); insideTpl(tokens[i]); i++; }
      else { // операнд-вираз до наступного «+» або кінця ланцюжка
        const st = i; let depth = 0;
        while (i < tokens.length) {
          const v = tokens[i].t === "p" ? tokens[i].v : null;
          if (depth === 0 && (v === "+" || STOP.has(v))) break;
          if (OPEN[v]) depth++; else if (v === ")" || v === "]" || v === "}") depth--;
          i++;
        }
        if (i === st) break;
        parts.push({ t: "expr" });
        inner(tokens.slice(st, i));
      }
      if (tokens[i] && tokens[i].t === "p" && tokens[i].v === "+") { i++; continue; }
      break;
    }
    out.push({ parts, prev: tokens[first - 1], prev2: tokens[first - 2], next: tokens[i] });
  }
  return out;
}

// ── Одиниці всередині HTML-рядка ───────────────────────────
const INLINE = /^<\/?(b|strong|em|i|u|br|code|small)\s*\/?>$/i;
const ATTR = /(^|[\s"'])([a-zA-Z-]+)=(?:"([^"]*)"|'([^']*)')/g;

// Межі одиниць [a, b) у тексті J.
function units(J) {
  const res = [];
  const addText = (a, b) => {
    const s = J.slice(a, b);
    if (!CYR.test(s)) return;
    // краї: пробіли, емодзі, розділові знаки й порожні теги перекладу не потребують
    let x = 0, y = s.length;
    for (;;) {
      const m = /^(?:[^\p{L}\p{N}\ue000-\uf8ff<({«"'„“%+&-]+|<br\s*\/?>|&nbsp;)/u.exec(s.slice(x, y)); if (m) { x += m[0].length; continue; }
      const n = /(?:[\s:.,!?…→✓·—•🔥✨🎉💎🏆️]|<br\s*\/?>|&nbsp;)$/u.exec(s.slice(x, y)); if (n) { y -= n[0].length; continue; }
      const w = /^<(b|strong|em|i|u|code|small)>([\s\S]*)<\/\1>$/i.exec(s.slice(x, y));
      if (w && !new RegExp("</?" + w[1] + ">", "i").test(w[2])) { x += w[1].length + 2; y -= w[1].length + 3; continue; }
      break;
    }
    // самотній тег на краю: «Текст</b>» чи «<b>Текст» — поза одиницею
    for (;;) {
      const u = s.slice(x, y);
      const m = /^<\/?[a-z]+\s*\/?>\s*/i.exec(u), n = /\s*<\/?[a-z]+\s*\/?>$/i.exec(u);
      if (m && /^<\//.test(m[0])) { x += m[0].length; continue; }
      if (n && !/^\s*<\//.test(n[0])) { y -= n[0].length; continue; }
      const open = (u.match(/<(b|strong|em|i|u|code|small)>/gi) || []).length, close = (u.match(/<\/(b|strong|em|i|u|code|small)>/gi) || []).length;
      if (m && open > close) { x += m[0].length; continue; }
      if (n && close > open) { y -= n[0].length; continue; }
      break;
    }
    if (CYR.test(s.slice(x, y))) res.push([a + x, a + y]);
  };
  const addAttr = (name, a, b) => {
    const v = J.slice(a, b);
    if (!CYR.test(v)) return;
    if (/^on/i.test(name)) { // onclick="fn('Текст')"
      const re = /'((?:\\.|[^'\\])*)'|&quot;(.*?)&quot;/g; let m;
      while ((m = re.exec(v))) if (CYR.test(m[0])) { const s = m[1] ?? m[2], o = a + m.index + (m[1] != null ? 1 : 6); addText(o, o + s.length); }
    } else if (name !== "class" && name !== "style" && name !== "id" && name !== "href") addText(a, b);
  };
  let i = 0, textFrom = 0;
  while (i < J.length) {
    if (J[i] === "<" && /[a-zA-Z/!]/.test(J[i + 1] || "")) {
      if (J.startsWith("<!--", i)) { addText(textFrom, i); i = J.indexOf("-->", i) + 3 || J.length; textFrom = i; continue; }
      let j = i + 1, q = null;
      while (j < J.length && (q || J[j] !== ">")) { if (q) { if (J[j] === q) q = null; } else if (J[j] === '"' || J[j] === "'") q = J[j]; j++; }
      const tag = J.slice(i, j + 1);
      if (!INLINE.test(tag)) {
        addText(textFrom, i);
        ATTR.lastIndex = 0; let m;
        const re = new RegExp(ATTR.source, "g");
        while ((m = re.exec(tag))) { const v = m[3] ?? m[4]; addAttr(m[2], i + m.index + m[0].length - 1 - v.length, i + m.index + m[0].length - 1); }
        textFrom = j + 1;
      }
      i = j + 1; continue;
    }
    i++;
  }
  addText(textFrom, J.length);
  return res;
}

// Ключ словника: пробіли зведено, вставки перенумеровано з нуля.
function keyOf(s) {
  let k = 0;
  return s.replace(/\s+/g, " ").replace(/[\ue000-\uf8ff]/g, () => `{${k++}}`);
}

// ── Застосування ───────────────────────────────────────────
// Ітерує одиниці повідомлення; tr(key) → переклад або null.
function applyMessage(src, msg, tr, edits) {
  let J = "", ph = 0;
  const map = []; // [початок у J, кінець, частина]
  for (const p of msg.parts) {
    if (p.t === "expr") { J += String.fromCharCode(PH0 + (ph++ % 6000)); continue; }
    p.raw = src.slice(p.a, p.b); p.value = cook(p.raw);
    map.push([J.length, J.length + p.value.length, p]); J += p.value;
  }
  if (!CYR.test(J)) return;
  const repl = []; // [a, b, текст] у координатах J
  for (const [a, b] of units(J)) {
    const u = J.slice(a, b), t = tr(keyOf(u), msg, u);
    if (t == null) continue;
    const pieces = t.split(/\{\d+\}/), gaps = [];
    let from = a;
    for (let i = a; i <= b; i++) if (i === b || isPh(J[i])) { gaps.push([from, i]); from = i + 1; }
    if (pieces.length !== gaps.length) throw new Error(`Переклад «${t}» має інші вставки, ніж «${keyOf(u)}»`);
    gaps.forEach(([x, y], k) => repl.push([x, y, pieces[k]]));
  }
  if (!repl.length) return;
  for (const [s, e, p] of map) {
    let v = p.value, changed = false;
    for (const [x, y, t] of repl.slice().reverse()) {
      if (y < s || x > e || (x === y && !(t && x >= s && x <= e))) continue;
      if (x === y) { if (p.t !== "str" || repl.done?.has(x)) continue; (repl.done ||= new Set()).add(x); }
      const from = Math.max(x, s) - s, to = Math.min(y, e) - s;
      if (from === to && x !== y) continue;
      const put = x >= s ? t : ""; // текст, розірваний на два рядки, цілком іде в перший
      v = v.slice(0, from) + put + v.slice(to); changed = true;
    }
    if (changed) edits.push([p.a, p.b, uncook(v, p.q)]);
  }
}
function applyEdits(src, edits) {
  edits.sort((x, y) => x[0] - y[0]);
  let out = "", at = 0;
  for (const [a, b, t] of edits) { if (a < at) throw new Error("Заміни перетнулись біля " + a); out += src.slice(at, a) + t; at = b; }
  return out + src.slice(at);
}

function translateJs(src, tr) {
  const edits = [];
  for (const m of messages(src, lex(src).tokens)) applyMessage(src, m, tr, edits);
  return applyEdits(src, edits);
}

// Сторінка: текст і атрибути — як у рядках, вміст <script> — як JS, <style> і JSON-LD — не чіпаємо.
function translateHtml(html, tr) {
  const edits = [];
  const re = /<!--[\s\S]*?-->|<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  const skip = []; let m;
  while ((m = re.exec(html))) {
    skip.push([m.index, m.index + m[0].length]);
    if (m[1] && /script/i.test(m[1]) && !/ld\+json/.test(m[2]) && CYR.test(m[3])) {
      const o = m.index + m[0].indexOf(">") + 1;
      const js = translateJs(m[3], tr);
      if (js !== m[3]) edits.push([o, o + m[3].length, js]);
    }
  }
  let blank = html;
  for (const [a, b] of skip) blank = blank.slice(0, a) + "<!--" + " ".repeat(b - a - 7) + "-->" + blank.slice(b);
  for (const [a, b] of units(blank)) {
    const u = html.slice(a, b), t = tr(keyOf(u), null, u);
    if (t != null) edits.push([a, b, t]);
  }
  return applyEdits(html, edits);
}

// Повідомлення цілком (для текстів сервера): "Мінімум {0} символів"
function wholeMessages(src) {
  const out = [];
  for (const m of messages(src, lex(src).tokens)) {
    let J = "", ph = 0;
    for (const p of m.parts) J += p.t === "expr" ? String.fromCharCode(PH0 + ph++) : cook(src.slice(p.a, p.b));
    if (CYR.test(J)) out.push({ J, m });
  }
  return out;
}

module.exports = { CYR, lex, messages, units, keyOf, translateJs, translateHtml, wholeMessages, cook };
