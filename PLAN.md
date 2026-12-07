# NEON COAST — Master Plan (a11bd412 dosyasına göre)

Durum etiketleri: WORKING (koşturup doğruladım) · PARTIAL · VISUAL-ONLY · BROKEN · MISSING · ? (henüz denetlenmedi).
Aşağıdaki durumlar kendi kodumdan ve yaptığım testlerden; "?" olanları Faz 0'da kanıtla işaretleyeceğim.

## Önce dürüst çelişki notları
1. **Kural 8 (ilkel geometri yok)**: Şehir binaları, yollar, arabalar ve insanlar pakette (Quaternius, CC0) GLB. Ama sokak mobilyası (`streetprops.ts`) ve eğlence merkezi içi (`interior.ts`) Lathe/Extrude/Box ile üretildi; lamba, trafik ışığı, palmiye, tekne, minibüs, ambulans hâlâ procedural. Bunlar "geçici blockout" sayılmalı. Faz 2'de gerçek GLB ile değiştirilecek (kaynak taraması: Quaternius, Kenney, Poly Pizza, Poly Haven, Sketchfab CC0 — ağ kısıtı yüzünden dosyayı sen yüklemen gerekebilir).
2. **Ağ kısıtı**: Çalışma ortamı yalnızca GitHub/npm'e erişiyor. Poly Pizza/Sketchfab gibi sitelerden doğrudan indirme yapamıyorum; bulunan modeli sen ekleyebilirsin ya da GitHub'da barındırılanları çekerim.
3. **Ölçüm**: Gerçek cihaz FPS'i ölçmedim. Yazılım GL'de çizim çağrısı/üçgen sayısı ölçülebilir (düşük: ~565 çağrı, ~0,95M üçgen).
4. Bu belge çok büyük; hepsi tek seferde yapılamaz. Aşağıdaki sıra bağımlılığa göre.

## Mevcut durum matrisi (özet)
| Sistem | Durum | Not |
|---|---|---|
| Build / TS | WORKING | `tsc` temiz, Vite tek HTML |
| Şehir (pakete dayalı, 8×8 ızgara) | PARTIAL | 3 hazır bina, tekrar var; kavis/köprü/tünel/nehir yok |
| Yol grafiği (trafik+yaya+minimap ortak) | PARTIAL | P'ye bağlı düğümler; JSON grafik, A*/Dijkstra yok |
| Bina içleri | PARTIAL | sadece Neon Arcade (bowling/basket/dart) |
| Eğlence merkezi mini oyunları | WORKING* | *mantık testi geçti; fizik değil zamanlama ölçeri |
| Telefon (iOS tarzı) | PARTIAL | Telefon, Mesajlar, Taksi, Görevler, Ayarlar; harita/kişiler/foto yok |
| Olay yöneticisi (polis, ambulans) | WORKING | gerçek araç + ekip; itfaiye yok |
| Şehir olayları | PARTIAL | sadece trafik kazası + yaya merakı |
| NPC günlük rutini / ihtiyaç / hafıza | MISSING | |
| İlişki sistemi | MISSING | |
| Görevler | PARTIAL | 13 görev, amaç/sonuç zayıf, uçtan uca oynanmadı |
| Araçlar | PARTIAL | Quaternius + Ferrari; kokpit, motosiklet, otobüs, hasar deformasyonu ? |
| Fizik | ? | özel fizik var; sabit adım, ragdoll, yüzdürme denetlenecek |
| Su / hava / gece-gündüz | ? / MISSING | hava durumu yok |
| Savaş / aranma | PARTIAL | silahlar + yıldız sistemi; yakın dövüş, siper, ekip AI yok |
| Ekonomi / kayıt | PARTIAL | `neoncoast_save_v2`; sürümleme/yedek denetlenecek |
| Harita / GPS | PARTIAL | 2D minimap; tam harita, rota, 3B minimap yok |
| Mobil | PARTIAL | dokunmatik kontroller, otomatik düşük kalite; gerçek cihazda test edilmedi |
| Performans | PARTIAL | çizim çağrısı düşürüldü; chunk streaming, worker, havuzlama yok |
| WebGPU | MISSING | WebGL2 yolu korunacak |

## Fazlar (her kilometre taşı: derle → test → ekran görüntüsü → dürüst rapor)

### FAZ 0 — Denetim ve ölçüm tabanı
- M0.1 Tüm kaynağı tara, bağımlılık haritası + gerçek giriş noktaları (`Game.ts`, `world.ts`, `vehicles.ts`, `peds.ts`, `missions.ts`, `incidents.ts`...).
- M0.2 Her özelliği UI→mantık→durum→dünya→kayıt zinciriyle izle; matristeki "?" satırlarını kanıtla doldur.
- M0.3 `ASSETS.md` envanteri tamamla (ad, yaratıcı, URL, lisans, amaç, entegre mi).
- M0.4 Profil aracı: kare süresi, çağrı, üçgen, bellek, aktif NPC/araç; masaüstü + düşük + telefon profili.
- Kabul: `FEATURE_MATRIX.md` kanıtlı; temiz kurulum + build; çalışma zamanı hatası yok.

### FAZ 1 — Temeli sağlamlaştır
- M1.1 Asset Manager (tekilleştirme, referans sayımı, dispose, yükleme ilerlemesi, hata yönetimi). Draco/KTX2 ancak çalıştığı kanıtlanınca.
- M1.2 Kayıt: sürümlü şema, doğrulama, yedek + bozuk kayıttan kurtarma; otomatik kayıt geçersiz durumu üzerine yazmasın.
- M1.3 WebGL context kaybı kurtarma; renderer başlatma hatası ekranı.
- M1.4 Tek yetkili ekonomi/envanter servisi (işlem bir kez, kayıtla kalıcı); mini oyun ve görev ödülleri bunun üzerinden.
- Kabul: kayıt-yükle-yeniden yükle testleri, çift ödül yok, bozuk kayıt kurtarılıyor.

### FAZ 2 — Dikey dilim (tek ilçe, gerçekten oynanır)
- M2.1 Tek ilçeyi sanatsal yeniden kur: bina çeşitliliği (en az 8–12 gerçek GLB), cephe/tabela/dükkân önü, kaldırım mobilyası GLB'leri; ızgara dışı kavisli bir cadde.
- M2.2 Ortak yol grafiği: JSON, düğüm/kenar/şerit, A*/Dijkstra, kavşak mantığı; trafik+yaya+ambulans+GPS aynı grafiği kullanır.
- M2.3 Tam yaşayan 1 ev, 1 kafe/restoran, 1 dükkân, 1 eğlence mekânı (arcade mevcut) içleri, kapı→gerçek iç mekân geçişi, interior streaming.
- M2.4 Küçük yaşayan NPC seti (rutin: ev→iş→kafe→ev), kayıt dışı çalışma.
- Kabul: ilçede düşmeden/takılmadan dolaşılır; her görünür kapı doğru içe gider ya da "kapalı" yazar; trafik kilitlenmez.

### FAZ 3 — Dünya sistemleri
- M3.1 Yol çeşitliliği: kavisli yollar, yokuş, köprü, alt geçit, tünel, viyadük, çok katlı otopark (yol ağı kararı gerekir; ızgarayı bozmama kuralı: yeni ilçe olarak ekle).
- M3.2 Su: nehir/göl, Fresnel + derinlik rengi + köpük; tekne/jet ski/marina (gerçek model + kaldırma kuvveti).
- M3.3 Doğa: ağaç/bitki/kaya GLB, instancing + mesafe detayı.
- M3.4 Hava + zaman denetleyicisi: açık/bulutlu/yağmur/fırtına/kar, ıslak yol, su birikintisi, ses; kalite kademeleri.
- M3.5 Fizik katmanları: sabit adım (60/120 Hz), çarpışma katmanları/maskeleri, uyku, ragdoll, yüzdürme, kırılabilir cam/bariyer, menteşe/eklem, havuzlama, hata ayıklama görünümü. (Fizik motoru seçimi: Rapier/Cannon karşılaştırması → sonra karar.)
- M3.6 Araç sınıfları: motosiklet, otobüs, kamyonet, itfaiye, ambulans, polis; kokpit; hasar modeli; yakıt.
- Kabul: fizik 5 dk kararlı; rota hesabı kapalı yolda yeniden hesaplar; harita yalan söylemez.

### FAZ 4 — Oynanış derinliği
- M4.1 Etkileşim çerçevesi (yakınlık, istem, durum geçişi, maliyet/ödül, bekleme, kayıt). Mevcut spot sistemi bunun temeli.
- M4.2 Tamamlanmış aktiviteler: kafe sipariş/oturma, bilardo, spor salonu, sinema, berber, kıyafet/kabin, balık tutma, kamp, fotoğraf; beceri ilerlemesi, yüksek skor.
- M4.3 Telefon uygulamaları gerçek sistemlere bağlı: harita, kişiler, mesajlar (takvimden gelen), fotoğraflar, hizmetler, aranma/fraksiyon durumu.
- M4.4 Görev çerçevesi (ön koşul, kontrol noktası, dallanma, başarısızlık/yeniden deneme, sonuç); hikâyeyi yeniden yaz: her görev dünyayı/ilişkiyi/erişimi değiştirsin; fiziksel nesneli teslimat/kurtarma/yarış.
- M4.5 İlişki sistemi (güven, yakınlık, korku, saygı, ortak geçmiş), NPC hafızası (zayıflama + önem), fraksiyon/itibar.
- M4.6 Savaş: yakın dövüş (hafif/ağır/blok/kaçış), siper, nişan/geri tepme, vuruş tepkisi, aranma yıldızı kademeleri (devriye→destek→barikat), kayıt/ceza/rüşvet.
- M4.7 Ekonomi: iş yerleri (satın alma, açılış saati, gelir/gider), mülk, taksi/kurye, sigorta/borç (sonra).
- Kabul: her sunulan aktivite tam döngü (giriş→oyun→ödül→çıkış→kayıt); satın alma/ödül tam bir kez ve yeniden yüklemede kalıcı.

### FAZ 5 — Dünya simülasyonu
- M5.1 NPC: ihtiyaç (açlık/enerji/sosyal), kişilik, grup (arkadaşlar yürür/oturur/kuyruk), yuva-iş-rota, slot rezervasyonu, takılma kurtarma, davranış/animasyon LOD, kritik karakterlerin hafif simülasyonu.
- M5.2 Olay yöneticisi: yaşam döngüsü (oluştur→doğrula→birim seç→rota→sevk→varış→animasyon→kapat→kalıcı durum). İtfaiye (araç modeli + hortum/su + yangın evreleri), sağlık (hasta taşıma), kamu güvenliği (barikat, tanık). Çok araçlı kaza, yayılan yangın, kalabalık olayları.
- M5.3 Trafik: şerit tabanlı, kavşak mantığı, ışık, park, yoğunluk (saat/ilçe), trafik LOD, acil araç önceliği.
- M5.4 Şehir olayları çeşitlendirme (soygun, kavga, festival, inşaat sahası, yol kapanışı).
- Kabul: NPC'ler hedefe varır/engel aşar; trafik kilitlenmez; acil çağrı tam döngü.

### FAZ 6 — Render ve optimizasyon
- M6.1 Kalite kademeleri belgelenmiş (otomatik/manuel net ayrım); gölge/AO/yansıma/bloom; ıslak yüzey, cam, araç boyası.
- M6.2 Chunk streaming, bina LOD korunumu, instancing, uzamsal hash, worker (navigasyon/streaming), havuzlama, bellek sızıntı testi, uzun oturum testi.
- M6.3 WebGPU/TSL: sadece ayrı bir deneme dalı; WebGL2 yolu korunur.
- M6.4 Ses: uzamsal motor/trafik/yağmur/iç mekân yankısı, dinamik müzik (lisanslı veya özgün).
- Kabul: ölçülmüş kare süresi trendi; düşük modda sabit kare süresi (gerçek cihaz).

### FAZ 7 — QA ve yayın
- Temiz kurulum + build, başlangıç→oynanış→duraklat→ayarlar→kayıt akışları, masaüstü + telefon (dikey/yatay), Netlify yayını (tek HTML veya Vite dist), belgeleri güncelle, "tarayıcıda yerel kayıt, bulut yok" notu.

## Bir sonraki en küçük kilometre taşı
Faz 0.1–0.4: kanıtlı özellik matrisi + profil aracı. Bunu bitirmeden yeni özellik eklemeyeceğim (Faz 1'e geçiş şartı).

## Bu oturumda tamamlananlar (doğrulama durumu)
- Mobil kontroller: emülasyonda test edildi, gerçek telefonda test edilmedi.
- Performans: çizim çağrısı 920→~565 (yazılım GL ölçümü).
- Telefon + 911/112/taksi: yazılım GL testinde ekip yola çıkıp varıyor.
- Sokak mobilyası: görsel olarak 1 ekran görüntüsünde doğrulandı.
- Kaza olayı: çıkıyor ve ekip yollanıyor; ekip varışı bu olayda beklenmedi.
- Neon Arcade: giriş, bowling/basket/dart mantığı test edildi (ödül tek sefer). Çıkışı koddan test ettim, fiziksel tuşla denemedim.
