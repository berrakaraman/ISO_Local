# Etiketler (18 Aralık 2026)

Patch: `iso-kys-etiketler.patch`. Sunucudaki bugünkü kodun üzerine hazırlandı: `79de7eb3` + Tanımlar A/B + Depo Görünümü + Depo Paket 1 + Paket 2 (hepsi commitlenmemiş). **Paket 2 kurulu olmalı.**
**Veritabanı yapısı DEĞİŞMEZ** (yeni tablo / kolon / migrasyon yok). Kurallar değişmez.

## Ne değişiyor?

Sistemde kullanılan her etiket artık basılabilir. Her etiket, ait olduğu şeyin sayfasında basılır. Bütün etiketler 100 × 50 mm'dir (aynı rulo); basmadan önce basılacağı haliyle görünür.

| Etiket | Nerede basılır | Üstünde |
|---|---|---|
| Raf / depo yeri (raf, karantina alanı, numune dolabı, sevk alanı) | Ayarlar → Tanımlar → Depo yerleri (satırda "Etiket", üstte "Etiketleri bas"); Depo → Görünüm'de rafa / alana tıklayınca | Kocaman raf kodu, adı, türü, barkod |
| Makine | Ayarlar → Tanımlar → Makineler (satırda + hepsi); Üretim → Makineler → makine kartı | Kocaman makine kodu, adı, cinsi, barkod |
| İş emri | İş emri penceresinin üstü; Depo → Hareketler → İş emri hazırlığı (işin kartında) | Makine, ürün, hedef, plan tarihi, müşteri / sipariş, açan |
| Sevkiyat | Sevkiyat penceresinin üstü | Müşteri, irsaliye, parça sayısı, toplam metre, ürün, lot, tarih |
| Çeki listesi (A4, istenirse) | Sevkiyat penceresinin üstü | Her parçanın barkodu, ürünü, lotu, boyu; toplam; teslim eden / alan imza yeri |
| Ölçüm aleti (kalibrasyon) | Kalite → KYS → Kalibrasyon (satırda + hepsi) | Kocaman alet kodu, adı, son ve sonraki kalibrasyon. Kalibrasyonu geçmiş / uygun değil / hiç yapılmamışsa siyah bantta **KULLANIM DIŞI** |
| Palet | Mal kabul lotu → "Teslimat ve belgeler" bölümünde her paletin yanında | Hammadde, lot, teslimat, tedarikçi, içindeki paket ve miktar |
| Hammadde ambalajları (toplu) | Depo → Mal kabul listesinde her satırda "Etiketler"; lot penceresinde "Bütün etiketleri bas" (paletler + ambalajlar) | Bugünkü ambalaj etiketi |
| **Durum etiketleri** | Lot reddedildiyse / karantinadaysa lot penceresinde "Ret etiketleri" / "Karantina etiketleri"; Kalite → Geri çağırma → Açık blokeler'de "Bloke etiketleri"; Kalite → Karantina → mamul parçalar listesinde "Etiket"; Ürün Hikâyesi → Etiket sekmesi | Siyah bantta **RET – İADE EDİLECEK**, **KARANTİNA – KULLANMAYIN**, **BLOKE – KULLANMAYIN** ya da **HURDA**; ürün, lot, miktar, neden, tarih, karar veren. Barkod parçanın kendi barkodu. |
| Hepsi tek yerden | Depo → Hareketler → **Etiket bas** (eski "Etiket yeniden bas") | Ne okutulursa (ambalaj, palet, top, parça, raf, makine, iş emri, sevkiyat, alet) onun etiketi; kullanılamaz parçada "Durum etiketine geç" |

Bugün zaten basılanlar aynen kalır: makara / top, karantina parçası, kesilen parça, numune, bölünen bobin, personel kartı.

**Kurallar:**
- Ambalaj / parça etiketi basılınca bugünkü gibi kaydedilir. Daha önce basıldıysa **yeniden baskı nedeni** sorulur (Kopya 2, 3…). Raf, makine, iş emri, sevkiyat, alet, palet ve durum etiketleri kaydedilmez (sabit etiketler).
- Raf ve makine etiketindeki barkod, sistemdeki kodun kendisidir: el terminali okuyunca raf / makine olarak tanır.
- Etiketteki QR telefonla okutulunca sistemde ilgili sayfa açılır (makine → makine kartı, raf → depo görünümü, palet → mal kabul lotu, alet → kalibrasyon).

**Arka taraf:**
- Yeni uç `GET /api/etiketler?kodlar=…`: yalnızca okur.
- `GET /api/etiketler/lot/:no` ve `GET /api/etiketler/bloke/:id` de yalnızca okur.
- `POST /api/etiketler/baski`: parça etiketinin basıldığını kaydeder (eski yeniden baskı ile aynı kural). Denetçi yazamaz.
- Dosyalar: yeni `backend/src/routes/etiket.routes.js`; `backend/src/app.js` dosyasına +1 satır.

**Test:** yeni `backend/scripts/etiket-testi.js` (62 kontrol). Eski testler aynen geçer: depo 124, akış 449, karantina 142, terminal işlem 118, reçete 88, demo 15/15.

---

## Kurulum, test, canlıya alma, geri alma

Adımları sırayla çalıştırın. Her adımın beklenen çıktısı yazılı; beklenmeyen bir şey çıkarsa durun ve çıktıyı gönderin.
Komutlar yalnızca `/opt/iso-kys` ve `/opt/iso-kys/sunucu` içinde çalışır. Başka projelere dokunmaz.

### 1. Patch'i gönder (MAC'TE, yeni bir Terminal penceresinde)
```
scp ~/Downloads/iso-kys-etiketler.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: `100%` ile biten satır.

### 2. Yedekler (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/etiket_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/etiket_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_etiket_$ZAMAN.txt && git diff > sunucu/yedekler/kod_farki_etiket_$ZAMAN.patch && git log -1 --format=%h && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:etiket-oncesi && docker tag iso-kys-web:latest iso-kys-web:etiket-oncesi && echo "IMAJ YEDEGI TAMAM"
```
Beklenen: tarih, `VERITABANI YEDEGI TAMAM`, `79de7eb3`, `KOD DURUMU KAYDEDILDI`, `IMAJ YEDEGI TAMAM`.

### 3. Patch'i uygula (SUNUCUDA)
```
cd /opt/iso-kys
git apply --check iso-kys-etiketler.patch && echo "PATCH UYGULANABILIR"
```
Beklenen: `PATCH UYGULANABILIR`. Hata çıkarsa durun ve çıktıyı gönderin. Çıktıysa:
```
git apply iso-kys-etiketler.patch && echo "PATCH UYGULANDI"
```

### 4. Derle (SUNUCUDA, birkaç dakika). Canlı sistem bu adımda DEĞİŞMEZ.
```
cd /opt/iso-kys/sunucu
docker compose build api web
```
Beklenen: sonda `iso-kys-api Built` ve `iso-kys-web Built`; kırmızı `ERROR` olmamalı.

### 5. Test: canlıdan ayrı, geçici veritabanında (SUNUCUDA)
Geçici iki konteyner açılır (`iso-kys-test-db`, `iso-kys-test-api`). Kendi ağlarında çalışırlar, dışarıya port açılmaz, canlı veritabanına dokunmazlar.
```
cd /opt/iso-kys/sunucu
docker network create iso-kys-test-ag
docker run -d --name iso-kys-test-db --network iso-kys-test-ag -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=test1234 -e POSTGRES_DB=iso_db -e TZ=Europe/Istanbul postgres:16-alpine -c timezone=Europe/Istanbul
docker run -d --name iso-kys-test-api --network iso-kys-test-ag -e NODE_ENV=test -e TZ=Europe/Istanbul -e DATABASE_URL=postgres://iso:test1234@iso-kys-test-db:5432/iso_db -e JWT_SECRET=gecici-test-anahtari-yalnizca-deneme-0123456789 iso-kys-api:latest sh -c "until node src/db/migrate.js --sifirla; do sleep 3; done && node src/db/seed.js && exec node src/server.js"
sleep 30; docker logs --tail 3 iso-kys-test-api
```
Beklenen: son satırda `API calisiyor: ...`. Görmezseniz 20 saniye bekleyip son komutu tekrar çalıştırın.

Testler (her satır veritabanını sıfırlayıp boş haliyle başlar):
```
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/etiket-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/depo-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/akis-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/karantina-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/terminal-islem-testi.js" | grep SONUC
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/recete-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/demo-sifirla.js --evet" | grep Matematik
```
Beklenen, sırayla:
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
Test geçmediyse canlıya almayın. Aşağıdaki "b) Kodu geri al" adımını çalıştırıp çıktıyı gönderin.

### 6. Canlıya al (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
docker compose up -d --no-deps api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
docker compose logs --tail 20 api | grep -E "API calisiyor|HATA"
```
Beklenen: `api` ve `web` `Up ...` (api birazdan `healthy`); `db` ve `yedek` eski süreleriyle çalışmaya devam eder; logda `API calisiyor` var, `HATA` yok.

### 7. Ekranda kontrol (TARAYICIDA, Cmd + Shift + R ile yenileyin)
Hiçbirinde gerçekten yazdırmanız gerekmez: pencerede etiket görünür, **×** ile kapatabilirsiniz. Denemek isterseniz "Yazdır" yazdırma penceresini açar; orada da vazgeçebilirsiniz.
- **Ayarlar → Tanımlar → Depo yerleri:** sağ üstte "Etiketleri bas", her satırda "Etiket". Pencerede raf kodu kocaman yazılı etiket ve üstte RAF / KARANTİNA ALANI gibi türü görünür.
- **Ayarlar → Tanımlar → Makineler:** aynı şekilde; etiket üstünde MAKİNE ve kocaman makine kodu.
- **Üretim → Makineler:** 3D'de bir makineye tıklayın, kartın sağ üstünde "Makine etiketi".
- **Üretim → İş emirleri:** bir iş emrini açın, üstte "İş emri etiketi".
- **Depo → Hareketler → İş emri hazırlığı:** açık iş kartında sağda "İş emri etiketi".
- **Depo → Mal kabul:** her satırda "Etiketler" (o lotun paletleri ve ambalajları). Lotu açınca "Bütün etiketleri bas"; "Teslimat ve belgeler" bölümünde paletlerin yanında "Etiket". Reddedilmiş lotta (demoda `RM-26xx-0004`) ayrıca "Ret etiketleri": siyah bantta RET – İADE EDİLECEK.
- **Sevkiyat:** bir sevkiyatı açın, üstte "Sevkiyat etiketi" ve "Çeki listesi (A4)". Çeki listesi A4 yazdırma penceresini açar.
- **Kalite → KYS → Kalibrasyon:** "Etiketleri bas" ve her alette "Etiket". Demoda SM-01'in etiketinde siyah bantta KULLANIM DIŞI yazar.
- **Kalite → Geri çağırma → Açık blokeler:** "Bloke etiketleri": siyah bantta BLOKE – KULLANMAYIN.
- **Depo → Hareketler → Etiket bas:** `OR05` yazıp Enter: makine etiketi. `YR-D1-R01`: raf etiketi. Bir ambalaj barkodu: ambalaj etiketi ve "… kez basıldı"; yazdırmak için yeniden baskı nedeni sorulur.
- Daha önce basılan etiketler (makara, karantina, kesim, numune, personel kartı) eskisi gibi çalışır.

### 8. GitHub
Şimdilik yapılmaz; bütün işler bitince birlikte gönderilecek. `kur.sh` çalıştırılmaz.

---

## Geri alma (beğenmezseniz)

Veritabanı değişmediği için veri geri yüklemek **gerekmez**. Bu sürümde kaydedilen etiket basımları (kopya sayıları) eski sürümde de aynen görünür.

**a) Eski ekranlara dön** (hızlı, 1 dakika):
```
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:etiket-oncesi iso-kys-api:latest
docker tag iso-kys-web:etiket-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
Beklenen: `api` ve `web` yeniden başlar; Cmd + Shift + R sonrası yeni etiket düğmeleri kalkar.

**b) Kodu geri al** (dosyalar da eski haline döner):
```
cd /opt/iso-kys && git apply -R iso-kys-etiketler.patch && echo "KOD GERI ALINDI"
```
Beklenen: `KOD GERI ALINDI`. Yalnızca bu patch'in değişikliklerini geri çeker; Paket 2 ve öncekiler kalır.
Kontrol: `git status --short | wc -l` sayısı, 2. adımda kaydedilen `sunucu/yedekler/kod_durumu_etiket_*.txt` dosyasının satır sayısına (`wc -l < dosya`) eşit olmalı.

a) ve b) birlikte yapılırsa sistem kurulumdan önceki haline döner.
