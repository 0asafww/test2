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
