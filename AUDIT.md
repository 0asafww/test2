# NEON COAST — Faz 0 Denetim Raporu

Tarih: 2026-12-04 · Yöntem: kaynak okuma + otomatik sondalar (`qa/*.cjs`, Playwright + SwiftShader yazılım GL, 960×540). **Ölçümler yazılım GL'de; gerçek GPU/telefon FPS'i değildir.** Ham veri: `qa/baseline_audit.json`, `qa/baseline_profile.json`, `qa/imports.txt`.

## 1. Mimari
- Yığın: Three.js 0.187 (WebGLRenderer + EffectComposer: bloom, özel grade geçişi), React 19 HUD, Vite 7 + vite-plugin-singlefile, TypeScript 5.9 strict (`noUnusedLocals/Parameters`). Çıktı: tek `dist/index.html` (~12 MB, GLB'ler gömülü). WebGPU yok; WebGL2 doğrulandı.
- Giriş: `src/main.tsx` → `App.tsx` (menü/HUD/Telefon/Mini oyun) → `game/Game.ts` (2170 satır; "god class": döngü, girdi, oyuncu, silah, polis, görev, kayıt, dükkân, kamera, ses). `window.__game` test kancası.
- Modüller: `world.ts` (şehir, yollar, ışık/hava, LOD) · `physics.ts` (grid çarpışma, kara/su, zemin yüksekliği) · `vehicles.ts` (trafik/kovalama/sevk AI + araç fiziği) · `peds.ts` (yaya AI) · `missions.ts` (13 görev) · `activities.ts` (kurye, yarış, mahalle temizliği) · `incidents.ts` (olay yöneticisi) · `events.ts` (şehir olayları) · `interior.ts` (Neon Arcade) · `streetprops.ts` · `glbmodels.ts` (GLB yükleme, kit, insan/araç) · `models.ts` (procedural modeller) · `audio.ts` (tamamen WebAudio sentez) · `touch.ts` · `fx.ts`.
- Sabit adım: `update(1/60)` en fazla 4 adım/kare. Render ayrı. (Fizik motoru yok, özel çözücüler.)
- Ölü/kullanılmayan export'lar listesi: `qa/imports.txt` (çoğu tip/sabit; kritik ölü kod yok).
- Bilinen yapısal risk: `Game.ts` tek dosya 2170 satır; bölünmesi gerekir (Faz 1).

## 2. Build ve hata durumu
- `tsc --noEmit`: temiz. `vite build`: başarılı.
- Çalışma zamanı: açılış 2,5 sn (yazılım GL), uncaught hata **yok**. Tek konsol hatası: `index.html` Google Fonts'u (Bebas Neue, Rajdhani) dışarıdan yüklüyor → çevrimdışı/engelli ağda başarısız (yedek yazı tipi devreye girer). Çözüm: fontları gömmek (Faz 1).
- Kullanıcı şikâyetleri: "kendi kendine zıplama" — **tekrarlanamadı** (60 sn boşta + 30 sn yürüme + 54 rota: 0 olay; 1 rotada 45 kare `vy>0.5` açıklanamadı). Zıplama kaynakları kodda: Space tutuluyor, araç çarpması (`vy=3`), patlama (`vy=4`), araçtan inme (`vy=4`). Eklendi: `window.__game.jumpLog` (neden/konum kaydı). Kullanıcıdan hangi sokak/tuş bilgisi bekleniyor.

## 3. Özellik matrisi (kanıtlı)
Durum: WORKING / PARTIAL / VISUAL-ONLY / BROKEN / MISSING. Kanıt: [S]=sonda çalıştırıldı, [K]=sadece kod okundu.
| # | Özellik | Durum | Kanıt / not |
|---|---|---|---|
| 1 | Başlat/menü/hikâye | WORKING | [S] mod menu→playing, hata yok |
| 2 | Yürüme/koşma | WORKING | [S] 2 sn'de 7,8 m |
| 3 | Zıplama (Space) | WORKING | [S] 0,87 m |
| 4 | Araca binme/sürme | PARTIAL | [S] `inCar` oldu; sürüş kalitesi/kokpit [K] yok |
| 5 | Yüzme | WORKING | [S] 4 deniz noktasında `swimming` |
| 6 | Aranma (yıldız) + polis | WORKING | [S] 2 yıldız → 4 polis varlığı |
| 7 | Trafik | PARTIAL | [S] 7/7 araç hareket etti; 133 örneğin 7'si 10 sn'de <1 m (≈%5 takılma) |
| 8 | Yaya yürüyüşü | PARTIAL | [S] 2/2 hareket etti; rutin/hedef yok (rastgele dolaşma) |
| 9 | Dükkân (silah/kıyafet/garaj…) | WORKING | [S] roketatar 5000$ tek seferde; yetersiz bakiye engellendi |
| 10 | Kayıt/yükleme | PARTIAL | [S] gidiş-dönüş doğru, bozuk JSON çökmüyor; **yedek yok, şema v1 sabit, migrasyon yok** |
| 11 | Ana görevler (13) | PARTIAL | [S] hepsi hatasız kuruldu/çalıştı; uçtan uca oynanmadı; işaret/spawn engel taraması: 1 ve 7. görevde binaya gömülü işaret **bulundu ve düzeltildi** (`snapFree`); hikâye sığ |
| 12 | Yan etkinlikler (kurye/yarış/temizlik) | PARTIAL | [S] başlıyor; **sabit eski koordinatlar** vardı, `snapFree` ile düzeltildi; ödül akışı tam doğrulanmadı |
| 13 | Telefon + 911/112/taksi | WORKING | [S] ekip yola çıkıp varıyor (önceki testler) |
| 14 | Olay yöneticisi | PARTIAL | polis/ambulans/taksi tam döngü; itfaiye yok; kalıcı durum yok |
| 15 | Şehir olayları | PARTIAL | sadece kaza |
| 16 | Neon Arcade (bowling/basket/dart) | WORKING* | [S] ödüller tek sefer; *fizik değil zamanlama |
| 17 | Bina içleri (arcade dışında) | MISSING | |
| 18 | NPC rutin/ihtiyaç/hafıza/ilişki | MISSING | |
| 19 | Hava durumu (yağmur/fırtına/kar) | MISSING | gün/gece var |
| 20 | GPS / rota / tam harita | MISSING | 2D minimap var |
| 21 | Ragdoll / hasar deformasyonu | ? | ölü yaya `vy`/dönüş var; gerçek ragdoll/deformasyon denetlenecek |
| 22 | Yakın dövüş / siper / ekip AI | MISSING | tabanca/SMG/pompalı/roket var |
| 23 | Dokunmatik kontrol | PARTIAL | emülasyonda çalışıyor, gerçek cihazda test yok |
| 24 | Performans kademeleri + oto kalite | WORKING | düşük/orta/yüksek, F3 profil kaplaması |
| 25 | Ses | WORKING | tamamen sentez (telif sorunu yok); uzamsal/oklüzyon yok |
| 26 | Ekonomi/envanter servisi | PARTIAL | para, silah, kıyafet var; tek yetkili servis yok |

## 4. Bulunan hatalar ve durumları
| Hata | Önem | Durum |
|---|---|---|
| Mission 1 paketi ve 7. görev düşmanları bina çarpışma kutusunun içinde (ulaşılamaz/sıkışık) | Yüksek | **DÜZELTİLDİ** (`snapFree`; yeniden sonda: 13 görevde 0 engelli işaret) |
| Yan etkinlik koordinatları eski şehir ızgarasından kalma; vigilante çetesi bina içinde doğuyor | Yüksek | **DÜZELTİLDİ** (`snapFree` + `spawnPed(keep)`) |
| Yaya başına ~11 çizim çağrısı (düşük kalitede toplam çağrıların %37'si) | Yüksek (perf) | AÇIK → Faz 6 |
| 106 benzersiz CanvasTexture + 627 benzersiz materyal sahnede (atlas/paylaşım yok) | Orta | AÇIK |
| Google Fonts dış bağımlılığı | Düşük | AÇIK |
| Kayıt: yedek/migrasyon/şema doğrulaması zayıf | Orta | AÇIK → Faz 1 |
| `Game.ts` 2170 satır tek sınıf | Orta | AÇIK |
| "Kendi kendine zıplama" | ? | Tekrarlanamadı; `jumpLog` eklendi |
| Ferrari modelinin lisansı doğrudan doğrulanamadı (CC-BY 4.0 iddia) | Orta | AÇIK; yayın öncesi doğrula veya kaldır |

## 5. Performans tabanı (yazılım GL, ölçek 0.62/0.85/1.0)
Kategori bazlı dökümü (çizim çağrısı / üçgen bin):
| Preset | Konum | Toplam | Yayalar | Araçlar |
|---|---|---|---|---|
| düşük | kaldırım | 618 / 1029k | 227 / 127k (20 yaya) | 88 / 23k (11 araç) |
| düşük | plaza | 711 / 1414k | 258 / 146k | 134 / 27k |
| düşük | kıyı | 621 / 1092k | 225 / 130k | 130 / 18k |
| orta | kaldırım | 1183 / 3283k | 474 / 271k | 156 / 39k |
| orta | plaza | 1250 / 3289k | 534 / 306k | 176 / 45k |
Yüksek (önceki sonda, kaldırım): ~2400 çağrı / 5,5M üçgen. Sim maliyeti: `update` ≈ 0,83 ms/adım (yazılım ortamı CPU'su). Gerçek cihaz kare süresi **ölçülmedi**.
Sonuçlar: (1) yayalar en büyük tek kalem; (2) orta/yüksekte gölge geçişi çağrıyı ~2× yapıyor; (3) şehir yapısı düşükte ~300 çağrı.

## 6. Doğrulanmayanlar
Gerçek GPU FPS, mobil cihaz davranışı, 13 görevin uçtan uca oynanışı, uzun oturum bellek trendi, Netlify dağıtımı.

## 7. Faz 1 için öncelik listesi (kanıta dayalı)
1. Ped draw-call azaltma (materyal/mesh birleştirme, animasyon LOD) — en büyük kazanç.
2. Kayıt v2: şema doğrulama + yedek + migrasyon; tek ekonomi servisi.
3. Fontları gömme; Ferrari lisans doğrulama; asset yöneticisi.
4. Game.ts bölme (girdi/oyuncu/silah/polis/kayıt).
5. Bir hata raporlama aracı: `jumpLog`, F3 kaplaması → kullanıcı kayıt dışa aktarma.
