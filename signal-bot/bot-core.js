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
    bybit: { id: "bybit", name: "Bybit Futures", kind: "by", base: "https://api.bybit.com", max: 1000 }
  };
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
    return src.base + "/v5/market/kline?category=linear&symbol=" + sym + "&interval=" + BYBIT_TF[tf] + "&limit=" + lim + (start ? "&start=" + start : "");
  }
  // Faqat yopilgan shamlar: [ochilish vaqti, o, h, l, c, hajm]
  function parseRows(src, data, tf, now) {
    var ms = C.TF_SECONDS[tf] * 1000, rows;
    if (src.kind === "bn") {
      if (!Array.isArray(data)) return null;
      rows = data.map(function (k) { return [+k[0], +k[1], +k[2], +k[3], +k[4], +k[5]]; });
    } else {
      if (!data || data.retCode || !data.result || !Array.isArray(data.result.list)) return null;
      rows = data.result.list.map(function (k) { return [+k[0], +k[1], +k[2], +k[3], +k[4], +k[5]]; }).reverse();
    }
    return rows.filter(function (r) { return r[0] + ms <= now && r[4] > 0; });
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

  return {
    config: config, start: start, requests: requests, consume: consume, result: result, commit: commit, status: status,
    signalPayloads: signalPayloads, eventPayloads: eventPayloads, testPayloads: testPayloads,
    pairName: pairName, lastClose: lastClose, SOURCES: SOURCES, TIME: TIME, KEYS: ["state", "sent", "open", "last"]
  };
})();
