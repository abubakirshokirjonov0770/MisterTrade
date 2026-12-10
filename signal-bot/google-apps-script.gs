// AVTOMATIK YIG'ILGAN FAYL — to'g'ridan-to'g'ri o'zgartirmang. Manba: core.js + signal-bot/bot-core.js + signal-bot/apps-script.js
// MisterTred signal bot · https://github.com/abubakirshokirjonov0770/MisterTrade

var MTCore = (function () { var module = { exports: {} };
/* MisterTred Pro — strategiya yadrosi (Python botdagi bot/strategy.py va bot/backtest.py ning aniq nusxasi). */
(function (root) {
  "use strict";
  var TF_SECONDS = { "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "1d": 86400, "1w": 604800, "1M": 2592000 };
  var TF_LABEL = { "1m": "M1", "3m": "M3", "5m": "M5", "15m": "M15", "30m": "M30", "1h": "H1", "2h": "H2", "4h": "H4", "1d": "D1", "1w": "W1", "1M": "MN" };
  var TF_LADDER = { "1m": ["15m", "1h"], "3m": ["15m", "1h"], "5m": ["1h", "4h"], "15m": ["1h", "4h"], "30m": ["4h", "1d"], "1h": ["4h", "1d"], "2h": ["1d", "1w"], "4h": ["1d", "1w"], "1d": ["1w", "1M"], "1w": ["1M", "1M"], "1M": ["1M", "1M"] };
  var MIN_BARS = 210;
  var DEFAULT_CFG = { min_tasdiq: 3, rr: 2.0, adx_min: 20.0, breakeven_r: 1.0, trailing_atr: 0.0, cooldown_sham: 4 };
  var isNaNf = function (x) { return x !== x; };

  // ---------------------------------------------------------------- indikatorlar (pandas bilan bir xil)
  function ewm(x, alpha, minPeriods) {
    var n = x.length, out = new Float64Array(n).fill(NaN), y = NaN, cnt = 0, started = false;
    for (var i = 0; i < n; i++) {
      var v = x[i];
      if (isNaNf(v)) { if (started && cnt >= minPeriods) out[i] = y; continue; }
      if (!started) { y = v; started = true; } else { y = (1 - alpha) * y + alpha * v; }
      cnt++;
      if (cnt >= minPeriods) out[i] = y;
    }
    return out;
  }
  function ema(x, n) { return ewm(x, 2 / (n + 1), n); }
  function rma(x, n) { return ewm(x, 1 / n, n); }
  function sma(x, n) {
    var out = new Float64Array(x.length).fill(NaN), s = 0;
    for (var i = 0; i < x.length; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) out[i] = s / n; }
    return out;
  }
  function trueRange(h, l, c) {
    var n = c.length, tr = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      if (i === 0) { tr[i] = h[0] - l[0]; continue; }
      var pc = c[i - 1];
      tr[i] = Math.max(h[i] - l[i], Math.abs(h[i] - pc), Math.abs(l[i] - pc));
    }
    return tr;
  }
  function rsi(c, n) {
    var len = c.length, g = new Float64Array(len), lo = new Float64Array(len);
    g[0] = NaN; lo[0] = NaN;
    for (var i = 1; i < len; i++) { var d = c[i] - c[i - 1]; g[i] = d > 0 ? d : 0; lo[i] = d < 0 ? -d : 0; }
    var ag = rma(g, n), al = rma(lo, n), out = new Float64Array(len).fill(NaN);
    for (var j = 0; j < len; j++) {
      if (isNaNf(ag[j])) continue;
      out[j] = al[j] === 0 ? 100 : 100 - 100 / (1 + ag[j] / al[j]);
    }
    return out;
  }
  function adx(h, l, c, n) {
    var len = c.length, pdm = new Float64Array(len), mdm = new Float64Array(len);
    for (var i = 1; i < len; i++) {
      var up = h[i] - h[i - 1], dn = -(l[i] - l[i - 1]);
      pdm[i] = (up > dn && up > 0) ? up : 0;
      mdm[i] = (dn > up && dn > 0) ? dn : 0;
    }
    var trs = rma(trueRange(h, l, c), n), sp = rma(pdm, n), sm = rma(mdm, n);
    var pdi = new Float64Array(len), mdi = new Float64Array(len), dx = new Float64Array(len);
    for (var k = 0; k < len; k++) {
      pdi[k] = 100 * sp[k] / trs[k]; mdi[k] = 100 * sm[k] / trs[k];
      var den = pdi[k] + mdi[k];
      var v = (den === 0 || isNaNf(den)) ? NaN : 100 * Math.abs(pdi[k] - mdi[k]) / den;
      dx[k] = isNaNf(v) ? 0 : v;
    }
    return { adx: rma(dx, n), pdi: pdi, mdi: mdi };
  }
  function macdHist(c) {
    var e12 = ema(c, 12), e26 = ema(c, 26), line = new Float64Array(c.length);
    for (var i = 0; i < c.length; i++) line[i] = e12[i] - e26[i];
    var sig = ema(line, 9), hist = new Float64Array(c.length);
    for (var j = 0; j < c.length; j++) hist[j] = line[j] - sig[j];
    return hist;
  }
  function pivots(h, l, k) {
    var n = h.length, ph = new Uint8Array(n), pl = new Uint8Array(n);
    for (var i = k; i < n - k; i++) {
      var mx = -Infinity, mn = Infinity;
      for (var q = i - k; q <= i + k; q++) { if (h[q] > mx) mx = h[q]; if (l[q] < mn) mn = l[q]; }
      ph[i] = h[i] === mx ? 1 : 0; pl[i] = l[i] === mn ? 1 : 0;
    }
    return { ph: ph, pl: pl };
  }

  // ---------------------------------------------------------------- tayyorlash
  function prepare(rows, tf) {
    var n = rows.length, t = new Float64Array(n), o = new Float64Array(n), h = new Float64Array(n), l = new Float64Array(n), c = new Float64Array(n), v = new Float64Array(n);
    for (var i = 0; i < n; i++) { var r = rows[i]; t[i] = r[0]; o[i] = r[1]; h[i] = r[2]; l[i] = r[3]; c[i] = r[4]; v[i] = r[5]; }
    var closeT = new Float64Array(n);
    for (var j = 0; j < n - 1; j++) closeT[j] = t[j + 1];
    if (n) closeT[n - 1] = t[n - 1] + TF_SECONDS[tf] * 1000;
    var a = adx(h, l, c, 14), pv = pivots(h, l, 3);
    return { tf: tf, n: n, t: t, close_t: closeT, o: o, h: h, l: l, c: c, v: v,
      ema20: ema(c, 20), ema50: ema(c, 50), ema200: ema(c, 200), rsi: rsi(c, 14), atr: rma(trueRange(h, l, c), 14),
      adx: a.adx, pdi: a.pdi, mdi: a.mdi, hist: macdHist(c), vol_sma: sma(v, 20), ph: pv.ph, pl: pv.pl };
  }

  function htfIndex(H, closeTime) {
    var lo = 0, hi = H.n;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (H.close_t[mid] <= closeTime) lo = mid + 1; else hi = mid; }
    return lo - 1;
  }
  function htfTrend(H, j) {
    if (j < 0 || j >= H.n || isNaNf(H.ema200[j]) || isNaNf(H.ema50[j])) return "NONE";
    var c = H.c[j], e50 = H.ema50[j], e200 = H.ema200[j];
    if (c > e200 && e50 > e200) return "UP";
    if (c < e200 && e50 < e200) return "DOWN";
    return "FLAT";
  }
  var TREND_UZ = { UP: "yuqoriga", DOWN: "pastga", FLAT: "yonlama", NONE: "ma'lumot yetarli emas" };

  function nearestLevel(P, i, side, ref, atr, lookback) {
    lookback = lookback || 150;
    var lo = Math.max(0, i - lookback), hi = i - 3 + 1, best = null;
    if (hi <= lo) return null;
    for (var p = lo; p < hi; p++) {
      if (side === "BUY") { if (P.ph[p] && P.h[p] > ref + 0.1 * atr && (best === null || P.h[p] < best)) best = P.h[p]; }
      else { if (P.pl[p] && P.l[p] < ref - 0.1 * atr && (best === null || P.l[p] > best)) best = P.l[p]; }
    }
    return best;
  }
  function keyLevels(P, i, count, lookback) {
    count = count || 2; lookback = lookback || 200;
    var lo = Math.max(0, i - lookback), hi = i - 3 + 1, c = P.c[i], a = isNaNf(P.atr[i]) ? 0 : P.atr[i];
    if (hi <= lo) return [[], []];
    var highs = [], lows = [];
    for (var p = lo; p < hi; p++) { if (P.ph[p]) highs.push(P.h[p]); if (P.pl[p]) lows.push(P.l[p]); }
    highs.sort(function (x, y) { return x - y; }); lows.sort(function (x, y) { return y - x; });
    function cluster(vals, above) {
      var out = [];
      for (var k = 0; k < vals.length; k++) {
        var x = vals[k];
        if ((above && x <= c) || (!above && x >= c)) continue;
        if (out.every(function (y) { return Math.abs(x - y) > 0.5 * a; })) out.push(x);
        if (out.length >= count) break;
      }
      return out;
    }
    return [cluster(highs, true), cluster(lows, false)];
  }

  function fmtPrice(x) {
    if (x === null || x === undefined || isNaNf(x)) return "—";
    var ax = Math.abs(x);
    if (ax >= 1000) return x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (ax >= 10) return x.toFixed(3);
    if (ax >= 1) return x.toFixed(4);
    if (ax >= 0.01) return x.toFixed(5);
    return x.toFixed(8);
  }

  function side(P, i, H, j, cfg, sd, spread) {
    var s = sd === "BUY" ? 1 : -1, up = s > 0, dw = up ? "yuqoriga" : "pastga";
    var tfName = TF_LABEL[P.tf] || P.tf, htfName = TF_LABEL[H.tf] || H.tf;
    var R = { side: sd, required: [], confirms: [], entry: 0, sl: 0, tp: 0, level: null };
    var c = P.c[i], o = P.o[i], h = P.h[i], l = P.l[i], a = P.atr[i];
    var e20 = P.ema20[i], e50 = P.ema50[i], e200 = P.ema200[i];
    function add(lst, key, ok, yes, no) { lst.push({ key: key, ok: !!ok, text: ok ? yes : no }); }
    if (isNaNf(a) || isNaNf(e200) || isNaNf(P.adx[i]) || isNaNf(P.rsi[i]) || a <= 0) {
      R.required.push({ key: "data", ok: false, text: "Ma'lumot yetarli emas (kamida 210 shamcha kerak)" });
      return R;
    }
    var ht = htfTrend(H, j);
    add(R.required, "htf", ht === (up ? "UP" : "DOWN"), htfName + " trendi " + dw, htfName + " trendi " + dw + " emas (" + TREND_UZ[ht] + ")");
    add(R.required, "trend", s * (e20 - e50) > 0 && s * (c - e200) > 0, tfName + " trendi " + dw + " (EMA20/50/200)", tfName + " trendi " + dw + " emas");
    var diOk = up ? P.pdi[i] > P.mdi[i] : P.mdi[i] > P.pdi[i];
    add(R.required, "adx", P.adx[i] >= cfg.adx_min && diOk, "Trend kuchli (ADX " + P.adx[i].toFixed(0) + ")", "Trend kuchsiz yoki teskari (ADX " + P.adx[i].toFixed(0) + ")");
    var k0 = Math.max(0, i - 5), pb = false;
    for (var k = k0; k <= i; k++) {
      if (up && P.l[k] <= P.ema20[k] + 0.3 * P.atr[k]) pb = true;
      if (!up && P.h[k] >= P.ema20[k] - 0.3 * P.atr[k]) pb = true;
    }
    add(R.required, "pullback", pb, "Narx EMA20 ga qaytib keldi (qulay kirish joyi)", "Narx EMA20 ga qaytmagan — hozir kirish kech");
    var rng = h - l, body = c - o;
    var trig = rng > 0 && s * body > 0 && s * (c - e20) > 0 && Math.abs(body) >= 0.4 * rng;
    add(R.required, "trigger", trig, "Shamcha " + dw + " burilib yopildi", dw.charAt(0).toUpperCase() + dw.slice(1) + " burilish shamchasi yo'q");
    var r = P.rsi[i];
    add(R.required, "rsi", up ? (r >= 50 && r <= 70) : (r >= 30 && r <= 50), "RSI " + r.toFixed(0) + " — mos", "RSI " + r.toFixed(0) + " — mos emas (" + (up ? "50–70" : "30–50") + " kerak)");
    add(R.required, "spike", rng <= 3 * a, "Keskin sakrash yo'q", "Juda keskin shamcha — xavfli (yangilik bo'lishi mumkin)");
    var w0 = Math.max(0, i - 9), ext = up ? Infinity : -Infinity;
    for (var q = w0; q <= i; q++) ext = up ? Math.min(ext, P.l[q]) : Math.max(ext, P.h[q]);
    var entry, sl;
    if (up) { entry = c + spread; sl = Math.min(ext - 0.2 * a, c - 1.0 * a); }
    else { entry = c; sl = Math.max(ext + 0.2 * a, c + 1.0 * a) + spread; }
    var risk = Math.abs(entry - sl);
    add(R.required, "sl", risk > 0 && risk <= 3 * a, "Stop-loss masofasi me'yorida (" + (risk / a).toFixed(1) + " ATR)", "Stop-loss juda uzoq (" + (risk / a).toFixed(1) + " ATR)");
    var tp = entry + s * cfg.rr * risk;
    var lvl = nearestLevel(P, i, sd, c, a);
    var lvlName = up ? "qarshilik" : "qo'llab-quvvatlash", LvlName = up ? "Qarshilik" : "Qo'llab-quvvatlash";
    var roomOk = lvl === null || s * (lvl - entry) >= 1.0 * risk;
    add(R.required, "room", roomOk, lvl === null ? "Yaqin " + lvlName + " yo'q" : LvlName + "gacha joy yetarli", LvlName + " juda yaqin (" + fmtPrice(lvl) + ")");
    if (spread > 0) add(R.required, "spread", spread <= 0.25 * risk, "Spred kichik", "Spred juda katta (xarajat yuqori)");
    var hp = i > 0 ? P.hist[i - 1] : NaN;
    add(R.confirms, "macd", s * P.hist[i] > 0 && !isNaNf(hp) && s * (P.hist[i] - hp) > 0, "MACD kuchaymoqda", "MACD tasdiqlamayapti");
    var vs = P.vol_sma[i];
    add(R.confirms, "volume", !isNaNf(vs) && P.v[i] > 1.2 * vs, "Hajm o'rtachadan yuqori", "Hajm past");
    var word = up ? "cho'qqisi" : "tubi";
    add(R.confirms, "breakout", up ? c > P.h[i - 1] : c < P.l[i - 1], "Oldingi shamcha " + word + " yorildi", "Oldingi shamcha " + word + " yorilmadi");
    add(R.confirms, "tp_room", lvl === null || s * (lvl - tp) >= 0, "TP yo'lida " + lvlName + " yo'q", "TP yo'lida " + lvlName + " bor (" + fmtPrice(lvl) + ")");
    var hr = (j >= 0 && j < H.n) ? H.rsi[j] : NaN;
    add(R.confirms, "htf_rsi", !isNaNf(hr) && (up ? hr > 50 : hr < 50), htfName + " RSI " + (up ? "50 dan yuqori" : "50 dan past"), htfName + " RSI tasdiqlamayapti");
    add(R.confirms, "not_ext", s * (c - e20) <= 1.0 * a, "Narx haddan tashqari cho'zilmagan", "Narx EMA20 dan juda uzoqlashgan");
    R.entry = entry; R.sl = sl; R.tp = tp; R.level = lvl;
    return R;
  }
  function score(R) { var s = 0; R.confirms.forEach(function (c) { if (c.ok) s++; }); return s; }
  function requiredOk(R) { return R.required.length > 0 && R.required.every(function (c) { return c.ok; }); }

  function evaluate(P, i, H, cfg, symbol, spread) {
    cfg = cfg || DEFAULT_CFG; spread = spread || 0;
    var j = htfIndex(H, P.close_t[i]);
    var sides = { BUY: side(P, i, H, j, cfg, "BUY", spread), SELL: side(P, i, H, j, cfg, "SELL", spread) };
    var order = ["BUY", "SELL"];
    for (var k = 0; k < 2; k++) {
      var R = sides[order[k]];
      if (requiredOk(R) && score(R) >= cfg.min_tasdiq) {
        var reasons = R.required.filter(function (c) { return ["htf", "trend", "adx", "pullback", "trigger"].indexOf(c.key) >= 0; }).map(function (c) { return c.text; })
          .concat(R.confirms.filter(function (c) { return c.ok; }).map(function (c) { return c.text; }));
        return { signal: { symbol: symbol || "", side: order[k], entry: R.entry, sl: R.sl, tp: R.tp, atr: P.atr[i], score: score(R), bar_time: P.close_t[i], tf: P.tf, reasons: reasons }, sides: sides };
      }
    }
    return { signal: null, sides: sides };
  }

  function tfBias(P, i) {
    if (i < 0 || isNaNf(P.ema50[i]) || isNaNf(P.rsi[i])) return 0;
    var c = P.c[i], pts = 0;
    pts += c > P.ema50[i] ? 1 : -1;
    pts += P.ema20[i] > P.ema50[i] ? 1 : -1;
    if (!isNaNf(P.ema200[i])) pts += c > P.ema200[i] ? 1 : -1;
    if (!isNaNf(P.hist[i])) pts += P.hist[i] > 0 ? 1 : -1;
    pts += P.rsi[i] > 50 ? 1 : -1;
    return pts;
  }
  function sgn(x) { return isNaNf(x) ? 0 : (x > 0 ? 1 : (x < 0 ? -1 : 0)); }
  function biasArray(P) {
    var out = new Float64Array(P.n);
    for (var i = 0; i < P.n; i++) {
      if (isNaNf(P.ema50[i]) || isNaNf(P.rsi[i])) { out[i] = NaN; continue; }
      out[i] = sgn(P.c[i] - P.ema50[i]) + sgn(P.ema20[i] - P.ema50[i]) + sgn(P.c[i] - P.ema200[i]) + sgn(P.hist[i]) + sgn(P.rsi[i] - 50);
    }
    return out;
  }
  function bucket(x) { if (x >= 0.6) return 2; if (x >= 0.2) return 1; if (x <= -0.6) return -2; if (x <= -0.2) return -1; return 0; }
  var BUCKET_UZ = { "2": "kuchli yuqoriga", "1": "yuqoriga", "0": "neytral", "-1": "pastga", "-2": "kuchli pastga" };

  function riseProbability(P, H, horizon) {
    if (P.n < 300 || horizon < 1) return null;
    var bp = biasArray(P), bh = biasArray(H), comp = new Float64Array(P.n);
    for (var i = 0; i < P.n; i++) {
      var idx = htfIndex(H, P.close_t[i]);
      var b = idx >= 0 ? bh[Math.min(idx, H.n - 1)] : NaN;
      comp[i] = (bp[i] + 1.5 * b) / 12.5;
    }
    var cur = comp[P.n - 1];
    if (isNaNf(cur)) return null;
    var curB = bucket(cur), nValid = P.n - horizon, cases = 0, up = 0, validN = 0, validUp = 0, moves = [], sumRet = 0;
    for (var k = 0; k < nValid; k++) {
      if (isNaNf(comp[k])) continue;
      var f = P.c[k + horizon] / P.c[k] - 1;
      validN++; if (f > 0) validUp++;
      if (bucket(comp[k]) === curB) { cases++; if (f > 0) up++; moves.push(Math.abs(f)); sumRet += f; }
    }
    var base = validN ? validUp / validN : NaN;
    if (cases < 20) return { bucket: curB, cases: cases, p_up: null, base: base, avg_move: null, horizon: horizon };
    moves.sort(function (x, y) { return x - y; });
    var m = moves.length, med = m % 2 ? moves[(m - 1) / 2] : (moves[m / 2 - 1] + moves[m / 2]) / 2;
    return { bucket: curB, cases: cases, p_up: up / cases, base: base, avg_move: med, avg_ret: sumRet / cases, horizon: horizon };
  }

  function marketView(symbol, P, H, T, cfg, spread) {
    cfg = cfg || DEFAULT_CFG; spread = spread || 0;
    var i = P.n - 1, ev = evaluate(P, i, H, cfg, symbol, spread), sig = ev.signal;
    var j = htfIndex(H, P.close_t[i]), k = htfIndex(T, P.close_t[i]);
    var bias = [[P.tf, tfBias(P, i), 1.0], [H.tf, tfBias(H, j), 1.5]];
    if (T.tf !== H.tf) bias.push([T.tf, tfBias(T, k), 2.0]);
    var num = 0, den = 0;
    bias.forEach(function (b) { num += b[1] * b[2]; den += b[2]; });
    var total = num / (5 * den), verdict;
    if (sig) verdict = sig.side; else if (total >= 0.25) verdict = "WAIT_BUY"; else if (total <= -0.25) verdict = "WAIT_SELL"; else verdict = "WAIT";
    var lv = j >= 0 ? keyLevels(H, j) : [[], []];
    var planSide = sig ? sig.side : (total >= 0 ? "BUY" : "SELL");
    var a = isNaNf(P.atr[i]) ? 0 : P.atr[i], plan = null;
    if (!sig && (verdict === "WAIT_BUY" || verdict === "WAIT_SELL") && a > 0 && !isNaNf(P.ema20[i])) {
      var e20 = P.ema20[i], s = planSide === "BUY" ? 1 : -1, z = [e20, e20 + s * 0.3 * a].sort(function (x, y) { return x - y; });
      plan = { zone: z, sl: e20 - s * 1.5 * a, tp: e20 + s * cfg.rr * 1.5 * a, side: planSide, above: P.c[i] > z[1] };
    }
    var horizon = H.tf !== P.tf ? Math.max(3, Math.min(12, Math.floor(TF_SECONDS[H.tf] / TF_SECONDS[P.tf]))) : 4;
    return { symbol: symbol, tf: P.tf, price: P.c[i], signal: sig, sides: ev.sides, verdict: verdict, bias: bias, total: total,
      rsi: P.rsi[i], adx: P.adx[i], atr: a, atr_htf: (j >= 0 && !isNaNf(H.atr[j])) ? H.atr[j] : 0,
      resistance: lv[0], support: lv[1], plan: plan, focus: ev.sides[planSide], bar_time: P.close_t[i],
      prob: riseProbability(P, H, horizon), horizon_sec: horizon * TF_SECONDS[P.tf] };
  }

  // ---------------------------------------------------------------- tarixiy sinov
  function runBacktest(P, H, cfg, feeRate, spread, start) {
    cfg = cfg || DEFAULT_CFG; feeRate = feeRate === undefined ? 0.0005 : feeRate; spread = spread || 0;
    var trades = [], n = P.n, i = Math.max(MIN_BARS, start || 0);
    while (i < n - 1) {
      var sig = evaluate(P, i, H, cfg, "", spread).signal;
      if (!sig) { i++; continue; }
      var s = sig.side === "BUY" ? 1 : -1, eI = i + 1, entry = P.o[eI] + (s > 0 ? spread : 0), sl = sig.sl, risk = s * (entry - sl);
      if (risk <= 0) { i++; continue; }
      var tp = entry + s * cfg.rr * risk, curSl = sl, be = false, exitP = null, reason = "END", j;
      for (j = eI; j < n; j++) {
        var o = P.o[j], h = P.h[j], l = P.l[j], fav;
        if (s > 0) {
          if (j > eI && o <= curSl) { exitP = o; reason = be ? "BE" : "SL"; }
          else if (l <= curSl) { exitP = curSl; reason = be ? "BE" : "SL"; }
          else if (j > eI && o >= tp) { exitP = o; reason = "TP"; }
          else if (h >= tp) { exitP = tp; reason = "TP"; }
          fav = h;
        } else {
          var oa = o + spread, ha = h + spread, la = l + spread;
          if (j > eI && oa >= curSl) { exitP = oa; reason = be ? "BE" : "SL"; }
          else if (ha >= curSl) { exitP = curSl; reason = be ? "BE" : "SL"; }
          else if (j > eI && oa <= tp) { exitP = oa; reason = "TP"; }
          else if (la <= tp) { exitP = tp; reason = "TP"; }
          fav = la;
        }
        if (exitP !== null) break;
        if (!be && cfg.breakeven_r > 0 && s * (fav - entry) >= cfg.breakeven_r * risk) { curSl = entry + s * 0.1 * risk; be = true; }
        if (be && cfg.trailing_atr > 0 && !isNaNf(P.atr[j])) { var tr = P.c[j] - s * cfg.trailing_atr * P.atr[j]; if (s * (tr - curSl) > 0) curSl = tr; }
      }
      if (exitP === null) { exitP = P.c[n - 1]; reason = "END"; j = n - 1; }
      var r = s * (exitP - entry) / risk - feeRate * (entry + exitP) / risk;
      if (reason === "BE" && r > 0) reason = "BE+";
      trades.push({ side: sig.side, entry_time: P.t[eI], exit_time: P.t[j], entry: entry, exit: exitP, sl: sl, tp: tp, r: r, reason: reason });
      i = j + 1 + Math.max(0, cfg.cooldown_sham);
    }
    return trades;
  }
  function summary(trades, riskPct) {
    riskPct = riskPct || 1; var n = trades.length;
    if (!n) return { n: 0 };
    var tp = 0, sl = 0, be = 0, end = 0, gw = 0, gl = 0, tot = 0, eq = 0, peak = 0, dd = 0, wins = 0, bal = 1;
    trades.forEach(function (t) {
      if (t.reason === "TP") tp++; else if (t.reason === "SL") sl++; else if (t.reason.indexOf("BE") === 0) be++; else end++;
      if (t.r > 0) { gw += t.r; wins++; } else if (t.r < 0) gl -= t.r;
      tot += t.r; eq += t.r; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); bal *= 1 + t.r * riskPct / 100;
    });
    return { n: n, tp: tp, sl: sl, be: be, end: end, hit_rate: (tp + sl) ? tp / (tp + sl) : null, win_rate: wins / n,
      pf: gl > 0 ? gw / gl : (gw > 0 ? Infinity : null), total_r: tot, avg_r: tot / n, max_dd_r: dd, return_pct: (bal - 1) * 100 };
  }

  var api = { TF_SECONDS: TF_SECONDS, TF_LABEL: TF_LABEL, TF_LADDER: TF_LADDER, MIN_BARS: MIN_BARS, DEFAULT_CFG: DEFAULT_CFG,
    BUCKET_UZ: BUCKET_UZ, TREND_UZ: TREND_UZ, prepare: prepare, evaluate: evaluate, marketView: marketView, tfBias: tfBias,
    riseProbability: riseProbability, keyLevels: keyLevels, runBacktest: runBacktest, summary: summary, fmtPrice: fmtPrice,
    ema: ema, rsi: rsi, adx: adx, macdHist: macdHist };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.MTCore = api;
})(typeof window !== "undefined" ? window : this);


return module.exports; })();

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

// ============================================================================
// Google Apps Script uchun (bepul, 24/7). Qo'llanma: signal-bot/README.md
//   1) Project Settings → Script Properties: BOT_TOKEN va CHAT_ID ni kiriting
//   2) Yuqoridan "setup" funksiyasini tanlab ▶ Run bosing (bir marta)
// Shundan keyin bot har daqiqada o'zi ishlaydi. Kompyuter o'chiq bo'lsa ham.
// ============================================================================
MTBot.TIME.fmt = function (ms, tz) { return Utilities.formatDate(new Date(ms), tz, "dd.MM HH:mm"); };
MTBot.TIME.day = function (tz) { return Utilities.formatDate(new Date(), tz, "yyyy-MM-dd"); };

function gasEnv_() { return PropertiesService.getScriptProperties().getProperties(); }
function gasLoad_(env) {
  var S = {};
  MTBot.KEYS.forEach(function (k) { try { S[k] = env["_" + k] ? JSON.parse(env["_" + k]) : null; } catch (e) { S[k] = null; } });
  return S;
}
function gasSave_(S, N) {
  var upd = {};
  MTBot.KEYS.forEach(function (k) { if (N[k] !== undefined && JSON.stringify(N[k]) !== JSON.stringify(S[k])) upd["_" + k] = JSON.stringify(N[k]); });
  if (Object.keys(upd).length) PropertiesService.getScriptProperties().setProperties(upd, false);
}
function gasFetchAll_(urls) {
  var reqs = urls.map(function (u) { return { url: u, muteHttpExceptions: true, headers: { accept: "application/json" } }; }), res;
  try { res = UrlFetchApp.fetchAll(reqs); }
  catch (e) {  // tarmoq xatosi butun to'plamni to'xtatmasin — birma-bir
    res = reqs.map(function (q) { try { return UrlFetchApp.fetch(q.url, q); } catch (e2) { return null; } });
  }
  return res.map(function (r) {
    if (!r) return { ok: false, status: 0 };
    var st = r.getResponseCode();
    if (st !== 200) return { ok: false, status: st };
    try { return { ok: true, status: 200, data: JSON.parse(r.getContentText()) }; } catch (e) { return { ok: false, status: 0 }; }
  });
}
function gasTelegram_(C0, payload) {
  if (!C0.token) return { ok: false, description: "BOT_TOKEN kiritilmagan" };
  try {
    var r = UrlFetchApp.fetch("https://api.telegram.org/bot" + C0.token + "/sendMessage", { method: "post", contentType: "application/json", payload: JSON.stringify(payload), muteHttpExceptions: true });
    return JSON.parse(r.getContentText());
  } catch (e) { return { ok: false, description: "Telegram'ga ulanib bo'lmadi" }; }
}
function run_(now, opts) {
  var env = gasEnv_(), C0 = MTBot.config(env), S = gasLoad_(env);
  var job = MTBot.start(C0, S, now, { persistent: true }, opts);
  var reqs = MTBot.requests(job);
  for (var round = 0; reqs.length && round < 4; round++) {
    MTBot.consume(job, reqs, gasFetchAll_(reqs.map(function (r) { return r.url; })));
    reqs = MTBot.requests(job);
  }
  var out = MTBot.result(job), sends = {}, errors = [];
  out.signals.forEach(function (s) {
    sends[s.key] = [];
    MTBot.signalPayloads(C0, s).forEach(function (p) {
      var r = gasTelegram_(C0, p);
      if (r.ok) sends[s.key].push([p.chat_id, r.result.message_id]); else errors.push("Telegram (" + p.chat_id + "): " + (r.description || "xato"));
    });
  });
  out.events.forEach(function (e) {
    MTBot.eventPayloads(C0, e).forEach(function (p) { var r = gasTelegram_(C0, p); if (!r.ok) errors.push("Telegram (" + p.chat_id + "): " + (r.description || "xato")); });
  });
  gasSave_(S, MTBot.commit(job, S, out, sends, errors));
  return { due: job.due, signals: out.signals, events: out.events, errors: errors, log: job.log };
}

// Har daqiqada trigger chaqiradi
function tick() { run_(Date.now(), {}); }

// Bir marta qo'lda ishga tushiring: triggerni yaratadi va test xabar yuboradi
function setup() {
  var C0 = MTBot.config(gasEnv_());
  if (!C0.token || !C0.chats.length) throw new Error("Avval Project Settings → Script Properties da BOT_TOKEN va CHAT_ID ni kiriting.");
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "tick") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("tick").timeBased().everyMinutes(1).create();
  MTBot.testPayloads(C0).forEach(function (p) {
    var r = gasTelegram_(C0, p);
    if (!r.ok) throw new Error("Telegram xatosi (chat " + p.chat_id + "): " + r.description + ". Botga /start yozganingizni va CHAT_ID to'g'riligini tekshiring.");
  });
  Logger.log("Tayyor! Bot har daqiqada ishlaydi. Telegramda test xabarni tekshiring.");
}

// Botni to'xtatish
function stop() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "tick") ScriptApp.deleteTrigger(t); });
  Logger.log("Bot to'xtatildi.");
}

// Hozirgi holatni ko'rish: hamma juftlarni hozir tekshiradi (signal topilsa yuboradi)
function checkNow() { var r = run_(Date.now(), { force: true }); Logger.log(JSON.stringify({ signallar: r.signals.length, xatolar: r.errors, log: r.log })); }

// Sayt "Bot holati" uchun (Deploy → Web app). .../exec/status yoki .../exec/test
function doGet(e) {
  var env = gasEnv_(), C0 = MTBot.config(env), action = String((e && (e.parameter.action || e.pathInfo)) || "status").toLowerCase(), out;
  if (action === "test") {
    var S = gasLoad_(env), st = Object.assign({}, S.state || {});
    if (!C0.token || !C0.chats.length) out = { ok: false, error: "BOT_TOKEN yoki CHAT_ID kiritilmagan" };
    else if (Date.now() - (st.test_at || 0) < 60000) out = { ok: false, error: "1 daqiqadan keyin qayta urinib ko'ring" };
    else {
      st.test_at = Date.now(); gasSave_(S, { state: st });
      out = { ok: true };
      MTBot.testPayloads(C0).forEach(function (p) { var r = gasTelegram_(C0, p); if (!r.ok && out.ok) out = { ok: false, error: "Telegram: " + r.description + " (chat " + p.chat_id + ")" }; });
    }
  } else {
    var triggers = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === "tick"; }).length;
    out = MTBot.status(C0, gasLoad_(env), { platform: "Google Apps Script", running: triggers > 0 });
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
