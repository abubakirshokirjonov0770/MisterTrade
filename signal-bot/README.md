# MisterTred signal bot — Telegram'ga 24/7 signal

Bot har daqiqada juftlarni saytdagi strategiya bilan **aynan bir xil** tekshiradi va yangi signalni Telegram botingizga yuboradi:

```
🟢 BUY · BTC/USDT · M15

Kirish: 92,898.12
Stop-loss: 92,100.00  −0.86%
TP1: 93,696.24  +0.86%
TP2: 94,494.36  +1.72%

Kuch: ●●●●○○  4/6
🕒 10.12 16:15 · Binance Spot
                          [📈 Grafikni ochish]
```

Keyin narx TP1, TP2 yoki stop-loss'ga yetganda shu xabarga javob qilib natijani yozadi.

Bot ichida menyu ham bor:
- **📊 Tahlil qilish** — birja (Binance, Bybit, OKX, MEXC, Gate.io, KuCoin) → Spot yoki Futures → juft → taymfreym. Javob doim aniq: **BUY yoki SELL**, kirish (hozir yoki limit), stop-loss, TP1, TP2, ishonch foizi va sabablar.
- **⚡ Signal topish** — tanlangan birjada hamma juftlarni tekshirib, eng yaxshi 3 ta setupni beradi.
- **🔔 Ochiq signallar**, **ℹ️ Yordam**. Juft nomini yozsangiz ham bo'ladi: `SOL`, `pepe`, `oltin`.
Telefon va kompyuter o'chiq bo'lsa ham ishlaydi. **Bepul** (Google Apps Script).

---

## 1-qadam. Telegram bot (5 daqiqa)

1. Telegram'da **@BotFather** ni oching → `/newbot` → nom bering → bot **tokenini** nusxalang.
   Mavjud botingizdan foydalanmoqchi bo'lsangiz: `/mybots` → botni tanlang → **API Token**.
2. O'z botingizni oching va **Start** bosing. Busiz bot sizga yoza olmaydi.
3. **Chat ID**: **@userinfobot** ga istalgan xabar yozing — u sizning `Id` raqamingizni beradi.
   Kanalga yuborish uchun: botni kanalga **admin** qiling va Chat ID o'rniga `@kanal_nomi` yozing.

> Tokenni hech kimga bermang va chatlarga yozmang. U faqat 2-qadamdagi sozlamaga kiritiladi.

## 2-qadam. Botni ishga tushirish (10 daqiqa, kompyuterda)

1. **https://script.google.com** → **New project**. Nomini `MisterTred bot` qiling.
2. `Code.gs` ichidagini o'chiring va **[google-apps-script.gs](google-apps-script.gs)** faylining hammasini joylang → **Save** (Ctrl+S).
3. Chapdagi ⚙️ **Project Settings** → pastda **Script Properties** → **Add script property**:

   | Property | Qiymat |
   |---|---|
   | `BOT_TOKEN` | BotFather bergan token |
   | `CHAT_ID` | 1-qadamdagi Id (yoki `@kanal_nomi`) |

   **Save script properties** bosing.
4. **Editor** ga qayting, yuqoridagi ro'yxatdan **`setup`** ni tanlang va **▶ Run** bosing.
5. Google ruxsat so'raydi: **Review permissions** → hisobingiz → *"Google hasn't verified this app"* chiqsa → **Advanced** → **Go to MisterTred bot** → **Allow**. Bu sizning o'z skriptingiz, xavfsiz.
6. Telegram'ga **"✅ MisterTred bot ulandi"** xabari keladi. Tayyor — bot har daqiqada o'zi ishlaydi.

## 3-qadam. Tugmalarni (menyuni) yoqish

1. Apps Script'da yuqori o'ngdagi **Deploy** (**Начать развертывание**) → **New deployment** (**Новое развертывание**).
2. ⚙️ belgisini bosib turini tanlang: **Web app** (**Веб-приложение**).
3. **Execute as** (**Запуск от имени**): **Me** (o'zingiz) · **Who has access** (**Кто имеет доступ**): **Anyone** (**Все**) → **Deploy**.
4. Chiqqan **Web app URL** (`https://script.google.com/macros/s/…/exec`) ni nusxalang.
5. **Project Settings → Script Properties** ga yangi qator qo'shing: `WEBAPP_URL` = shu manzil.
6. Editor'da yana **`setup`** ni tanlab **▶ Run** bosing.
7. Telegram'da botingizga **/start** yozing — pastda menyu tugmalari chiqadi.

Shu manzilni saytdagi **Sozlama → Telegram bot** ga ham yozsangiz, botning holati saytda ko'rinadi.

> Kodni keyinchalik yangilasangiz: **Deploy → Manage deployments** → ✏️ → **Version: New version** → **Deploy**.

---

## Sozlamalar (Script Properties)

| Property | Standart | Izoh |
|---|---|---|
| `BOT_TOKEN` | — | majburiy |
| `CHAT_ID` | — | majburiy. Bir nechta: `123456789,@kanalim` |
| `PAIRS` | `BTC,ETH,SOL,BNB,XRP,DOGE,TON,SUI` | juftlar, vergul bilan |
| `TFS` | `15m,1h` | taymfreymlar: `5m, 15m, 30m, 1h, 4h, 1d` |
| `SOURCE` | `spot` | `spot` — Binance Spot (hamma joyda ochiladi), `futures` — Binance Futures |
| `RR` · `MIN_TASDIQ` · `ADX_MIN` | `2` · `3` · `20` | strategiya — saytdagi standart bilan bir xil |
| `RESULTS` | `on` | `off` — TP/SL natija xabarlarini o'chirish |
| `TZ` | `Asia/Tashkent` | xabardagi vaqt |
| `WEBAPP_URL` | — | tugmalar uchun (3-qadam) |
| `ALLOWED_USERS` | — | botdan faqat shu foydalanuvchilar foydalansin: `123456789,987654321` (bo'sh — hamma) |

Sozlamani o'zgartirgach hech narsani qayta ishga tushirish shart emas — keyingi daqiqadan kuchga kiradi.
`_` bilan boshlanadigan property'lar (`_state`, `_sent`, `_open`, `_last`, `_hook`) — botning xotirasi, ularni o'zgartirmang.

## Boshqarish

Editor'da funksiyani tanlab **▶ Run**:

- `checkNow` — hamma juftlarni hozir tekshirish
- `stop` — botni to'xtatish (`setup` — qayta yoqish)

Har bir ishga tushish **Executions** bo'limida ko'rinadi.

## Bilish kerak bo'lgan cheklovlar

- **Tezlik:** signal sham yopilgandan keyin odatda 1–2 daqiqada keladi.
- **Birjalar:** har bir birja o'z narxlari bilan tahlil qilinadi. Birja Google serveriga javob bermasa (ba'zilari AQShni bloklaydi), bot Binance narxlari bilan javob beradi va xabarda buni yozadi. MEXC va KuCoin Futures uchun Binance Futures narxlari ishlatiladi.
- **"Doim BUY yoki SELL":** aniq signal bo'lmasa ham bot ustun tomonni aytadi, lekin ishonch foizi past bo'ladi va "ustunlik kuchsiz" deb ogohlantiradi. Ishonch 60% dan past bo'lsa ehtiyot bo'ling.
- **Avtomatik signallar narxi:** Google serverlari AQShda, u yerda Binance Futures yopiq. Shuning uchun bot standart holatda Binance Spot narxlari bilan ishlaydi. "Grafikni ochish" tugmasi saytni ham xuddi shu narxlar va taymfreym bilan ochadi, shuning uchun raqamlar mos keladi.
- **Google bepul limiti:** kuniga 90 daqiqa ishlash vaqti. 8 juft va 2 taymfreym taxminan 30 daqiqa sarflaydi. 20 dan ortiq juft qo'shsangiz limit tugashi mumkin — unda bot keyingi kungacha to'xtaydi.
- **100% foyda kafolati yo'q.** Bot qoidalar asosida signal beradi, bozorni oldindan bilmaydi. Har doim stop-loss qo'ying va bir savdoda balansning 1–2% idan ko'p risk qilmang.

---

## Muqobil: Cloudflare Workers

Signal sham yopilishi bilan (1 daqiqa ichida) kelishini istasangiz. **Workers Paid ($5/oy)** kerak: bepul tarifda bir ishga tushishga atigi 10 ms hisoblash vaqti beriladi, bu 8 juftga yetmaydi.

1. Cloudflare → **Workers & Pages** → **Create** → Worker → **Edit code** → **[cloudflare-worker.js](cloudflare-worker.js)** ni joylang → **Deploy**.
2. **Storage & Databases → KV** → namespace yarating → Worker **Settings → Bindings** → KV namespace, nomi `MT`.
3. **Settings → Variables and Secrets**: `BOT_TOKEN` (Secret), `CHAT_ID`, kerak bo'lsa yuqoridagi boshqa sozlamalar.
4. **Settings → Trigger Events → Cron**: `*/5 * * * *`.
5. Holat: `https://<worker-nomi>.<sizning-nom>.workers.dev/status` — shu manzilni saytdagi "Bot server manzili" ga yozing.

Yoki CLI bilan: `npx wrangler deploy` (`wrangler.toml` tayyor).

## Dasturchilar uchun

- `../core.js` — strategiya yadrosi, sayt bilan umumiy (bitta kod — bir xil signal).
- `bot-core.js` — bot mantig'i: qaysi shamlar yopildi, signal, takrorlanmaslik, TP/SL kuzatuvi, xabar matni.
- `apps-script.js`, `cloudflare.js` — platforma qismi (tarmoq, xotira, jadval).
- `node signal-bot/build.js` — yuqoridagilardan `google-apps-script.gs` va `cloudflare-worker.js` ni yig'adi. Yig'ilgan fayllarni qo'lda o'zgartirmang.
