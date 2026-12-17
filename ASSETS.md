# ASSETS.md — varlık, kaynak, lisans

| Varlık | Dosya | Kaynak | Lisans | Durum |
|---|---|---|---|---|
| Şehir: 153 modüler parça (sokak, kavşak, kaldırım, bina, prop) | models/city.glb | Quaternius "Downtown City MegaKit" (Standard, ücretsiz), GitHub yansısı tilakpatell/tilakverse-assets | CC0 (License_Standard.txt, ticari kullanım serbest) | KULLANILIYOR |
| Araçlar (cop, taksi, SUV, 2 sedan, 2 spor) | models/c_*.glb | Quaternius, open-world-3d deposu | CC0 | KULLANILIYOR |
| Karakterler (7 erkek, 5 kadın) | models/m_*.glb, w_*.glb | Quaternius, open-world-3d deposu | CC0 | KULLANILIYOR |
| Ferrari 458 | (kaldırıldı) | Sketchfab vicent091036 | Lisans doğrulanamadı + gerçek marka | KALDIRILDI (Faz 1) — sport araçlar Quaternius modeliyle |
| Bina LOD (4–6 bin üçgen) | models/city_lod.glb | city.glb'den türetildi (meshopt sloppy simplify) | CC0 (kaynak aynı) | KULLANILIYOR |

Not: threejsassets "Realistic City" ücretli olduğu için kullanılmadı; yerine Quaternius CC0 paket kullanıldı. "Modular Streets" paketine kabuktan erişilemedi (quaternius.com/itch.io engelli); Downtown City MegaKit'in kendi sokak parçaları kullanıldı.

Michelle (Mixamo) kaldırıldı: bacak/kol bozulması yapıyordu; kadın karakterler Quaternius w_* modelleri.

## Sokak mobilyası (procedural)
Çöp kutusu, bank, hidrant, konteyner, kasa, gazete kutusu, bisiklet askısı, çöp (kutu/kağıt/torba): ücretsiz Quaternius paketinde bulunmadığı için `src/game/streetprops.ts` içinde Lathe/Extrude (bevelli) ile modellendi, blok başına tek mesh olarak birleştirilir. Lisans: proje kodu. Hazır CC0 GLB verilirse değiştirilebilir.

## Faz 0 envanter notları (2026-12-04)
- Toplam model: 7,8 MB (city.glb 4,35 MB, city_lod.glb 0,28 MB, ferrari.glb 0,76 MB, Quaternius araç/insan GLB'leri ~2,4 MB). Dokular GLB içinde WebP.
- Ses: dosya yok; tamamen WebAudio sentezi (özgün kod, lisans gerektirmez).
- Yazı tipleri: Bebas Neue, Rajdhani — Google Fonts (SIL OFL) dışarıdan yükleniyor; gömülmesi gerekli.
- Ferrari 458: lisans doğrulanamadığı için projeden tamamen çıkarıldı (dosya + kod). Yazı tipleri: Bebas Neue + Rajdhani (SIL OFL 1.1, @fontsource, JS paketine gömülü; Google Fonts bağlantısı kaldırıldı).
- Procedural (geçici blockout sayılır): lamba, trafik ışığı, palmiye, tekne, minibüs, ambulans, sokak mobilyası (`streetprops.ts`), Neon Arcade içi (`interior.ts`).

## Faz 2 eklemeleri (CC0)
| Ad | Yaratıcı | Kaynak | Lisans | Dosya | Kullanım | Entegre |
|---|---|---|---|---|---|---|
| Ambulance, Firetruck, Delivery Van, Garbage Truck | Kenney (Car Kit) | kenney.nl/assets/car-kit; GLB kopyası npm `@netforge/asset-library-files` 0.2.0 (NOTICE: Kenney CC0) | CC0 1.0 | src/assets/models/k_ambulance, k_firetruck, k_delivery_van, k_garbage_truck | ambulans, itfaiye, van | EVET |
| Burger, Pizza, Fries, Donut, Cupcake, Hot Dog, Ice Cream, Taco, Cake | Kenney (Food Kit) | kenney.nl/assets/food-kit; aynı npm paketi | CC0 1.0 | k_*.glb | Café Luna vitrini/masa | EVET (burger, pizza, cake, donut, cupcake) |
| Furniture Kit (39 model) | Kenney | kenney.nl/assets/furniture-kit; npm `cortico-world-coo-room-3d` 1.2.2 (models/LICENSE.txt: CC0) | CC0 1.0 | f_*.glb | Café Luna mobilya | EVET (≈14 model) |
Not: npm paketlerinin kendi MIT lisansı yalnızca paket kodu içindir; modeller CC0'dır (LICENSE/NOTICE dosyaları KENNEY_*.txt olarak kaynakta).
Duvar/zemin/tavan (Café Luna) prosedürel GEÇİCİ bloklamadır.

## Faz 2 — Tur 3 eklemeleri (hepsi CC0; kaynak: npm `@netforge/asset-library-files`, Kenney/Quaternius)
| Dosya (`src/assets/models/`) | Kullanım |
|---|---|
| k_sedan, k_hatchback_sports, k_suv, k_suv_luxury, k_sedan_sports, k_taxi, k_police_car, k_truck | trafik araç çeşitliliği (`Q_CARS`) |
| k_tree_palm | tüm palmiyeler (instanced); eski prosedürel palmiye yalnızca GLB yoksa yedek |
| k_tree_oak, k_tree_fat, k_bush_large | doğu şeridi, kuzey/güney kıyı, blok çalıları |
| k_building_a…h | doğu banliyö şeridi (x≈364), şehir planına dokunulmadı |
| k_husky, k_shiba, k_cat | `animals.ts` — kaldırımda dolaşan hayvanlar |
| k_pug, k_skyscraper_a–c | pakete eklendi, HENÜZ KULLANILMIYOR |
Yağmur (`weather.ts`) prosedüreldir, asset kullanmaz.
| plinkfx 0.3.0 (npm, CC0 sesler + MIT motor) | tüm yeni efekt sesleri (`audio.fx2`) |
| Kenney k_skyscraper_a–c | karşı kıyı siluet (`buildSkyline`) |
| k_pug | `animals.ts` (zıplama klibi yürüme yerine) |

## Bıçak (2026-12-15)
| Ad | Yaratıcı | Kaynak | Lisans | Dosya | Kullanım | Entegre |
|---|---|---|---|---|---|---|
| Low-Poly Survival Knife (450 üçgen, 28 KB) | Mint (mint.gg) ücretsiz kütüphane | mint.gg/free-3d-models/survival-utility-knife; dosya mint.gg/examples/library-imports/survival-utility-knife.glb | CC0 1.0 | src/assets/models/k_survival_knife.glb | oyuncunun bıçak saldırısı (X tuşu): elde bıçak modeli (`guns[5]`), `glbmodels.makeKnifeModel` | EVET |

Not: Bıçak sesi dosya değildir; `soundbank.bladeSwing` ile sentezlenir. Diğer ücretsiz Mint silah modelleri (Survival Flare Gun, Sci-Fi Grenade Launcher) henüz indirilmedi/kullanılmadı.


## Ses (2026-12-07)
- Tüm dünya efektleri sentez: `src/game/soundbank.ts` (silah katmanları, yüzey adımları, patlama, çarpma, kapı, şarjör). Lisans gerektirmez.
- Kısa arayüz/çevre tek atımları: **plinkfx 0.3.0** (sesler CC0 1.0, motor MIT) — mevcut bağımlılık, değişmedi.
- Ambiyans (deniz, trafik, kalabalık, rüzgâr, cırcır, yağmur) prosedürel; dosya yok.
- Kayıtlı CC0 örnek eklenirse (netforge/Kenney/freesound) her biri buraya ad + yazar + URL + lisans + kullanım ile yazılacak. Şu an eklenmedi.
- Not: `@netforge/asset-library-files` paketinde ses dosyası olup olmadığı doğrulanmadı (paket açıklaması "sounds" diyor; CI'da `npm pack` + `tar -tzf` ile listelenebilir).
