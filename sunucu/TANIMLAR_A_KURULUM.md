# Tanımlar, Paket A: açıklamalar + ürün iş emrinde seçilir (17 Aralık 2026)

Patch: `iso-kys-tanimlar-a.patch` (GitHub `79de7eb3` = sunucu kodu üzerine). Veritabanı yapısı DEĞİŞMEZ (migrasyon yok).

## Ne değişiyor?

1. **Açıklamalar (Tanımlar'ın bütün sekmeleri, Kullanıcılar, Firma ayarları):** Sütun başlıklarında ve form etiketlerinde küçük "?" var; üzerine gelince (dokunmatik ekranda dokununca) açıklama çıkar. Seçenekli değerlerin (ör. "Süreye göre") altı noktalı; üzerine gelince o seçeneğin anlamı çıkar. Formlardaki sürekli görünen küçük yazılar "?" içine taşındı. Terminaller sekmesine dokunulmadı.
2. **Ürün makineye bağlı değil:** Her ürün her makinede üretilebilir; ürün **Üretim Emri → Yeni**'de makineyle birlikte seçilir. Seçince reçeteye göre hammadde ihtiyacı (kg) hemen görünür; reçetesi yoksa uyarı çıkar.
   - Tanımlar → Makineler: "Ürettiği ürün" sütunu ve alanı kalktı.
   - Makineler ekranı: "Ürünü değiştir" kalktı; makine kartında "Şu an üretilen" (çalışan işin ürünü).
   - Ürün kartı eksikse (reçete, ilk parça / metraj kontrol planı; makine cinsi proses ölçümü istiyorsa proses planı) iş emri açılmaz (kural aynı).
   - Başlamamış iş emrinin ürünü ve makinesi değiştirilebilir; değişirse onay sıfırlanır.
   - Açılmış / biten iş emirleri kendi ürünleriyle kalır. Makinedeki eski ürün bilgisi veritabanında duruyor (kullanılmıyor), geri dönüş için.
   - El terminali etkilenmez (ürünü iş emrinden okuyor).

**Test:** akış 449 (makine–ürün kontrolleri yeni kurala çevrildi), karantina 142, terminal işlem 118, terminal yazılım 64, terminal sözleşme 87, demo 15/15.

## 1. Patch'i gönder (MAC'TE)
```
scp ~/Downloads/iso-kys-tanimlar-a.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: `100%` ile biten satır.

## 2. Yedekler (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/tanimlar_a_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/tanimlar_a_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short && git log -1 --format=%h && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:tanimlar-a-oncesi && docker tag iso-kys-web:latest iso-kys-web:tanimlar-a-oncesi && echo "IMAJ YEDEGI TAMAM"
```
Beklenen: tarih, `VERITABANI YEDEGI TAMAM`, (boş `git status`), `79de7eb3`, `KOD DURUMU KAYDEDILDI`, `IMAJ YEDEGI TAMAM`.

## 3. Patch'i uygula (SUNUCUDA)
```
cd /opt/iso-kys
git apply --check iso-kys-tanimlar-a.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-tanimlar-a.patch && echo "PATCH UYGULANDI"
```

## 4. Derle (SUNUCUDA). Canlı bu adımda değişmez.
```
cd /opt/iso-kys/sunucu
docker compose build api web
```
Beklenen: `Image iso-kys-api Built`, `Image iso-kys-web Built`.

## 5. Test: canlıdan ayrı geçici veritabanında (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
docker network create iso-kys-test-ag
docker run -d --name iso-kys-test-db --network iso-kys-test-ag -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=test1234 -e POSTGRES_DB=iso_db -e TZ=Europe/Istanbul postgres:16-alpine -c timezone=Europe/Istanbul
docker run -d --name iso-kys-test-api --network iso-kys-test-ag -e NODE_ENV=test -e TZ=Europe/Istanbul -e DATABASE_URL=postgres://iso:test1234@iso-kys-test-db:5432/iso_db -e JWT_SECRET=gecici-test-anahtari-yalnizca-deneme-0123456789 iso-kys-api:latest sh -c "until node src/db/migrate.js --sifirla; do sleep 3; done && node src/db/seed.js && exec node src/server.js"
sleep 30; docker logs --tail 1 iso-kys-test-api
```
Beklenen: `API calisiyor: ...`

Testler (her satır boş veritabanıyla başlar; birkaç dakika sürer):
```
S="node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null &&"
docker exec iso-kys-test-api sh -c "$S node scripts/akis-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "$S node scripts/karantina-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "$S node scripts/terminal-islem-testi.js" | grep SONUC
docker exec iso-kys-test-api sh -c "$S node scripts/demo-sifirla.js --evet" | grep Matematik
docker rm -f -v iso-kys-test-api iso-kys-test-db && docker network rm iso-kys-test-ag && echo "TEST ORTAMI SILINDI"
```
Beklenen: `Sonuc: 449 basarili, 0 basarisiz` · `Sonuc: 142 basarili, 0 basarisiz` · `SONUC: 118 gecti, 0 kaldi` · `Matematik kontrolleri: 15 / 15 dogru` · `TEST ORTAMI SILINDI`.
Biri tutmazsa canlıya almayın; çıktıyı gönderin (geri almak için aşağıdaki **b** adımı).

## 6. Canlıya al (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
docker compose up -d --no-deps api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
docker compose logs --tail 20 api | grep -E "API calisiyor|HATA"
```
Beklenen: `api` / `web` `Up`, `db` / `yedek` eski süreleriyle; `API calisiyor`, `HATA` yok.

## 7. Ekranda (TARAYICIDA, Cmd + Shift + R)
- Tanımlar → Makine cinsleri: başlıklardaki "?" ve "Süreye göre" yazısının üzerine gelin.
- Tanımlar → Makineler: "Ürettiği ürün" sütunu yok.
- Üretim Emri → Yeni Kayıt: makine + ürün seçimi, hammadde ihtiyacı.
- Makineler → bir makine: "Şu an üretilen".

## 8. Beğendiyseniz GitHub (SUNUCUDA)
```
cd /opt/iso-kys && git add -A && git status --short && git commit -m "Tanimlar A: aciklamalar, urun is emrinde secilir" && git push
```

## Geri alma
**a) Eski ekranlar:**
```
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:tanimlar-a-oncesi iso-kys-api:latest
docker tag iso-kys-web:tanimlar-a-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
**b) Kod** (GitHub'a gönderilmediyse):
```
cd /opt/iso-kys && git apply -R iso-kys-tanimlar-a.patch && echo "KOD GERI ALINDI"
```
Veritabanı yapısı değişmediği için veri geri alma gerekmez. Eski sürümde iş emri yine makinedeki eski ürünle açılır; yeni sürümde açılmış iş emirleri kendi ürünleriyle kalır.
