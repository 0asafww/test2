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
