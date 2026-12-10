# MisterTred

Kripto signallari telefonda: **BUY / SELL / KUTING**, kirish, stop-loss, TP1 va TP2 — bitta ekranda.
Telegram bot orqali signallar 24/7 keladi (telefon o'chiq bo'lsa ham).

## Imkoniyatlar
- **Signal kartasi:** yo'nalish, ishonch foizi, kirish (yoki kirish zonasi), SL, TP1, TP2, hajm va leverage
- **Sabablar:** "Nega BUY?" — eng muhim 3 ta sabab va xavflar
- **Grafik** (TradingView Lightweight Charts): jonli sham, EMA20/50/200, hajm, darajalar, reja chiziqlari, tarixdagi signallar
- **Taymfreymlar:** M5, M15, H1, H4, D1 — bir qarashda
- **Strategiya natijasi:** tarixiy sinov (komissiya va slippage bilan), aniqlik, foyda omili, pasayish
- **Skaner:** 30 / 50 / 100 ta eng faol juft
- **Kuzatuv:** ovoz, titrash, bildirishnoma, signallar natijasi (CSV)
- **Telegram bot (24/7):** [`signal-bot/`](signal-bot/README.md) — bepul, Google Apps Script'da ishlaydi
- Telegram kanallaridagi signallarni o'qish (ochiq kanallar)

Narxlar Binance Futures → Binance Spot → Bybit → OKX dan avtomatik olinadi.

## Fayllar
- `index.html` — ilova interfeysi
- `core.js` — strategiya yadrosi (sayt va Telegram bot uchun bitta kod)
- `signal-bot/` — Telegram bot: [qo'llanma](signal-bot/README.md)
- `sw.js` — service worker: ilova oflayn ochiladi, bildirishnoma bosilganda juft tahlili ochiladi
- `manifest.webmanifest`, `icon-*.png` — telefon bosh ekraniga o'rnatish
- `vendor/` — TradingView Lightweight Charts™ v4.2.3 (Apache-2.0, `vendor/LIGHTWEIGHT-CHARTS-LICENSE.txt`), Copyright (c) TradingView, Inc. — https://www.tradingview.com/
- `telegram-proxy/` — Telegram kanallarni o'qish uchun ixtiyoriy proksi (Cloudflare Workers)

## Havolalar
- `…/MisterTrade/#ETH` — ETH tahlilini ochadi
- `…/MisterTrade/#s=ETHUSDT&tf=1h&src=spot` — juft, taymfreym va narx manbasi bilan (Telegram bot tugmasi shunday ochadi)

## Telegram kanallari haqida
- Faqat **ochiq** kanallar ishlaydi (`t.me/kanal_nomi`).
- Tekshiruv ilova ochiq turganda bo'ladi. Ochiq proksilar (corsproxy.io, allorigins, codetabs) ishlatiladi — ularga faqat kanal nomi yuboriladi. O'z proksingiz: `telegram-proxy/worker.js` ni Cloudflare Workers'ga joylang va manzilini Sozlama → "O'z proksi manzilingiz" ga yozing.

## Xavfsizlik
- Content-Security-Policy: skriptlar faqat ilovaning o'zidan yuklanadi
- Tashqi matnlar (Telegram va boshqalar) HTML sifatida emas, oddiy matn sifatida ko'rsatiladi
- Referrer yuborilmaydi; zaxiradan tiklashda ma'lumot turlari tekshiriladi
- Ilova parol yoki birja API kalitini so'ramaydi va saqlamaydi. Telegram bot tokeni faqat Google/Cloudflare sozlamasida turadi, saytga kiritilmaydi

Ilova savdoni o'zi ochmaydi va 100% kafolat bermaydi — har doim stop-loss qo'ying.
