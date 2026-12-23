// Набір «друкарських» фігур для обкладинок ігор: фарби, растр, зсув другого
// відбитка, карти, кубики, фішки… Сцени — в scenes.js, збірка — scripts/build-covers.js.
// Полотно 300×400. Нижні ~90 px закриває паперова наліпка з назвою (її малює HTML,
// бо назва перекладається), тож головне тримаємо в y 20…300.
//
// glyphs.json — обриси цифр і літер шрифту Unbounded Black
// (SIL Open Font License 1.1, github.com/googlefonts/unbounded).
const GLYPHS = require("./glyphs.json");

const W = 300, H = 400;
const C = {
  ink: "#15142B", paper: "#FBF3E2", white: "#FFFFFF", grey: "#C9C3D6", steel: "#8C93B8",
  coral: "#FF6B3D", orange: "#FF9A3D", yellow: "#FFC93C", lemon: "#FFE58A",
  red: "#E0314F", pink: "#FF6F91", rose: "#FFB3C1",
  teal: "#22B8A6", mint: "#8FE3CF", forest: "#0F5A4E", green: "#5CC04A", lime: "#C4E86B",
  blue: "#3E6BFF", sky: "#8CCBFF", navy: "#1F2766", deep: "#141a46",
  violet: "#7C5CFF", lilac: "#C9B6FF", plum: "#4A1F5E", brown: "#9A5B34", sand: "#F0C88A",
};
const n = (v) => String(Math.round(v * 10) / 10);
const attrs = (o) => Object.entries(o).map(([k, v]) => ` ${k}="${typeof v === "number" ? n(v) : v}"`).join("");
// Штрих заданий на корені SVG (див. ROOT), тож фігура без власного stroke — з обводкою.
const ROOT = `fill="none" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"`;
const el = (tag, o) => `<${tag}${attrs(o)}/>`;

// ── прості фігури (зі штрихом за замовчуванням; line: false — без нього) ──
const pen = (fill, o = {}) => { const { line, ...rest } = o; return { ...(fill === "none" ? {} : { fill }), ...(line === false ? { stroke: "none" } : {}), ...rest }; };
const path = (d, fill, o) => el("path", { d, ...pen(fill, o) });
const circle = (cx, cy, r, fill, o) => el("circle", { cx, cy, r, ...pen(fill, o) });
const ellipse = (cx, cy, rx, ry, fill, o) => el("ellipse", { cx, cy, rx, ry, ...pen(fill, o) });
const rect = (x, y, w, h, r, fill, o) => el("rect", { x, y, width: w, height: h, rx: r, ...pen(fill, o) });
const poly = (pts, fill, o) => path("M" + pts.map((p) => n(p[0]) + " " + n(p[1])).join("L") + "Z", fill, o);
const line = (d, color = C.ink, w = 5, o = {}) => el("path", { d, ...(color === C.ink ? {} : { stroke: color }), ...(w === 5 ? {} : { "stroke-width": w }), ...o });
const flat = (d, fill) => el("path", { d, fill, stroke: "none" });
const g = (t, ...kids) => `<g${t ? ` transform="${t}"` : ""}>${kids.join("")}</g>`;
const at = (x, y, rot, k, ...kids) => g(`translate(${n(x)} ${n(y)})${rot ? ` rotate(${n(rot)})` : ""}${k && k !== 1 ? ` scale(${Math.round(k * 1000) / 1000})` : ""}`, ...kids);

// Другий відбиток: той самий обрис однією фарбою, зсунутий убік.
const mis = (d, fill, under, dx = 8, dy = 8, o) => el("path", { d, fill: under, stroke: "none", transform: `translate(${dx} ${dy})` }) + path(d, fill, o);

// ── тло ──
const bg = (color) => (w, h) => el("rect", { width: w, height: h, fill: color, stroke: "none" });
// Растр: крапки, що меншають від кута (cx, cy) — головна прикмета ризографа.
// Крапка — риска нульової довжини з круглими кінцями: удесятеро коротше за дуги.
function halftone(cx, cy, r, color, step = 15, max = 5.6) {
  const byR = {};
  for (let row = 0, y = cy - r; y <= cy + r; y += step * 0.866, row++) {
    for (let x = cx - r + (row % 2 ? step / 2 : 0); x <= cx + r; x += step) {
      const k = 1 - Math.hypot(x - cx, y - cy) / r;
      if (k <= 0.04) continue;
      const q = Math.round(Math.min(max, 1 + k * max * 1.25) * 2) ;
      (byR[q] = byR[q] || []).push(`M${Math.round(x)} ${Math.round(y)}h.1`);
    }
  }
  return `<g stroke="${color}">${Object.entries(byR).map(([q, d]) => `<path stroke-width="${q}" d="${d.join("")}"/>`).join("")}</g>`;
}
function rays(cx, cy, count, color, R = 520, turn = 0) {
  let d = "";
  for (let i = 0; i < count; i++) {
    const a = ((i * 2 + turn) * Math.PI) / count, b = a + Math.PI / count;
    d += `M${n(cx)} ${n(cy)}L${n(cx + R * Math.cos(a))} ${n(cy + R * Math.sin(a))}L${n(cx + R * Math.cos(b))} ${n(cy + R * Math.sin(b))}Z`;
  }
  return flat(d, color);
}
function starPts(cx, cy, R, r, count, turn = -90) {
  const p = [];
  for (let i = 0; i < count * 2; i++) {
    const a = ((turn + (i * 180) / count) * Math.PI) / 180, q = i % 2 ? r : R;
    p.push([cx + q * Math.cos(a), cy + q * Math.sin(a)]);
  }
  return p;
}
const star = (cx, cy, R, fill, count = 5, inner = 0.45, o) => poly(starPts(cx, cy, R, R * inner, count), fill, o);
const spark = (cx, cy, R, fill = C.white) => poly(starPts(cx, cy, R, R * 0.28, 4), fill, { line: false });
function grid(x, y, w, h, step, color, sw = 2) {
  let d = "";
  for (let i = x; i <= x + w + 0.1; i += step) d += `M${n(i)} ${n(y)}V${n(y + h)}`;
  for (let i = y; i <= y + h + 0.1; i += step) d += `M${n(x)} ${n(i)}H${n(x + w)}`;
  return line(d, color, sw);
}

// ── написи обрисами (шрифт у <img> не вантажиться) ──
function text(str, x, y, size, fill, o = {}) {
  const k = size / 100, gap = o.gap || 0;
  const chars = [...String(str)].map((c) => (c === " " ? { w: 40, d: "" } : GLYPHS[c]));
  const wide = chars.reduce((s, c) => s + c.w + gap, -gap);
  let cx = 0;
  const kids = chars.map((c) => {
    const s = c.d ? `<path${cx ? ` transform="translate(${n(cx)})"` : ""} d="${c.d}"/>` : "";
    cx += c.w + gap;
    return s;
  }).join("");
  const paint = o.line ? ` stroke="${o.stroke || C.ink}" stroke-width="${n(o.line / k)}" paint-order="stroke"` : ' stroke="none"';
  return `<g transform="translate(${n(x)} ${n(y)})${o.rot ? ` rotate(${o.rot})` : ""} scale(${Math.round(k * 1000) / 1000}) translate(${n(-wide / 2)} 36.5)" fill="${fill}"${paint}>${kids}</g>`;
}

// ── масті ──
const SUIT = {
  h: "M0 40C-15 25-42 7-42-14C-42-30-30-39-19-39C-9-39-3-34 0-26C3-34 9-39 19-39C30-39 42-30 42-14C42 7 15 25 0 40Z",
  s: "M0-42C12-25 42-8 42 13C42 27 31 34 21 34C13 34 7 30 4 24C5 33 9 38 15 42H-15C-9 38-5 33-4 24C-7 30-13 34-21 34C-31 34-42 27-42 13C-42-8-12-25 0-42Z",
  d: "M0-44L32 0L0 44L-32 0Z",
  c: "M0-42C12-42 21-33 21-22C21-16 18-11 14-7C19-9 23-9 26-9C36-9 43-1 43 9C43 20 35 28 25 28C15 28 8 22 4 16C5 28 9 37 15 42H-15C-9 37-5 28-4 16C-8 22-15 28-25 28C-35 28-43 20-43 9C-43-1-36-9-26-9C-23-9-19-9-14-7C-18-11-21-16-21-22C-21-33-12-42 0-42Z",
};
const suitColor = (s) => (s === "h" || s === "d" ? C.red : C.ink);
const suit = (s, x, y, size, fill, o) => at(x, y, 0, size / 84, path(SUIT[s], fill || suitColor(s), { line: false, ...o }));

// Карта з центром у (x, y)
function card(x, y, rot, rank, s, o = {}) {
  const w = o.w || 112, h = w * 1.42, col = o.color || suitColor(s), rs = w * 0.25;
  const face = [
    o.shadow === false ? "" : rect(-w / 2 + 7, -h / 2 + 7, w, h, 12, o.shadow || C.ink, { line: false }),
    rect(-w / 2, -h / 2, w, h, 12, o.face || C.paper),
    rank ? text(rank, -w / 2 + w * 0.2, -h / 2 + w * 0.24, rs, col) : "",
    rank && s ? suit(s, -w / 2 + w * 0.2, -h / 2 + w * 0.48, w * 0.17, col) : "",
    o.center === false ? "" : o.center || (s ? suit(s, w * 0.08, h * 0.1, w * 0.56, col) : ""),
  ];
  return at(x, y, rot, 1, ...face);
}
// Сорочка карти: сітка ромбів
function cardBack(x, y, rot, w = 112, a = C.red, b = C.paper) {
  const h = w * 1.42;
  let d = "";
  for (let i = -w / 2 + 16; i < w / 2 - 8; i += 16) for (let j = -h / 2 + 18; j < h / 2 - 8; j += 16) d += `M${n(i)} ${n(j - 5)}l5 5l-5 5l-5-5Z`;
  return at(x, y, rot, 1, rect(-w / 2 + 7, -h / 2 + 7, w, h, 12, C.ink, { line: false }), rect(-w / 2, -h / 2, w, h, 12, b), rect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16, 7, a, { line: false }), flat(d, b));
}

// ── кубики ──
const PIPS = { 1: [[50, 50]], 2: [[27, 27], [73, 73]], 3: [[25, 25], [50, 50], [75, 75]], 4: [[27, 27], [73, 27], [27, 73], [73, 73]], 5: [[25, 25], [75, 25], [50, 50], [25, 75], [75, 75]], 6: [[27, 24], [73, 24], [27, 50], [73, 50], [27, 76], [73, 76]] };
const pips = (v, color, r = 10) => flat(PIPS[v].map(([x, y]) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`).join(""), color);
const die = (x, y, size, v, rot, fill = C.paper, dot = C.ink, under = C.ink) => at(x, y, rot, size / 100, rect(-42, -42, 100, 100, 20, under, { line: false }), rect(-50, -50, 100, 100, 20, fill, { "stroke-width": 500 / size }), g("translate(-50 -50)", pips(v, dot)));
// Об'ємний кубик (ізометрія): верх, ліва й права грані
function cube(x, y, s, vals, cols, dot = C.ink, rot = 0) {
  const u = 0.866 * s, v = s / 2, m = (a, b, c, d, e, f) => `matrix(${[a, b, c, d, e, f].map((q) => Math.round(q * 1000) / 1000).join(" ")})`;
  const face = (pts, col, mt, val) => poly(pts, col) + (val ? g(mt, pips(val, dot, 9.5)) : "");
  return at(x, y, rot, 1,
    face([[-u, -v], [0, -s], [u, -v], [0, 0]], cols[0], m(u / 100, -v / 100, u / 100, v / 100, -u, -v), vals[0]),
    face([[-u, -v], [0, 0], [0, s], [-u, v]], cols[1], m(u / 100, v / 100, 0, s / 100, -u, -v), vals[1]),
    face([[0, 0], [u, -v], [u, v], [0, s]], cols[2], m(u / 100, -v / 100, 0, s / 100, 0, 0), vals[2]));
}

// ── фішки, монети, кулі ──
function chip(x, y, r, col, o = {}) {
  let d = "";
  for (let i = 0; i < 6; i++) {
    const a = (i * 60 * Math.PI) / 180, w = 0.2, p = (R, q) => `${n(R * Math.cos(q))} ${n(R * Math.sin(q))}`;
    d += `M${p(r, a - w)}A${r} ${r} 0 0 1 ${p(r, a + w)}L${p(r * 0.7, a + w)}A${n(r * 0.7)} ${n(r * 0.7)} 0 0 0 ${p(r * 0.7, a - w)}Z`;
  }
  return at(x, y, o.rot || 0, 1, circle(6, 6, r, o.under || C.ink, { line: false }), circle(0, 0, r, col), flat(d, C.paper), circle(0, 0, r * 0.62, col, { "stroke-width": 3 }), o.label ? text(o.label, 0, 0, r * 0.55, C.paper, { rot: -(o.rot || 0) }) : "", circle(0, 0, r, "none"));
}
const coin = (x, y, r, label, o = {}) => at(x, y, o.rot || 0, 1, circle(o.dx ?? 7, o.dy ?? 7, r, o.under || C.ink, { line: false }), circle(0, 0, r, o.fill || C.yellow), circle(0, 0, r * 0.76, "none", { "stroke-width": 3 }), label ? (SUIT[label] ? suit(label, 0, 0, r * 0.8, C.ink) : text(label, 0, 0, o.size || r * 0.7, C.ink)) : "", line(`M${n(-r * 0.86)} ${n(-r * 0.12)}A${n(r * 0.88)} ${n(r * 0.88)} 0 0 1 ${n(-r * 0.3)} ${n(-r * 0.82)}`, C.white, 5));
const ball = (x, y, r, label, col, o = {}) => at(x, y, o.rot || 0, 1, circle(7, 7, r, o.under || C.ink, { line: false }), circle(0, 0, r, col), circle(0, 0, r * 0.62, C.paper, { "stroke-width": 3 }), text(label, 0, 0, o.size || r * 0.55, C.ink));

// ── колесо з секторів ──
function wheel(cx, cy, r, count, cols, turn = 0) {
  let s = "";
  for (let i = 0; i < count; i++) {
    const a = ((i * 360) / count + turn) * (Math.PI / 180), b = (((i + 1) * 360) / count + turn) * (Math.PI / 180);
    s += path(`M${n(cx)} ${n(cy)}L${n(cx + r * Math.cos(a))} ${n(cy + r * Math.sin(a))}A${n(r)} ${n(r)} 0 0 1 ${n(cx + r * Math.cos(b))} ${n(cy + r * Math.sin(b))}Z`, cols[i % cols.length], { "stroke-width": 3 });
  }
  return s + circle(cx, cy, r, "none", { "stroke-width": 6 });
}

const speed = (x, y, len, count, gap, color, rot = 0) => at(x, y, rot, 1, line(Array.from({ length: count }, (_, i) => `M${i % 2 ? 12 : 0} ${i * gap}h${len - (i % 3) * 14}`).join(""), color, 6));

module.exports = { W, H, C, ROOT, n, el, path, circle, ellipse, rect, poly, line, flat, g, at, mis, bg, halftone, rays, star, starPts, spark, grid, text, SUIT, suit, card, cardBack, die, cube, chip, coin, ball, wheel, speed };
