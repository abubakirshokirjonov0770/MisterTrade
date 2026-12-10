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

