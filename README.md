# Damlaya Damlaya

123 saniyelik, tam ekran, dokunmatik öncelikli tek sayfalık web oyunu (salam.suheybk.com).
Vite + TypeScript + three.js (WebGL2; Canvas 2D yedekli), çerçeve yok. Tam tarif: `Damlaya Damlaya — Claude Code Brifi.md`.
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

Yalnızca `npm run dev` içinde: `?speed=4` (zaman çarpanı), `?from=100` ya da `?t=100` (yağmura 100. saniyeden
başla), `?gl=0` (2D ressamı zorla), `?gl=force` (yazılım WebGL'ine de izin ver), `?reduced=1` (azaltılmış hareketi
dene). Yayın derlemesinde hepsi yok sayılır; süre her zaman gerçek zamandır. `npm run preview` derlemeyi
`public/_headers` içindeki CSP ile sunar, CSP ihlalleri konsolda görünür.

## Görüntü: three.js sineması ve 2D yedeği

- Yağmur motoru (`src/rain.ts`: takvim, saat, dokunma, yakalama, büyüteç) çizimi bir "ressama" bırakır
  (`src/render.ts`). İki ressam var: `src/gl/` (three.js, WebGL2) ve `src/render2d.ts` (Canvas 2D).
- three.js açılış ekranı boyandıktan sonra ayrı, tembel bir parça olarak yüklenir; ilk ekran onu indirmez.
  WebGL2 yoksa, yavaş yazılım sürücüsüyse ya da bağlam kaybolursa oyun kendiliğinden 2D'ye döner.
- Sahne tamamen kodla üretilir (dosya yok): dönem başına uzak sırt, orta siluet, yakın ön plan; sis, ışık
  hüzmeleri, yanan pencereler; ışını yansıtan ve halkalanan göl; arkasındaki dünyayı ters gösteren cam damlalar.
  Dönem görünümleri (renkler, ışık, yağmur yoğunluğu) `src/gl/cinema.ts` içindeki `LOOKS` tablosundadır.
- Kare süresi uzarsa çözünürlük ve parlama (bloom) kademeli olarak düşer, kısalırsa geri gelir.
- **Yerleşim (`src/layout.ts`):** üstteki gösterge bandı (kadran, yıl, ses, yakalanan sayacı) ve görünürken dönem
  başlığı ile "duraklatıldı" notu ayrılmış alandır; damlalar bu çizginin altından bütün olarak belirir, üstünde ne
  çizilir ne yakalanır. Altyazılar kıyı çizgisinin hemen altında, suyun üstünde, aynı anda en çok iki tanedir.
  Dönem başlığı yalnızca dönemin ilk anında ~3 sn görünür. Dönem değişimi bir sis bandının altında olur: sahne
  yalnızca sis tamamen örttüğünde değişir (iki dönem asla üst üste görünmez).
- **Büyüteç:** fare bir damlanın yakınına gelince ya da parmak dokunmadan yakınında durunca damla ağır
  çekime geçer, büyür ve adı içinde yazar (gerçek metin, her alfabe ve sağdan sola). Saat ve öteki damlalar
  etkilenmez: yavaşlatılan damla en çok 7 sn ağır çekimde kalır, bırakılınca takvimine yetişene kadar biraz hızlı
  düşer (asla önüne geçmez), son saniyelerde yağmur bitmeden mutlaka iner. Son damla okunur ama yavaşlamaz.
  Büyüyen damla berrak bir mercektir (arkasındaki sahne ters görünür); parmakla bakılınca mercek parmak ucunun
  110–140 px üstünde açılır, üstte yer yoksa yana geçer, güvenli alanın en az 24 px içinde kalır.
  Parmak 350 ms kıpırdamazsa mevcut "basılı tut, durdur" devreye girer; dururken parmağı kaydırmak büyüteci
  damladan damlaya taşır. Hızlı kaydırmak yine süpürerek yakalar.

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
