// «Браузер» для тестів db-client.js: свої localStorage, fetch і WebSocket, а
// сервер — справжні api/db.js й api/auth.js над базою в пам'яті.
//
// net: { lag — мс, loseRequest, loseReply, loseNote — частка втрат 0…1,
//        offline — мережі немає, noSocket — вебсокет не відкривається }

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { webcrypto } = require("crypto");

const CODE = ["shared/tree.js", "db-client.js"].map((f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8")).join("\n") + "\n;({ SlotDB, SlotAuth, TREE });";
const URL_ = "http://supabase.test";

function createWorld(mem, box) {
  const sockets = new Set();
  box.onChange = (topic, msg) => { for (const s of sockets) s._notify(topic, msg); };
  const handlers = { "/api/db": require("../api/db.js"), "/api/auth": require("../api/auth.js") };

  function browser({ nick, token, net = {}, timing = {}, storage = {} } = {}) {
    const listeners = {};
    const lag = () => new Promise((r) => setTimeout(r, (net.lag || 0) * Math.random()));
    const lose = (p) => p && Math.random() < p;
    const log = [];

    async function fetchFake(url, opts = {}) {
      await lag();
      if (net.offline || lose(net.loseRequest)) throw new TypeError("Failed to fetch");
      let out;
      if (String(url).startsWith(URL_)) {
        const fn = /rpc\/(\w+)/.exec(url)[1];
        if (!/^rt_(beat|bye)$/.test(fn)) out = { status: 401, body: {} };
        else out = { status: 200, body: mem.rpc(fn, JSON.parse(opts.body)) };
      } else {
        log.push(JSON.parse(opts.body));
        out = await new Promise((resolve) => {
          const res = { code: 200, status(c) { this.code = c; return this; }, json(d) { resolve({ status: this.code, body: JSON.parse(JSON.stringify(d)) }); }, end() { resolve({ status: this.code, body: {} }); } };
          const headers = Object.fromEntries(Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
          handlers[url]({ method: opts.method, headers: { "x-real-ip": "7.7.7.7", ...headers }, body: JSON.parse(opts.body) }, res);
        });
      }
      await lag();
      if (net.offline || lose(net.loseReply)) throw new TypeError("Failed to fetch");
      return { ok: out.status < 300, status: out.status, json: async () => out.body };
    }

    class Socket {
      constructor() {
        this.readyState = 0;
        this.joined = new Map();
        setTimeout(() => { if (net.noSocket || net.offline) this.close(); else { this.readyState = 1; sockets.add(this); this.onopen && this.onopen(); } }, 1);
      }
      send(raw) {
        const m = JSON.parse(raw);
        const reply = () => this._out({ topic: m.topic, event: "phx_reply", payload: { status: "ok", response: {} }, ref: m.ref });
        if (m.event === "phx_join") { this.joined.set(m.topic, m.ref); setTimeout(reply, (net.lag || 0) * Math.random()); }
        else if (m.event === "phx_leave") this.joined.delete(m.topic);
        else if (m.event === "heartbeat") reply();
      }
      close() { if (this.readyState === 3) return; this.readyState = 3; sockets.delete(this); setTimeout(() => this.onclose && this.onclose({}), 0); }
      _out(m) { if (this.readyState === 1 && this.onmessage) this.onmessage({ data: JSON.stringify(m) }); }
      _notify(topic, msg) {
        if (!this.joined.has("realtime:" + topic) || lose(net.loseNote)) return;
        setTimeout(() => this._out({ topic: "realtime:" + topic, event: "broadcast", payload: { type: "broadcast", event: "c", payload: msg }, ref: null }), (net.lag || 0) * Math.random());
      }
    }

    const store = { ...storage };
    const timers = new Set();
    const document = { visibilityState: "visible", addEventListener: (e, cb) => (listeners[e] ||= []).push(cb) };
    const window = { SLOTOK_DB: { url: URL_, key: "sb_publishable_test", timing: { poll: 60, feed: 60, resync: 250, beat: 40, heartbeat: 200, retry: [2, 5, 10, 20], ...timing } }, addEventListener: (e, cb) => (listeners[e] ||= []).push(cb) };
    const errors = [];
    const ctx = vm.createContext({
      window, document, WebSocket: Socket, fetch: fetchFake, crypto: webcrypto, AbortController, queueMicrotask, atob,
      localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
      setTimeout: (f, ms) => { const t = setTimeout(() => { timers.delete(t); try { f(); } catch (e) { errors.push(e); } }, ms); timers.add(t); return t; },
      clearTimeout: (t) => { timers.delete(t); clearTimeout(t); },
      setInterval: (f, ms) => { const t = setInterval(f, ms); timers.add(t); return t; }, clearInterval,
      console: { log: () => {}, warn: () => {}, error: (...a) => errors.push(a[0]) }, module: undefined,
    });
    const lib = vm.runInContext(CODE, ctx);
    if (nick || token) lib.SlotAuth.signIn(token || require("../lib/session").createSession(nick));
    return {
      ...lib, db: lib.SlotDB, net, store, log, errors, document,
      fire: (e, arg = {}) => (listeners[e] || []).forEach((cb) => cb(arg)),
      // Вкладку закрито: таймери мертві, сокет закрився.
      kill: () => { for (const t of timers) { clearTimeout(t); clearInterval(t); } lib.SlotDB._live._drop(); },
    };
  }
  return { browser, sockets };
}

module.exports = { createWorld };
