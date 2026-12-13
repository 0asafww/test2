# Durum (3 Aralık, 2. tur)
## Bitti ve test edildi (headless, yazılım GL)
- Şehir tamamen paket parçalarından: yol/kavşak/kaldırım (Street_*), bina (Building_*), zemin (Floor_4x4), prop (Bollard, ACUnit, Planter). Yol ızgarası paket ölçüsünde: kavşak 24.667 m + 10×6 m parça = 84.667 m.
- Aynı P/roadC ızgarası trafik, yaya ve minimap'i sürüyor (görsel ve gezinti verisi tek kaynak).
- Hizmet binaları (hastane, polis, silah, butik, garaj, kulüp, banka) paket binası + tabela + etkileşim noktası.
- Blok bazlı görünürlük (330 m).
## Yapılmadı / sınırlı
- Pakette yalnız 3 hazır bina var (Large/Medium/Small); tekrar eden görünüm. Modüler duvar parçalarından bina montajı yok.
- Bina içleri yok. Sokak lambası, trafik ışığı, palmiye, deniz araçları, ambulans, van hâlâ prosedürel (pakette yok).
- Yeni UI/başlangıç ekranı, A*/GPS rota, 3D minimap, hava durumu, WebGPU, motosiklet, telefon, ilişki sistemi: YAPILMADI.
- Performans ölçümü yok (yalnızca yazılım GL'de 4.3M üçgen/kare görüldü; gerçek GPU/i3 ölçülmedi).

## 2. tur
- Michelle kaldırıldı (uzayan bacak/havada kol); tüm kadınlar Quaternius.
- Performans: yol parçaları ve blok zeminleri kesilebilir hale geldi; uzak binalar 4–6 bin üçgenlik LOD. Yazılım GL'de düşük ayarda 4,3 M -> 0,94 M üçgen (kare hızı ölçülmedi, gerçek donanımda test edilmedi).
- Far konisi küçültüldü (büyük beyaz ışık).
- Hikâye: 13 görev (kurye, yarış, kaçan araç, mağaza savunması, polis dosyası, banka, kaçırılma, konvoy, final). Her görevin kurulumu hatasız çalıştı; görevlerin baştan sona oynanışı test EDİLMEDİ.
- Kayıt anahtarı v2 (eski kayıtlar görev sırası değiştiği için geçersiz).
- 'Kendi kendine zıplama' tekrarlanamadı; bulunamadı, kullanıcıdan hangi durumda olduğu gerekli.

## 3. tur (mobil + performans + telefon)
- Yapıldı: dokunmatik kontroller (dikey/yatay), otomatik düşük kalite; çizim çağrısı ~920 → ~540 (yollar hücre başına birleştirildi, uzak bina LOD blok başına birleştirildi, uzak yollar mesafeyle gizleniyor). Ölçüm yazılım GL'de çağrı/üçgen sayısıdır, gerçek cihaz FPS'i ölçülmedi.
- Yapıldı: iOS tarzı telefon (ArrowUp / TEL butonu): Telefon (tuş takımı, 911/155 polis, 112 ambulans), Mesajlar, Taksi, Görevler, Ayarlar. IncidentManager: çağrı gerçek araç+ekip yollar (polis/ambulans istasyondan yola çıkar, olay yerinde memur/sağlıkçı iner, ambulans can yeniler ve cesetleri alır, taksi bekler).
- Yok: İtfaiye (araç modeli yok), bina içleri, bağımsız polis AI beyni, ilişki sistemi.
- Yapıldı: sokak mobilyası (çöp kutusu, bank, hidrant, konteyner, çöp; procedural), şehir olayları (trafik kazası: 70–150 sn'de bir çıkar, tanık ihbarıyla polis+ambulans kendiliğinden yola çıkar, telefona 112 mesajı düşer).
- Yok: diğer olay türleri (soygun, yangın, kavga), köprü/nehir/kavisli yol.
- Yapıldı: Neon Arcade eğlence merkezi (4,5 bloğu, içi haritadan ayrı oda): bowling, basketbol, dart (zamanlama ölçeri, 5 atış, para ödülü). Mantık yazılım testinde doğrulandı; fizik motoru değil.
- Plan: PLAN.md (a11bd412 ana prompt için faz/kilometre taşı planı).

## Faz 0 (denetim) — tamamlandı
- Çıktılar: AUDIT.md (mimari, kanıtlı özellik matrisi, hata listesi, performans tabanı), qa/ (otomatik sondalar + ham veri), ASSETS.md envanter notları.
- Düzeltilenler: bina içinde kalan görev işaretleri/spawn'lar (`snapFree`), eski koordinatlı yan etkinlikler.
- Açık: ped çizim maliyeti, kayıt migrasyonu, font gömme, Ferrari lisansı.

## Faz 1 (kısmi) — ölçülen / test edilen
- Karakter birleştirme (SkinnedMesh/materyal): ped başına çizim çağrısı ~11 → ~7.2 (yazılım GL ölçümü: low sidewalk 21 ped = 151 çağrı). Görsel kontrol: ten/saç/kıyafet/ayakkabı doğru.
- Kayıt v2 (src/game/save.ts): şema doğrulama, v1→v2 göç, .bak yedeği, bozuk kayıttan yedekle kurtarma, geri-okuma doğrulaması. Tarayıcıda test edildi (bozuk JSON→yedek, eksik alanlı v1, gelecek sürüm reddi).
- Yazı tipleri gömüldü (dış istek yok); Ferrari kaldırıldı (dist 12.0→11.2 MB).
- YAPILMADI: WebGL context-loss, tek ekonomi servisi, asset manager dispose, Game.ts bölme, ped animasyon LOD.

## Yürüyüş animasyonu + ana menü
- Yürüme: bacaklar açılınca kalça alçalmıyordu → ayaklar yerden kalkıyor, karakter uzun/zıplıyor görünüyordu. Kalça düşüşü eklendi, adım genliği azaltıldı. Ölçüm (en düşük ayak yüksekliği, yazılım): yürü 0.013–0.041 m, koş −0.05–0.07 m, dur 0.021. Gerçek cihazda göz kontrolü gerekir.
- Ana menü: kullanıcı görseli (menü yazıları inpaint ile temizlendi) arka plan; DEVAM ET / YENİ OYUN / OYUNU YÜKLE (kayıt dosyası içe aktarma) / AYARLAR / ÇIKIŞ; W/S-Enter-Esc + dokunma.
- Not: menu_bg.jpg kullanıcı tarafından sağlanan görsel (kaynak/lisans kullanıcıya ait).

## Düzeltme: karakter birleştirme geri alındı
- SkinnedMesh birleştirme (Faz 1) gerçek cihazda karakterleri bozdu (dev kafa, kayıp kollar, siyah modeller); headless testte aynı bozulma yeniden üretildi, kaldırıldı. Ped başına ~11 çizim çağrısı geri döndü. Ders: birleştirmeden sonra yakın çekim + yürüme karesiyle doğrulama zorunlu.
- Açık: 'cower' (çömelme) pozu GLB insanlarda yalnızca gövde eğmesi yapıyor (kol/bacak dummy) — gerçek poz yok.

## Faz 1 kapanış
- Ekonomi: tüm para değişimleri Game.earn/spend üzerinden (NaN/negatif reddedilir, bakiye <0 olamaz, son 100 işlem `__game.moneyLog`). Test: earn(-5)/earn(NaN) yok sayıldı, spend(1e9) bakiyeyi 0'a çekti.
- WebGL context-loss: kayıpta otomatik kayıt + kare çizimi durur; geri gelince devam. Test: WEBGL_lose_context ile kayıp/geri yükleme geçti.
- Ped animasyon LOD: >60 m uzaktaki pedlerin iskeleti 2 karede bir güncellenir (performans etkisi ÖLÇÜLMEDİ).
- Çömelme (cower) pozu: GLB insanlar için kol/bacak pozu eklendi (GÖRSEL DOĞRULANMADI — kontrol edilmeli).
- Yapılmadı: Game.ts bölme (riskli, kullanıcıya görünür fayda yok), asset manager ref-count/dispose.
- Faz 2 (dikey dilim) BAŞLAMADI.

## Faz 2 / M2.2 — Ortak yol grafiği (başladı)
- `src/game/roadgraph.ts`: 81 düğüm / 144 kenar, ızgaradan (roadC, P) türetilir; şehir planı değişmedi. A*, kapalı kenar (`setClosed`) ile yeniden rota, JSON dışa aktarma (`toJSON`).
- GPS: aktif görev işareti >45 m uzaktaysa minimap'te camgöbeği rota çizgisi (1 sn'de bir yenilenir).
- Test (tarayıcı): 204 düğüm çifti → hepsi bağlı ve Manhattan-optimal; kapalı kenarda farklı rota; tamamen izole düğümde null; ~0,04–0,06 ms/rota; minimap canvas'ında rota pikselleri doğrulandı.
- YAPILMADI: trafik/yaya/ambulans hâlâ eski ızgara yardımcılarını kullanıyor (grafa taşınmadı); şerit bilgisi yalnızca sabit 4; M2.1 (GLB bina çeşitliliği), M2.3 (ev/kafe/dükkân içleri), M2.4 (NPC rutini) başlamadı.

## Harita / waypoint / dikdörtgen minimap
- Minimap dikdörtgen (300×168), Google tarzı rota (beyaz çerçeveli mavi), mesafe + dk etiketi.
- Tam ekran harita (`MapView.tsx`): N tuşu / telefonda HRT butonu / telefon uygulaması 'Harita'. Sürükle, tekerlek/sıkıştır zoom, dokun → waypoint (kırmızı pin), görev hedefi sarı pin, rota + mesafe/süre, Konumum/Görev/Waypoint sil. Waypoint'e 12 m kala otomatik silinir.
- Neden minimap telefonda açılmıyordu: sol joystick bölgesi minimap'in üstünü kaplıyordu; tıklama yoktu. Çözüm: HRT butonu.
- Rota artık yola iz düşürülür (köşegen kesmez).
- Dispatch araçları (polis/ambulans/taksi) görünüş hattı yoksa A* grafiğini izler. Test: 2 araç 150 m uzaktan 19 sn'de olay yerinde (simülasyon, 60 Hz adım).
- YAPILMADI: waypoint için 3B dünya ışını, normal trafik grafiğe taşınmadı, yaya navigasyonu grafiğe taşınmadı.

## Waypoint ışını + trafik ölçümü
- Waypoint için dünyada kırmızı ışın eklendi (ekran görüntüsüyle doğrulandı).
- Trafik takılma ölçümü (80 sn simülasyon, 83 araç): 4/260 örnek durgun (%1,5), hepsi kavşak yakını; kalıcı kilitlenme gözlenmedi. Trafiği grafiğe taşıma gerekçesi yok → ertelendi.

## Faz 2 — 5 madde (bu tur)
1. Kenney CC0 araçlar: ambulans, itfaiye (yeni 'firetruck' tipi), van/çöp kamyonu GLB. Siren ışıkları ambulans/itfaiyede de yanıp söner; siren sesi dispatch araçlarında.
2. Yangın sistemi (fires.ts): araç patlaması 70 sn yangın bırakır; rastgele yangın 4–7 dk'da bir (90–220 m); 110 aranır → itfaiye grafik rotasıyla gelir, hortumla söndürür (simülasyonda ~25 sn). Yangın yakınında can kaybı (7/sn, <3.2 m). 14 sn sonra/yakında otomatik ihbar + '110' mesajı.
3. Café Luna (cafe.ts): 2. bina içi oda, Kenney mobilya + yemek; kahve $6/burger $15/pizza $20 can yeniler; masada 1 saat dinlen. Blok '3,6' girişi.
4. NPC günlük rutini: iş (06:30–09:30), öğle kafesi (12–13:30, %55), akşam arcade/kafe (17:30–21), gece ev (21:30+; eve varınca kaybolur); gece nüfus %40–65. Simülasyon: sabah 14/14 işe, öğle 7/14 kafeye, gece 16→8 NPC.
5. Ped animasyon LOD, çömelme pozu (önceki tur).
- YAPILMADI/DOĞRULANMADI: Café içi görsel ince ayar (renk/ışık sade), iç mekân minimap'te boş; NPC'ler kafeye içeri girmiyor (kapıda bekliyor); itfaiye hortum görseli basit parçacık; Kenney City Kit binaları (building_a..h) ve palmiye GLB'si henüz kullanılmadı.

## Faz 2 — Tur 3
Eklendi: 8 yeni Kenney araç modeli; GLB palmiye/meşe/çalı; doğu banliyö (Kenney binaları, çarpışmalı); köpek/kedi (`animals.ts`, max 6, blok kaldırımında yürür, oyuncu hızlı yaklaşırsa kaçar); yağmur + sis (`weather.ts`, rastgele döngü, U tuşu).
YAPILMADI: gökdelen silueti (ada denizle çevrili, zemini yok), pug kullanımı, hayvanlara etkileşim/sahip, yağmurda ıslak yol/ses, NPC'lerin kafeye girmesi, gerçek cihaz FPS ölçümü.

## Faz 2 — Tur 3b
Eklendi: yağmurda güneş/gök ışığı kısılır (sun -55%, hemi -25%), yağmur sesi (yüksek geçiren gürültü, içeride kısık), NPC'ler kafeye/salona vardığında (oyuncu >25 m uzaktaysa) içeri girip kaybolur (`g.stats.venueVisits`; iç mekanda oturan NPC YOK).
Not: sim testinde NPC'nin hedefe ışınlanıp girmesi doğrulandı; doğal yürüyüşle varış süresi ölçülmedi.

## Faz 2 — Tur 4 (hata düzeltme turu)
Ekip AI: ambulans (ceset/yaralıya yürür, çömelip tedavi eder, cesedi alır, oyuncuyu iyileştirir, araca döner, gider), polis (aranma yoksa olayı inceler, ceset varsa ambulans çağırır; aranma varsa saldırır/tutuklar; sakinleşince gider), itfaiye (hortum noktasına yürür, püskürtür, söndürünce döner). `Ped.script` ile yönetilir.
Çarpışma: duran/yavaş araçlar katı (oyuncu+NPC içinden geçemez); düşman mermisi araç/duvara çarpar; lamba/palmiye kaldırım çizgisinden 0.9 m dışarı alındı (NPC takılması); cesetler 40 sn (olay varsa 150 sn) kalır.
NPC: silah doğrultulunca (50% eller havada, 25% çömel, 25% kaç). Animasyon: omuz/kalça karşıt dönüşü, ileri eğim, sabit baş, ayak parmak-itişi, zıplama/havada pozu.
Görsel: ıslak yol (yağmurda koyu+parlak), kafede oturan 5 müşteri, karşı kıyı gökdelen silueti, pug, 2 sıra Kenney evi, parklarda meşe.
Ses: plinkfx (CC0, sentez) silah/patlama/çarpma/adım/para/kapı/yağmur/gök gürültüsü/köpek-kedi sesleri.
Araç: FPS ölçer — `?perf=1`, F3 veya sol üst köşeye 5 hızlı dokunuş; dokununca JSON rapor panoya kopyalanır.
YAPILMADI/DOĞRULANMADI: gerçek cihaz FPS (sayaç eklendi, ölçüm sende), yeni ses karışımı kulakla doğrulanmadı, yürüme/zıplama animasyonu yakın çekimde gözle doğrulanmadı, polis aranmalı kovalamaca testi yapılmadı, skyline sadece ekranda görüldü (ince ayar yok).

## Sürüm 5 (tam paket)
Yapıldı + simle doğrulandı: gökyüzü/bulut/yıldız shader, renk derecelendirme+keskinleştirme, gece akışı, yeni lamba, far ışık havuzu, ada kenarı düzeltmesi, deniz moiré azaltma; iç mekanlar (silah dükkânı, butik, oyuncu evi: yat/kaydet/gardırop/buzdolabı/TV; venues.ts); yatlar (prosedürel, denizde 3 adet); harita (açık stil, keşif sisi, bölge isimleri, pin, filtreler, iç mekan minimap); trafik ışığı uyumu (frenleme profili); hayvan sevme/takip/besleme (E); polis aşamalı yaklaşma + görüş hattı kaybıyla kaçış; görev 3 üç dalga/farklı yönler/aralıklı; hıza bağlı çarpma hasarı + yere düşme; NPC telefon/bakınma/esneme, yağmurda hızlanma; sekmeli ayarlar (Grafik/Ses/Kontroller/Oyun), tuş atama, müzik/efekt/ortam kaydırıcıları; mobil sürüş (direksiyon kaydırma, gaz/fren, otomatik gaz, eğim, yardım); motor vites geçişi.
Yapılmadı / sınırlı: kargo gemisi (model uzay gemisi çıktı, kaldırıldı); cephe detayları (klima/tente) yok; sokak çöpü zaten vardı (streetprops); gerçek kıyafet/silah modeli yok (kutu geometri); NPC sığınma yalnız hızlanma, karşıdan karşıya geçme yok; polis barikat/helikopter yok; yüzme/yatma ve kovan animasyonu eklenmedi; lastik/kapı sesleri yeni değil; Game.ts bölünmedi (≈2500 satır); asset ref-count yok; otomatik test paketi yok.
Ölçüm: SwiftShader'da merkez ~1.3k çağrı/1.7M üçgen, banliyö ~2.4k/3.4M (shadow+composer geçişleri dahil olabilir) — gerçek telefon FPS ölçülmedi.


## Ses motoru + performans + temel (2026-12-07)

### Ses (yeni mimari)
- `src/game/sound.ts`: master → limiter (DynamicsCompressor) → çıkış; bus'lar `sfx/world, amb, music, ui, voice`. İç mekanda dünya ve ambiyans bus'ları alçak geçiren (850 Hz) ile boğulur.
- Ses sınırı + öncelik (`voicelimit.ts`, saf mantık): silah 8, adım 6, araç 12, darbe 8, ortam 6, diyalog 4, arayüz 8 eşzamanlı ses; tavan dolunca yeni ses daha öncelikliyse en düşük öncelikli ses kesilir, değilse hiç çalınmaz ("hepsi aynı anda" sorununun çözümü).
- 3B konum: `PannerNode` (masaüstünde HRTF, dokunmatikte equalpower), ters mesafe düşüşü, dinleyici her kare kameradan; hava emmesi mesafeyle alçak geçiren; oklüzyon kamera→kaynak ışını (0.3 s önbellek, en fazla 48 nokta).
- Silah sesi: silah başına 4 tur (round-robin) varyant, gövde + çatlak + kuyruk katmanları, 30 m üstünde `mesafe/343` gecikmeli boğuk rapor, bölge yankısı.
- Adımlar yüzeye göre (beton/kum/çim/ahşap/metal/ıslak); 12 m içindeki NPC adımları duyulur. Araç: en yakın 3 aracın motoru konumsal, oyuncu motoru + lastik; siren konumsal. Ambiyans artık sabit gürültü değil: trafik = yakın araç sayısı, kalabalık = yakın NPC sayısı, deniz = kıyı mesafesi; gece cırcır, yağmur (içeride kısık), martı yalnız kıyıda/gündüz.
- `audio.ts` eski `AudioEngine` API'sini koruyan cephe; çağrı yerleri aynı kaldı, dünya seslerine isteğe bağlı `at` eklendi.
- Tanılama: `?sound=1` sağ üstte aktif ses/kategori/kesilen/çalınmayan paneli.

### Performans
- Gölge haritası artık her 2. karede güncellenir (`shadowMap.autoUpdate=false` + `needsUpdate`), gölge kamerası ±60 m ve `far` 360 (önceden ±80/600).
- InstancedMesh'lerde `frustumCulled=false` kaldırıldı ve `computeBoundingSphere()` eklendi; statik GLB'lerde culling açıldı (iskeletliler hariç — bind-pose sınırı yanlış kesmesin).
- Mesafe LOD: pedler 150 m ötede çizilmez, 70 m ötede gölge atmaz; araçlar 320 m ötede çizilmez, 110 m ötede gölge atmaz (`setShadow` yalnız değer değişince ağacı gezer).
- Model klonlarında `Box3.setFromObject` yerine dosya başına önbellekli ölçü (`cachedBox`); `makeQCar`, `cloneProp`, `instProp` bundan yararlanır.
- `perf.ts`: rapor artık mesh/iskeletli mesh sayısı, NPC/araç, `update` p95 içerir; `?perf=1` JSON'u pano ile kopyalanır.

### Temel (Faz 1)
- `economy.ts` `Ledger`: tek yetkili bakiye, negatif/NaN reddi, üst sınır, `charge` yetersizse hiç düşmez, `once` anahtarıyla çift ödeme koruması, 200 kayıtlık gerekçeli log. `Game.money` artık bu deftere bağlı; dükkân `charge`, hayvan maması `charge`, zorunlu ücretler `chargeUpTo`.
- 3 kayıt slotu (`neoncoast_save_v2_s1..3`) + ayarlarda Kaydet/Yükle; ana anahtar (hızlı kayıt) korunuyor, slot başına `.bak` ve bozuk kayıt kurtarma aynı.
- `vitest` paketleri: ledger (6), kayıt (7), yol grafiği (5), ses sınırı (4), sakin programı (6) — toplam **28 test**; CI'da 5 dosya yeşil.
- CI (`.github/workflows/ci.yml`): `npm ci` → `tsc --noEmit` → `vitest` → çok dosyalı `vite build` → `SINGLE=1` tek HTML derlemesi; vitest/playwright yalnız CI'da `--no-save` kurulur, `package.json`/kilit senkron kalır.
- Çıktı artık varsayılan **çok dosyalı**: `dist/index.html` 0.4 kB, JS 1.39 MB (gzip 399 kB), modeller ayrı `assets/` dosyaları. `SINGLE=1 npm run build` tek 15 MB HTML üretmeye devam eder.
- `qa/perf.cjs` + `qa.yml`: başsız Chromium/SwiftShader ile ön ayar başına çizim çağrısı/üçgen/mesh/iskelet/update p95/ses istatistiği ölçer, gündüz/gece/ev ekran görüntülerini `qa/shots/` altına yazar.

### Yol grafiği
- A* ikili yığınla (lineer tarama yerine) ve rota önbelleğiyle; kenar kapatılınca önbellek temizlenir. `route`/GPS API'si aynı.

### Şehir sakinleri
- `npcdata.ts`: 8 isimli sakin (ev/iş/sevdiği mekân/vardiya). Telefonda **Rehber** uygulaması "şu an nerede" gösterir ve tek dokunuşla waypoint koyar (`Game.setWaypoint`).

### Bu turda YAPILMAYANLAR (planda sıradaki)
- `Game.ts` bölme (session/minimap/driveinput) — 2549 satır, davranış aynı kalacak şekilde yapılacak.
- Nav grafiğinin trafik/yaya/GPS tarafından ortak kullanımı; yaya yolu kaldırım grafiğine taşınmadı (mevcut BFS korunuyor).
- İç mekanlar (berber/spor/hastane/banka/restoran/market), aktiviteler (bowling/bilardo/basket/balık/tekne), kar/fırtına, cephe detayları.
- Quaternius indirmesi denenmedi; mevcut `city.glb` + Kenney yeterli.
- Gerçek telefon FPS'i ölçülmedi (bu ortamda GPU yok); `?perf=1` raporunu telefondan göndermen gerekiyor.


### Ölçüm — QA sondası (başsız Chromium + SwiftShader, `qa/latest.json`)

Aynı nokta (merkez kaldırım), `renderer.info.render` son kare; iki koşunun aralığı:

| Durum | Çizim çağrısı | Üçgen |
|---|---|---|
| Düşük ön ayar (öncesi: 618–711) | **374–436** | 1,23–1,26 M |
| Orta ön ayar (öncesi: 1183–1250) | **721–833** | 3,76–3,87 M |
| Gölgesiz ucuz kip | 495 | 1,11 M |
| Aynı kip + gölge (2) | 557 (+62 çağrı) | 2,24 M (+1,13 M) |
| İç mekan (ev) | 172 | 1,08 M |

- Sahnede ~4.600–5.000 mesh (1.578 instanced), **330–475 iskeletli mesh** — iskelet birleştirme henüz yapılmadı; çağrı düşüşü culling + gölge kadansından geldi.
- Gölge geçişi az sayıda büyük birleşik mesh çiziyor (+60 çağrı) ama üçgeni ikiye katlıyor; asıl kazanç gölgenin her 2. karede güncellenmesi ve gölge kamerasının ±60 m'ye daralması.
- **Oyun mantığı:** 600 sabit adımda **0,951 ms/adım** (Faz 0 tabanı 0,87 ms) — AI/mantık hâlâ ucuz; darboğaz çizim tarafında.
- **Ses sınırı doğrulandı:** 12 eşzamanlı atışta silah kategorisi **8 ses**te kaldı, 4 ses kesildi (`stolen: 4`); iç mekanda `indoor: true` ve dış sesler boğuk.
- `update` p95 sonda 0 kalıyor: kare süresi 0,05 s'ye kırpıldığı için 2 s'lik pencere 40 kare istiyor, SwiftShader'da koşu boyunca dolmuyor. Telefonda 60 fps'te 2 s'de dolar; gerçek cihaz raporu `?perf=1` ile alınacak.
- Bu sayılar FPS değildir; SwiftShader'da kare süresi anlamsızdır. Gerçek telefon FPS'i hâlâ ölçülmedi.
- Görsel kontrol: gündüz karesinde cepheler, kaldırım, palmiye, NPC, çöp kutuları ve yol doğru çiziliyor; gece lamba havuzları ve neon tabelalar görünüyor. **İç mekan görüntüsü alınamadı**: görev 0 diyaloğu kamera yönetimini sinematik moda alıyor; sonda diyaloğu kapatsa da görev yeni diyalog açtığı için kare şehirde kalıyor (`indoor: true` bayrağı yine de doğrulandı). İç mekan aydınlatması/kamerası ayrıca doğrulanmalı; sonda düzeltmesi (görevi ve diyaloğu kapat) sıradaki iş.



## Görünür içerik turu (2026-12-07)

- **Altı yeni iç mekan** (`venuedef.ts` veri güdümlü, `venues.ts` inşa eder): Devlet Hastanesi, Neon Bank, Ristorante Costa, Neon Market, Berber Salih, Iron Coast Gym. Şehirdeki hizmet binalarının kapısında ışık halkası var; E ile girilir, içeride mobilya + tezgâh + etkileşim noktaları.
- **Banka:** gişe/ATM kasaya para yatırır, oyun günü başına **%5** işler; faiziyle çekilir. Kasa bakiyesi ve başlangıç saati kayda yazılır.
- **Berber:** $40'a saç rengini değiştirir (6 renk: siyah, kahve, sarı, gri, mor, kızıl) — karakter modeli yeniden kurulur, değişiklik görünür ve kayda yazılır; yıkama +10 can.
- **Spor salonu:** ağırlık kondisyon zırhı +50 ($30), koşu bandı koşu hızını kademe başına **+%4** artırır (5 kademe, $20), ayna formu gösterir. Form kayda yazılır.
- **Restoran:** sipariş +40 can ($25); masada oturmak +10 can ve 30 dk. **Market:** raftan atıştırmalık +20 can ($12); kasada çanta (can +30, zırh +20, 24 tabanca mermisi, $35).
- **Telefon > Rehber:** sakinlerin yanına "Mekanlar" listesi eklendi — en yakın iş yerleri, tek dokunuşla waypoint.
- **Kar:** `U` artık Açık → Yağmur → **Kar** döngüsü. Kar taneleri, ada üzerinde beyaz örtü düzlemi, soğuk sis; yağmur sesi/ıslak yol kar modunda kapanır.
- Doğrulama: CI `tsc` + 28 test + iki derleme geçti. Görsel doğrulama için QA sondası `qa/shots/snow.png` ve `qa/shots/barber.png` üretir (görev 0 sinematik kamerası kapatıldı).


## Görsel iyileştirme turu (2026-12-07, devam)

- **Deniz:** su shader'ı yeniden yazıldı — 5 katman dalga normali, derinliğe göre renk/şeffaflık, kıyıda iki hareketli köpük bandı, geniş parıltı + dar spesüler + ince pırıltı, ufuk sisine yumuşak geçiş.
- **Kum/sahil:** zemin artık ince taneli bump map (`grain`) taşıyor; kum rengi/ıslak bant korunuyor.
- **Araç boyası:** `polishPaint` — `envMapIntensity = 1.35` ve `onBeforeCompile` ile fresnel kenar ışığı; metalik/clearcoat ayarları korunuyor.
- **Şehir cephesi:** her binada tente, kat arası klima ve balkon; `streetprops.ts`'e `awning/ac/balcony` eklendi, blok başına tek mesh'e birleşiyor (yeni çizim çağrısı blok başına en fazla 1).
- **Polis:** son görülen nokta (`lastSeen`) tutuluyor; 3+ yıldızda oyuncunun ilerlediği yönde, ilerideki kavşağa park etmiş **barikat aracı** kuruluyor (16 sn bekleme).
- **Açılış:** `beginStory` kamerayı yüksekten oyuncuya indiriyor, siyahtan yumuşak geçiş (`introT`).
- **Dönüş performansı:** minimap 60 Hz yerine 8 Hz çiziliyor; kamera vektörleri havuzlandı, `world.update` hedef vektörü yeniden kullanılıyor (dönüşte GC yükü az).
- **İç mekan görevlileri:** resepsiyonist, veznedar, aşçı, kasiyer, berber, antrenör — idle animasyonlu, yalnız içerideyken güncellenir.
- **Menü:** seçim kartı arka planı bulanıklaştırılmış panel, sürüm v0.4.
- Görsel doğrulama: QA sondası `qa/shots/sea.png` ve `qa/shots/car.png` da üretiyor.


## Dönüş/kasma turu (2026-12-07)

- **Ekran döndürme:** `resize` artık 120 ms debounce'lu ve `applyGfx` yalnız gerçekten değişen boyut/piksel oranında render hedeflerini yeniden kuruyor; kamera `far` değişmedikçe projeksiyon yenilenmiyor. Önceden her döndürmede composer/bloom hedefleri yeniden ayrılıyordu.
- **Ses karışımı:** yakın araç/siren/ped sayımı ve sıralama 10 Hz'e indi, kopyasız (filter/sort/slice yok) seçim; motor sesi her adımda güncelleniyor.
- **Dünya LOD:** blok/yol görünürlük taraması 60 Hz yerine 6 Hz (veya kamera 6 m gidince); trafik ışığı ve beacon renkleri önbellekli.
- **İç mekan:** lambalar içerideyken hafif nefes alıyor; görevliler idle animasyonlu.
- Henüz ölçülmedi: i5/8 GB gerçek FPS. Sıradaki adım: iskeletli mesh birleştirme + gölge geçişini 3 karede bire indirme, sonra `?perf=1` ile ölçüm.
- Yapılmayanlar (bilinçli olarak bu turda yok): harita/kıyı şeklinin baştan kurulması, yeni araba modelleri, polis helikopteri/barikat AI'ının tamamı.


## İskelet birleştirme + gölge turu (2026-12-07)

- **Quaternius insanı ~11 SkinnedMesh çiziyordu.** `glbmodels.ts` içinde aynı iskeleti, aynı `bindMatrix`'i, aynı dünya dönüşümünü ve aynı ebeveyni paylaşan, dokusuz ve opak parçalar tek `SkinnedMesh`'e indiriliyor; parça renkleri vertex rengine pişiriliyor. Birleşik geometri ÇIKIM (outfit) anahtarına göre önbellekte, klonlar arasında paylaşılıyor.
- **Doğrulama zorunlu:** aynı iskelet, aynı bindMatrix, aynı matrixWorld, aynı ebeveyn, aynı öznitelik kümesi (position/normal/uv/skinIndex/skinWeight), köşe sayısı toplamı tutmalı. Herhangi biri tutmazsa model hiç değiştirilmez (Faz 1'de karakterleri bozan birleştirmenin tekrarı olmasın). Dokulu/şeffaf parçalar (göz, vizör) ayrı mesh olarak kalır.
- **Gölge:** harita her 3. karede bir güncelleniyor (önce 2). 40 m'den uzak pedler ve 70 m'den uzak araçlar gölge atmıyor; ped eşiği tek yerde (`peds.ts`), araç eşiği `Game.updateSpawns` içinde 4 Hz'de bir kontrol ediliyor (değer değişmedikçe ağaç gezilmiyor).
- **Ölçüm:** `qa/perf.cjs` artık `skin` (model/parça/birleşen/başarısız sayıları) ve `ped.skinnedInModel` alanlarını yazıyor; `qa/shots/ped.png` (yakın çekim) ve `qa/shots/ped_full.png` (tam boy) görüntülerini üretiyor. Ölçümler `qa/latest.json`'a, görüntüler `qa/shots/`'a CI tarafından commit'lenir.
- **Dürüstlük:** birleştirme sonrası karakterin görünüşü yalnız ekran görüntüsüyle doğrulanabilir; ölçüm CI'da SwiftShader'da yapılır, gerçek i5/8 GB FPS'i hâlâ ölçülmedi.


## Arayüz / UX turu (haritaya dokunmadan)

Kapsam: HUD, dokunmatik kontroller, telefon, menüler, ayarlar, ikonlar, açılış perdesi, belge/meta.
Harita, minimap çizimi, rota/waypoint mantığı ve `MapView` DEĞİŞMEDİ.

### Yapıldı
- **Ortak arayüz temeli:** `src/ui/icons.tsx` (tek çizgi SVG ikon seti, emoji yerine),
  `src/ui/kit.tsx` (Panel / Action / Row / ToggleRow / Chip / Meter / Slider / Tabs / ConfirmRow),
  `src/ui/format.ts` (tek para/mesafe/süre biçimi, tuş adı, ipucu metni), `src/ui/GfxPanel.tsx`.
  `src/index.css`: `@theme` renk/font belirteçleri, `prefers-reduced-motion` desteği, animasyonlar.
- **Mobil HUD:** `App.tsx`teki `scale(0.58)` + `width:172.4%` hilesi kaldırıldı. HUD artık gerçek
  yazı boyutlarıyla çiziliyor, tüm köşelerde `env(safe-area-inset-*)` payı var (çentik / ev çubuğu).
  Dokunmatikte mini harita 216 px (ayarla 0.7–1.4×) sol **orta** banda taşınır (düğmeler ve alt-orta
  hedef şeridi ile çakışmasın), araçta kompakt hız göstergesi üst-orta.
- **Tuş ipuçları cihaza göre:** `hudstate.ts` prompt'ları masaüstünde `[F] …`, dokunmatikte yalnız
  eylem adı. HUD'daki `[Q] / [N] / [P] / [C]` etiketleri ve mini oyun kartındaki `[Esc]` ipucu
  yalnız masaüstünde. Pause ekranındaki kontroller dokunmatikte jest listesi gösteriyor.
- **Bildirimler:** `toast(text, kind)` tür kazandı (`info / money / danger / mission`); HUD türüne göre
  renk + ikon çiziyor. Para, yakıt, dükkân, banka, berber, polis olayları bu türleri kullanıyor.
- **HUD çakışması:** görev/hedef/bildirimler sol üstte tek kolonda (dokunmatikte hedef şeridi buraya
  alındı), dokunmatikte hız göstergesi sol altta, altyazı 132/140 px, desktop hedef şeridi alt-orta.
  `data-hud="…"` işaretleri eklendi; `qa/mobile.cjs` bunların kesişimini ölçüyor.
- **Açılış:** tek çubuk, tek yön (modeller %0–70, grafik %70–100), aşama etiketi, ipucu satırı,
  lisans satırı; hazırlık bitene kadar menü açılmıyor (yarım hazır menü yok).
- **Oyun içi hata:** WebGL bağlam kaybında donmuş ekran yerine bilgi şeridi; 9 sn içinde toparlanmazsa
  "YENİDEN YÜKLE". Açılış hatası ekranı da ikonlu.
- **Dokunmatik butonlar:** `touch.ts` ikonlu butonlar (ikon + kısa etiket), basma geri bildirimi,
  `aria-label`, ayarlardan **buton boyutu / şeffaflığı / sol el düzeni**; araçta eylem butonu "İN" olup
  ikonu kapıya dönüyor; güvenli alan payı; `?touch=1` / `?touch=0` sınama kancası.
- **Telefon:** emoji yerine ikonlar, mesaj rozeti (`phoneSeen` + `markPhoneRead`), mesaja cevap yazma
  (kısa otomatik yanıt), uygulamalarda "Ana ekran" geri düğmesi, çentikten aşağı sürükleyerek kapatma,
  alt çubuk tek dokunuşta kapatıyor, bankada yatırma/çekme iki adım onaylı, ölü `map` uygulama dalı
  kaldırıldı (harita düğmesi tam ekran haritayı açıyor).
- **Ayarlar:** grafik paneli tek kaynak (`GfxPanel`) — duraklatma ile aynı aralıklar (ölçek 0.5–1.25,
  gölge 0–3); çelişen "otomatik ölçek" düğmesi ve metni kaldırıldı. Kayıt slotlarında **üzerine yazma,
  yükleme ve silme iki adım onaylı**; `Game.deleteSlot(i)` eklendi. Arayüz ölçüleri (mini harita, buton
  boyutu/şeffaflığı, sol el) ayarlara girdi; `Game.opts` alanları `saveOpts` ile kalıcı.
- **Menü:** "ÇIKIŞ" satırı (web'de hiçbir şey yapmıyordu) kaldırıldı; menü satırlarında ikon;
  sürüm `ui/format.ts`ten (v0.5); dokunmatikte seçim ipucu.
- **Belge/meta:** `index.html` tema rengi, apple-mobile-web-app etiketleri, açıklama, manifest bağlantısı,
  `noscript`; `public/manifest.webmanifest`; ikon üretildi (`public/favicon.png`, `apple-touch-icon.png`).
- **Sınama:** `src/ui/__tests__/format.test.ts` (para/mesafe/ipucu biçimi);
  `qa/mobile.cjs` — dokunmatik emülasyonu (390×844 ve 844×390) ile menü/HUD/telefon görüntüleri,
  HUD kutu çakışmaları ve ekran dışına taşanlar `qa/mobile.json`a yazılır; `qa.yml` bu adımı çalıştırır.
- **İlk oyun kartı:** `Hud.Tutorial` dokunmatik/masaüstü metniyle bir kez gösterilir, "ANLADIM"
  `localStorage` bayrağını yazar.
- **Erişilebilirlik:** `:focus-visible` odak halkası, `prefers-reduced-motion` ile animasyonlar kapalı,
  ikon-only butonlarda `aria-label`, panellerde `role="dialog"`; `?touch=1` / `?touch=0` sınama kancası.

### Doğrulama
- `vite build` (FreeMilk önizleme yayını) **geçti**: önizleme yayında.
- `tsc --noEmit` ve `vitest` yalnız CI'da koşar; bu turda burada çalıştırılmadı.
- Mobil görünüm bu ortamda GÖRSEL doğrulanmadı: `qa/mobile.cjs` çıktısı (çakışma listesi + görüntüler)
  ilk QA koşusunda okunmalı. Gerçek iPhone'da çentik/ev çubuğu payı ve buton boyutu gözle kontrol edilmeli.

### Bilinçli olarak yapılmayanlar
- Harita çizimi, rota/waypoint, `MapView` düzeni (istek: haritaya dokunma).
- İç mekân/araç/ses/içerik sistemleri; yalnız arayüz katmanı değişti.

## Tur: performans + hayalet araba + motosiklet (fizik/ses/model) + yakıt
### Helikopter kasma (düzeltildi)
- Kök neden: arama lambası GERÇEK `SpotLight` idi. Sahnedeki ışık sayısı her MeshStandardMaterial
  shader'ına işler: ışık sahnede kaldığı sürece şehirdeki TÜM pikseller lambayı değerlendiriyordu
  (ışık intensity 0 iken bile). Helikopter sahneye gelince GPU tavanına çıkıyordu.
- Düzeltme: SpotLight tamamen kaldırıldı (pursuit.ts). Işık görüntüsü zaten sahte katmanlarla
  veriliyordu (koni + zemin havuzu + far lensi) — görsel aynı, ek ışık maliyeti sıfır.
- Ayrıca helikopter döngüsündeki kare başı `new Vector3/Color` tahsisleri sabit tamponlara
  taşındı (GC takılması).
### Hayalet arabalar (yalnız tekerleri görünen gövdeler — düzeltildi)
- Kök neden: `mergeCarBody` gövde birleştirme önbelleği (dosya başına) İLK arabanın KENDİNE AİT
  boya/far materyalini de saklıyordu. İlk araç silinince `removeCar` o materyalleri serbest
  bırakıyor; sonraki aynı dosyadan araç, serbest bırakılmış materyalle birleştirilmiş gövdeyi
  yeniden ekliyordu → gövdesi kaybolan/çift çizilen arabalar.
- Düzeltme (`glbmodels.ts`): önbellek artık yalnız geometri + ORİJİNAL (paylaşılan) materyal
  adını tutar (`planCarBody`). Her araç birleştirilmiş gövdeye KENDİ boya/far materyalini atar;
  hasar/onarım boyası da çalışmaya devam eder. Boya metalness'i birleştirme sırasında kısılmasın
  diye materyal değişimi birleştirilmiş gövdeler eklenmeden önce koşuyor.
### Motosiklet (gerçek sürüş hissi + ses + 2 model)
- Fizik (`vehicles.ts`, moto dalı): viraj yatışı gerçek formülle — yatış = atan(yanal ivme / g)
  (Wikipedia, Bicycle and motorcycle dynamics: θ = atan(v²/gR)). Yanal tutuş sınırı μ ≈ 1.1 g;
  aşılırsa understeer: motosiklet düzelmeye çalışır ve viraj dışına savrulur (skid). Hız arttıkça
  gidon açısı küçülür (0.9/(1+0.115·v)), düşük hızda denge yavaş. Ön fren ağırlıklı fren (%36 daha
  güçlü) ama sert fren + direksiyon = ön kayma; el freni zayıf (arka teker); motor freni güçlü
  (gaza basmayınca çabuk yavaşlar). Game.ts görsel döngüsü ve sürücü pozu artık bu GERÇEK yatışı
  kullanıyor (eski değer viraja TERS yatırmaktaydı).
- Ses (`sound.ts`): motosiklet motoru için sentez katmanı (yüksek devirli saw + yarım perde kare +
  egzoz bant-gürültüsü; vites aralığı dar, devir hızlı dolar). `setEngine(..., kind)` ile araba
  kayıt döngüsünden ayrıldı; yakındaki trafikteki motosikletler tiz çalıyor (`setTraffic` moto).
- Modeller (`models.ts`): GLB motosikletin yanına 2 prosedürel varyant — cruiser (uzun dingil,
  alçak sele, geniş arka lastik, yan çantalar, yuvarlak far) ve enduro (yüksek ön çamurluk,
  rüzgar camı, arka plaka, uzun çatal). Motosiklet doğması %40 GLB, kalanı varyant 2/3.
### Yakıt sistemi (eksikler tamamlandı)
- Mevcut sistem doğrulandı: tek benzinlik (GAS), pompa etkileşimi `startRefuel` ($30), HUD'da
  depo göstergesi, yakıt bitince gaz kesiliyor. Eksik olanlar tamamlandı:
  - %20'de erken uyarı ("Depo %20 — benzinliğe yol ver").
  - **Yol yardımı (telefon 186 / Taksi uygulamasında "Benzin getir")**: benzinliğe gidemeyecek
    durumdaysan van gelir, aracın yanında depoyu doldurur, -$60. `incidents.ts`e 'fuel' olay türü
    eklendi (çağr → dispatch van → olay yerinde doldurma → dönüş).

### Doğrulama
- `vite build` (FreeMilk önizleme yayını) bu tur sonunda çalıştırıldı.
- `tsc --noEmit` ve `vitest` yalnız CI'da koşar; helikopter/hayalet arabalar düzeltmelerinin
  görsel doğrulaması gerçek cihazda/önizlemede gözle yapılmalı (3 yıldıza çık, trafikte kal).
### Bilinçli olarak yapılmayanlar
- İkinci/üçüncü benzinlik binası EKLENMEDİ: bloklar dolu (bina çarpışma kutuları), konumun
  boş olduğunu koddan doğrulamak mümkün değil; yol yardımı bunu işlevsel olarak kapatıyor.
- Harita/minimap/rota dosyalarına dokunulmadı (önceki istek).

## Tur: AI/savaş düzeltmeleri + itfaiye + benzinlik ağı + sahil
### Savaş yapay zekâsı (polis/çete)
- **Araçtan mermi/görüş geçmesi düzeltildi:** `col` sistemi araçları içermediği için polis ve
  çete araçların İÇİNDEN ateş edip görebiliyordu. `carBlocked()` (peds.ts, rayCar ışını) ile
  LOS artık araçları da sayar; oyuncunun kendi aracı hariç (o zaman ateş araca gider).
- **Sabit kal + sık / eğil + sık:** eskiden saldırıdaki her NPC ya koşuyor ya da yana
  strafe yapıyordu. Artık tercih mesafesinde ve görüşündeyse DURUR, ateş eder; 1.6–3.6 sn
  döngüyle %38 olasılıkla EĞİLip ateş eder (crouch ölçeği). Mesafe açılınca koşar,
  yaklaşırsa geri çekilir.
- **Arabın arkasından sıkma:** siper arama artık duvardan sonra ARAÇ siperi de tarar
  (oyuncuya göre arka tarafı örten araç, `carBlocked` doğrulamasıyla). Polislerde siper rolü
  olasılığı arttı (rol seçimi [1,1,0,2]).
- **Çete AI:** yaralanınca yalnızsa pes eder (yanında çete varsa savaşmaya devam), rol dağılımı
  dengelendi; çeteler/saycommand zaten grup alarmı + yandan dolanma kullanıyor.
### İtfaiye gelmiyor (düzeltildi)
- Kök neden: `updateSpawns` oyuncudan 330 m+ uzaktaki araçları siliyordu; itfaiye istasyonu
  uzaktaysa araç DOĞDUĞU GİBİ siliniyor, olay sessizce 'iptal' oluyordu. `mode === 'dispatch'`
  araçlar artık despawn edilmez (olay bitince release 'traffic' yapar, normal kural döner).
- Yangın çağrısı menzili 260 → 420 m.
### Arabalar çok hızlıydı
- Trafik hedef hızı 13/10 → 9.5/8 m/s (34/29 km/s şehir içi), kaçan araç 36 → 26, kovalamaca
  30+3★ → 25+2★, trafik doğuş hızı 5–10 → 3.5–6.5.
### Dönüşte takılma (kamera açısı değişince)
- Yüksek preset'te bölge kesimi gfx.dist'i (1100) izliyordu: kamera dönerken yarım şehir
  frustum'a aynı anda giriyordu. Bölge görünürlük yarıçapı 640 m'ye tavanlandı; sis de buna
  göre kapanıyor. Uzak gökdelen silueti (fog:false) etkilenmez.
### Tahta yol + tekneler
- Tahta yol dokusu: şeritler yol boyunca, ek yerleri rastgele kaydırmalı; kenara kaplama
  şeridi + 27 m aralıklı korkuluk dikmeleri.
- Yatlar (süs) ve sürülebilir tekne: V-kaburga omurga, su hattı şeridi, güverte korkuluğu,
  direksiyon çarkı, dıştan takma motor (kaporta + şaft + pervane), süperstrüktür + cam bandı
  + radar direği.
### Sahil tezgâhları SİLİNDİ
- Mısır arabası, pamuk şeker arabası, hediyelik tezgâh ve 4 satıcı NPC kaldırıldı (kullanıcı
  isteği: kare kutu yapılar + para öğeleri).
### Bisikletli/scooterlı NPC (tahta yol)
- İçinden geçme düzeltildi: oyuncu sürücü gövdesinden itilir; önü kesilince yavaşlar, DURUR,
  bisiklette ZİL (çift çınlama, sentez), scooterda KORNA çalar; 4.5 sn tıkanmada yön değiştirir.
  Araç yolu da kesince durur.
### Benzinlik ağı
- `gasstation.ts` çoklu kuruluma açıldı: sabit doğu istasyonu + adaylardan (bina çarpışma ve
  yol koridoru testiyle) en fazla 2 tane daha (toplam 3'e kadar). Her istasyonun kendi
  'fuel' etkileşim noktası var; dolum kıvılcımı en yakın istasyonda.

### Doğrulama
- `vite build` geçti (önizleme yayında). `tsc`/`vitest` CI'da koşar; savaş davranışı ve
  benzinlik yerleşimi gözle doğrulanmalı (3 yıldız, araçların yanında savaş, sahil şeridi).
### Bilinçli olarak yapılmayanlar
- Araba patlaması yalnız dengeleme (yarıçap 11→9.5, hasar 170→120) — çarpışma fiziği modeli
  değiştirilmedi; buna dair belirgin bir hata raporu yok.

## Tur: tezgâhlar geri + alışveriş NPC + çöp kutuları silindi + yürüyüş animasyonu + hayvan AI + koni culling
### Tezgâhlar geri geldi (daha iyi)
- Mısır/pamuk şeker/hediyelik tezgâh yeniden kuruldu; her birine alt raf, mal kutusu ve tahta
  yola bakan FİYAT PANOSU eklendi; her tezgâhın arkasında satıcı var (arada el sallar).
- **Alışveriş NPC'si:** tahta yolda yürüyen NPC arada bir tezgâha sapar, durur, öne uzanıp
  alır (satın alma pozu + ses), sonra yürümeye döner. Uzaktaki tezgâha koşmaz (130 m sınırı).
### Para veren "süpriz kutular" SİLİNDİ
- `litter.ts` (kaldırımdaki toplanabilir teneke/kâğıt/poşet, E ile $2–14) tamamen kaldırıldı;
  Game'den tüm bağlantıları söküldü. (Yerdeki dekoratif Kenney yemek kalıntıları parasız
  dekor olarak kaldı; gizli paketler toplama özelliği olarak duruyor.)
### Karakter animasyonu (web araştırmasına göre)
- Kaynak: Wikipedia "Gait (human)" — pelvis dönüşü/yatışı, duruş fazında diz bükülmesi,
  topuk vuruşu → parmak itmesi, karşıt kol sallanması, koşuda havada kalma.
- **Prosedürel insan yeniden kuruldu:** tek parça bacak yerine kalça → DİZ → ayak bileği,
  omuz → DİRSEK → el. `gaitHuman()` ortak yürüyüş/koşu fonksiyonu: kalça salınımı, salınımda
  diz bükülmesi + duruşta 15° bükülme, bilek topuk/parmak yuvarlanması, karşıt kol + dirsek
  (koşuda 90° pompa), COM dikey salınımı + pelvis yanal kayması, koşuda öne eğim ve havada
  kalma hoplaması. peds.ts, Game.animatePlayer (GLB yokken) ve tahta yol yürüyenleri kullanıyor.
- **GLB (Quaternius) iskelet yürüyüşüne** duruş-fazı diz bükülmesi + parmak itmesi eklendi.
### Sokak hayvanları
- **Sevme animasyonu:** E ile sev → oyuncu çömelip sıvazlar (prosedürel modelde tam el animasyonu),
  hayvanın üstünde pembe kalp parçacıkları yükselir, hayvan havlar/miyavlar.
- **Besleme:** arkadaş hayvana $5 mama → mama KABI yere konur, hayvan başını eğer
  (gövde öne eğilir) ve çıtırdayarak yer, bitince kalp + kalkar.
- Görünürlük artık kamera konisi + mesafeyle (kamera arkasındaki hayvan çizilmez).
### Performans: akıllı görünürlük (culling)
- Pedler, araçlar ve hayvanlar artık mesafe + **kamera frustum konisi** testiyle görünür
  (yakın her zaman görünür; uzakta yalnız görüş yönündekiler). Eskiden 150/320 m çemberin
  TAMAMI (kamera arkasındakiler dahil) çiziliyordu; dönüşte entity sayısı yarıya düşüyor.

### Doğrulama
- `vite build` geçti (önizleme yayında). Yürüyüş/hayvan animasyonları ve tezgâh etkileşimi
  gözle doğrulanmalı; `tsc`/`vitest` CI'da koşar.

## Tur: gerçek cihaz performansı (1261 çizim) + doku kalitesi + mobil HUD + ses
### Kök neden: ~570 çizim çağrısı yol ağından
- Yollar hücre başına ayrı gruptu: 81 hücre × ~7 materyal ≈ 570 çizim. iOS'ta çağrı başına CPU
  maliyeti yüksek; 20 FPS'in ana nedeni buydu. TÜM şehrin yolları materyal başına TEK mesh'te
  birleştirildi (~8 çizim, culling kapalı — yol üçgen sayısı düşük, GPU'ya nazaran CPU kazanımı).
- Diğer kazançlar: etkileşim spot halkaları 95 m ötesinde gizli; ~50 tabela 260 m ötesinde gizli
  (0.5 sn'de bir cull); NPC şapka/gözlük/çanta 50 m ötesinde gizli (ped başına ~3 çağrı); ped ve
  araç görünürlük mesafesi gfx.dist'e bağlandı (düşük: ped 126 m / araç 258 m); plaj
  güneşlenenler/yüzücüler dokunmatikte yarıya indirildi.
### Doku kalitesi sistemi (PUBG/Valorant/GTA tarzı)
- `gfx.tex` ayarı: 256 / 512 / 1024. Grafik panelinde Düşük/Orta/Yüksek seçimi; ön ayarlarla
  gelir (düşük 256, orta 512, yüksek 1024). Model dokuları yüklemede bu bütçeye küçültülür
  (GPU belleği 4-16×). Yeni değer oyunu yeniden açınca uygulanır (panelde belirtiliyor).
### Mobil HUD (dikey mod)
- Minimap ekran ortasından alındı: sağ üste silah panelinin altına; dikeyde dokunmatik üst buton
  sütununun soluna (çakışma yok).
- Dikey buton kümesi 3×3 ızgaraya oturtuldu (sütun/satır aralığı 104 px > 86 px buton) —
  eskiden rastgele yığılıp üst üste biniyordu.
### Ses motoru
- Yeni katmanlar: **solunum** (koşarken kondisyon azaldıkça iç/ver nefes gürültüsü, hızlanan
  tempo) ve **kalp atışı** (can < 35'te hızlanan çift vuruş). İkisi de prosedürel, sürekli
  katman; updateAmbient içinde besleniyor, mute/stopAll'a bağlı.
- Gövde sesleri ayrıca kategori tavanı/priority sistemine dahil (mevcut akıllı mikser).

### Doğrulama
- `vite build` geçti. Gerçek iPhone'da F3/5 dokunuş raporuyla çizim sayısı ve FPS karşılaştırılmalı
  (önce: 1261 çizim / 20 FPS; hedef: ~450-600 çizim).

## Tur: silah mekaniği yeniden yazım (namlu/mermi zinciri)
### Bulunan kök hatalar
- **Silah elde değil gibi:** GLB modelde silah pivotsu sabit 66° aşağı eğikti (Rq(1.15)) → silah
  havada süzülüp yere bakıyordu. Artık "kolçak" duruşu (hafif eğik, 0.3); nişanda kamera açısı.
- **Mermi kafadan çıkıyordu:** namlu noktası y+1.4 (boyun hizası) + mermi ışını tamamen
  kamera/kafadan başlıyordu. Namlu noktası EL hizasına (y+1.12, öne 0.62) taşındı; mermi zinciri
  yeniden yazıldı: nişangâh hedefi kamera ışınıyla bulunur → MERMİ NAMLUDAN çıkar →
  namlu→hedef doğrultusunda ikinci ışın → hasar o ışının isabetine göre. Tüfek saçmaları da
  namludan saçılır. Düşman atışları da el hizasından çıkar.
- **Mermi çubuktu:** tracer namlu→hedef tam boy çubuktu. Artık UÇAN kısa parlak iz (max 9 m,
  ~320 m/s hissiyle yolda ilerler, yolun %30'u uzunlukta, inceldi: 0.022).
- **Silah ışığı:** sahne çakmasına neden olan büyük flaş ışığı 55→22'e düşürüldü; yerine gerçek
  namlu ağzı efekti: kısa parlak alev + ÖNE saçılan kor kıvılcımları + ufak duman (`fx.muzzleFlash`).
### Dosyalar
- `glbmodels.ts` (silah pivotsu), `Game.ts` (muzzlePos, firePlayer mermi zinciri, enemyShoot),
  `fx.ts` (Tracers uçan iz, muzzleFlash).

### Doğrulama
- `vite build` geçti. Nişan alıp atışta: silah elde + namludan iz + kıvılcım gözle doğrulanmalı.

## Acil düzeltme: açılış çökmesi ("undefined is not an object, evaluating 'b.r'")
- Neden: yolları tek mesh'e birleştirme değişikliğinde kitMerged'e renk dizisi boyutu
  matrislerle eşleşmedi (81 kavşak matrisi × 1 renk) → `colors[n][i]` undefined → `c.r` çökmesi
  (şehir inşası sırasında, %70'te).
- Düzeltme: buildRoadsKit renk dizilerini matris sayısıyla kurar; kitMerged ayrıca savunmacı
  oldu (eksik renk = beyaz).
