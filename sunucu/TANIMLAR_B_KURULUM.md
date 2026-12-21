# Tanımlar, Paket B: çok hammaddeli, sürümlü reçete + iş emrine özel reçete (17 Aralık 2026)

Patch: `iso-kys-tanimlar-b.patch` (Paket A'nın üzerine). **Önce Paket A GitHub'a gönderilmiş olmalı** (A kurulumunun 8. adımı).
Veritabanına 1 migrasyon eklenir: `013_recete_surum.sql` (yalnızca YENİ tablolar ve iş emrine 4 boş kolon; eski `recete` tablosu silinmez, değiştirilmez).

## Ne değişiyor?

1. **Tanımlar → Reçeteler** yeni ekran: her ürün tek satır. Bir ürüne 1, 2, 3, 4... hammadde, her biri kendi gramajıyla.
   - İki giriş yolu: **Gram / m** (her satıra gram) ya da **Yüzde** (toplam gram + her hammaddenin payı; toplam %100 olmalı, gramlar hesaplanır).
   - Satır ekle / çıkar; oran (%) ve 1000 m için kg canlı hesaplanır.
   - **Fire payı isteğe bağlı**: işaretlenirse oran da yazılır (ör. %3). Yalnızca hammadde *ihtiyacını* büyütür; miktar dengesini (beklenen metre) değiştirmez.
   - Her kayıt yeni **sürüm** olur (Rev 1, 2, 3...). Eskisi silinmez, **Geçmiş**'te görünür. Receteden hammadde çıkarmak artık mümkün (yeni sürümde o satır olmaz).
   - Değişiklikte gerekçe zorunlu; kim / ne zaman değişiklik izine yazılır. Değiştirme yalnızca yönetici.
2. **İş emri kendi reçetesini taşır:** açılırken ürünün geçerli reçetesi iş emrine kopyalanır. Reçete sonradan değişse de açık ve eski işler kendi reçetesiyle hesaplanır (denge bozulmaz).
3. **Yeni iş emri:** ürün seçince reçete tablosu ve hammadde ihtiyacı (fire dahil) görünür. **"Bu iş için değiştir"** ile yalnızca bu iş için hammadde / gram / fire değiştirilebilir → "Bu işe özel" olur, gerekçe zorunlu. "Standarda dön" ile geri.
4. **İş emri ayrıntısı:** sağda "Reçete" kutusu. Başlamamış işte şef **Değiştir** diyebilir; onaylıysa onay sıfırlanır.
5. Bobin okutma kontrolü (reçete dışı malzeme), miktar dengesi, makara ağırlık kontrolü, hammadde lot bakiyesi ve el terminali (hammadde adımı, gereken kg) **iş emrinin reçetesini** kullanır. El terminali sözleşmesi değişmedi.
6. Demo sıfırlama: örnek ürünlerin reçetesi Tanımlar'dan değiştirildiyse (Rev 2+) bunu gerçek tanım sayar ve durur.

**Test (yerelde):** reçete 88 (yeni), akış 449, karantina 142, terminal işlem 118, terminal yazılım 64, terminal sözleşme 87, demo 15/15. Eski sürümle yüklenmiş demo verisine migrasyon uygulandı: bütün iş emirleri, dengeler, lot bakiyeleri, ürün hikâyeleri ve KPI birebir aynı çıktı. Geri alma SQL'i de denendi: eski program aynı sonuçları verdi.

## 0. Ön kontrol: Paket A GitHub'da mı? (SUNUCUDA)
```
cd /opt/iso-kys && git status --short && git log -1 --format='%h %s'
```
Beklenen: `git status` **boş**, son commit "Tanimlar A: ...". Satır çıkarsa önce A'nın 8. adımı:
```
cd /opt/iso-kys && git add -A && git commit -m "Tanimlar A: aciklamalar, urun is emrinde secilir" && git push
```

## 1. Patch'i gönder (MAC'TE)
```
scp ~/Downloads/iso-kys-tanimlar-b.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: `100%` ile biten satır.

## 2. Yedekler (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/tanimlar_b_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/tanimlar_b_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
docker tag iso-kys-api:latest iso-kys-api:tanimlar-b-oncesi && docker tag iso-kys-web:latest iso-kys-web:tanimlar-b-oncesi && echo "IMAJ YEDEGI TAMAM"
```
Beklenen: tarih, `VERITABANI YEDEGI TAMAM`, `IMAJ YEDEGI TAMAM`. **Aynı terminal penceresinde devam edin** (5. adım `$ZAMAN`'ı kullanır).

## 3. Patch'i uygula (SUNUCUDA)
```
cd /opt/iso-kys
git apply --check iso-kys-tanimlar-b.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-tanimlar-b.patch && echo "PATCH UYGULANDI"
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
docker run -d --name iso-kys-test-db --network iso-kys-test-ag -v /opt/iso-kys/sunucu/yedekler:/yedekler:ro -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=test1234 -e POSTGRES_DB=iso_db -e TZ=Europe/Istanbul postgres:16-alpine -c timezone=Europe/Istanbul
docker run -d --name iso-kys-test-api --network iso-kys-test-ag -e NODE_ENV=test -e TZ=Europe/Istanbul -e DATABASE_URL=postgres://iso:test1234@iso-kys-test-db:5432/iso_db -e JWT_SECRET=gecici-test-anahtari-yalnizca-deneme-0123456789 iso-kys-api:latest sh -c "until node src/db/migrate.js --sifirla; do sleep 3; done && node src/db/seed.js && exec node src/server.js"
sleep 30; docker logs --tail 1 iso-kys-test-api
```
Beklenen: `API calisiyor: ...`

**a) Testler** (her satır boş veritabanıyla başlar; birkaç dakika sürer):
```
S="node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null &&"
docker exec iso-kys-test-api sh -c "$S node scripts/recete-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "$S node scripts/akis-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "$S node scripts/karantina-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "$S node scripts/terminal-islem-testi.js" | grep SONUC
docker exec iso-kys-test-api sh -c "$S node scripts/demo-sifirla.js --evet" | grep Matematik
```
Beklenen: `Sonuc: 88 basarili, 0 basarisiz` · `Sonuc: 449 basarili, 0 basarisiz` · `Sonuc: 142 basarili, 0 basarisiz` · `SONUC: 118 gecti, 0 kaldi` · `Matematik kontrolleri: 15 / 15 dogru`.

**b) Gerçek verinin KOPYASIYLA migrasyon denemesi** (2. adımdaki yedek test veritabanına açılır; canlıya dokunulmaz):
```
docker exec iso-kys-test-db psql -U iso -d iso_db -q -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
docker exec iso-kys-test-db pg_restore -U iso -d iso_db --no-owner /yedekler/tanimlar_b_oncesi_$ZAMAN.dump && echo "KOPYA YUKLENDI"
docker exec iso-kys-test-api node src/db/migrate.js
docker exec iso-kys-test-db psql -U iso -d iso_db -c "SELECT (SELECT count(*) FROM recete) AS eski_satir, (SELECT count(*) FROM recete_kalem) AS yeni_satir, (SELECT count(DISTINCT urun_id) FROM recete) AS eski_urun, (SELECT count(*) FROM recete_surum) AS surum, (SELECT count(*) FROM is_emri WHERE urun_id IN (SELECT urun_id FROM recete)) AS receteli_is_emri, (SELECT count(DISTINCT is_emri_id) FROM is_emri_recete) AS kopyalanan_is_emri, (SELECT count(*) FROM is_emri ie JOIN recete r ON r.urun_id = ie.urun_id LEFT JOIN is_emri_recete x ON x.is_emri_id = ie.id AND x.malzeme_id = r.malzeme_id AND x.gram_metre = r.gram_metre WHERE x.id IS NULL) AS tutmayan;"
```
Beklenen: `KOPYA YUKLENDI`, `-> 013_recete_surum.sql ... tamam`, tabloda **eski_satir = yeni_satir**, **eski_urun = surum**, **receteli_is_emri = kopyalanan_is_emri**, **tutmayan = 0**. (Sizdeki gerçek veriyle örneğin UNP-07: 2 satır, 1 sürüm; IE-2612-0004 kopyalanmış olmalı.)

**c) Test ortamını sil:**
```
docker rm -f -v iso-kys-test-api iso-kys-test-db && docker network rm iso-kys-test-ag && echo "TEST ORTAMI SILINDI"
```
Biri tutmazsa canlıya almayın; çıktıyı gönderin (kodu geri almak için aşağıdaki **Kod** satırı yeter; canlı değişmedi).

## 6. Canlıya al (SUNUCUDA)
API açılırken migrasyon kendiliğinden çalışır (013).
```
cd /opt/iso-kys/sunucu
docker compose up -d --no-deps api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
docker compose logs --tail 30 api | grep -E "013|migration|API calisiyor|HATA"
```
Beklenen: `api` / `web` `Up`, `db` / `yedek` eski süreleriyle; `-> 013_recete_surum.sql ... tamam`, `1 migration uygulandi.`, `API calisiyor`, `HATA` yok.

## 7. Ekranda (TARAYICIDA, Cmd + Shift + R)
- Tanımlar → **Reçeteler**: UNP-07 satırında iki hammadde (0,19 + 18,81 g/m), "Rev 1 · aktarıldı". **Değiştir** → Yüzde'ye geçin: %1 + %99, toplam 19 g/m görünmeli. Kaydetmeden **Vazgeç**.
- Üretim Emri → IE-2612-0004 → sağda **Reçete** kutusu: aynı iki hammadde, 10.000 m için 1,9 + 188,1 kg.
- Üretim Emri → Yeni Kayıt: ürün seçince reçete tablosu ve ihtiyaç; **Bu iş için değiştir**. (Denemek isterseniz kaydetmeyin ya da sonra iptal edin.)

## 8. Beğendiyseniz GitHub (SUNUCUDA)
```
cd /opt/iso-kys && git add -A && git status --short && git commit -m "Tanimlar B: surumlu cok hammaddeli recete, is emri recetesi, fire payi" && git push
```

## Geri alma
**Hızlı (yalnızca ekranlar, birkaç saniye):** Eski program eski `recete` tablosunu kullanır (Rev 1'deki hali). Yeni ekranda girilen Rev 2+ eski programda görünmez.
```
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:tanimlar-b-oncesi iso-kys-api:latest
docker tag iso-kys-web:tanimlar-b-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
**Tam (kod + veritabanı)** — B'yi ileride yeniden kuracaksanız bunu yapın (yeniden kurulumda kopyalar o günkü haliyle tekrar alınır). SQL komutu kod geri alınmadan ÖNCE çalışır (`geri-al-013.sql` bu patch'le geldi). Silinenler: yeni ekranda girilen reçete sürümleri ve iş emirlerinin reçete kopyaları. Eski `recete` tablosu ve diğer bütün kayıtlar olduğu gibi kalır.
```
cd /opt/iso-kys/sunucu
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/tanimlar_b_geri_alma_oncesi_$(date +%Y%m%d_%H%M).dump" && echo "SU ANKI DURUM YEDEKLENDI"
docker compose stop api
docker compose exec -T yedek psql -v ON_ERROR_STOP=1 < geri-al-013.sql && echo "VERITABANI GERI ALINDI"
cd /opt/iso-kys && git apply -R iso-kys-tanimlar-b.patch && echo "KOD GERI ALINDI"
cd sunucu
docker tag iso-kys-api:tanimlar-b-oncesi iso-kys-api:latest
docker tag iso-kys-web:tanimlar-b-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
GitHub'a gönderdiyseniz kod için `git apply -R` yerine `git revert HEAD` + `git push` kullanılır.
