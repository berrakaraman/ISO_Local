# Şahit numune boyunu kesen kişi yazar (21 Aralık 2026)

Patch: `iso-kys-numune-boyu.patch`. GitHub `7082579a` üzerine hazırlandı (sunucudaki kodla aynı, commitlenmemiş değişiklik yok).
**Veritabanını değiştirir:** migrasyon `015`, `urun` tablosundan `numune_boyu` kolonunu kaldırır. API açılırken kendiliğinden çalışır. Alınmış numunelerin kayıtlarına dokunmaz. Geri alma dosyası: `sunucu/geri-al-015.sql`.

## Ne değişiyor?

1. **Üretim → Toplar ve kesim → top → "1 · Şahit numune"** (satırdaki "Numune al" da aynı pencereyi açar):
   - Arşiv yerinin üstünde yeni bir kutu var: **"Kesilen numune boyu (m)"**. Kutu boş gelir, zorunludur ve virgüllü yazılabilir (0,8).
   - Kutunun altında anlık hesap görünür: *"Top 5 m − numune 0,8 m = kesime kalan 4,2 m"*.
   - Kutu boşsa, sıfırsa, sayı değilse ya da topun tamamı veya daha uzunu yazıldıysa turuncu uyarı çıkar ve "Numuneyi kaydet ve etiket bas" düğmesi çalışmaz.
   - Üst sınır yoktur. Tek kural: kesime metre kalmalı.
2. **Sunucu da aynı kuralları denetler.** Boy sıfırdan büyük olmalı, 1 mm hassasiyetle kaydedilir (1,2345 → 1,235) ve topun kalan metrajından kısa olmalı. Numuneyi kimlerin alabileceği değişmedi: kalite ve operatör.
3. **Kayıt.** Yazılan boy numune kaydına, topun düşülen metrajına ve olay günlüğüne girer. Olay günlüğünde boyun kişi tarafından yazıldığı da not edilir (`boyGirildi`).
4. **Ayarlar → Tanımlar → Ürünler:** "Numune boyu" sütunu ve alanı kalktı. Veritabanından da silindi.
5. **Metinler:**
   - Ayarlar → Firma'da "Şahit numune alınmadan top kesilemez" açıklaması yenilendi.
   - Ayarlar → Yardım'da "Numune al" satırı artık "kestiği boyu yazar" diyor.
6. **Bağlı ekranlarda kod değişmedi**, çünkü hepsi aynı kayıttan okur:
   - Miktar dengesi ve lotun parçaları
   - Kesim penceresi ("Top − numune = kesilecek")
   - Numune etiketi
   - Kalite → KYS → Numune arşivi
   - Ürün Hikâyesi ve akış diyagramı
   - Hammadde bakiye kartı
   - Bugün
7. **Eski uyum.** Demo verisi ve eski testler boy göndermez; o zaman 1 m sayılır (eskisiyle aynı). Ekran her zaman boy gönderir.

**Test:** yeni `backend/scripts/numune-testi.js` (79 kontrol). Örnek: 5 m karantina + 5 m top = 10 m. 0,8 m numune alınınca top 4,2 m kalır. Kesim ve son kontrolden sonra 0,8 + 4,2 + 5 = 10 ✓. Eski testler aynen geçer: etiket 62, depo 124, akış 449, karantina 142, terminal işlem 118, reçete 88, demo 15/15.

---

## Kurulum, test, canlıya alma, geri alma

Adımları sırayla çalıştırın. Her adımın beklenen çıktısı yazılı; beklenmeyen bir şey çıkarsa durun ve çıktıyı gönderin.
Komutlar yalnızca `/opt/iso-kys` ve `/opt/iso-kys/sunucu` içinde çalışır. Başka projelere dokunmaz. `kur.sh` çalıştırılmaz.

### 1. Patch'i gönder (MAC'TE, yeni bir Terminal penceresinde)
```
scp ~/Downloads/iso-kys-numune-boyu.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: `100%` ile biten satır.

### 2. Yedekler (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/numune_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/numune_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_numune_$ZAMAN.txt && git log -1 --format=%h && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:numune-oncesi && docker tag iso-kys-web:latest iso-kys-web:numune-oncesi && echo "IMAJ YEDEGI TAMAM"
```
Beklenen çıktı:
- Tarih
- `VERITABANI YEDEGI TAMAM`
- `7082579a`
- `KOD DURUMU KAYDEDILDI`
- `IMAJ YEDEGI TAMAM`

### 3. Patch'i uygula (SUNUCUDA)
```
cd /opt/iso-kys
git apply --check iso-kys-numune-boyu.patch && echo "PATCH UYGULANABILIR"
```
Beklenen: `PATCH UYGULANABILIR`. Hata çıkarsa durun ve çıktıyı gönderin. Çıktıysa:
```
git apply iso-kys-numune-boyu.patch && echo "PATCH UYGULANDI"
git status --short
```
Beklenen: `PATCH UYGULANDI` ve 12 satır. `M` ile başlayan 7 satır: KURULUM.md, seed.js, lot.routes.js, tanim.routes.js, _panel.surec.tsx, _panel.tanimlar.tsx, _panel.uretim-lot.tsx. `??` ile başlayan 4 satır: numune-testi.js, 015_numune_boyu_kaldir.sql, NUMUNE_BOYU_KURULUM.md, geri-al-015.sql. Bir de `?? iso-kys-numune-boyu.patch` satırı.

### 4. Derle (SUNUCUDA, birkaç dakika). Canlı sistem ve veritabanı bu adımda DEĞİŞMEZ.
```
cd /opt/iso-kys/sunucu
docker compose build api web
```
Beklenen: sonda `iso-kys-api Built` ve `iso-kys-web Built`; kırmızı `ERROR` olmamalı.

### 5. Test: canlıdan ayrı, geçici veritabanında (SUNUCUDA)
Geçici iki konteyner açılır (`iso-kys-test-db`, `iso-kys-test-api`). Kendi ağlarında çalışırlar, dışarıya port açmazlar ve canlı veritabanına dokunmazlar.
```
cd /opt/iso-kys/sunucu
docker network create iso-kys-test-ag
docker run -d --name iso-kys-test-db --network iso-kys-test-ag -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=test1234 -e POSTGRES_DB=iso_db -e TZ=Europe/Istanbul postgres:16-alpine -c timezone=Europe/Istanbul
docker run -d --name iso-kys-test-api --network iso-kys-test-ag -e NODE_ENV=test -e TZ=Europe/Istanbul -e DATABASE_URL=postgres://iso:test1234@iso-kys-test-db:5432/iso_db -e JWT_SECRET=gecici-test-anahtari-yalnizca-deneme-0123456789 iso-kys-api:latest sh -c "until node src/db/migrate.js --sifirla; do sleep 3; done && node src/db/seed.js && exec node src/server.js"
sleep 30; docker logs --tail 3 iso-kys-test-api
```
Beklenen: son satırda `API calisiyor: ...`. Görmezseniz 20 saniye bekleyip son komutu tekrar çalıştırın.

Testleri çalıştırın. Her satır veritabanını sıfırlayıp boş haliyle başlar:
```
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/numune-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/etiket-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/depo-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/akis-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/karantina-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/terminal-islem-testi.js" | grep SONUC
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/recete-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/demo-sifirla.js --evet" | grep Matematik
```
Beklenen, sırayla:
- `Sonuc: 79 basarili, 0 basarisiz`
- `Sonuc: 62 basarili, 0 basarisiz`
- `Sonuc: 124 basarili, 0 basarisiz`
- `Sonuc: 449 basarili, 0 basarisiz`
- `Sonuc: 142 basarili, 0 basarisiz`
- `SONUC: 118 gecti, 0 kaldi`
- `Sonuc: 88 basarili, 0 basarisiz`
- `Matematik kontrolleri: 15 / 15 dogru`

Geçici konteynerleri silin (yalnızca bu üç isim silinir):
```
docker rm -f -v iso-kys-test-api iso-kys-test-db && docker network rm iso-kys-test-ag && echo "TEST ORTAMI SILINDI"
```
Beklenen: iki konteyner adı, ağ adı ve `TEST ORTAMI SILINDI`.

**Test geçmediyse canlıya almayın.** Canlı veritabanı henüz değişmedi; yalnızca imajı ve kodu geri alın, sonra çıktıyı gönderin:
```
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:numune-oncesi iso-kys-api:latest && docker tag iso-kys-web:numune-oncesi iso-kys-web:latest && echo "IMAJ GERI ALINDI"
cd /opt/iso-kys && git apply -R iso-kys-numune-boyu.patch && echo "KOD GERI ALINDI"
```

### 6. Canlıya al (SUNUCUDA)
API açılırken migrasyon 015 kendiliğinden çalışır.
```
cd /opt/iso-kys/sunucu
docker compose up -d --no-deps api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
docker compose logs --tail 30 api | grep -E "015_|migration|API calisiyor|HATA"
docker compose exec -T db psql -U iso -d iso_db -Atc "SELECT count(*) FROM information_schema.columns WHERE table_name='urun' AND column_name='numune_boyu'"
```
Beklenen:
- `api` ve `web` `Up ...` durumunda; api biraz sonra `healthy` olur. `db` ve `yedek` eski süreleriyle çalışmaya devam eder.
- Logda `-> 015_numune_boyu_kaldir.sql ... tamam`, `1 migration uygulandi.` ve `API calisiyor` var, `HATA` yok.
- Son komutun çıktısı `0` (kolon kalktı).

### 7. Ekranda kontrol (TARAYICIDA, Cmd + Shift + R ile yenileyin)
- **Üretim → Toplar ve kesim:** "Numune bekliyor" durumundaki bir topu açın (ör. FG-2612-0002) ve "1 · Şahit numune"ye basın.
  - "Kesilen numune boyu (m)" kutusu boş gelir, kaydet düğmesi soluktur.
  - `0,8` yazın. Altta "Top 5 m − numune 0,8 m = kesime kalan **4,2** m" görünür, düğme açılır.
  - `5` yazın (topun tamamı). Turuncu "kesime metre kalmalı" uyarısı çıkar, düğme kapanır.
  - Kaydederseniz gerçek kayıt oluşur; sistem kuralı gereği kayıtlar silinmez. Bunu demo topunda yapın. Kaydedince:
    - Bildirim: "Şahit numune NM-… alındı (0,8 m). Topta kalan: 4,2 m"
    - Numune etiketi
    - "Kim ne yaptı"da "Numune alındı 0,8 m"
    - Miktar dengesi ✓
    - Ardından "2 · Kesim (metraj)" penceresinde "Top … − numune 0,8 = kesilecek …"
- **Kalite → KYS → Numune arşivi:** yeni numune 0,8 m görünür.
- **Ürün Hikâyesi:** numune barkodunu okutun; "Şahit numune alındı: 0,8 m".
- **Ayarlar → Tanımlar → Ürünler:** "Numune boyu" sütunu yok. "Yeni ürün" ve "Düzenle" pencerelerinde de yok; Kesim boyu yerinde.
- **Ayarlar → Firma:** "Şahit numune alınmadan top kesilemez" açıklaması: "Kesilen boyu numuneyi alan kişi yazar…".

### 8. GitHub'ı eşitle (SUNUCUDA, yalnızca beğendiyseniz)
```
cd /opt/iso-kys && git add -A && git commit -m "Sahit numune: kesilen boyu kisi yazar, urun numune boyu kaldirildi" && git push
```
Beklenen: `main -> main` ile biten satır.

---

## Geri alma (beğenmezseniz)

Eski sürüm ürün tablosunda `numune_boyu` kolonunu arar. Bu yüzden eski ekranlara dönmeden önce kolon geri eklenir; adımlar **birlikte ve bu sırayla** çalıştırılır.
- Yeni sürümde alınan numuneler (ör. 0,8 m) olduğu gibi kalır ve eski sürümde de doğru görünür.
- Ürünlerin numune boyu 1 olur. Eski sürüm boş değeri de 1 m sayıyordu, davranış aynıdır.

**a) Veritabanını ve ekranları geri al** (SUNUCUDA, 1–2 dakika):
```
cd /opt/iso-kys/sunucu
docker compose stop api
docker compose exec -T yedek psql -v ON_ERROR_STOP=1 < geri-al-015.sql && echo "VERITABANI GERI ALINDI"
docker tag iso-kys-api:numune-oncesi iso-kys-api:latest
docker tag iso-kys-web:numune-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
```
Beklenen çıktı:
- `BEGIN`, `ALTER TABLE`, `DELETE 1`, `COMMIT`
- `VERITABANI GERI ALINDI`
- `api` ve `web` `Up`

Cmd + Shift + R sonrası numune penceresinde boy kutusu kalkar, Ürünler'de "Numune boyu" sütunu geri gelir.

**b) Kodu geri al** (a'dan SONRA; çünkü `geri-al-015.sql` bu adımda silinir):
```
cd /opt/iso-kys && git apply -R iso-kys-numune-boyu.patch && echo "KOD GERI ALINDI"
git status --short | wc -l
```
Beklenen: `KOD GERI ALINDI`, ardından `1`. Kalan tek satır patch dosyasının kendisidir (`?? iso-kys-numune-boyu.patch`). Bu, 2. adımdaki `kod_durumu_numune_*.txt` dosyasının boş olmasıyla uyumludur.

**c) En son çare: veritabanını kurulum öncesine döndür.** Kurulumdan sonra girilen HER kayıt gider. Normalde gerekmez.
```
cd /opt/iso-kys/sunucu
YEDEK=$(ls -t yedekler/numune_oncesi_*.dump | head -1); echo $YEDEK
docker compose stop api
docker compose exec -T yedek pg_restore --clean --if-exists --no-owner -d iso_db /$YEDEK
docker compose up -d --no-deps api
```
