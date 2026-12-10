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
function tgCall_(C0, method, payload) {
  if (!C0.token) return { ok: false, description: "BOT_TOKEN kiritilmagan" };
  try {
    var r = UrlFetchApp.fetch("https://api.telegram.org/bot" + C0.token + "/" + method, { method: "post", contentType: "application/json", payload: JSON.stringify(payload), muteHttpExceptions: true });
    return JSON.parse(r.getContentText());
  } catch (e) { return { ok: false, description: "Telegram'ga ulanib bo'lmadi" }; }
}
function gasTelegram_(C0, payload) { return tgCall_(C0, "sendMessage", payload); }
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

// Bir marta qo'lda ishga tushiring: triggerni yaratadi, tugmalarni ulaydi va test xabar yuboradi
function setup() {
  var env = gasEnv_(), C0 = MTBot.config(env);
  if (!C0.token || !C0.chats.length) throw new Error("Avval Project Settings → Script Properties da BOT_TOKEN va CHAT_ID ni kiriting.");
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "tick") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("tick").timeBased().everyMinutes(1).create();
  var hook = setHook_(C0, env);
  MTBot.testPayloads(C0).forEach(function (p) {
    if (hook) p.text += "\n\nMenyu uchun /start bosing.";
    var r = gasTelegram_(C0, p);
    if (!r.ok) throw new Error("Telegram xatosi (chat " + p.chat_id + "): " + r.description + ". Botga /start yozganingizni va CHAT_ID to'g'riligini tekshiring.");
  });
  Logger.log("Tayyor! Bot har daqiqada ishlaydi. Telegramda test xabarni tekshiring.");
  Logger.log(hook ? "Tugmalar ulandi: botga /start yozing." : "Tugmalar (Tahlil, Signal topish) uchun: Deploy → New deployment → Web app qiling, manzilini WEBAPP_URL ga yozing va setup ni qayta ishga tushiring.");
}

// Telegram tugmalari uchun webhook: Web app manzili kerak
function setHook_(C0, env) {
  var url = String(env.WEBAPP_URL || "").trim();
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) { try { url = ScriptApp.getService().getUrl() || ""; } catch (e) { url = ""; } }
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) return false;
  var k = env._hook || Utilities.getUuid().replace(/-/g, "");
  PropertiesService.getScriptProperties().setProperty("_hook", k);
  var r = tgCall_(C0, "setWebhook", { url: url + "?k=" + k, allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
  if (!r.ok) throw new Error("Tugmalarni ulab bo'lmadi: " + r.description);
  tgCall_(C0, "setMyCommands", { commands: [{ command: "start", description: "Menyu" }] });
  return true;
}

// ---------------------------------------------------------------- Telegram tugmalari (webhook)
function doPost(e) {
  var env = gasEnv_();
  if (!e || !e.postData || !env._hook || !e.parameter || e.parameter.k !== env._hook) return;  // begona so'rov
  var u; try { u = JSON.parse(e.postData.contents); } catch (x) { return; }
  var cache = CacheService.getScriptCache();
  if (u.update_id) { if (cache.get("u" + u.update_id)) return; cache.put("u" + u.update_id, "1", 21600); }  // takrorlanmasin
  try { botHandle_(MTBot.config(env), env, u, cache); } catch (err) { console.error(err && err.stack || err); }
  // hech narsa qaytarmaymiz — Telegram 200 javob oladi
}
function allowed_(env, from) {
  var list = String(env.ALLOWED_USERS || "").split(/[,\s]+/).filter(Boolean);
  return !list.length || (from && list.indexOf(String(from.id)) >= 0);
}
function send_(C0, chat, m) { return tgCall_(C0, "sendMessage", Object.assign({ chat_id: chat, parse_mode: "HTML", disable_web_page_preview: true }, m)); }
function edit_(C0, chat, id, m) {
  var r = tgCall_(C0, "editMessageText", Object.assign({ chat_id: chat, message_id: id, parse_mode: "HTML", disable_web_page_preview: true }, m));
  if (!r.ok && !/not modified/.test(r.description || "")) r = send_(C0, chat, m);
  return r;
}
function botHandle_(C0, env, u, cache) {
  var UI = MTBot.UI;
  if (u.callback_query) {
    var q = u.callback_query, chat = q.message && q.message.chat.id, mid = q.message && q.message.message_id, d = String(q.data || "").split("|");
    if (!chat) return;
    if (!allowed_(env, q.from)) { tgCall_(C0, "answerCallbackQuery", { callback_query_id: q.id, text: "Ruxsat yo'q" }); return; }
    var busy = d[0] === "T" || d[0] === "X";
    tgCall_(C0, "answerCallbackQuery", { callback_query_id: q.id, text: busy ? "Tahlil qilinmoqda…" : "" });
    if (d[0] === "A" && !d[1]) return edit_(C0, chat, mid, UI.pickExchange("A"));
    if (d[0] === "S" && !d[1]) return edit_(C0, chat, mid, UI.pickExchange("S"));
    if (d[0] === "A" || d[0] === "S") return edit_(C0, chat, mid, UI.pickMarket(d[0], d[1]));
    if (d[0] === "M") return edit_(C0, chat, mid, d[1] === "S" ? UI.pickTf(d[2], null, "S") : UI.pickPair(d[2]));
    if (d[0] === "O") { cache.put("ex" + chat, d[1], 3600); return edit_(C0, chat, mid, UI.askType(d[1])); }
    if (d[0] === "P") return edit_(C0, chat, mid, UI.pickTf(d[1], d[2], "A"));
    if (d[0] === "T") { edit_(C0, chat, mid, UI.wait(MTBot.pairName(d[2]) + " tahlil qilinmoqda")); return edit_(C0, chat, mid, analyzeMsg_(C0, d[1], [d[2]], d[3])); }
    if (d[0] === "X") { edit_(C0, chat, mid, UI.wait(C0.pairs.length + " ta juft tekshirilmoqda")); return edit_(C0, chat, mid, scanMsg_(C0, d[1], d[2])); }
    return;
  }
  var m = u.message;
  if (!m || !m.text || !m.chat) return;
  var c = m.chat.id, t = String(m.text).trim(), M = UI.MENU;
  if (!allowed_(env, m.from)) return send_(C0, c, { text: "Bu bot shaxsiy." });
  if (/^\/(start|menu|help)/.test(t)) return send_(C0, c, UI.welcome());
  if (t === M.analyze) return send_(C0, c, UI.pickExchange("A"));
  if (t === M.scan) return send_(C0, c, UI.pickExchange("S"));
  if (t === M.open) return send_(C0, c, UI.open(C0, gasLoad_(env)));
  if (t === M.help) return send_(C0, c, UI.help(C0));
  var sym = MTBot.symbolOf(t);
  if (sym) return send_(C0, c, UI.pickTf(cache.get("ex" + c) || "bn.f", sym, "A"));
  return send_(C0, c, UI.welcome());
}
function askRun_(ex, syms, tf) {
  var job = MTBot.askJob(ex, syms, tf, Date.now()), reqs = MTBot.askRequests(job);
  for (var round = 0; reqs.length && round < 4; round++) {
    MTBot.askConsume(job, reqs, gasFetchAll_(reqs.map(function (r) { return r.url; })));
    reqs = MTBot.askRequests(job);
  }
  return job;
}
function analyzeMsg_(C0, ex, syms, tf) {
  var job = askRun_(ex, syms, tf), res = MTBot.askResults(job, C0);
  if (!res.length) return MTBot.UI.notFound(job.ex, syms[0]);
  var r = res[0];
  return MTBot.UI.analysis(C0, job.ex, tf, r, MTBot.linkFor(C0, job.ex, r.sym, tf, r.src));
}
function scanMsg_(C0, ex, tf) {
  var job = askRun_(ex, C0.pairs, tf);
  return MTBot.UI.scan(C0, job.ex, tf, MTBot.askResults(job, C0));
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
