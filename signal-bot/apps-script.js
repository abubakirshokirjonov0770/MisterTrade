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
