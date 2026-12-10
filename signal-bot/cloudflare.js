// ============================================================================
// Cloudflare Workers uchun. Cron: "*/5 * * * *". KV binding nomi: MT.
// Eslatma: bepul tarifda bir ishga tushishga 10 ms hisoblash vaqti beriladi —
// 8 juftga yetmaydi. Workers Paid ($5/oy) tarifida ishlating.
// ============================================================================
async function cfLoad(env) {
  const S = {};
  for (const k of MTBot.KEYS) { try { S[k] = env.MT ? await env.MT.get(k, "json") : null; } catch (e) { S[k] = null; } }
  return S;
}
async function cfSave(env, S, N) {
  if (!env.MT) return;
  for (const k of MTBot.KEYS) {
    if (N[k] === undefined || JSON.stringify(N[k]) === JSON.stringify(S[k])) continue;
    try { await env.MT.put(k, JSON.stringify(N[k])); } catch (e) { /* KV chegarasi */ }
  }
}
async function cfJSON(url) {
  try {
    const r = await fetch(url, { headers: { accept: "application/json" } });
    if (!r.ok) return { ok: false, status: r.status };
    return { ok: true, status: 200, data: await r.json() };
  } catch (e) { return { ok: false, status: 0 }; }
}
async function cfTelegram(C0, payload) {
  if (!C0.token) return { ok: false, description: "BOT_TOKEN kiritilmagan" };
  try {
    const r = await fetch("https://api.telegram.org/bot" + C0.token + "/sendMessage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    return await r.json();
  } catch (e) { return { ok: false, description: "Telegram'ga ulanib bo'lmadi" }; }
}
async function cfRun(env, now, opts) {
  const C0 = MTBot.config(env), S = await cfLoad(env);
  const job = MTBot.start(C0, S, now, { persistent: !!env.MT, window: 5 * 60000 }, opts);
  let reqs = MTBot.requests(job);
  for (let round = 0; reqs.length && round < 4; round++) {
    const res = await Promise.all(reqs.map((r) => cfJSON(r.url)));
    MTBot.consume(job, reqs, res);
    reqs = MTBot.requests(job);
  }
  const out = MTBot.result(job), sends = {}, errors = [];
  for (const s of out.signals) {
    sends[s.key] = [];
    for (const p of MTBot.signalPayloads(C0, s)) {
      const r = await cfTelegram(C0, p);
      if (r.ok) sends[s.key].push([p.chat_id, r.result.message_id]); else errors.push("Telegram (" + p.chat_id + "): " + (r.description || "xato"));
    }
  }
  for (const e of out.events) for (const p of MTBot.eventPayloads(C0, e)) {
    const r = await cfTelegram(C0, p);
    if (!r.ok) errors.push("Telegram (" + p.chat_id + "): " + (r.description || "xato"));
  }
  const N = MTBot.commit(job, S, out, sends, errors);
  await cfSave(env, S, N);
  return { due: job.due, signals: out.signals, events: out.events, sends, errors, log: job.log };
}
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
function cfOut(d, st) { return new Response(JSON.stringify(d), { status: st || 200, headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, CORS) }); }

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(cfRun(env, event.scheduledTime || Date.now()));
  },
  async fetch(req, env) {
    const url = new URL(req.url), C0 = MTBot.config(env);
    const action = (url.searchParams.get("action") || url.pathname.replace(/^\/+|\/+$/g, "") || "status").toLowerCase();
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (action === "status") {
      const S = await cfLoad(env);
      return cfOut(MTBot.status(C0, S, { platform: "Cloudflare", memory: !!env.MT }));
    }
    if (action === "test") {
      if (!C0.token || !C0.chats.length) return cfOut({ ok: false, error: "BOT_TOKEN yoki CHAT_ID kiritilmagan" }, 400);
      const S = await cfLoad(env), st = Object.assign({}, S.state || {});
      if (Date.now() - (st.test_at || 0) < 60000) return cfOut({ ok: false, error: "1 daqiqadan keyin qayta urinib ko'ring" }, 429);
      st.test_at = Date.now();
      await cfSave(env, S, { state: st });
      for (const p of MTBot.testPayloads(C0)) {
        const r = await cfTelegram(C0, p);
        if (!r.ok) return cfOut({ ok: false, error: "Telegram: " + (r.description || "xato") + " (chat " + p.chat_id + ")" }, 400);
      }
      return cfOut({ ok: true });
    }
    return cfOut({ ok: false, error: "topilmadi" }, 404);
  }
};
