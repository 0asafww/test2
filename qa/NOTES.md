# QA notları

- `cityplan.cjs.ts` (qa.yml içinde `npx tsx` ile) şehir planı raporunu üretir:
  mahalle/parsel/sokak/sinyal sayıları `qa/cityplan.log` altına yazılır.
- `perf.cjs` haritasız başlatma + ekran görüntüleri; `mobile.cjs` dokunmatik düzen.
- Kayıt anahtarı v3'e taşındı (eski v2 kayıtları yok sayılır): harita üretimi
  değiştiği için eski kayıtla devam etmek bozuk konum/yol uyumsuzluğu yaratıyordu.
