# Damlaya Damlaya

123 saniyelik, tam ekran, dokunmatik öncelikli tek sayfalık web oyunu (salam.suheybk.com).
Vite + TypeScript + Canvas 2D, çerçeve yok. Tam tarif: `Damlaya Damlaya — Claude Code Brifi.md`.
Sunucu tarafı (Pages Functions, D1, `/admin`) için: `DEPLOY.md`.

## Komutlar

```bash
npm install
npm run dev          # http://localhost:5173  (/api → http://127.0.0.1:8788'e proxy)
npm run build        # i18n + veri denetimi, tsc, vite build → dist/
npm run preview
npm run og           # public/og.png'yi yeniden üretir
npm run check:i18n   # yalnızca dil/veri denetimi
```

Arka uçla birlikte yerelde: `npm run build` → `npx wrangler d1 execute salam-db --local --file schema.sql`
→ `npx wrangler pages dev dist --port 8788`, ayrı terminalde `npm run dev`. Arka uç yokken oyun yine
baştan sona oynanır; API çağrıları sessizce düşer (form "gönderilemedi" der, "Geç" ile devam edilir).

Yalnızca `npm run dev` içinde: `?speed=4` (zaman çarpanı) ve `?from=100` (yağmura 100. saniyeden başla).
Yayın derlemesinde ikisi de yok sayılır; süre her zaman gerçek zamandır.

## Neyi nereden değiştiririm

| Ne | Dosya |
| --- | --- |
| Damlalar (ad, tür, dönem, sıra, yıl, bağlantı, öne çıkan, yakında, yağmurda düşer mi, resim) | `data/drops.json` — tek kaynak, kodda proje adı yok. `"rain": false` → düşmez, yalnızca göl listesinde; `"image"` → `public/img/drops/<dosya>.webp` (yalnızca kendi sitelerinden, ~480 px, <40 KB, kart açılınca yüklenir) |
| Kart notları, arayüz metinleri, meal | `i18n/<dil>.json` (`drops.<id>.desc`, `drops.<id>.when`, isteğe bağlı `drops.<id>.name`) |
| Desteklenen diller | `src/i18n/languages.ts` (bir satır) + `i18n/<kod>.json` |
| Dönem saniyeleri, düşüş süreleri, renkler | `src/config.ts` |
| Seslendirme (isteğe bağlı, şu an yok) | `public/audio/<id>.mp3` — derleme `audio/manifest.json`'u kendisi üretir; dosyası olmayan damla sessiz geçer, altyazı yine çıkar |
| Ses efektleri | `src/audio.ts` — hepsi Web Audio ile sentezlenir (yağmur, şıpırtı, taş, çan, son damla, 2:3 tonu); dosya yok |
| Âyet kıraati | `public/audio/quran-2-3-shuraim.mp3` — Saud Al-Shuraim, EveryAyah (`Saood_ash-Shuraym_128kbps/002003.mp3`); sayaç dönüşünde yüklenir, ilk ekranda değil |
| Aydınlatma metni | `public/aydinlatma.html` (şu an YER TUTUCU) |
| Turnstile | ortam değişkeni `VITE_TURNSTILE_SITE_KEY` (yoksa widget atlanır, boş token gider) |

Kurallar: `featured` en çok 12 (fazlası ya da hepsi işaretlenirse hiçbiri sayılmaz); öne çıkanlar dönemin
içine ayrı ayrı eşit serpilir, ekranda aynı anda en çok biri olur. Mavi/büyük damlalar dönem aralığına
`order` sırasıyla eşit dağılır; gri damlalar sabit tohumlu rastgeleyle serpilir (herkes aynı yağmuru görür).
Damla `id`'leri `^[a-z0-9][a-z0-9_-]{0,63}$` biçiminde olmalı (derleme denetler).

Eksik çeviri anahtarı çalışırken İngilizceye düşer, derlemede uyarı verir. `languages.ts`'te olup json
dosyası olmayan dil tamamen İngilizce görünür (sağdan sola dillerde düzen yine aynalanır).

## Güvenlik ve gizlilik notları

- Derlenen `index.html` satır içi betik/stil içermez (CSP: `script-src 'self'` + Turnstile, `style-src 'self'`).
  Yazı tipi indirilmez: Amiri / EB Garamond / Reem Kufi kuruluysa kullanılır, değilse sistem yazı tipleri.
- `session_id` yalnızca bellekte ve `sessionStorage`'da; çerez, parmak izi yok. Dil ve ses tercihi
  `localStorage`'da (try/catch içinde).
- Âyet metni Tanzil'den (Uthmani 1.1, CC BY 3.0) harfiyen alınmıştır: `src/verse.ts`. Değiştirmeyin.
