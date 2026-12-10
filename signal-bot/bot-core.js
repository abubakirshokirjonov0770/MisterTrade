// ============================================================================
// MisterTred signal bot — umumiy mantiq. Google Apps Script va Cloudflare
// Workers uchun bir xil. Saytdagi strategiya yadrosi (MTCore) bilan ishlaydi,
// shuning uchun bot signali saytdagi signal bilan aynan bir xil.
//
// Bu fayl tarmoqqa o'zi chiqmaydi: qaysi manzillarni yuklash kerakligini
// aytadi (job.requests), javoblarni oladi (job.consume) va natijani qaytaradi.
// Tarmoq va xotira — platforma faylida (apps-script.js / cloudflare.js).
// ============================================================================
var MTBot = (function () {
  "use strict";
  var C = MTCore;
  var DEF = {
    PAIRS: "BTC,ETH,SOL,BNB,XRP,DOGE,TON,SUI",
    TFS: "15m,1h",
    APP_URL: "https://abubakirshokirjonov0770.github.io/MisterTrade/",
    TZ: "Asia/Tashkent",
    SOURCE: "spot"
  };
  // Binance Spot ma'lumotlari (data-api.binance.vision) hamma joydan ochiladi; Futures ba'zi davlatlarda (AQSh) yopiq.
  var SOURCES = {
    spot: { id: "spot", name: "Binance Spot", kind: "bn", base: "https://data-api.binance.vision", kl: "/api/v3/klines", max: 1000 },
    futures: { id: "fut", name: "Binance Futures", kind: "bn", base: "https://fapi.binance.com", kl: "/fapi/v1/klines", max: 1500 },
    bybit: { id: "bybit", name: "Bybit Futures", kind: "by", base: "https://api.bybit.com", max: 1000 },
    okx: { id: "okx", name: "OKX", kind: "okx", base: "https://www.okx.com", max: 300 },
    mexc: { id: "mexc", name: "MEXC", kind: "mexc", base: "https://api.mexc.com", max: 1000 },
    gate: { id: "gate", name: "Gate.io", kind: "gate", base: "https://api.gateio.ws", max: 1000 },
    kucoin: { id: "kucoin", name: "KuCoin", kind: "kc", base: "https://api.kucoin.com", max: 1500 },
    bybitspot: { id: "bybitspot", name: "Bybit Spot", kind: "by", cat: "spot", base: "https://api.bybit.com", max: 1000 },
    okxswap: { id: "okxswap", name: "OKX Futures", kind: "okx", swap: true, base: "https://www.okx.com", max: 300 },
    gatefut: { id: "gatefut", name: "Gate.io Futures", kind: "gatef", base: "https://api.gateio.ws", max: 1000 }
  };
  // Telegram menyusidagi birjalar: o'z narxlari, ishlamasa — Binance narxlari (xabarda aytiladi)
  // s — spot, f — futures (birjaning o'z futures narxi bo'lmasa yoki javob bermasa — Binance)
  var EX = {
    bn: { name: "Binance", s: ["spot", "futures"], f: ["futures", "spot"] },
    by: { name: "Bybit", s: ["bybitspot", "spot"], f: ["bybit", "futures", "spot"] },
    ok: { name: "OKX", s: ["okx", "spot"], f: ["okxswap", "futures", "spot"] },
    mx: { name: "MEXC", s: ["mexc", "spot"], f: ["futures", "spot"] },
    gt: { name: "Gate.io", s: ["gate", "spot"], f: ["gatefut", "futures", "spot"] },
    kc: { name: "KuCoin", s: ["kucoin", "spot"], f: ["futures", "spot"] }
  };
  // "bn.f" → { key, name: "Binance Futures", order }
  function exInfo(exm) {
    var p = String(exm || "bn.s").split("."), e = EX[p[0]] ? p[0] : "bn", m = p[1] === "f" ? "f" : "s";
    return { key: e + "." + m, ex: e, m: m, name: EX[e].name + (m === "f" ? " Futures" : " Spot"), short: EX[e].name, order: EX[e][m] };
  }
  var TFMAP = {
    okx: { "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1H", "4h": "4H", "1d": "1Dutc", "1w": "1Wutc" },
    mexc: { "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "60m", "4h": "4h", "1d": "1d", "1w": "1W" },
    gate: { "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "4h": "4h", "1d": "1d", "1w": "7d" },
    kc: { "1m": "1min", "5m": "5min", "15m": "15min", "30m": "30min", "1h": "1hour", "4h": "4hour", "1d": "1day", "1w": "1week" }
  };
  function dashed(sym, sep) { var m = /^(.*?)(USDT|USDC)$/.exec(sym); return m ? m[1] + sep + m[2] : sym; }
  var ORDER = { spot: ["spot", "futures", "bybit"], futures: ["futures", "spot", "bybit"] };
  var BYBIT_TF = { "1m": "1", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "4h": "240", "1d": "D", "1w": "W" };
  var MAIN_BARS = 1000, HTF_BARS = 800;   // saytdagi tahlil bilan bir xil natija beradi
  var OPEN_MAX = 12, SENT_MAX = 120, OPEN_DAYS = 3;

  function list(v, d) { return String(v === undefined || v === null || v === "" ? d : v).split(/[,\s]+/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function pairOf(x) {
    x = String(x).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (x === "OLTIN" || x === "GOLD" || x === "XAU") x = "PAXG";
    return /(USDT|USDC)$/.test(x) ? x : x + "USDT";
  }
  function config(env) {
    env = env || {};
    var src = String(env.SOURCE || DEF.SOURCE).toLowerCase() === "futures" ? "futures" : "spot";
    var pairs = [];
    list(env.PAIRS, DEF.PAIRS).forEach(function (p) { p = pairOf(p); if (pairs.indexOf(p) < 0) pairs.push(p); });
    var tfs = [];
    list(env.TFS, DEF.TFS).forEach(function (t) {
      t = String(t).toLowerCase().replace(/^m(\d+)$/, "$1m").replace(/^h(\d+)$/, "$1h").replace(/^d1$/, "1d");
      if (C.TF_SECONDS[t] && C.TF_SECONDS[t] >= 300 && C.TF_SECONDS[t] <= 86400 && BYBIT_TF[t] && tfs.indexOf(t) < 0) tfs.push(t);
    });
    return {
      pairs: pairs.slice(0, 40), tfs: tfs.length ? tfs : ["15m"],
      chats: list(env.CHAT_ID, ""), token: String(env.BOT_TOKEN || "").trim(),
      app: env.APP_URL === undefined || env.APP_URL === null ? DEF.APP_URL : String(env.APP_URL).trim(),
      tz: String(env.TZ || DEF.TZ), source: src, order: ORDER[src],
      results: String(env.RESULTS || "on").toLowerCase() !== "off",
      cfg: {
        min_tasdiq: Math.min(6, Math.max(1, Math.round(+env.MIN_TASDIQ || C.DEFAULT_CFG.min_tasdiq))),
        rr: Math.min(5, Math.max(1, +env.RR || C.DEFAULT_CFG.rr)),
        adx_min: Math.min(40, Math.max(10, +env.ADX_MIN || C.DEFAULT_CFG.adx_min)),
        breakeven_r: 1, trailing_atr: 0, cooldown_sham: 4
      }
    };
  }

  // ---------------------------------------------------------------- narxlar
  function klineUrl(src, sym, tf, bars, start) {
    var lim = Math.min(bars + 1, src.max);
    if (src.kind === "bn") return src.base + src.kl + "?symbol=" + sym + "&interval=" + tf + "&limit=" + lim + (start ? "&startTime=" + start : "");
    if (src.kind === "by") return src.base + "/v5/market/kline?category=" + (src.cat || "linear") + "&symbol=" + sym + "&interval=" + BYBIT_TF[tf] + "&limit=" + lim + (start ? "&start=" + start : "");
    if (src.kind === "okx") return src.base + "/api/v5/market/candles?instId=" + dashed(sym, "-") + (src.swap ? "-SWAP" : "") + "&bar=" + TFMAP.okx[tf] + "&limit=" + lim;
    if (src.kind === "mexc") return src.base + "/api/v3/klines?symbol=" + sym + "&interval=" + TFMAP.mexc[tf] + "&limit=" + lim;
    if (src.kind === "gate") return src.base + "/api/v4/spot/candlesticks?currency_pair=" + dashed(sym, "_") + "&interval=" + TFMAP.gate[tf] + "&limit=" + lim;
    if (src.kind === "gatef") return src.base + "/api/v4/futures/usdt/candlesticks?contract=" + dashed(sym, "_") + "&interval=" + TFMAP.gate[tf] + "&limit=" + lim;
    return src.base + "/api/v1/market/candles?type=" + TFMAP.kc[tf] + "&symbol=" + dashed(sym, "-");
  }
  // Faqat yopilgan shamlar: [ochilish vaqti, o, h, l, c, hajm]
  function parseRows(src, data, tf, now) {
    var ms = C.TF_SECONDS[tf] * 1000, rows;
    var k = src.kind, list;
    // har bir birja formati → [vaqt ms, o, h, l, c, hajm]
    if (k === "bn" || k === "mexc") { list = data; rows = Array.isArray(list) && list.map(function (x) { return [+x[0], +x[1], +x[2], +x[3], +x[4], +x[5]]; }); }
    else if (k === "by") { list = data && !data.retCode && data.result && data.result.list; rows = Array.isArray(list) && list.map(function (x) { return [+x[0], +x[1], +x[2], +x[3], +x[4], +x[5]]; }); }
    else if (k === "okx") { list = data && data.code === "0" && data.data; rows = Array.isArray(list) && list.map(function (x) { return [+x[0], +x[1], +x[2], +x[3], +x[4], +x[5]]; }); }
    else if (k === "gate") { list = data; rows = Array.isArray(list) && list.map(function (x) { return [+x[0] * 1000, +x[5], +x[3], +x[4], +x[2], +x[6]]; }); }
    else if (k === "gatef") { list = data; rows = Array.isArray(list) && list.map(function (x) { return [+x.t * 1000, +x.o, +x.h, +x.l, +x.c, +x.v]; }); }
    else { list = data && data.code === "200000" && data.data; rows = Array.isArray(list) && list.map(function (x) { return [+x[0] * 1000, +x[1], +x[3], +x[4], +x[2], +x[5]]; }); }
    if (!rows) return null;
    rows = rows.filter(function (r) { return isFinite(r[0]) && r[4] > 0 && r[2] >= r[3]; }).sort(function (a, b) { return a[0] - b[0]; });
    return rows.filter(function (r) { return r[0] + ms <= now; });
  }
  function lastClose(tf, now) { var ms = C.TF_SECONDS[tf] * 1000; return Math.floor(now / ms) * ms; }
  function maxLag(tf) { return Math.min(C.TF_SECONDS[tf] * 1000 / 2, 15 * 60000); }

  // ---------------------------------------------------------------- ish (bitta tekshiruv)
  // io: { persistent: bool, window: ms } — xotira bo'lmasa takrorlanmaslik vaqt oynasi bilan ta'minlanadi
  function start(C0, S, now, io, opts) {
    opts = opts || {};
    S = S || {};
    var st = S.state || {}, done = st.done || {};
    var due = C0.tfs.filter(function (tf) {
      var lc = lastClose(tf, now), lag = now - lc;
      if (opts.force) return true;
      if (lag > maxLag(tf)) return false;
      return io.persistent ? lc > (done[tf] || 0) : lag < (io.window || 300000);
    });
    var need = [];
    due.forEach(function (tf) { [tf, C.TF_LADDER[tf][0]].forEach(function (x) { if (need.indexOf(x) < 0) need.push(x); }); });
    var pos = Math.min(Math.max(0, +st.src || 0), C0.order.length - 1);
    var job = {
      C0: C0, now: now, due: due, need: need, srcPos: pos, log: [], fails: {}, rows: {}, srcOf: {},
      pending: due.length ? C0.pairs.map(function (p) { return { sym: p, k: 0 }; }) : [],
      open: (S.open || []).map(function (o) { return Object.assign({}, o); }), sentKeys: (S.sent || []).slice(), checks: [], stale: {}
    };
    // Ochiq signallar natijasi (TP/SL) — har 5 daqiqada yoki taymfreym yopilganda
    if (C0.results && job.open.length && (due.length || opts.force || Math.floor(now / 60000) % 5 === 0)) {
      job.open = job.open.filter(function (o) { return now - o.bar < OPEN_DAYS * 86400000; });
      job.checks = job.open.map(function (o) { return { o: o, done: false }; });
    }
    return job;
  }
  function srcAt(job, k) { return SOURCES[job.C0.order[(job.srcPos + k) % job.C0.order.length]]; }
  function requests(job) {
    var out = [];
    job.pending.forEach(function (p) {
      if (p.k >= job.C0.order.length) return;
      var src = srcAt(job, p.k);
      job.need.forEach(function (tf) { out.push({ url: klineUrl(src, p.sym, tf, job.due.indexOf(tf) >= 0 ? MAIN_BARS : HTF_BARS), sym: p.sym, tf: tf, src: src }); });
    });
    job.checks.forEach(function (ch) {
      if (ch.done) return;
      var src = SOURCES[ch.o.src] || srcAt(job, 0), from = Math.max(ch.o.checked || ch.o.bar, job.now - 1000 * 60000);
      out.push({ url: klineUrl(src, ch.o.sym, "1m", 1000, from), check: ch, src: src, tf: "1m" });
    });
    return out;
  }
  // res[i] = { ok, status, data } — requests() tartibida
  function consume(job, reqs, res) {
    var got = {};
    reqs.forEach(function (rq, i) {
      var r = res[i] || { ok: false, status: 0 };
      if (rq.check) {
        var rows = r.ok ? parseRows(rq.src, r.data, "1m", job.now) : null;  // faqat to'liq yopilgan daqiqalar
        rq.check.done = true;
        if (rows) rq.check.rows = rows;
        return;
      }
      var g = got[rq.sym] || (got[rq.sym] = { ok: true, rows: {}, src: rq.src, status: 200 });
      var rowsM = r.ok ? parseRows(rq.src, r.data, rq.tf, job.now) : null;
      if (!rowsM) { g.ok = false; g.status = r.status || 0; } else g.rows[rq.tf] = rowsM;
    });
    var next = [];
    job.pending.forEach(function (p) {
      var g = got[p.sym];
      if (!g) return;
      if (g.ok) { job.rows[p.sym] = g.rows; job.srcOf[p.sym] = g.src; return; }
      job.log.push(p.sym + " · " + g.src.name + ": " + (g.status ? "HTTP " + g.status : "javob yo'q"));
      job.fails[g.src.id] = (job.fails[g.src.id] || 0) + 1;
      p.k++;
      if (p.k < job.C0.order.length) next.push(p);
    });
    job.pending = next;
    return requests(job).length > 0;
  }
  function keyOf(src) { return src.id === "fut" ? "futures" : src.id; }
  function pct(a, b) { var x = (a - b) / b * 100; return (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(2) + "%"; }
  function pairName(sym) { var m = /^(.*?)(USDT|USDC)$/.exec(sym); return m ? m[1] + "/" + m[2] : sym; }
  // Vaqt formati: platforma o'zinikini berishi mumkin (Apps Script: Utilities.formatDate)
  var TIME = {
    fmt: function (ms, tz) { return fmtTime(ms, tz); },
    day: function (tz) { try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); } }
  };
  function fmtTime(ms, tz) {
    try {
      var p = {};
      new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
        .formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
      return p.day + "." + p.month + " " + (p.hour === "24" ? "00" : p.hour) + ":" + p.minute;
    } catch (e) { return new Date(ms).toISOString().slice(5, 16).replace("T", " ") + " UTC"; }
  }
  // Natija: yangi signallar va ochiq signallar holati
  function result(job) {
    var C0 = job.C0, signals = [], freshTf = {};
    job.due.forEach(function (tf) { freshTf[tf] = true; });
    Object.keys(job.rows).forEach(function (sym) {
      var R = job.rows[sym], src = job.srcOf[sym];
      job.due.forEach(function (tf) {
        var htf = C.TF_LADDER[tf][0], lc = lastClose(tf, job.now), ms = C.TF_SECONDS[tf] * 1000;
        var m = R[tf], h = R[htf];
        if (!m || m.length < C.MIN_BARS + 20 || !h || h.length < 60) { job.log.push(sym + " " + C.TF_LABEL[tf] + ": tarix kam"); return; }
        if (m[m.length - 1][0] + ms !== lc) { freshTf[tf] = false; job.stale[sym + tf] = 1; return; }  // birja hali yangi shamni bermadi
        var P = C.prepare(m, tf), H = C.prepare(h, htf);
        var g = C.evaluate(P, P.n - 1, H, C0.cfg, sym, 0).signal;
        if (!g || g.bar_time !== lc) return;
        var key = sym + ":" + tf + ":" + lc;
        if (job.sentKeys.indexOf(key) >= 0) return;
        var s1 = g.side === "BUY" ? 1 : -1, risk = Math.abs(g.entry - g.sl);
        signals.push({ key: key, sym: sym, tf: tf, side: g.side, entry: g.entry, sl: g.sl, tp1: g.entry + s1 * risk, tp2: g.tp, score: g.score, bar: lc, src: keyOf(src), srcName: src.name });
      });
    });
    // Ochiq signallar: TP1 / TP2 / SL
    var events = [];
    job.checks.forEach(function (ch) {
      var o = ch.o, rows = ch.rows;
      if (!rows || !rows.length) return;
      var s = o.side === "BUY" ? 1 : -1, last = o.checked || o.bar;
      for (var i = 0; i < rows.length && !o.closed; i++) {
        var r = rows[i], t = r[0], hi = r[2], lo = r[3];
        if (t < last) continue;
        var adverse = s > 0 ? lo : hi, fav = s > 0 ? hi : lo;
        var stop = o.hit1 ? o.entry : o.sl;
        if (s * (adverse - stop) <= 0) { o.closed = o.hit1 ? "BE" : "SL"; events.push({ o: o, kind: o.closed, price: stop, t: t }); break; }
        if (!o.hit1 && s * (fav - o.tp1) >= 0) { o.hit1 = t; events.push({ o: o, kind: "TP1", price: o.tp1, t: t }); }
        if (o.hit1 && s * (fav - o.tp2) >= 0) { o.closed = "TP2"; events.push({ o: o, kind: "TP2", price: o.tp2, t: t }); break; }
      }
      o.checked = Math.max(last, rows[rows.length - 1][0] + 60000);
    });
    return { signals: signals, events: events, freshTf: freshTf };
  }

  // ---------------------------------------------------------------- Telegram xabarlari
  function appLink(C0, sym, tf, src) {
    if (!C0.app) return null;
    return C0.app.replace(/#.*$/, "") + "#s=" + sym + "&tf=" + tf + "&src=" + src;
  }
  function signalPayloads(C0, s) {
    var P = C.fmtPrice, up = s.side === "BUY";
    var text = (up ? "🟢 <b>BUY</b>" : "🔴 <b>SELL</b>") + " · <b>" + pairName(s.sym) + "</b> · " + C.TF_LABEL[s.tf] + "\n\n" +
      "Kirish: <code>" + P(s.entry) + "</code>\n" +
      "Stop-loss: <code>" + P(s.sl) + "</code>  " + pct(s.sl, s.entry) + "\n" +
      "TP1: <code>" + P(s.tp1) + "</code>  " + pct(s.tp1, s.entry) + "\n" +
      "TP2: <code>" + P(s.tp2) + "</code>  " + pct(s.tp2, s.entry) + "\n\n" +
      "Kuch: " + new Array(s.score + 1).join("●") + new Array(7 - s.score).join("○") + "  " + s.score + "/6\n" +
      "🕒 " + TIME.fmt(s.bar, C0.tz) + " · " + s.srcName + "\n\n" +
      "<i>TP1 da yarmini yoping, SL ni kirishga o'tkazing.</i>";
    var link = appLink(C0, s.sym, s.tf, s.src);
    return C0.chats.map(function (chat) {
      var b = { chat_id: chat, text: text, parse_mode: "HTML", disable_web_page_preview: true };
      if (link) b.reply_markup = { inline_keyboard: [[{ text: "📈 Grafikni ochish", url: link }]] };
      return b;
    });
  }
  function eventPayloads(C0, e) {
    var o = e.o, P = C.fmtPrice, s = o.side === "BUY" ? 1 : -1, r = Math.abs(o.entry - o.sl) || 1;
    var R = (s * (e.price - o.entry) / r);
    var head = { TP1: "✅ <b>TP1</b> — " + pairName(o.sym) + " " + o.side, TP2: "🏁 <b>TP2</b> — " + pairName(o.sym) + " " + o.side,
      SL: "❌ <b>Stop-loss</b> — " + pairName(o.sym) + " " + o.side, BE: "➖ <b>Zararsiz yopildi</b> — " + pairName(o.sym) + " " + o.side }[e.kind];
    var text = head + "\n<code>" + P(e.price) + "</code>  " + pct(e.price, o.entry) + "  (" + (R >= 0 ? "+" : "−") + Math.abs(R).toFixed(1) + "R)" +
      (e.kind === "TP1" ? "\nSL ni kirish narxiga (" + P(o.entry) + ") o'tkazing." : "");
    return (o.msg || []).map(function (m) { return { chat_id: m[0], text: text, parse_mode: "HTML", reply_parameters: { message_id: m[1], allow_sending_without_reply: true } }; });
  }
  function testPayloads(C0) {
    var text = "✅ <b>MisterTred bot ulandi</b>\n\nSignallar shu chatga keladi.\nJuftlar: " + C0.pairs.map(pairName).join(", ") +
      "\nTaymfreymlar: " + C0.tfs.map(function (t) { return C.TF_LABEL[t]; }).join(", ") + "\nNarxlar: " + SOURCES[C0.source].name;
    return C0.chats.map(function (chat) { return { chat_id: chat, text: text, parse_mode: "HTML" }; });
  }

  // ---------------------------------------------------------------- xotirani yangilash
  // sends: signal kaliti → [[chat_id, message_id], ...] (muvaffaqiyatli yuborilganlari)
  function commit(job, S, out, sends, errors) {
    var C0 = job.C0, now = job.now, st = Object.assign({}, S.state || {});
    st.done = Object.assign({}, st.done || {});
    // Sham "tekshirildi" deb faqat ma'lumot kelgan va signallar yetkazilgan bo'lsa belgilanadi — aks holda keyingi daqiqada qayta urinadi
    var unsent = {};
    out.signals.forEach(function (s) { if (!sends[s.key] || !sends[s.key].length) unsent[s.tf] = true; });
    var gotData = Object.keys(job.rows).length > 0;
    job.due.forEach(function (tf) { if (out.freshTf[tf] && gotData && !unsent[tf]) st.done[tf] = lastClose(tf, now); });
    // Joriy manba ko'p juftda ishlamasa — eng ko'p ishlagan manbaga o'tamiz; 6 soatda bir asosiy manbani qayta sinaymiz.
    var cur = srcAt(job, 0), okCount = {}, best = null;
    Object.keys(job.srcOf).forEach(function (sym) { var id = keyOf(job.srcOf[sym]); okCount[id] = (okCount[id] || 0) + 1; });
    Object.keys(okCount).forEach(function (id) { if (!best || okCount[id] > okCount[best]) best = id; });
    if ((job.fails[cur.id] || 0) >= Math.max(1, Math.ceil(C0.pairs.length / 2)) && best) { st.src = C0.order.indexOf(best); st.src_at = now; }
    else if (+st.src && now - (st.src_at || 0) > 6 * 3600000) { st.src = 0; }
    var sent = S.sent ? S.sent.slice() : [], open = job.open.slice(), last = (S.last || []).slice();
    out.signals.forEach(function (s) {
      var msgs = sends[s.key];
      if (!msgs || !msgs.length) return;
      sent.push(s.key);
      last.unshift({ sym: s.sym, tf: s.tf, side: s.side, entry: s.entry, t: s.bar });
      if (C0.results) open.push({ key: s.key, sym: s.sym, tf: s.tf, side: s.side, entry: s.entry, sl: s.sl, tp1: s.tp1, tp2: s.tp2, bar: s.bar, src: s.src, msg: msgs });
    });
    open = open.filter(function (o) { return !o.closed; }).slice(-OPEN_MAX);
    var day = today(C0.tz), n = st.today && st.today.date === day ? st.today.n : 0;
    st.today = { date: day, n: n + out.signals.filter(function (s) { return sends[s.key] && sends[s.key].length; }).length };
    st.last_run = now;
    if (job.due.length) st.last_scan = now;
    st.log = job.log.slice(0, 6);
    if (errors && errors.length) { st.last_error = errors[0]; st.error_at = now; }
    else if (job.due.length && Object.keys(job.rows).length) { st.last_error = null; }
    return { state: st, sent: sent.slice(-SENT_MAX), open: open, last: last.slice(0, 8) };
  }
  function today(tz) { return TIME.day(tz); }
  function status(C0, S, extra) {
    var st = (S && S.state) || {};
    return Object.assign({
      ok: true, app: "MisterTred signal bot", telegram: !!(C0.token && C0.chats.length),
      pairs: C0.pairs, tfs: C0.tfs, source: SOURCES[C0.order[Math.min(+st.src || 0, C0.order.length - 1)]].name,
      last_run: st.last_run || null, last_scan: st.last_scan || null,
      sent_today: st.today && st.today.date === today(C0.tz) ? st.today.n : 0,
      open: ((S && S.open) || []).length, last: (S && S.last) || [],
      last_error: st.last_error || null, log: st.log || []
    }, extra || {});
  }

  // ================================================================ Telegram menyusi: tahlil va signal topish
  var QUICK = ["BTC", "ETH", "SOL", "BNB", "XRP", "DOGE", "TON", "SUI", "ADA", "LINK", "AVAX", "LTC"];
  var ALIAS = { BITCOIN: "BTC", BITKOIN: "BTC", EFIR: "ETH", ETHEREUM: "ETH", SOLANA: "SOL", OLTIN: "PAXG", GOLD: "PAXG", XAU: "PAXG", XAUUSD: "PAXG", TILLA: "PAXG", EUR: "EUR", EURUSD: "EUR", EVRO: "EUR", YEVRO: "EUR" };
  var ASK_TFS = ["5m", "15m", "1h", "4h", "1d"];
  function symbolOf(text) {
    var t = String(text || "").trim().toUpperCase().replace(/[\s\/\-_]+/g, "");
    if (!/^[A-Z0-9]{2,16}$/.test(t)) return null;
    if (/^(USDT|USDC)$/.test(t)) return null;
    var base = t.replace(/(USDT|USDC)$/, ""), q = /(USDC)$/.test(t) ? "USDC" : "USDT";
    base = ALIAS[base] || base;
    return base.length >= 2 && base.length <= 12 ? base + q : null;
  }
  // Bir yoki bir nechta juftni bitta birjada tahlil qilish ishi
  function askJob(ex, syms, tf, now) {
    var X = exInfo(ex); ex = X.key;
    var lad = C.TF_LADDER[tf], tfs = [];
    [tf, lad[0], lad[1]].forEach(function (t) { if (tfs.indexOf(t) < 0) tfs.push(t); });
    return { ex: ex, X: X, tf: tf, tfs: tfs, now: now, pending: syms.map(function (s) { return { sym: s, k: 0 }; }), rows: {}, srcOf: {}, err: {} };
  }
  function askRequests(job) {
    var out = [], order = job.X.order, lad = C.TF_LADDER[job.tf];
    job.pending.forEach(function (p) {
      if (p.k >= order.length) return;
      var src = SOURCES[order[p.k]];
      job.tfs.forEach(function (t) { out.push({ url: klineUrl(src, p.sym, t, t === job.tf ? MAIN_BARS : t === lad[0] ? HTF_BARS : 300), sym: p.sym, tf: t, src: src }); });
    });
    return out;
  }
  function askConsume(job, reqs, res) {
    var got = {};
    reqs.forEach(function (rq, i) {
      var r = res[i] || { ok: false, status: 0 }, g = got[rq.sym] || (got[rq.sym] = { ok: true, rows: {}, src: rq.src, status: 200 });
      var rows = r.ok ? parseRows(rq.src, r.data, rq.tf, job.now) : null;
      if (!rows || rows.length < (rq.tf === job.tf ? C.MIN_BARS + 20 : 60)) { g.ok = false; g.status = r.ok ? "few" : r.status || 0; } else g.rows[rq.tf] = rows;
    });
    var next = [];
    job.pending.forEach(function (p) {
      var g = got[p.sym]; if (!g) return;
      if (g.ok) { job.rows[p.sym] = g.rows; job.srcOf[p.sym] = g.src; return; }
      job.err[p.sym] = g.status;
      if (++p.k < job.X.order.length) next.push(p);
    });
    job.pending = next;
  }
  // Natija: har doim aniq BUY yoki SELL (force), ishonch foizi bilan
  function askResults(job, C0) {
    var tf = job.tf, lad = C.TF_LADDER[tf], out = [];
    Object.keys(job.rows).forEach(function (sym) {
      var R0 = job.rows[sym], src = job.srcOf[sym];
      try {
        var P = C.prepare(R0[tf], tf), H = C.prepare(R0[lad[0]], lad[0]), T = C.prepare(R0[lad[1]] || R0[lad[0]], lad[1]);
        var v = C.marketView(sym, P, H, T, C0.cfg, 0);
        var R = C.insight(v, P, { price: v.price, rr: C0.cfg.rr, force: true });
        out.push({ sym: sym, R: R, v: v, src: src, own: src === SOURCES[job.X.order[0]], rank: (v.signal ? 200 : R.forced ? 0 : 100) + R.conf });
      } catch (e) { job.err[sym] = "calc"; }
    });
    out.sort(function (a, b) { return b.rank - a.rank; });
    return out;
  }

  var MENU = { analyze: "📊 Tahlil qilish", scan: "⚡ Signal topish", open: "🔔 Ochiq signallar", help: "ℹ️ Yordam" };
  function kb(rows) { return { inline_keyboard: rows }; }
  function btn(text, data) { return { text: text, callback_data: data }; }
  function chunk(a, n) { var o = []; for (var i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; }
  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]; }); }
  function confWord(c) { return c >= 75 ? "yuqori" : c >= 60 ? "o'rtacha" : c >= 45 ? "past" : "juda past"; }
  var UI = {
    MENU: MENU,
    welcome: function () {
      return { text: "👋 <b>MisterTred</b>\n\n" + MENU.analyze + " — juftni tanlang, aniq BUY yoki SELL, kirish, stop-loss va take-profit olasiz.\n" +
        MENU.scan + " — bot hamma juftlarni tekshirib, eng yaxshi setuplarni topadi.\n\nYoki juft nomini yozing: <code>BTC</code>, <code>SOL</code>, <code>oltin</code>.",
        reply_markup: { keyboard: [[{ text: MENU.analyze }, { text: MENU.scan }], [{ text: MENU.open }, { text: MENU.help }]], resize_keyboard: true, is_persistent: true } };
    },
    pickExchange: function (mode) {
      var rows = chunk(Object.keys(EX).map(function (k) { return btn(EX[k].name, mode + "|" + k); }), 3);
      return { text: mode === "S" ? "⚡ <b>Signal topish</b>\nQaysi birjada?" : "📊 <b>Tahlil</b>\nQaysi birjada?", reply_markup: kb(rows) };
    },
    pickMarket: function (mode, e) {
      return { text: (mode === "S" ? "⚡" : "📊") + " <b>" + EX[e].name + "</b>\nQaysi bozor?", reply_markup: kb([[btn("Spot", "M|" + mode + "|" + e + ".s"), btn("Futures", "M|" + mode + "|" + e + ".f")], [btn("⬅️ Birjalar", mode)]]) };
    },
    pickPair: function (ex) {
      var X = exInfo(ex); ex = X.key;
      var rows = chunk(QUICK.map(function (b) { return btn(b, "P|" + ex + "|" + b + "USDT"); }), 4);
      var extra = [btn("🥇 Oltin", "P|" + ex + "|PAXGUSDT")];
      if (ex === "bn.s") extra.push(btn("💶 EUR/USD", "P|" + ex + "|EURUSDT"));
      extra.push(btn("✍️ Boshqa", "O|" + ex));
      rows.push(extra);
      rows.push([btn("⬅️ Bozor", "A|" + X.ex)]);
      return { text: "📊 <b>" + X.name + "</b>\nJuftni tanlang yoki nomini yozing:", reply_markup: kb(rows) };
    },
    askType: function (ex) { return { text: "✍️ <b>" + exInfo(ex).name + "</b>\nJuft nomini yozing, masalan: <code>AVAX</code>, <code>PEPE</code>, <code>WIF</code>" }; },
    pickTf: function (ex, sym, mode) {
      var X = exInfo(ex); ex = X.key;
      var row = ASK_TFS.map(function (t) { return btn(C.TF_LABEL[t], (mode === "S" ? "X|" + ex + "|" : "T|" + ex + "|" + sym + "|") + t); });
      var back = mode === "S" ? [btn("⬅️ Birjalar", "S")] : [btn("⬅️ Juftlar", "M|A|" + ex)];
      return { text: (mode === "S" ? "⚡ <b>" + X.name + "</b>" : "📊 <b>" + pairName(sym) + "</b> · " + X.name) + "\nTaymfreymni tanlang:", reply_markup: kb([row, back]) };
    },
    wait: function (what) { return { text: "⏳ " + what + "…" }; },
    analysis: function (C0, ex, tf, r, link) {
      var R = r.R, v = r.v, p = R.plan, P = C.fmtPrice, up = R.side === "BUY";
      var t = (up ? "🟢 <b>BUY</b>" : "🔴 <b>SELL</b>") + " · <b>" + pairName(r.sym) + "</b> · " + C.TF_LABEL[tf] + "\n" +
        exInfo(ex).name + (r.own ? "" : " (narxlar " + r.src.name + "dan)") + " · narx <code>" + P(R.price) + "</code>\n\n" +
        "Ishonch: <b>" + R.conf + "%</b> · " + confWord(R.conf) + "\n";
      if (p) {
        var e = (p.zone[0] + p.zone[1]) / 2;
        t += p.type === "market" ? "📍 Kirish: <b>hozir</b>, bozor narxida <code>" + P(p.zone[0]) + "</code>\n"
          : "📍 Kirish: <b>limit</b> buyurtma <code>" + P(p.zone[0]) + " – " + P(p.zone[1]) + "</code>\n    narx shu oraliqqa " + (up ? "tushganda" : "ko'tarilganda") + " ochiladi" + (p.far ? " (hozir uzoqda)" : "") + "\n";
        t += "🛑 Stop-loss: <code>" + P(p.sl) + "</code>  " + pct(p.sl, e) + "\n" +
          "🎯 TP1: <code>" + P(p.tp1) + "</code>  " + pct(p.tp1, e) + " — yarmini yoping\n" +
          "🎯 TP2: <code>" + P(p.tp2) + "</code>  " + pct(p.tp2, e) + "\n";
      } else {
        var a = v.atr || R.price * 0.01, s = up ? 1 : -1;
        t += "📍 Kirish: <code>" + P(R.price) + "</code>\n🛑 Stop-loss: <code>" + P(R.price - s * 1.5 * a) + "</code>\n🎯 TP: <code>" + P(R.price + s * 3 * a) + "</code>\n";
      }
      var why = R.pros.slice(0, 3).map(function (x) { return "✅ " + esc(x.text); }).concat(R.cons.slice(0, 2).map(function (x) { return "⚠️ " + esc(x.text); }));
      if (why.length) t += "\n<b>Nega " + R.side + ":</b>\n" + why.join("\n") + "\n";
      if (R.forced) t += "\n⚠️ Ustunlik kuchsiz — kichik hajm bilan kiring.\n";
      if (R.block) t += "⚠️ TP2 yo'lida daraja bor: <code>" + P(R.block) + "</code>\n";
      t += "\n🕒 " + TIME.fmt(Date.now(), C0.tz) + " · stop-loss albatta qo'ying";
      var rows = [[btn("🔄 Yangilash", "T|" + ex + "|" + r.sym + "|" + tf)].concat(link ? [{ text: "📈 Grafik", url: link }] : []),
        [btn("⏱ Boshqa TF", "P|" + ex + "|" + r.sym), btn("⬅️ Boshqa juft", "M|A|" + ex)]];
      return { text: t, reply_markup: kb(rows) };
    },
    scan: function (C0, ex, tf, list) {
      var P = C.fmtPrice, X = exInfo(ex), t = "⚡ <b>Eng yaxshi setuplar</b> · " + C.TF_LABEL[tf] + " · " + X.name + "\n";
      if (!list.length) return { text: t + "\nNarxlarni olib bo'lmadi. Birozdan keyin qayta urinib ko'ring.", reply_markup: kb([[btn("🔄 Qayta", "X|" + ex + "|" + tf)]]) };
      list.slice(0, 3).forEach(function (r, i) {
        var R = r.R, p = R.plan, up = R.side === "BUY";
        t += "\n" + (i + 1) + ") " + (up ? "🟢" : "🔴") + " <b>" + pairName(r.sym) + " " + R.side + "</b> · " + R.conf + "%" + (r.v.signal ? " · hozir" : p && p.type === "limit" ? " · limit" : "") + "\n";
        if (p) t += "   Kirish <code>" + (p.zone[0] === p.zone[1] ? P(p.zone[0]) : P(p.zone[0]) + "–" + P(p.zone[1])) + "</code> · SL <code>" + P(p.sl) + "</code>\n   TP1 <code>" + P(p.tp1) + "</code> · TP2 <code>" + P(p.tp2) + "</code>\n";
      });
      var rest = list.slice(3).map(function (r) { return pairName(r.sym).replace("/USDT", "") + " " + (r.R.side === "BUY" ? "↑" : "↓") + r.R.conf + "%"; });
      if (rest.length) t += "\nQolganlari: " + rest.join(" · ") + "\n";
      t += "\n🕒 " + TIME.fmt(Date.now(), C0.tz) + " · batafsil uchun 📊 Tahlil";
      var rows = [[btn("🔄 Qayta skan", "X|" + ex + "|" + tf)]].concat(chunk(list.slice(0, 3).map(function (r) { return btn("📊 " + pairName(r.sym).replace("/USDT", ""), "T|" + ex + "|" + r.sym + "|" + tf); }), 3));
      return { text: t, reply_markup: kb(rows) };
    },
    notFound: function (ex, sym) { return { text: "❌ <b>" + esc(pairName(sym)) + "</b> " + exInfo(ex).name + "da topilmadi yoki narx kelmadi.\nNomini tekshiring yoki boshqa birjani tanlang.", reply_markup: kb([[btn("⬅️ Juftlar", "M|A|" + ex)]]) }; },
    open: function (C0, S) {
      var P = C.fmtPrice, open = (S && S.open) || [], last = (S && S.last) || [], t = "🔔 <b>Avtomatik signallar</b>\n";
      if (!open.length && !last.length) return { text: t + "\nHozircha signal bo'lmadi. Bot har daqiqada " + C0.pairs.length + " ta juftni tekshiryapti — signal chiqishi bilan shu chatga keladi." };
      if (open.length) t += "\n<b>Ochiq:</b>\n" + open.map(function (o) { return (o.side === "BUY" ? "🟢" : "🔴") + " " + pairName(o.sym) + " " + o.side + " · " + C.TF_LABEL[o.tf] + " · kirish <code>" + P(o.entry) + "</code>" + (o.hit1 ? " · TP1 ✅" : ""); }).join("\n") + "\n";
      if (last.length) t += "\n<b>Oxirgilari:</b>\n" + last.slice(0, 5).map(function (s) { return (s.side === "BUY" ? "🟢" : "🔴") + " " + pairName(s.sym) + " " + s.side + " · " + C.TF_LABEL[s.tf] + " · " + TIME.fmt(s.t, C0.tz); }).join("\n");
      return { text: t };
    },
    help: function (C0) {
      return { text: "ℹ️ <b>Qanday ishlaydi</b>\n\n" +
        "• <b>Tahlil</b>: birja → juft → taymfreym. Javob doim aniq: BUY yoki SELL, kirish, stop-loss, TP1, TP2 va ishonch foizi.\n" +
        "• <b>Kirish hozir</b> — bozor narxida oching. <b>Limit</b> — narx ko'rsatilgan oraliqqa kelganda ochiladigan buyurtma qo'ying.\n" +
        "• TP1 ga yetganda yarmini yoping va stop-loss'ni kirish narxiga o'tkazing.\n" +
        "• Ishonch 60% dan past bo'lsa — kichik hajm bilan kiring yoki o'tkazib yuboring.\n" +
        "• Avtomatik signallar (" + C0.pairs.length + " juft, " + C0.tfs.map(function (t) { return C.TF_LABEL[t]; }).join(", ") + ") o'zi keladi.\n\n" +
        "100% kafolat yo'q. Bir savdoda balansning 1–2% idan ko'p risk qilmang." };
    }
  };
  function linkFor(C0, ex, sym, tf, src) {
    var map = { spot: "spot", fut: "futures", bybit: "bybit", okxswap: "okx" };
    if (!C0.app) return null;
    return C0.app.replace(/#.*$/, "") + "#s=" + sym + "&tf=" + tf + (map[src.id] ? "&src=" + map[src.id] : "");
  }

  return {
    config: config, start: start, requests: requests, consume: consume, result: result, commit: commit, status: status,
    signalPayloads: signalPayloads, eventPayloads: eventPayloads, testPayloads: testPayloads,
    pairName: pairName, lastClose: lastClose, SOURCES: SOURCES, EX: EX, TIME: TIME, KEYS: ["state", "sent", "open", "last"],
    symbolOf: symbolOf, exInfo: exInfo, askJob: askJob, askRequests: askRequests, askConsume: askConsume, askResults: askResults, UI: UI, linkFor: linkFor, ASK_TFS: ASK_TFS
  };
})();
