// Сцени обкладинок. Кожна — { bg, back?(w, h, cx), art } :
//   bg   — колір тла (він же — колір широкої версії для вітрини на Головній);
//   back — малюнок тла для полотна w×h (промені, растр), cx — центр сюжету;
//   art  — сам сюжет у координатах 300×400.
const K = require("./kit.js");
const { C, path, circle, ellipse, rect, poly, line, flat, g, at, mis, halftone, rays, star, spark, grid, text, suit, card, cardBack, die, cube, chip, coin, ball, wheel, speed } = K;

const tone = (color, corner = "tr", r = 210) => (w, h) => halftone(corner[1] === "r" ? w : 0, corner[0] === "t" ? 0 : h, r, color);
const sun = (color, count = 14, y = 165) => (w, h, cx) => rays(cx, y, count, color, Math.hypot(w, h));
const both = (...f) => (w, h, cx) => f.map((q) => q(w, h, cx)).join("");

const rocket = (body, fin, glass, flame) => [
  path("M-16 62C-24 86-10 104 0 128C10 104 24 86 16 62Z", flame), path("M-7 62C-10 78-4 88 0 100C4 88 10 78 7 62Z", C.lemon, { line: false }),
  path("M-30 18C-56 30-60 56-58 78L-24 58Z", fin), path("M30 18C56 30 60 56 58 78L24 58Z", fin),
  path("M0-100C36-70 42-14 28 62H-28C-42-14-36-70 0-100Z", body), path("M0-100C16-87 26-68 31-46H-31C-26-68-16-87 0-100Z", fin),
  circle(0, -10, 17, glass), line("M-8-15A12 12 0 0 1 0-21", C.white, 4),
].join("");
const bomb = (body, fuse = true) => circle(0, 12, 68, body) + rect(-17, -72, 34, 24, 5, body) + (fuse ? line("M0-72C2-100 30-104 46-88", C.ink, 6) + star(52, -86, 24, C.yellow, 8, 0.5) + star(52, -86, 10, C.white, 6, 0.5, { line: false }) : "") + path("M-46-2A50 50 0 0 1-16-34", "none", { stroke: C.white, "stroke-width": 9 });
const mine = (r, col) => { let d = ""; for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; d += `M0 0L${K.n(Math.cos(a) * r * 1.42)} ${K.n(Math.sin(a) * r * 1.42)}`; } return line(d, C.ink, r * 0.3) + circle(0, 0, r, col) + circle(-r * 0.32, -r * 0.34, r * 0.24, C.white, { line: false }); };
const snowflake = (r, color, w = 5) => { let d = ""; for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a), p = (t, k) => `${K.n(r * (t * c - k * s))} ${K.n(r * (t * s + k * c))}`; d += `M0 0L${p(1, 0)}M${p(0.62, 0)}L${p(0.86, 0.24)}M${p(0.62, 0)}L${p(0.86, -0.24)}`; } return line(d, color, w); };
const crown = (fill, jewel) => path("M-78 44L-92-34L-44 2L0-58L44 2L92-34L78 44Z", fill) + rect(-78, 40, 156, 26, 6, fill) + circle(-92, -40, 11, jewel) + circle(92, -40, 11, jewel) + circle(0, -66, 13, jewel) + flat("M-40 53a7 7 0 1 0 14 0a7 7 0 1 0-14 0M-7 53a7 7 0 1 0 14 0a7 7 0 1 0-14 0M26 53a7 7 0 1 0 14 0a7 7 0 1 0-14 0", jewel);
const sword = (blade, hilt) => path("M0-130L15-108V30H-15V-108Z", blade) + line("M0-104V22", C.ink, 3) + rect(-36, 28, 72, 16, 7, hilt) + rect(-9, 44, 18, 36, 5, C.brown) + circle(0, 88, 12, hilt);
const gem = { // самоцвіти для «Три в ряд»
  tri: (c, l) => path("M0-44L48 38H-48Z", c) + flat("M0-30L-24 14H-6Z", l),
  hex: (c, l) => path("M-24-42H24L46 0L24 42H-24L-46 0Z", c) + flat("M-18-30H8L-12 0H-32Z", l),
  brill: (c, l) => path("M-32-38H32L52-10L0 46L-52-10Z", c) + line("M-52-10H52M-32-38L-16-10L0 46L16-10L32-38M-16-10L0-38L16-10", C.ink, 3.5) + flat("M-28-32H-8L-20-14H-42Z", l),
  sq: (c, l) => path("M-28-42H28L42-28V28L28 42H-28L-42 28V-28Z", c) + rect(-24, -24, 48, 48, 6, l, { "stroke-width": 3 }),
};
const waves = (y, color, amp = 14, w = 300) => { let d = `M-20 ${y}`; for (let x = -20; x < w + 20; x += 40) d += `q10 ${-amp} 20 0t20 0`; return path(d + `V420H-20Z`, color); };
const pawn = (c) => path("M-20-6C-10 8-14 30-34 50H34C14 30 10 8 20-6Z", c) + circle(0, -28, 28, c) + rect(-42, 48, 84, 18, 8, c) + line("M-14-38A16 16 0 0 1-2-46", C.white, 5);
const horse = "M-46 74H56C58 34 62-14 34-48C28-56 18-62 8-66L6-92L-14-72C-42-60-52-34-72-10C-80 0-76 16-64 20C-52 24-46 12-34 10C-22 8-14 8-8 0C-6 26-42 38-46 74Z";
const bolt = "M18-90L-44 12H-6L-22 90L46-22H8Z";

module.exports = {
  bingo: {
    bg: C.violet, back: both(tone(C.pink, "br", 230), tone(C.plum, "tl", 170)),
    art: at(150, 160, -7, 1, rect(-98, -118, 210, 236, 14, C.ink, { line: false }), rect(-106, -126, 210, 236, 14, C.paper), rect(-106, -126, 210, 48, 14, C.yellow), text("BINGO", 0, -101, 34, C.ink, { gap: 6 }), grid(-92, -66, 180, 162, 36.1, C.ink, 3),
      ...[[-74, -48], [-2, -12], [34, 24], [-38, 60], [70, -48]].map(([x, y]) => circle(x, y, 13, C.pink, { line: false })))
      + ball(74, 262, 42, "7", C.coral, { rot: -14, size: 38 }) + ball(222, 226, 56, "42", C.teal, { rot: 12, size: 34 }),
  },
  quizbattle: {
    bg: C.coral, back: both(sun(C.orange, 12, 170), tone(C.red, "bl", 190)),
    art: mis("M26 66H196A18 18 0 0 1 214 84V178A18 18 0 0 1 196 196H96L58 232V196H44A18 18 0 0 1 26 178V84A18 18 0 0 1 44 66Z", C.paper, C.ink) + text("?", 120, 132, 108, C.violet, { line: 6 })
      + mis("M122 176H256A18 18 0 0 1 274 194V262A18 18 0 0 1 256 280H244V312L208 280H140A18 18 0 0 1 122 262V194A18 18 0 0 1 122 176Z", C.teal, C.ink) + text("!", 198, 228, 78, C.yellow, { line: 6 }) + spark(248, 74, 30, C.yellow) + spark(38, 268, 22, C.white),
  },
  royale: {
    bg: C.plum, back: (w, h, cx) => [210, 165, 120].map((r, i) => circle(cx, 180, r, i % 2 ? "none" : C.violet, { stroke: C.pink, "stroke-width": 4, "stroke-dasharray": "3 14", "fill-opacity": i ? 0.35 : 0.22 })).join("") + halftone(w, h, 210, C.pink),
    art: at(150, 196, 42, 1.02, sword(C.grey, C.yellow)) + at(150, 196, -42, 1.02, sword(C.paper, C.yellow)) + at(158, 126, -5, 1, g("translate(8 8)", flat("M-78 44L-92-34L-44 2L0-58L44 2L92-34L78 44V66H-78Z", C.ink))) + at(150, 118, -5, 1, crown(C.yellow, C.red)) + spark(52, 58, 24, C.white) + spark(254, 78, 16, C.white),
  },
  holdem: {
    bg: C.forest, back: both(tone(C.teal, "tl", 230), tone(C.teal, "br", 200)),
    art: card(112, 142, -15, "A", "s", { w: 128 }) + card(196, 158, 11, "K", "h", { w: 128 }) + chip(82, 272, 46, C.coral, { rot: 14, label: "5" }) + chip(230, 284, 38, C.blue, { rot: -8 }) + chip(150, 292, 34, C.yellow, { rot: 20 }),
  },
  eights: {
    bg: C.pink, back: both(sun(C.rose, 10, 170), tone(C.red, "br", 190)),
    art: card(74, 178, -26, "8", "c", { w: 104 }) + card(226, 178, 26, "8", "d", { w: 104 }) + card(150, 158, 0, "", "", { w: 148, center: g("", path("M0-86A40 40 0 0 1 0-6A40 40 0 0 1 0-86ZM0 82A48 48 0 0 1 0-14A48 48 0 0 1 0 82Z", "none", { stroke: C.ink, "stroke-width": 38 }), path("M0-86A40 40 0 0 1 0-6A40 40 0 0 1 0-86ZM0 82A48 48 0 0 1 0-14A48 48 0 0 1 0 82Z", "none", { stroke: C.violet, "stroke-width": 28 })) }),
  },
  durak: {
    bg: C.yellow, back: both(sun(C.lemon, 12, 170), tone(C.orange, "bl", 210)),
    art: card(92, 236, -20, "6", "d", { w: 100 }) + card(208, 236, 20, "9", "s", { w: 100 }) + card(150, 226, 0, "J", "h", { w: 104, center: g("", circle(6, 22, 27, C.sand, { "stroke-width": 4 }), flat("M-5 17a4 4 0 1 0 8 0a4 4 0 1 0-8 0M10 17a4 4 0 1 0 8 0a4 4 0 1 0-8 0", C.ink), line("M-6 30C0 40 12 40 18 30", C.ink, 4)) })
      + at(152, 118, 0, 1.12, path("M-62 40C-104 6-108-34-92-60C-66-52-48-34-30 6Z", C.red), path("M62 40C104 6 108-34 92-60C66-52 48-34 30 6Z", C.teal), path("M-44 30C-34-30-20-62 0-84C20-62 34-30 44 30Z", C.violet), rect(-66, 28, 132, 24, 12, C.paper), circle(-94, -66, 14, C.yellow), circle(94, -66, 14, C.yellow), circle(0, -92, 14, C.yellow)),
  },
  snowballs: {
    bg: C.blue, back: (w, h) => halftone(0, h, 240, C.sky) + [[34, 60, 20], [262, 250, 16], [60, 210, 12], [w - 26, 40, 24], [w * 0.5, 30, 12]].map(([x, y, r]) => at(x, y, 12, 1, snowflake(r, C.sky, 4))).join(""),
    art: speed(18, 96, 78, 4, 22, C.white, -14) + circle(170, 112, 66, C.ink, { line: false }) + circle(162, 104, 66, C.white) + path("M112 128C124 160 190 176 220 134C206 156 146 166 112 128Z", C.sky, { line: false }) + flat("M136 74a7 7 0 1 0 14 0a7 7 0 1 0-14 0M176 92a5 5 0 1 0 10 0a5 5 0 1 0-10 0M156 118a4 4 0 1 0 8 0a4 4 0 1 0-8 0", C.sky)
      + at(178, 246, 18, 1.1, path("M-38 62V-6C-38-34-22-50 0-50C22-50 38-34 38-6V62Z", C.red), path("M-36 4C-58-14-74-4-70 14C-66 32-48 36-36 34Z", C.red), rect(-48, 44, 96, 34, 12, C.paper), line("M-26 50V70M-8 50V70M10 50V70M28 50V70", C.grey, 5), at(2, 0, 0, 1, snowflake(20, C.paper, 5))),
  },
  ludo: {
    bg: C.paper, back: () => "",
    art: at(150, 160, -8, 1, rect(-126, -126, 268, 268, 24, C.ink, { line: false }), rect(-134, -134, 268, 268, 24, C.white), rect(-134, -134, 108, 108, 22, C.red), rect(26, -134, 108, 108, 22, C.green), rect(-134, 26, 108, 108, 22, C.blue), rect(26, 26, 108, 108, 22, C.yellow), ...[[-80, -80], [80, -80], [-80, 80], [80, 80]].map(([x, y]) => circle(x, y, 30, C.paper)), poly([[-26, -26], [26, -26], [0, 0]], C.green), poly([[-26, 26], [26, 26], [0, 0]], C.blue), poly([[-26, -26], [-26, 26], [0, 0]], C.red), poly([[26, -26], [26, 26], [0, 0]], C.yellow), grid(-26, -134, 52, 108, 26, C.ink, 3), grid(-26, 26, 52, 108, 26, C.ink, 3), grid(-134, -26, 108, 52, 26, C.ink, 3), grid(26, -26, 108, 52, 26, C.ink, 3))
      + at(100, 118, -6, 1.12, pawn(C.coral)) + at(196, 200, 8, 1.28, pawn(C.violet)) + die(76, 266, 74, 6, -16, C.paper),
  },
  livecrash: {
    bg: C.navy, back: (w, h) => halftone(w, 0, 230, C.violet) + flat([[40, 60], [90, 30], [230, 210], [270, 120], [30, 180], [w - 60, 70], [w * 0.45, 90], [w * 0.7, 250]].map(([x, y]) => `M${x - 3} ${y}a3 3 0 1 0 6 0a3 3 0 1 0-6 0`).join(""), C.white),
    art: line("M-10 300C70 290 130 220 160 150", C.coral, 10, { "stroke-dasharray": "2 18" }) + at(72, 214, 34, 0.5, rocket(C.paper, C.teal, C.sky, C.coral)) + at(244, 226, 24, 0.42, rocket(C.paper, C.yellow, C.sky, C.coral)) + at(176, 128, 30, 1.1, rocket(C.paper, C.pink, C.sky, C.coral))
      + path("M-20 318C70 276 230 276 320 318V420H-20Z", C.teal) + flat("M50 316a16 9 0 1 0 32 0a16 9 0 1 0-32 0M190 304a22 9 0 1 0 44 0a22 9 0 1 0-44 0", C.forest),
  },
  minesweeper: {
    bg: C.teal, back: both(tone(C.mint, "tr", 230), tone(C.forest, "bl", 170)),
    art: at(150, 166, -7, 1, rect(-116, -116, 248, 248, 12, C.ink, { line: false }), rect(-124, -124, 248, 248, 12, C.sand), ...[0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3].map((j) => {
      const x = -120 + i * 60, y = -120 + j * 60, k = `${i}${j}`, open = { "00": 1, "10": 2, "11": 1, "01": 1, "21": 3, "12": 2, "33": 1, "32": 2 };
      return rect(x + 3, y + 3, 54, 54, 7, open[k] ? C.paper : C.lime, { "stroke-width": 3.5 }) + (open[k] ? text(open[k], x + 30, y + 30, 32, [0, C.blue, C.forest, C.red][open[k]]) : "");
    })))
      + at(214, 118, -7, 1, line("M-14-46V46", C.ink, 7), path("M-12-46L44-24L-12-2Z", C.red)) + at(104, 252, 0, 1, circle(8, 8, 46, C.ink, { line: false }), mine(42, C.coral)),
  },
  battleship: {
    bg: C.sky, back: (w, h, cx) => halftone(w, 0, 200, C.white) + circle(cx - 82, 86, 40, C.yellow) + at(0, 0, 0, 1, line(`M0 60h${w}`, "none", 0)),
    art: g("translate(0 -14)", path("M58 178V146H96V116H128V84H158V116H190V146H232V178Z", C.grey), rect(108, 128, 14, 12, 3, C.navy, { "stroke-width": 3 }), rect(134, 128, 14, 12, 3, C.navy, { "stroke-width": 3 }), rect(160, 128, 14, 12, 3, C.navy, { "stroke-width": 3 }), line("M143 84V48M143 50L170 60L143 70", C.ink, 5), path("M143 48L172 59L143 70Z", C.red), line("M66 148L30 132M224 148L262 132", C.ink, 10), path("M20 176H280L250 246H56Z", C.navy), line("M34 200H266", C.coral, 8))
      + g("", (() => { const w = waves(222, C.blue); return w; })(), (() => waves(262, C.navy, 12))()) + at(226, 236, 0, 1, circle(0, 0, 44, "none", { stroke: C.paper, "stroke-width": 7 }), line("M0-60V-26M0 60V26M-60 0H-26M60 0H26", C.paper, 7), circle(0, 0, 8, C.red, { line: false })),
  },
  fourrow: {
    bg: C.yellow, back: both(tone(C.orange, "tr", 230), tone(C.lemon, "bl", 220)),
    art: at(150, 176, -8, 1, rect(-118, -100, 252, 236, 20, C.ink, { line: false }), rect(-126, -108, 252, 236, 20, C.blue), ...[0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3].map((j) => {
      const win = i + j === 3, red = win, yel = { "33": 1, "23": 1, "32": 1, "13": 1, "22": 1 }[`${i}${j}`];
      return circle(-90 + i * 60, -72 + j * 55, 22, red ? C.red : yel && !win ? C.yellow : C.navy, { "stroke-width": 4 }) + (red ? line(`M${-101 + i * 60} ${-78 + j * 55}a14 14 0 0 1 9-9`, C.white, 4) : "");
    })), line("M-90 93L90-72", C.white, 7, { "stroke-dasharray": "1 16" })) + at(238, 44, 0, 1, circle(5, 5, 26, C.ink, { line: false }), circle(0, 0, 26, C.red), line("M-14-8a16 16 0 0 1 10-9", C.white, 5)) + speed(212, 2, 4, 1, 1, C.ink, 90),
  },
  plinko3d: {
    bg: C.deep, back: both(tone(C.violet, "tl", 220), tone(C.pink, "br", 200)),
    art: path("M150 6L292 266H8Z", C.navy) + [3, 4, 5, 6].map((q, row) => Array.from({ length: q }, (_, i) => { const x = 150 + (i - (q - 1) / 2) * 42, y = 84 + row * 42; return ellipse(x + 3, y + 12, 10, 5, C.ink, { line: false }) + circle(x, y, 10, C.sky, { "stroke-width": 4 }) + circle(x - 3, y - 3, 3, C.white, { line: false }); }).join("")).join("")
      + [C.red, C.orange, C.yellow, C.green, C.yellow, C.orange, C.red].map((c, i) => path(`M${5 + i * 42} 250h36l-5 40h-26Z`, c, { "stroke-width": 4 })).join("") + line("M132 30L146 64L176 104L156 146", C.pink, 6, { "stroke-dasharray": "2 12" }) + circle(156, 156, 24, C.ink, { line: false }) + circle(151, 150, 24, C.pink) + circle(143, 142, 6, C.white, { line: false }),
  },
  wheel3d: {
    bg: C.coral, back: both(sun(C.orange, 14, 165), tone(C.red, "bl", 200)),
    art: ellipse(158, 262, 118, 30, C.red, { line: false }) + at(150, 160, -16, 1, g("translate(20 22)", circle(0, 0, 118, C.ink, { line: false })), g("translate(12 13)", circle(0, 0, 118, C.brown)), wheel(0, 0, 118, 12, [C.yellow, C.violet, C.paper, C.teal]), circle(0, 0, 118, "none", { stroke: C.paper, "stroke-width": 5 }), circle(0, 0, 122, "none"), circle(0, 0, 34, C.paper), star(0, 0, 22, C.coral)) + path("M124 18H176L150 66Z", C.red),
  },
  craps: {
    bg: C.red, back: both(tone(C.pink, "tr", 230), tone(C.plum, "bl", 190)),
    art: ellipse(150, 280, 130, 22, C.plum, { line: false }) + cube(112, 128, 82, [6, 3, 5], [C.white, C.paper, C.rose], C.ink, -10) + cube(200, 222, 66, [1, 4, 2], [C.lemon, C.yellow, C.orange], C.ink, 12),
  },
  slot5: {
    bg: C.teal, back: both(sun(C.mint, 12, 160), tone(C.forest, "br", 190)),
    art: rect(14, 92, 272, 160, 14, C.ink, { line: false }) + rect(8, 84, 272, 160, 14, C.coral) + [0, 1, 2, 3, 4].map((i) => rect(18 + i * 51.6, 96, 45, 136, 6, C.paper, { "stroke-width": 4 })).join("") + [["d", 122, C.blue], ["h", 206, C.pink]].map(([s, y, c]) => [0, 4].map((i) => suit(s, 40 + i * 51.6, y, 30, c)).join("")).join("") + [1, 3].map((i) => text("7", 40.5 + i * 51.6, 122, 30, C.red) + star(40.5 + i * 51.6, 206, 16, C.yellow, 5, 0.45, { "stroke-width": 3 })).join("")
      + at(150, 168, 0, 1.25, line("M-26 26C-22-20 4-48 40-62M28 20C30-12 34-36 40-62", C.forest, 8), path("M40-62C62-86 88-76 96-60C76-46 54-50 40-62Z", C.green), circle(-30, 38, 32, C.red), circle(30, 34, 32, C.red), line("M-48 30a20 20 0 0 1 14-14M12 26a20 20 0 0 1 14-14", C.white, 6)),
  },
  match3: {
    bg: C.lilac, back: both(tone(C.violet, "bl", 230), tone(C.white, "tr", 200)),
    art: [["hex", 62, 74, C.teal, C.mint], ["tri", 238, 72, C.green, C.lime], ["sq", 64, 262, C.blue, C.sky], ["hex", 236, 262, C.orange, C.lemon]].map(([k, x, y, c, l]) => at(x, y, 0, 0.82, gem[k](c, l))).join("")
      + rect(6, 116, 288, 104, 22, C.paper, { "stroke-dasharray": "12 12" }) + [56, 150, 244].map((x, i) => at(x + 5, 175, 0, 0.92, flat("M-32-38H32L52-10L0 46L-52-10Z", C.ink)) + at(x, 169, 0, 0.92, gem.brill(C.pink, C.rose)) + spark(x + 26, 134, 13 + i * 2, C.white)).join("") + star(150, 74, 30, C.yellow, 5) + suit("h", 150, 266, 58, C.red, { stroke: C.ink, "stroke-width": 7 }),
  },
  slots: {
    bg: C.red, back: both(sun(C.coral, 16, 150), tone(C.plum, "bl", 190)),
    art: line("M262 108V188", C.ink, 14) + line("M262 108V188", C.grey, 6) + circle(262, 92, 20, C.yellow) + path("M28 246H252L268 296H12Z", C.plum) + rect(36, 64, 216, 188, 24, C.ink, { line: false }) + rect(28, 56, 216, 188, 24, C.yellow) + path("M56 56C70 16 202 16 216 56Z", C.coral) + star(136, 40, 17, C.yellow) + [0, 1, 2].map((i) => rect(46 + i * 62, 88, 56, 118, 8, C.paper) + text("7", 74 + i * 62, 148, 56, C.red, { line: 4 }) + line(`M${50 + i * 62} 104h48M${50 + i * 62} 190h48`, C.grey, 4)).join("") + line("M32 147H240", C.coral, 5) + rect(108, 222, 56, 12, 6, C.ink, { line: false }),
  },
  diamond: {
    bg: C.navy, back: both(sun(C.blue, 12, 160), tone(C.violet, "br", 200)),
    art: at(158, 170, 0, 2.15, flat("M-32-38H32L52-10L0 46L-52-10Z", C.ink)) + at(150, 160, 0, 2.15, path("M-32-38H32L52-10L0 46L-52-10Z", C.sky, { "stroke-width": 2.8 }), flat("M-16-10H16L0 46Z", C.white), flat("M-32-38L-16-10H-52Z M32-38L16-10H52Z", C.blue), flat("M-32-38H0L-16-10Z", C.white), line("M-52-10H52M-32-38L-16-10L0 46L16-10L32-38M-16-10L0-38L16-10", C.ink, 2)) + spark(56, 66, 28) + spark(252, 88, 20) + spark(238, 262, 26) + spark(52, 252, 14),
  },
  crash: {
    bg: C.coral, back: (w, h, cx) => grid(0, 10, w, h, 40, C.orange, 2.5) + halftone(w, 0, 220, C.yellow),
    art: path("M-10 300C90 296 150 230 190 118L300 118V420H-10Z", C.red, { line: false }) + line("M-10 300C90 296 150 230 190 118", C.ink, 9) + at(206, 104, 26, 1.02, rocket(C.paper, C.navy, C.sky, C.yellow)) + text("×10", 86, 78, 54, C.paper, { line: 9, rot: -8 }),
  },
  mines: {
    bg: C.plum, back: both(tone(C.violet, "tr", 230), tone(C.red, "bl", 190)),
    art: [[24, 40], [116, 26], [24, 132], [208, 210], [24, 224], [116, 232]].map(([x, y], i) => rect(x + 5, y + 5, 76, 76, 14, C.ink, { line: false }) + rect(x, y, 76, 76, 14, i % 3 ? C.violet : C.lilac) + (i % 2 ? "" : at(x + 38, y + 40, 0, 0.58, gem.brill(C.teal, C.mint)))).join("") + at(184, 156, 10, 1.22, circle(8, 20, 68, C.ink, { line: false }), bomb(C.coral)),
  },
  blackjack: {
    bg: C.forest, back: both(tone(C.green, "br", 230), (w, h, cx) => circle(cx, 420, 240, "none", { stroke: C.teal, "stroke-width": 5 })),
    art: card(104, 150, -12, "A", "s", { w: 138 }) + card(200, 164, 12, "J", "d", { w: 138 }) + star(150, 268, 66, C.yellow, 12, 0.78) + text("21", 150, 268, 50, C.ink),
  },
  plinko: {
    bg: C.pink, back: both(tone(C.red, "bl", 220), tone(C.rose, "tr", 220)),
    art: [1, 2, 3, 4, 5, 6].map((q, r) => Array.from({ length: q + 1 }, (_, i) => circle(150 + (i - q / 2) * 44, 40 + r * 38, 8, C.ink, { line: false })).join("")).join("") + line("M150 6L172 40L150 78L172 116L194 154L216 192L238 250", C.paper, 7, { "stroke-dasharray": "2 14" }) + circle(200, 172, 27, C.ink, { line: false }) + circle(194, 165, 27, C.yellow) + line("M180 158a16 16 0 0 1 10-10", C.white, 5) + [C.violet, C.teal, C.paper, C.teal, C.violet].map((c, i) => rect(12 + i * 56, 262, 50, 34, 9, c)).join(""),
  },
  dice: {
    bg: C.yellow, back: both(sun(C.lemon, 10, 170), tone(C.coral, "br", 210)),
    art: speed(10, 210, 66, 4, 20, C.ink, -18) + die(162, 160, 178, 5, 16, C.coral, C.paper) + die(66, 72, 62, 2, -14, C.paper) + spark(256, 52, 22, C.white),
  },
  fortune: {
    bg: C.violet, back: both(sun("#8f73ff", 14, 170), tone(C.plum, "bl", 200)),
    art: circle(158, 180, 126, C.ink, { line: false }) + circle(150, 172, 126, C.yellow) + Array.from({ length: 16 }, (_, i) => circle(150 + 117 * Math.cos((i * Math.PI) / 8), 172 + 117 * Math.sin((i * Math.PI) / 8), 5, C.paper, { "stroke-width": 2 })).join("") + wheel(150, 172, 106, 8, [C.coral, C.paper, C.teal, C.pink], 22.5) + circle(150, 172, 24, C.yellow) + star(150, 172, 14, C.ink, 5, 0.45, { line: false }) + path("M126 20H174L150 74Z", C.red),
  },
  poker: {
    bg: C.blue, back: both(sun("#5a82ff", 12, 200), tone(C.navy, "br", 210)),
    art: ["10", "J", "Q", "K", "A"].map((r, i) => at(150, 330, (i - 2) * 17, 1, card(0, -186, 0, r, "h", { w: 88 }))).join("") + coin(150, 268, 40, "s", { under: C.ink }),
  },
  videpoker: {
    bg: C.teal, back: both(tone(C.forest, "tr", 230), tone(C.mint, "bl", 190)),
    art: path("M40 284H260L282 300H18Z", C.plum) + rect(34, 34, 248, 254, 26, C.ink, { line: false }) + rect(26, 26, 248, 254, 26, C.coral) + rect(46, 48, 208, 142, 16, C.deep) + line("M56 70H244M56 94H244M56 118H244M56 142H244M56 166H244", C.navy, 5) + card(104, 120, -8, "Q", "s", { w: 74, shadow: false }) + card(150, 116, 0, "Q", "h", { w: 74, shadow: false }) + card(196, 120, 8, "Q", "c", { w: 74, shadow: false }) + [0, 1, 2, 3, 4].map((i) => rect(50 + i * 41, 206, 34, 22, 7, i === 2 ? C.yellow : C.paper, { "stroke-width": 4 })).join("") + rect(98, 242, 104, 24, 12, C.red),
  },
  hilo: {
    bg: C.green, back: (w, h) => el0(`M0 ${h}V210L${w} 130V${h}Z`, C.red) + halftone(w, 0, 200, C.lime) + halftone(0, h, 200, C.pink),
    art: card(150, 164, -5, "7", "s", { w: 138 }) + at(246, 82, 0, 1, mis("M0-46L42 2H18V44H-18V2H-42Z", C.yellow, C.ink, 6, 6)) + at(54, 254, 180, 1, mis("M0-46L42 2H18V44H-18V2H-42Z", C.paper, C.ink, -6, -6)),
  },
  scratch: {
    bg: C.orange, back: both(sun(C.yellow, 12, 160), tone(C.red, "br", 200)),
    art: at(150, 160, -9, 1, rect(-104, -118, 224, 252, 14, C.ink, { line: false }), rect(-112, -126, 224, 252, 14, C.paper), rect(-112, -126, 224, 54, 14, C.teal), star(-78, -99, 16, C.yellow, 5, 0.45, { "stroke-width": 3 }), star(0, -99, 16, C.yellow, 5, 0.45, { "stroke-width": 3 }), star(78, -99, 16, C.yellow, 5, 0.45, { "stroke-width": 3 }), rect(-94, -56, 188, 164, 10, C.steel), path("M-78-20C-40-52-20-6 16-36C44-56 66-30 78-28C70 0 88 20 72 44C40 40 30 72-4 66C-34 60-50 84-76 66C-64 40-88 10-78-20Z", C.lemon, { "stroke-width": 3 }), text("777", 0, 14, 50, C.red, { line: 4 }))
      + coin(238, 250, 44, "", { rot: 20 }) + star(238, 250, 20, C.coral, 5),
  },
  limbo: {
    bg: C.navy, back: (w, h, cx) => [230, 180].map((r) => circle(cx, 160, r, "none", { stroke: C.violet, "stroke-width": 5, "stroke-dasharray": "4 16" })).join("") + halftone(w, h, 200, C.teal),
    art: circle(158, 168, 116, C.ink, { line: false }) + [[116, C.paper], [88, C.red], [60, C.paper], [32, C.red]].map(([r, c]) => circle(150, 160, r, c)).join("") + at(150, 160, 0, 1, line("M4-4L108-108", C.ink, 14), line("M4-4L108-108", C.yellow, 6), path("M84-112L112-140L118-118L140-112L112-84L90-90Z", C.teal), circle(0, 0, 7, C.ink, { line: false })) + spark(44, 58, 20, C.yellow) + spark(262, 262, 18, C.yellow),
  },
  tower: {
    bg: C.sky, back: (w, h) => halftone(0, 0, 210, C.white) + [[50, 214, 1], [250, 92, 0.8], [w - 40, 230, 1.1]].map(([x, y, k]) => at(x, y, 0, k, flat("M-46 14a18 18 0 0 1 8-34a26 26 0 0 1 48-8a20 20 0 0 1 32 16a15 15 0 0 1 2 26Z", C.white))).join(""),
    art: [[150, 278, C.violet], [146, 234, C.teal], [156, 190, C.yellow], [144, 146, C.coral], [158, 102, C.pink]].map(([x, y, c], i) => { const w = 156 - i * 14; return rect(x - w / 2 + 7, y - 20 + 7, w, 42, 7, C.ink, { line: false }) + rect(x - w / 2, y - 20, w, 42, 7, c) + [0, 1, 2].map((j) => rect(x - w / 4 + (j * w) / 4 - 9, y - 9, 18, 20, 4, C.paper, { "stroke-width": 3 })).join(""); }).join("") + line("M158 80V22", C.ink, 6) + path("M158 22L214 38L158 56Z", C.red) + rect(-10, 300, 320, 120, 0, C.green),
  },
  roulette: {
    bg: C.plum, back: both(tone(C.pink, "tr", 230), tone(C.violet, "bl", 220)),
    art: circle(234, 88, 52, C.ink, { line: false }) + wheel(228, 82, 52, 5, [C.yellow, C.pink]) + circle(228, 82, 12, C.paper) + circle(62, 86, 42, C.ink, { line: false }) + wheel(57, 81, 42, 6, [C.sky, C.blue]) + circle(57, 81, 10, C.paper) + circle(158, 192, 104, C.ink, { line: false }) + wheel(150, 184, 104, 16, [C.red, C.ink]) + circle(150, 184, 62, C.forest) + wheel(150, 184, 40, 8, [C.sand, C.brown]) + circle(150, 184, 13, C.yellow) + circle(214, 128, 11, C.white) + circle(246, 268, 36, C.ink, { line: false }) + wheel(241, 263, 36, 8, [C.teal, C.paper]) + circle(241, 263, 8, C.ink) + wheel(48, 270, 30, 4, [C.coral, C.lemon]) + circle(48, 270, 7, C.ink),
  },
  keno: {
    bg: C.navy, back: both(tone(C.blue, "tl", 230), tone(C.teal, "br", 210)),
    art: [0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3].map((j) => { const hit = { "00": 1, "21": 1, "12": 1, "33": 1, "30": 1 }[`${i}${j}`]; return rect(24 + i * 66, 28 + j * 66, 56, 56, 12, hit ? C.yellow : C.violet) + text(1 + i * 7 + j * 13, 52 + i * 66, 56 + j * 66, 24, hit ? C.ink : C.lilac); })).join("") + ball(196, 210, 62, "80", C.pink, { size: 38, rot: -10 }) + spark(44, 270, 18, C.yellow),
  },
  monopoly: {
    bg: C.green, back: both(sun(C.lime, 12, 170), tone(C.forest, "br", 210)),
    art: at(222, 262, 12, 0.86, rect(-74, -44, 148, 88, 8, C.ink, { line: false }), rect(-80, -50, 148, 88, 8, C.mint), circle(-6, -6, 26, C.paper, { "stroke-width": 4 }), text("$", -6, -6, 34, C.forest)) + path("M88 146C82 212 104 262 150 262C196 262 218 212 212 146Z", C.sand)
      + ellipse(158, 156, 108, 22, C.ink, { line: false }) + ellipse(150, 146, 110, 22, C.navy) + path("M88 142C86 96 82 64 88 30C126 18 174 18 212 30C218 64 214 96 212 142C184 156 116 156 88 142Z", C.navy) + path("M87 108C116 122 184 122 213 108L212 138C184 152 116 152 88 138Z", C.red) + ellipse(150, 30, 62, 12, "#2f3a8c") + line("M106 56C105 70 105 80 106 90", C.white, 7)
      + circle(120, 188, 6, C.ink, { line: false }) + circle(180, 188, 21, C.sky, { "fill-opacity": 0.7 }) + circle(180, 188, 6, C.ink, { line: false }) + line("M201 190C214 210 214 236 206 262", C.ink, 3.5) + path("M150 212C128 196 92 200 78 232C106 232 132 244 150 230C168 244 194 232 222 232C208 200 172 196 150 212Z", C.ink),
  },
  cardgame: {
    bg: C.mint, back: both(tone(C.teal, "bl", 230), tone(C.white, "tr", 200)),
    art: line("M150 62V34", C.ink, 7) + circle(150, 26, 13, C.red) + rect(74, 70, 168, 122, 28, C.ink, { line: false }) + rect(66, 62, 168, 122, 28, C.coral) + rect(48, 104, 18, 40, 7, C.yellow) + rect(234, 104, 18, 40, 7, C.yellow) + rect(86, 84, 128, 62, 20, C.deep) + circle(122, 114, 15, C.mint, { line: false }) + circle(178, 114, 15, C.mint, { line: false }) + flat("M116 114a6 6 0 1 0 12 0a6 6 0 1 0-12 0M172 114a6 6 0 1 0 12 0a6 6 0 1 0-12 0", C.ink) + line("M126 164H174", C.ink, 6) + cardBack(80, 246, -24, 84, C.violet) + cardBack(220, 246, 24, 84, C.violet) + cardBack(126, 236, -8, 84, C.violet) + cardBack(174, 236, 8, 84, C.violet),
  },
  chests: {
    bg: C.plum, back: both(sun("#5f2b78", 14, 150), tone(C.orange, "br", 200)),
    art: star(150, 128, 122, C.yellow, 14, 0.62, { line: false }) + star(150, 128, 84, C.lemon, 14, 0.62, { line: false }) + coin(108, 122, 24, "", {}) + coin(190, 116, 26, "", {}) + coin(150, 92, 28, "", {}) + at(150, 142, 0, 0.62, gem.brill(C.teal, C.mint)) + path("M46 118C46 62 90 46 150 46C210 46 254 62 254 118L232 132C228 92 196 82 150 82C104 82 72 92 68 132Z", C.brown) + rect(48, 164, 220, 126, 12, C.ink, { line: false }) + rect(40, 156, 220, 126, 12, C.brown) + rect(40, 156, 220, 30, 8, C.sand) + rect(68, 156, 22, 126, 0, C.yellow) + rect(210, 156, 22, 126, 0, C.yellow) + rect(126, 168, 48, 56, 10, C.yellow) + circle(150, 190, 8, C.ink, { line: false }) + flat("M146 192H154L157 210H143Z", C.ink),
  },
  coinflip: {
    bg: C.teal, back: both(tone(C.mint, "tl", 230), tone(C.forest, "br", 200)),
    art: ellipse(150, 290, 70, 12, C.forest, { line: false }) + line("M150 268V60", C.paper, 7, { "stroke-dasharray": "2 16" }) + at(56, 214, 34, 1, ellipse(5, 6, 17, 46, C.ink, { line: false }), ellipse(0, 0, 17, 46, C.orange), ellipse(-5, 0, 13, 40, C.yellow, { "stroke-width": 4 })) + at(246, 196, -28, 1, ellipse(5, 6, 26, 46, C.ink, { line: false }), ellipse(0, 0, 26, 46, C.orange), ellipse(-5, 0, 21, 40, C.yellow, { "stroke-width": 4 })) + coin(150, 134, 94, "", { rot: -12, dx: 9, dy: 9 }) + at(150, 134, -12, 1, star(0, 0, 54, C.coral, 5)) + line("M34 60C46 40 62 28 82 22M266 60C254 40 238 28 218 22", C.paper, 7),
  },
  rps: {
    bg: C.lemon, back: both(tone(C.yellow, "bl", 240), tone(C.coral, "tr", 200)),
    art: at(88, 96, -8, 1, mis("M-46 38L-64 4L-44-38L2-54L46-34L62 6L40 42Z", C.steel, C.ink), flat("M-40-32L0-48L-8-22L-36-10Z", C.grey), line("M18-20L30 4L14 22", C.ink, 4)) + at(206, 142, 12, 1, rect(-40, -58, 96, 128, 6, C.ink, { line: false }), rect(-48, -66, 96, 128, 6, C.white), line("M-30-38H28M-30-16H28M-30 6H28M-30 28H6", C.sky, 7)) + at(110, 226, 32, 1.1, path("M-12-104L8 6L-8 12L-28-92Z", C.grey), path("M12-104L-8 6L8 12L28-92Z", C.white), circle(0, 0, 7, C.ink, { line: false }), circle(-24, 40, 24, "none", { "stroke-width": 20 }), circle(24, 40, 24, "none", { "stroke-width": 20 }), circle(-24, 40, 24, "none", { stroke: C.red, "stroke-width": 10 }), circle(24, 40, 24, "none", { stroke: C.red, "stroke-width": 10 })),
  },
  predict: {
    bg: C.lilac, back: both(sun("#d9cbff", 14, 150), tone(C.violet, "bl", 230)),
    art: path("M84 238H216L240 296H60Z", C.plum) + rect(76, 224, 148, 24, 12, C.yellow) + circle(158, 142, 100, C.ink, { line: false }) + circle(150, 134, 100, C.violet) + path("M60 176C110 200 190 200 240 176C224 214 188 234 150 234C112 234 76 214 60 176Z", C.blue, { line: false }) + circle(150, 134, 100, "none") + at(116, 146, 0, 0.92, path("M0-46L42 2H18V44H-18V2H-42Z", C.green)) + at(188, 138, 180, 0.92, path("M0-46L42 2H18V44H-18V2H-42Z", C.pink)) + line("M76 96A84 84 0 0 1 120 56", C.white, 9) + spark(250, 48, 22) + spark(42, 60, 16),
  },
  double: {
    bg: C.ink, back: (w, h, cx) => el0(`M${cx + 30} 0H${w}V${h}H${cx - 60}Z`, C.red) + halftone(0, 0, 210, C.steel) + halftone(w, h, 230, C.coral),
    art: circle(98, 182, 82, C.red, { line: false }) + circle(90, 174, 82, C.navy, { stroke: C.paper }) + circle(218, 144, 82, C.ink, { line: false }) + circle(210, 136, 82, C.coral, { stroke: C.paper }) + star(150, 164, 72, C.yellow, 14, 0.8) + text("×2", 150, 164, 58, C.ink),
  },
  dragon: {
    bg: C.forest, back: (w, h) => { let s = ""; for (let r = 0, y = -10; y < h + 40; y += 34, r++) for (let x = r % 2 ? -30 : -60; x < w + 40; x += 60) s += `M${x} ${y}a30 34 0 0 0 60 0`; return line(s, "#1b7a68", 6); },
    art: path("M10 176C58 74 242 74 290 176C242 262 58 262 10 176Z", C.ink) + path("M26 176C70 92 230 92 274 176C230 246 70 246 26 176Z", C.yellow) + halftone(150, 176, 92, C.coral, 13, 5) + path("M150 100C180 132 180 218 150 246C120 218 120 132 150 100Z", C.ink) + ellipse(138, 142, 9, 15, C.white, { line: false }) + path("M0 116C70 26 230 26 300 116C230 74 70 74 0 116Z", C.green) + path("M20 246C90 300 210 300 280 246C216 270 84 270 20 246Z", C.green) + [[60, 58], [118, 38], [182, 38], [240, 58]].map(([x, y], i) => path(`M${x - 18} ${y + 14}L${x + (i - 1.5) * 8} ${y - 34}L${x + 18} ${y + 12}Z`, C.paper)).join(""),
  },
  sicbo: {
    bg: C.coral, back: both(sun(C.pink, 14, 160), tone(C.plum, "br", 200)),
    art: ellipse(150, 270, 128, 26, C.plum) + rect(24, 246, 252, 26, 13, C.yellow) + path("M46 246C46 150 74 62 150 62C226 62 254 150 254 246Z", C.sky, { "fill-opacity": 0.55 }) + circle(150, 52, 14, C.yellow) + die(108, 206, 72, 4, -10, C.paper) + die(192, 208, 72, 1, 9, C.paper, C.red) + die(150, 134, 72, 6, 4, C.paper) + line("M74 190C76 150 90 116 112 98", C.white, 9),
  },
  cardwar: {
    bg: C.blue, back: (w, h, cx) => el0(`M${cx + 60} 0H${w}V${h}H${cx - 90}Z`, C.red) + halftone(0, 0, 220, C.sky) + halftone(w, h, 220, C.orange),
    art: card(82, 148, -16, "9", "s", { w: 122 }) + card(220, 190, 14, "Q", "h", { w: 122 }) + at(154, 164, 8, 1.28, g("translate(6 6)", flat(bolt, C.ink)), path(bolt, C.yellow)),
  },
  chess: {
    bg: C.paper, back: (w, h) => { let d = ""; for (let i = 0; i * 60 < w; i++) for (let j = 0; j * 60 < h; j++) if ((i + j) % 2) d += `M${i * 60} ${j * 60}h60v60h-60Z`; return flat(d, C.sand); },
    art: at(158, 158, 0, 1.45, flat(horse, C.coral)) + at(148, 150, 0, 1.45, path(horse, C.navy, { "stroke-width": 3.5 }), circle(-20, -38, 6, C.paper, { line: false }), line("M22-56C44-34 46 8 42 52", C.blue, 6), line("M-62 6L-52 4", C.paper, 4)) + rect(66, 258, 176, 34, 10, C.navy) + rect(86, 246, 136, 18, 6, C.coral),
  },
  balloon: {
    bg: C.mint, back: both(tone(C.white, "tl", 230), (w) => at(w - 50, 230, 0, 1, flat("M-46 14a18 18 0 0 1 8-34a26 26 0 0 1 48-8a20 20 0 0 1 32 16a15 15 0 0 1 2 26Z", C.white))),
    art: line("M150 238C130 262 176 280 150 316", C.ink, 5) + ellipse(160, 136, 88, 106, C.ink, { line: false }) + ellipse(150, 128, 88, 106, C.red) + path("M136 232H164L172 248H128Z", C.red) + line("M92 118A64 76 0 0 1 124 60", C.white, 11) + at(64, 230, 50, 0.7, line("M0 0V-60", C.ink, 5)) + line("M282 60L230 100", C.ink, 12) + line("M282 60L232 98", C.grey, 5) + star(222, 104, 15, C.yellow, 8, 0.5) + ellipse(52, 246, 30, 36, C.yellow) + path("M46 281H58L62 290H42Z", C.yellow) + line("M52 290C44 302 60 308 54 322", C.ink, 4),
  },
  russianroulette: {
    bg: C.ink, back: both(sun("#241f45", 10, 165), tone(C.red, "br", 230)),
    art: circle(158, 172, 122, C.red, { line: false }) + circle(150, 164, 122, C.steel) + circle(150, 164, 100, C.grey, { "stroke-width": 4 }) + Array.from({ length: 6 }, (_, i) => { const a = ((i * 60 - 90) * Math.PI) / 180, x = 150 + 62 * Math.cos(a), y = 164 + 62 * Math.sin(a); return i === 1 ? circle(x, y, 25, C.yellow) + circle(x, y, 13, C.orange, { "stroke-width": 4 }) : circle(x, y, 25, C.ink); }).join("") + star(150, 164, 24, C.steel, 6, 0.6) + circle(150, 164, 8, C.ink, { line: false }),
  },
  quiz: {
    bg: C.sky, back: both(sun("#a9d9ff", 14, 140), tone(C.blue, "bl", 220)),
    art: circle(158, 132, 88, C.ink, { line: false }) + path("M150 36C98 36 62 74 62 122C62 162 86 180 102 204C108 214 108 224 108 234H192C192 224 192 214 198 204C214 180 238 162 238 122C238 74 202 36 150 36Z", C.yellow) + text("?", 150, 128, 104, C.ink) + rect(108, 234, 84, 18, 7, C.grey) + rect(112, 252, 76, 18, 7, C.steel) + path("M124 270H176L164 290H136Z", C.ink) + line("M84 104A62 62 0 0 1 112 66", C.white, 9) + line("M24 92L44 100M20 154L42 150M276 92L256 100M280 154L258 150", C.ink, 7),
  },
  horseracing: {
    bg: C.lime, back: (w, h) => halftone(w, 0, 210, C.white) + [0, 1, 2].map((i) => el0(`M0 ${236 + i * 34}H${w}v5H0Z`, C.green)).join(""),
    art: at(230, 96, 10, 1, line("M-40 100V-78", C.ink, 8), rect(-40, -78, 96, 72, 4, C.white), flat("M-40-78h24v24h-24ZM8-78h24v24H8ZM-16-54h24v24h-24ZM32-54h24v24h-24ZM-40-30h24v24h-24ZM8-30h24v24H8Z", C.ink)) + at(132, 172, -10, 1.02, path("M-92-78H-48C-60-20-60 40 0 44C60 40 60-20 48-78H92C112 0 88 100 0 104C-88 100-112 0-92-78Z", C.ink, { transform: "translate(8 8)", line: false }), path("M-92-78H-48C-60-20-60 40 0 44C60 40 60-20 48-78H92C112 0 88 100 0 104C-88 100-112 0-92-78Z", C.coral), rect(-98, -92, 56, 22, 6, C.yellow), rect(42, -92, 56, 22, 6, C.yellow), ...[[-76, -40], [-80, 8], [-60, 52], [-22, 76], [22, 76], [60, 52], [80, 8], [76, -40]].map(([x, y]) => circle(x, y, 7, C.paper, { "stroke-width": 4 }))),
  },
  colorbet: {
    bg: C.paper, back: tone(C.rose, "br", 200),
    art: `<g style="isolation:isolate">` + [[110, 112, C.pink], [196, 128, C.yellow], [140, 200, "#4fb8ff"]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="80" fill="${c}" stroke="none" style="mix-blend-mode:multiply"/>`).join("") + "</g>" + [[110, 112], [196, 128], [140, 200]].map(([x, y]) => circle(x + 3, y - 3, 80, "none", { "stroke-width": 4 })).join("") + star(248, 244, 34, C.coral, 5) + star(46, 262, 18, C.violet, 5),
  },
  baccarat: {
    bg: C.red, back: both(tone(C.plum, "tl", 230), tone(C.coral, "br", 220)),
    art: cardBack(82, 142, -16, 112, C.navy) + card(168, 152, 6, "9", "d", { w: 140 }) + chip(76, 258, 44, C.teal, { rot: 10 }) + chip(236, 266, 38, C.yellow, { rot: -18 }),
  },
  lottery: {
    bg: C.violet, back: both(sun("#8f73ff", 12, 170), tone(C.pink, "br", 230)),
    art: at(150, 176, -14, 1, path("M-122-70H122V-24A22 22 0 0 0 122 24V70H-122V24A22 22 0 0 0-122-24Z", C.ink, { transform: "translate(8 8)", line: false }), path("M-122-70H122V-24A22 22 0 0 0 122 24V70H-122V24A22 22 0 0 0-122-24Z", C.yellow), line("M62-56V56", C.ink, 5, { "stroke-dasharray": "4 13" }), star(92, 0, 20, C.coral, 5, 0.45, { "stroke-width": 4 }), text("777", -30, 0, 58, C.red, { line: 5 })) + ball(86, 66, 36, "3", C.teal, { size: 30, rot: -10 }) + ball(226, 262, 40, "8", C.coral, { size: 34, rot: 8 }) + spark(228, 62, 24) + spark(54, 276, 18),
  },
  // ── не ігри, а розділи: для вітрини на Головній ──
  winter: {
    bg: C.navy, back: (w, h) => halftone(0, h, 230, C.blue) + [[36, 56, 18], [256, 70, 24], [270, 210, 14], [30, 200, 13], [w - 60, 60, 26], [w * 0.55, 40, 14]].map(([x, y, r]) => at(x, y, 14, 1, snowflake(r, C.sky, 4))).join(""),
    art: rect(132, 244, 36, 40, 4, C.brown) + [["M150 40L206 122H94Z", 0], ["M150 84L226 190H74Z", 0], ["M150 142L246 256H54Z", 0]].reverse().map(([d]) => mis(d, C.green, C.ink, 7, 7)).join("") + line("M112 112C134 128 170 126 190 104M96 176C130 198 184 192 210 166M78 240C124 262 190 254 230 222", C.yellow, 6) + [[126, 122, C.red], [176, 116, C.sky], [116, 188, C.yellow], [160, 192, C.pink], [198, 176, C.red], [104, 246, C.sky], [146, 254, C.red], [196, 240, C.yellow]].map(([x, y, c]) => circle(x, y, 10, c, { "stroke-width": 4 })).join("") + star(150, 38, 28, C.yellow) + rect(-10, 282, 320, 130, 0, C.white) + rect(206, 246, 62, 52, 6, C.red) + line("M237 246V298M206 268H268", C.yellow, 8) + line("M237 246C216 222 208 246 237 246C258 222 266 246 237 246", C.yellow, 6),
  },
  clans: {
    bg: C.blue, back: (w, h, cx) => el0(`M${cx + 70} 0H${w}V${h}H${cx - 90}Z`, C.coral) + halftone(0, 0, 220, C.sky) + halftone(w, h, 230, C.yellow),
    art: at(92, 152, -10, 1, mis("M0-94C26-78 54-74 78-76V2C78 54 40 86 0 104C-40 86-78 54-78 2V-76C-54-74-26-78 0-94Z", C.teal, C.ink), flat("M0-94V104C-40 86-78 54-78 2V-76C-54-74-26-78 0-94Z", C.mint), path("M0-94C26-78 54-74 78-76V2C78 54 40 86 0 104C-40 86-78 54-78 2V-76C-54-74-26-78 0-94Z", "none"), star(0, 0, 40, C.yellow, 5)) + at(214, 176, 10, 1, mis("M0-94C26-78 54-74 78-76V2C78 54 40 86 0 104C-40 86-78 54-78 2V-76C-54-74-26-78 0-94Z", C.red, C.ink), flat("M0-94V104C-40 86-78 54-78 2V-76C-54-74-26-78 0-94Z", C.pink), path("M0-94C26-78 54-74 78-76V2C78 54 40 86 0 104C-40 86-78 54-78 2V-76C-54-74-26-78 0-94Z", "none"), at(0, 4, 0, 0.5, crown(C.yellow, C.paper))) + star(152, 262, 46, C.paper, 10, 0.72) + text("VS", 152, 262, 30, C.ink),
  },
};
function el0(d, fill) { return flat(d, fill); }
