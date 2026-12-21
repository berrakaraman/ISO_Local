# Depo Paket 1 (18 Aralık 2026)

Patch: `iso-kys-depo-paket1.patch`. Sunucudaki bugünkü kodun üzerine hazırlandı: `79de7eb3` + Tanımlar A/B + Depo Görünümü (hepsi commitlenmemiş).
**Veritabanına ekleme yapar** (migrasyon `014`, API açılırken kendiliğinden çalışır). Eski tablolardaki kayıtlara dokunmaz; yalnızca yeni tablo ve boş kolon ekler.

## Ne değişiyor?

**Menü:** DEPO başlığında tek bir **Depo** kalır. İçinde 4 sekme var:
- **Görünüm:** eski Depo Görünümü (3D). Lotta ataç = belgesi var; palet ve teslimat numarasıyla da aranır.
- **Mal kabul:** eski F-01 listesi. **Yeni mal kabul** bir teslimatı (irsaliyeyi) tek seferde girer:
  - Bir teslimatta birden çok kalem (hammadde) olabilir. Her kalem ayrı lot olur ve kalite her kalemi ayrı onaylar.
  - Her kalem için 3 giriş şekli var:
    - **Tek tek paket:** her bobine, çuvala ya da koliye bir etiket.
    - **Palet üzerinde paketler:** palete bir etiket, her pakete bir etiket.
    - **Palet bütün halinde:** tek parça, tek etiket.
  - Kayıttan sonra etiketler bir seferde basılır: hepsi, yalnızca paletler ya da yalnızca paketler.
- **Hareketler:** eski Depo İşlemleri. Yeni ilk sekmesi **İş emri hazırlığı**.
- **Belgeler:** fatura, irsaliye, analiz sertifikası ve diğer belgeler. Her dosya türü kabul edilir, dosya başına en fazla 20 MB. Belge teslimata ya da lota bağlanır ve lotun sayfasından açılır. Belge silinmez, gerekçeyle iptal edilir.
- Eski adresler çalışmaya devam eder: `/tablo/hammadde` ve `/depo-gorunumu` yeni sekmelere yönlenir.

**Yeni iş akışı:**
1. **Şef iş emri açar.** Ürün ve metraj girilince reçeteye göre gereken hammadde hesaplanır ve depoda kullanılabilir olanla karşılaştırılır.
   - Kullanılabilir = kalitenin kabul ettiği, depoda duran, bloke olmayan malzeme, eksi başka açık işlere ayrılan miktar.
   - Yetmiyorsa ekranda kırmızı tablo çıkar ve **iş emri açılmaz**.
2. **Depocu hazırlar.** Depo → Hareketler → İş emri hazırlığı ekranında her iş için gereken, hazırlanan ve kalan miktar görünür. Ekran hangi raftan alınacağını önerir (önce en eski lot).
   - Depocu barkodu okutur, miktarı yazar ve **Hazırla**'ya basar.
   - Malzeme depodan düşer ve o işe ayrılır.
3. **Operatör yükler.** Barkodu okutup makineye yükler; web'de de, el terminalinde de aynı kural geçerlidir.
   - Depocu hazırlamadıysa yükleyemez. Ekranda **"DEPO HAZIRLAMADI"** yazar.
   - Malzeme başka bir işe hazırlandıysa yükleyemez. Ekranda **"BAŞKA İŞE AYRILDI"** yazar.

**İki yeni kural (canlıda AÇIK gelir).** Tanımlar → Firma ayarları'ndan kapatılabilir:
- *İş emri açarken stok kontrolü*
- *Makineye yüklemeden önce depo hazırlığı zorunlu*

Dikkat: kural açılınca, makinesine henüz bobin takılmamış açık iş emirleri için de önce depo hazırlığı gerekir. Makinede zaten takılı olan bobinler etkilenmez.

**Arka taraf.**
- Yeni tablolar: `teslimat`, `palet`, `belge`, `belge_dosya`, `is_emri_hazirlik`.
- Yeni boş kolonlar: `lot.teslimat_id` ve `birim.palet_id`.
- Belgeler veritabanında saklanır. Bu yüzden gece yedeğine girerler ve yedek dosyası belge boyutu kadar büyür.

**Dokunulmayanlar:** mevcut kayıtlar, Makineler, Ürün Hikâyesi, Kalite ve Sevkiyat ekranları. Demo yükleme sırasında iki kural geçici olarak kapanır, sonra eski haline döner.

**Test:** `depo-testi.js` 124 kontrol yapar. Eski testler aynen geçer: akış 449, karantina 142, terminal işlem 118, reçete 88, demo 15/15.

---

## Kurulum, test, canlıya alma, geri alma

Adımları sırayla çalıştırın. Her adımın beklenen çıktısı yazılı; beklenmeyen bir şey çıkarsa durun ve çıktıyı gönderin.
Komutlar yalnızca `/opt/iso-kys` ve `/opt/iso-kys/sunucu` içinde çalışır. Başka projelere dokunmaz.

### 1. Patch'i gönder (MAC'TE, yeni bir Terminal penceresinde)
```
scp ~/Downloads/iso-kys-depo-paket1.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: `100%` ile biten satır.

### 2. Yedekler (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/depo1_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/depo1_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_depo1_$ZAMAN.txt && git diff > sunucu/yedekler/kod_farki_depo1_$ZAMAN.patch && git log -1 --format=%h && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:depo1-oncesi && docker tag iso-kys-web:latest iso-kys-web:depo1-oncesi && echo "IMAJ YEDEGI TAMAM"
```
Beklenen, sırayla:
- tarih
- `VERITABANI YEDEGI TAMAM`
- `79de7eb3`
- `KOD DURUMU KAYDEDILDI`
- `IMAJ YEDEGI TAMAM`

### 3. Patch'i uygula (SUNUCUDA)
```
cd /opt/iso-kys
git apply --check iso-kys-depo-paket1.patch && echo "PATCH UYGULANABILIR"
```
Beklenen: `PATCH UYGULANABILIR`. Hata çıkarsa durun ve çıktıyı gönderin. Çıktıysa:
```
git apply iso-kys-depo-paket1.patch && echo "PATCH UYGULANDI"
```

### 4. Derle (SUNUCUDA, birkaç dakika). Canlı sistem bu adımda DEĞİŞMEZ.
```
cd /opt/iso-kys/sunucu
docker compose build api web
```
Beklenen: sonda `iso-kys-api Built` ve `iso-kys-web Built` görünür, kırmızı `ERROR` olmaz.

### 5. Test: canlıdan ayrı, geçici veritabanında (SUNUCUDA)
İki geçici konteyner açılır: `iso-kys-test-db` ve `iso-kys-test-api`.
- Kendi ağlarında çalışırlar ve dışarıya port açmazlar.
- Canlı veritabanına dokunmazlar.
```
cd /opt/iso-kys/sunucu
docker network create iso-kys-test-ag
docker run -d --name iso-kys-test-db --network iso-kys-test-ag -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=test1234 -e POSTGRES_DB=iso_db -e TZ=Europe/Istanbul postgres:16-alpine -c timezone=Europe/Istanbul
docker run -d --name iso-kys-test-api --network iso-kys-test-ag -e NODE_ENV=test -e TZ=Europe/Istanbul -e DATABASE_URL=postgres://iso:test1234@iso-kys-test-db:5432/iso_db -e JWT_SECRET=gecici-test-anahtari-yalnizca-deneme-0123456789 iso-kys-api:latest sh -c "until node src/db/migrate.js --sifirla; do sleep 3; done && node src/db/seed.js && exec node src/server.js"
sleep 30; docker logs --tail 3 iso-kys-test-api
```
Beklenen: son satırda `API calisiyor: ...`. Görmezseniz 20 saniye bekleyip son komutu tekrar çalıştırın.

Testler. Her satır veritabanını sıfırlayıp boş haliyle başlar; demo satırı da öyle:
```
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/depo-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/akis-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/karantina-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/terminal-islem-testi.js" | grep SONUC
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/recete-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/demo-sifirla.js --evet" | grep Matematik
```
Beklenen, sırayla:
- `Sonuc: 124 basarili, 0 basarisiz`
- `Sonuc: 449 basarili, 0 basarisiz`
- `Sonuc: 142 basarili, 0 basarisiz`
- `SONUC: 118 gecti, 0 kaldi`
- `Sonuc: 88 basarili, 0 basarisiz`
- `Matematik kontrolleri: 15 / 15 dogru`

Geçici konteynerleri silin. Yalnızca bu üç isim silinir:
```
docker rm -f -v iso-kys-test-api iso-kys-test-db && docker network rm iso-kys-test-ag && echo "TEST ORTAMI SILINDI"
```
Test geçmediyse canlıya almayın. Aşağıdaki "Geri alma → b) Kodu geri al" adımını çalıştırın ve çıktıyı gönderin.

### 6. Canlıya al (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
docker compose up -d --no-deps api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
docker compose logs --tail 30 api | grep -E "014_|migration|API calisiyor|HATA"
```
Beklenen:
- `api` ve `web` `Up ...` görünür; api birazdan `healthy` olur.
- `db` ve `yedek` eski süreleriyle çalışmaya devam eder.
- Logda şunlar görünür:
  - `-> 014_depo_teslimat_hazirlik.sql ... tamam`
  - `1 migration uygulandi.`
  - `API calisiyor`
- `HATA` görünmez.

Kuralların açıldığını kontrol edin:
```
docker compose exec -T db psql -U iso -d iso_db -tAc "select ayarlar->>'isEmriStokKontrolu', ayarlar->>'depoHazirlikZorunlu' from firma"
```
Beklenen: `true|true`

### 7. Ekranda kontrol (TARAYICIDA, Cmd + Shift + R ile yenileyin)
- **Menü:** DEPO başlığı altında yalnızca **Depo** var. Formlar'da F-01 yok.
- **Depo → Görünüm:** 3D depo eskisi gibi görünür. Sekme başlıklarında bekleyen işlerin sayısı çıkar: kaliteciye Mal kabul'de, depocu ve şefe Hareketler'de.
- **Depo → Mal kabul:** lot listesi. **Yeni mal kabul** ile şunları kontrol edin:
  - Tedarikçi, irsaliye, fatura ve kaliteci alanları var.
  - **Belge ekle** düğmesi var.
  - 3 giriş şekli seçilebiliyor.
  - "Palet üzerinde paketler" seçip palet 2, palette paket 3, paket başı 10 kg yazın. Toplam **60 kg** ve **6 etiket + 2 palet etiketi** yazmalı (2 × 3 = 6 paket, 6 × 10 = 60 kg).
  - Denemeyi kaydetmeden **×** ile kapatın. Kaydedilen kayıt silinmez, yalnızca iptal edilebilir.
- **Depo → Hareketler → İş emri hazırlığı:** açık iş emirleri kart kart görünür. Her kartta ilerleme çubuğu ve Gerekli / Hazırlanan / Kalan tablosu, onay bekleyenlerde "onay bekliyor" yazısı vardır.
- **Depo → Belgeler:** liste ve **Belge yükle** düğmesi.
- **Üretim Emri → Yeni Kayıt:** makine ve ürün seçip bir metraj yazın.
  - Altta Gerekli / Depoda / Başka işlere ayrılan / Kullanılabilir tablosu çıkar.
  - Depo yetmiyorsa kutu kırmızı olur ve kaydet düğmesi açılmaz. Kaydetmeden kapatın.
- **Tanımlar → Firma ayarları:** iki yeni anahtar açık görünür.
- **Eski adresler:** `/tablo/hammadde` Mal kabul'e, `/depo-gorunumu` Görünüm'e açılır.
- Makineler, Ürün Hikâyesi, Kalite ve Sevkiyat eskisi gibi çalışır.

### 8. GitHub
Şimdilik yapılmaz; bütün işler bitince birlikte gönderilecek. `kur.sh` çalıştırılmaz.

---

## Geri alma (beğenmezseniz)

**a) Yalnızca eski ekranlara dön** (hızlı, 1 dakika). Veritabanı olduğu gibi kalır.
- Eski sürüm yeni tabloları kullanmaz; iki yeni kural da eski sürümde çalışmaz.
- Bu sürümde girilen lotlar, ambalajlar ve onaylar eski sürümde aynen görünür.
- Teslimat, palet ve belge bilgileri silinmez; yalnızca görünmez. Paket yeniden kurulunca geri gelir.
```
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:depo1-oncesi iso-kys-api:latest
docker tag iso-kys-web:depo1-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
Beklenen: `api` ve `web` yeniden başlar. Cmd + Shift + R ile yenileyince menüde eski Depo Görünümü / F-01 / Depo İşlemleri döner.

**b) Kodu geri al.** Dosyalar eski haline döner:
```
cd /opt/iso-kys && git apply -R iso-kys-depo-paket1.patch && echo "KOD GERI ALINDI"
```
Beklenen: `KOD GERI ALINDI`. Yalnızca bu patch'in değişikliklerini geri çeker; Tanımlar A/B ve Depo Görünümü kalır.
Kontrol: `git status --short | wc -l` sayısı, 2. adımda kaydedilen `sunucu/yedekler/kod_durumu_depo1_*.txt` dosyasının satır sayısına (`wc -l < dosya`) eşit olmalı.

**c) Veritabanı eklerini de kaldır.** Yalnızca paketi tamamen bırakacaksanız yapın, sırası **a) → c) → b)**'dir.
- **Silinenler:** teslimat bilgileri (irsaliye ve fatura no), palet kayıtları, **yüklenen belgeler** ve hazırlık kayıtları.
- **Kalanlar:** lotlar, ambalajlar, onaylar, çekişler ve üretim kayıtları.
- Belgeleri saklamak istiyorsanız önce Depo → Belgeler'den indirin.
```
cd /opt/iso-kys/sunucu
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/depo1_geri_alma_oncesi_$(date +%Y%m%d_%H%M).dump" && echo "SU ANKI DURUM YEDEKLENDI"
docker compose stop api
docker compose exec -T yedek psql -v ON_ERROR_STOP=1 < geri-al-014.sql && echo "VERITABANI GERI ALINDI"
docker compose up -d --no-deps api
```
Beklenen: `SU ANKI DURUM YEDEKLENDI`, ardından `BEGIN` … `COMMIT` ve `VERITABANI GERI ALINDI`; son komutla api yeniden başlar.

a), c) ve b) birlikte yapılırsa sistem kurulumdan önceki haline döner.
