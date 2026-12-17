# Karantina kararları: geri alma, parçalara ayırma, etiketler (17 Aralık 2026)

Patch: `iso-kys-karantina-karar.patch` (GitHub `f0ba42cc` = sunucu kodu üzerine). Veritabanı yapısı DEĞİŞMEZ (yeni tablo / kolon / migrasyon yok).

## Ne değişiyor?

**F-04 Karantina / Red**
1. **Kararı değiştir:** Karar verilmiş satırda (ve karar penceresinde) "Kararı değiştir". Gerekçe zorunlu, yalnız kalite. Önce neyin etkileneceğini gösterir, sonra karar geri alınır ve parça yeniden "Karar bekliyor" olur. Hiçbir kayıt silinmez.
   - Hurda: hurda kaydı kalır, yanına eksi kayıt eklenir (fire / KPI kendiliğinden düzelir).
   - Olumlu / şartlı: yeni FG numarası **iptal** olur, bir daha kullanılmaz. Etiketi basıldıysa parçadan sökülür, parçadaki KR etiketi yeniden geçerli olur. Yalnızca yeni parça kullanılmadıysa (serbest / depoda, sevkiyata okutulmamış, kesilmemiş, bloke değil) yapılabilir; değilse nedeni yazılır.
   - Parçalara ayırma: alt parçaların hiçbirinde karar yoksa alt numaralar iptal olur, metre ana kayda döner.
   - Top (metraj karantinası): kesilmediyse top tekrar karantinaya döner.
2. **Parçalara ayır:** "5 m'nin 2 m'si olumlu, 3 m'si hurda". Toplam, karantina miktarına eşit olmalı. Her parça `KR-…-01`, `-02` alt numarasını alır ve kendi kararını alır. Karar boş bırakılan parça karantinada kalır (yeni KR etiketi basılır).
3. Top bitmemişse Olumlu / Şartlı kabul pasif görünür ("Top bitince açılır").

**Etiketler**
4. Karardan çıkan yeni etiket karar anında "basıldı" sayılmaz; gerçekten basılınca kaydedilir. Basılmadıysa F-04'te "Yeni etiketi bas", Üretim Emri satırında "Etiket bas" çıkar.
5. Üretim Emri → satırın altı: karantina satırının altında alt parçalar ve yeni parça girintili görünür. Karar verilmiş karantinada "Yeniden bas" kapalı (yanlışlıkla KARANTİNA etiketi basılmasın). İptal numara "Geçersiz: sökün" yazar ve basılamaz.
6. Şartlı kabul parçanın etiketinde `ŞARTLI KABUL (KR-…)` satırı. Alt karantina parçasının etiketinde `Bölündüğü kayıt: KR-…`.

**Sayılar:** "Karantinaya ayrılan metre" her yerde ana kayıttan sayılır (alt parçalar ikinci kez sayılmaz): Üretim Emri sayaçları, iş emri dengesi, lot dengesi, Genel Bakış, KPI, Makineler, F-04 genel toplamı. Ürün Hikâyesi ve akış diyagramı bölmeyi ve geri almayı gösterir.

**Test:** `backend/scripts/karantina-testi.js` (142 kontrol). Eski testler aynen geçer: akış 452, terminal işlem 118, terminal yazılım 64, terminal sözleşme 87, demo 15/15.

## Kurulum, test, canlıya alma, geri alma

Tümü sırayla. Her adımın beklenen çıktısı yazılı; beklenmeyen bir şey çıkarsa durun.

### 1. Patch'i gönder (MAC'TE)
```
scp ~/Downloads/iso-kys-karantina-karar.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: `100%` ile biten satır.

### 2. Yedekler (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/karantina_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/karantina_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_karantina_$ZAMAN.txt && git log -1 --format=%h && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:karantina-oncesi && docker tag iso-kys-web:latest iso-kys-web:karantina-oncesi && echo "IMAJ YEDEGI TAMAM"
```
Beklenen: tarih, `VERITABANI YEDEGI TAMAM`, `f0ba42cc`, `KOD DURUMU KAYDEDILDI`, `IMAJ YEDEGI TAMAM`.

### 3. Patch'i uygula (SUNUCUDA)
```
cd /opt/iso-kys
git apply --check iso-kys-karantina-karar.patch && echo "PATCH UYGULANABILIR"
```
Beklenen: `PATCH UYGULANABILIR`. Hata çıkarsa durun, çıktıyı gönderin. Çıktıysa:
```
git apply iso-kys-karantina-karar.patch && echo "PATCH UYGULANDI"
```

### 4. Derle (SUNUCUDA, birkaç dakika). Canlı sistem bu adımda DEĞİŞMEZ.
```
cd /opt/iso-kys/sunucu
docker compose build api web
```
Beklenen: sonda `iso-kys-api Built` ve `iso-kys-web Built`, kırmızı `ERROR` yok.

### 5. Test: canlıdan ayrı, geçici veritabanında (SUNUCUDA)
Geçici iki konteyner açılır (`iso-kys-test-db`, `iso-kys-test-api`), kendi ağlarında; dışarıya port açılmaz, canlı veritabanına dokunmaz.
```
cd /opt/iso-kys/sunucu
docker network create iso-kys-test-ag
docker run -d --name iso-kys-test-db --network iso-kys-test-ag -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=test1234 -e POSTGRES_DB=iso_db -e TZ=Europe/Istanbul postgres:16-alpine -c timezone=Europe/Istanbul
docker run -d --name iso-kys-test-api --network iso-kys-test-ag -e NODE_ENV=test -e TZ=Europe/Istanbul -e DATABASE_URL=postgres://iso:test1234@iso-kys-test-db:5432/iso_db -e JWT_SECRET=gecici-test-anahtari-yalnizca-deneme-0123456789 iso-kys-api:latest sh -c "until node src/db/migrate.js --sifirla; do sleep 3; done && node src/db/seed.js && exec node src/server.js"
sleep 30; docker logs --tail 3 iso-kys-test-api
```
Beklenen: son satırda `API calisiyor: ...`. (Görmezseniz 20 sn bekleyip son komutu tekrar çalıştırın.)

Testler (her biri boş veritabanıyla başlar):
```
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/karantina-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/akis-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/terminal-islem-testi.js" | grep SONUC
docker exec iso-kys-test-api sh -c "node scripts/demo-sifirla.js --evet" | grep Matematik
```
Beklenen: `Sonuc: 142 basarili, 0 basarisiz` · `Sonuc: 452 basarili, 0 basarisiz` · `SONUC: 118 gecti, 0 kaldi` · `Matematik kontrolleri: 15 / 15 dogru`.

Geçici konteynerleri sil (yalnızca bu üç isim):
```
docker rm -f -v iso-kys-test-api iso-kys-test-db && docker network rm iso-kys-test-ag && echo "TEST ORTAMI SILINDI"
```
Test geçmediyse canlıya almayın: "Kodu geri al" adımını çalıştırıp çıktıyı gönderin.

### 6. Canlıya al (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
docker compose up -d --no-deps api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
docker compose logs --tail 20 api | grep -E "API calisiyor|HATA"
```
Beklenen: `api` ve `web` `Up ...` (api birazdan `healthy`); `db` ve `yedek` eski süreleriyle. Logda `API calisiyor`, `HATA` yok.

### 7. Ekranda (TARAYICIDA, Cmd + Shift + R)
- F-04: karar verilmiş satırlarda "Kararı değiştir", karar bekleyende "Karar ver" → "Parçalara ayır".
- Üretim Emri → bir iş emrinin "Top · KR" düğmesi: karantinanın altında yeni parça / alt parçalar.
- Ürün Hikâyesi → topun "Kısaca ne oldu?" ve akış diyagramı.

### 8. GitHub'ı eşitle (SUNUCUDA, beğendiyseniz)
```
cd /opt/iso-kys && git add -A && git commit -m "Karantina: karar geri alma, parcalara ayirma, etiketler" && git push
```

## Geri alma (beğenmezseniz)

**a) Eski ekranlara dön (hızlı):**
```
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:karantina-oncesi iso-kys-api:latest
docker tag iso-kys-web:karantina-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
**b) Kodu geri al** (GitHub'a gönderilmediyse):
```
cd /opt/iso-kys && git apply -R iso-kys-karantina-karar.patch && echo "KOD GERI ALINDI"
```
**c) Veri** (yalnızca yeni sürümde "Parçalara ayır" kullanıldıysa gerekir; eski sürüm alt parçaları iki kez sayar). Ya demo verisini yenileyin (kullanıcılar korunur):
```
bash /opt/iso-kys/sunucu/demo-sifirla.sh --evet
```
ya da veritabanını kurulum öncesine döndürün (kurulumdan sonra girilen HER kayıt gider):
```
cd /opt/iso-kys/sunucu
YEDEK=$(ls -t yedekler/karantina_oncesi_*.dump | head -1); echo $YEDEK
docker compose stop api
docker compose exec -T yedek pg_restore --clean --if-exists --no-owner -d iso_db /$YEDEK
docker compose up -d --no-deps api
```
