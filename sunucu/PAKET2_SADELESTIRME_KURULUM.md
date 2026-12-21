# Paket 2: Sadeleştirme (18 Aralık 2026)

Patch: `iso-kys-paket2-sadelestirme.patch`. Sunucudaki bugünkü kodun üzerine hazırlandı: `79de7eb3` + Tanımlar A/B + Depo Görünümü + Depo Paket 1 (hepsi commitlenmemiş).

- **Veritabanı DEĞİŞMEZ:** yeni tablo, kolon ya da migrasyon yok.
- **Kural DEĞİŞMEZ:** her ekranın içi ve her düğme eskisi gibi çalışır; yalnızca yerleri ve başlıkları değişir.

## Ne değişiyor?

**Menü 8 maddeye iner.** Her alan tek bir sayfadır, içinde sekmeler vardır:

| Menü | Sekmeler | Eski adı |
|---|---|---|
| Bugün | – | Genel Bakış |
| Ürün Hikâyesi | – | aynı |
| Depo | Görünüm · Mal kabul · Hareketler · Belgeler | Paket 1 ile geldi |
| Üretim | Makineler · İş emirleri · Toplar ve kesim | Makineler, F-02 Üretim Emri, F-03 Üretim Lot |
| Kalite | Karantina · Son kontrol · Geri çağırma · KYS | F-04, F-05, Geri Çağırma, KYS Kayıtları |
| Sevkiyat | – | F-06 Sevkiyat |
| Raporlar | Performans · Üretim özeti | Performans (KPI), YP Üretim Özeti |
| Ayarlar | Tanımlar · Kullanıcılar · Firma · Yardım | Tanımlar, Süreç Akışları |

- **Rol:** herkes yalnızca kendi rolünün sekmelerini görür; roller eskisiyle aynıdır. Tek sekmesi kalan sayfada sekme çubuğu çıkmaz. Örneğin operatörün Ayarlar'ında yalnızca Yardım vardır.
- **Kullanıcılar ve Firma:** eskiden Tanımlar'ın içindeydiler, şimdi kendi sekmelerindeler. İçerikleri aynıdır ve yalnızca yönetici görür. Tanımlar'daki bütün listeler olduğu gibi durur; Terminaller de dahil.
- **KYS:** iç sekmeleri (Şikâyet, DÖF, Kalibrasyon…) hap görünümündedir. Depo → Hareketler'deki iç sekmeler de böyledir.

**Bugün sayfası.** "Yapılacaklar" bölümü, rolünüze göre bekleyen işleri kart kart gösterir. Satıra tıklayınca işin yapıldığı ekran açılır. Boş kart gösterilmez.
- **Herkes:** onayınızı bekleyen kayıtlar. Eski "Görevlerim" bölümü budur.
- **Kalite:** makara ölçümü, ilk parça kontrolü, karantina kararı, son kontrol. Bunlar eskiden Kalite Kontrol sayfasının üstündeydi; artık yalnızca Bugün'de.
- **Depo:**
  - üretime hazırlanacak işler
  - hattan geri alınacaklar
  - yerine konacak parçalar (karantina alanına taşınacaklar ve yeri belirsizler)
  - sevk edilecek, onaylı sevkiyatlar
- **Üretim şefi:** fark açıklaması bekleyen işler, duran işler.
- **Operatör:** makinelerdeki işler, başlamaya hazır işler (depo hazırladı mı?).

Altta "Fabrikada durum" kutuları (yönetim, kalite, şef görür; kutuya tıklayınca ilgili ekran açılır), barkodla ürün hikâyesi ve son olaylar yer alır.

**Form kodları:** F-01 … F-06 ve YP menüden, sayfa başlıklarından ve pencere başlıklarından kalktı. Ekranda artık ekran adı yazar (ör. "Üretim · İş emri"). Kodlar ISO doküman listesinde durur; sistemde yalnızca iç bağlantı olarak kalır.

**Daha az uyarı:**
- Depo Görünüm'deki "Örnek depo yerleşimi" kutusu tek satıra indi; açıklaması "?" işaretinde.
- "Taşınmalı" ve "yeri belirsiz" uyarıları tek satırda birleşti; listesi Bugün'de.
- Bugün kartlarının açıklamaları "?" işaretinde.
- Tanımlar'daki "yalnızca görüntüleyebilirsiniz" kutusu tek satıra indi.

**Eski adresler çalışır.** Yer imleri ve sistemdeki bağlantılar yeni sekmeye yönlenir; açılacak kayıt (ör. `?ac=IE-…`) korunur:
- `/makineler`, `/tablo/uretim-emri`, `/tablo/uretim-lot` → Üretim
- `/tablo/karantina-red`, `/tablo/kalite-kontrol`, `/geri-cagirma`, `/kys` → Kalite
- `/kpi`, `/tablo/yonetim-paneli` → Raporlar
- `/tablo/tanimlar`, `/surec` → Ayarlar

**Arka taraf:** bir hata mesajındaki "F-04" yazısı "Kalite > Karantina" oldu (`backend/src/services/karantina.js`). Başka değişiklik yok.

**Test:** testlerin hepsi eskisi gibi geçer: depo 124, akış 449, karantina 142, terminal işlem 118, reçete 88, demo 15/15.

---

## Kurulum, test, canlıya alma, geri alma

Adımları sırayla çalıştırın. Her adımın beklenen çıktısı yazılı; beklenmeyen bir şey çıkarsa durun ve çıktıyı gönderin.
Komutlar yalnızca `/opt/iso-kys` ve `/opt/iso-kys/sunucu` içinde çalışır. Başka projelere dokunmaz.

### 1. Patch'i gönder (MAC'TE, yeni bir Terminal penceresinde)
```
scp ~/Downloads/iso-kys-paket2-sadelestirme.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: `100%` ile biten satır.

### 2. Yedekler (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/paket2_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/paket2_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_paket2_$ZAMAN.txt && git diff > sunucu/yedekler/kod_farki_paket2_$ZAMAN.patch && git log -1 --format=%h && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:paket2-oncesi && docker tag iso-kys-web:latest iso-kys-web:paket2-oncesi && echo "IMAJ YEDEGI TAMAM"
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
git apply --check iso-kys-paket2-sadelestirme.patch && echo "PATCH UYGULANABILIR"
```
Beklenen: `PATCH UYGULANABILIR`. Hata çıkarsa durun ve çıktıyı gönderin. Çıktıysa:
```
git apply iso-kys-paket2-sadelestirme.patch && echo "PATCH UYGULANDI"
```

### 4. Derle (SUNUCUDA, birkaç dakika). Canlı sistem bu adımda DEĞİŞMEZ.
```
cd /opt/iso-kys/sunucu
docker compose build api web
```
Beklenen: sonda `iso-kys-api Built` ve `iso-kys-web Built` görünür, kırmızı `ERROR` olmaz.

### 5. Test: canlıdan ayrı, geçici veritabanında (SUNUCUDA)
İki geçici konteyner açılır: `iso-kys-test-db` ve `iso-kys-test-api`. Kendi ağlarında çalışırlar, dışarıya port açmazlar, canlı veritabanına dokunmazlar.
```
cd /opt/iso-kys/sunucu
docker network create iso-kys-test-ag
docker run -d --name iso-kys-test-db --network iso-kys-test-ag -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=test1234 -e POSTGRES_DB=iso_db -e TZ=Europe/Istanbul postgres:16-alpine -c timezone=Europe/Istanbul
docker run -d --name iso-kys-test-api --network iso-kys-test-ag -e NODE_ENV=test -e TZ=Europe/Istanbul -e DATABASE_URL=postgres://iso:test1234@iso-kys-test-db:5432/iso_db -e JWT_SECRET=gecici-test-anahtari-yalnizca-deneme-0123456789 iso-kys-api:latest sh -c "until node src/db/migrate.js --sifirla; do sleep 3; done && node src/db/seed.js && exec node src/server.js"
sleep 30; docker logs --tail 3 iso-kys-test-api
```
Beklenen: son satırda `API calisiyor: ...`. Görmezseniz 20 saniye bekleyip son komutu tekrar çalıştırın.

Testler. Her satır veritabanını sıfırlayıp boş haliyle başlar:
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

Geçici konteynerleri silin (yalnızca bu üç isim silinir):
```
docker rm -f -v iso-kys-test-api iso-kys-test-db && docker network rm iso-kys-test-ag && echo "TEST ORTAMI SILINDI"
```
Test geçmediyse canlıya almayın. Aşağıdaki "Geri alma → b) Kodu geri al" adımını çalıştırın ve çıktıyı gönderin.

### 6. Canlıya al (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
docker compose up -d --no-deps api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
docker compose logs --tail 20 api | grep -E "API calisiyor|HATA"
```
Beklenen:
- `api` ve `web` `Up ...` görünür; api birazdan `healthy` olur.
- `db` ve `yedek` eski süreleriyle çalışmaya devam eder.
- Logda `API calisiyor` var, `HATA` yok.

### 7. Ekranda kontrol (TARAYICIDA, Cmd + Shift + R ile yenileyin)
Kendi hesabınızla (bütün roller):
- **Menü:** Bugün, Ürün Hikâyesi | Depo, Üretim, Kalite, Sevkiyat | Raporlar, Ayarlar. Hiçbir yerde F-01 … F-06 yazmaz.
- **Bugün:**
  - Üstte "Yapılacaklar" ve yanında toplam sayı var. Altında kartlar sıralanır; ilki "Onayınızı bekleyenler".
  - Her kartın sağ üstünde kimin işi olduğu yazar (KALİTE, DEPO…).
  - Altta "Fabrikada durum" kutuları; kutuya tıklayınca ilgili ekran açılır.
- **Üretim:** üç sekme var. Makineler 3D açılır. "İş emirleri"nde bir satıra tıklayınca iş emri penceresi açılır; pencerenin üstünde "ÜRETİM · İŞ EMRİ" yazar.
- **Kalite:**
  - Dört sekme var. Karantina listesi ve altında "Karantinadaki mamul parçalar".
  - "Son kontrol"ün üstünde artık bekleyen işler kutuları yok; onlar Bugün'de.
  - KYS'nin iç sekmeleri hap görünümünde.
- **Raporlar:** Performans'ta tarih seçimi sağ üstte. Üretim özeti'nde dönem seçimi sağ üstte.
- **Ayarlar:** Tanımlar (soldaki liste eskisi gibi; Terminaller dahil), Kullanıcılar, Firma (kurallar ve vardiyalar), Yardım (Süreç Akışları).
- **Depo → Görünüm:** üstte tek satır "Örnek depo yerleşimi (?)" yazar.
- **Eski adres denemesi:** adres çubuğuna `178.105.208.113/kys` yazın; Kalite → KYS açılmalı.

Mümkünse bir de başka rollerle bakın:
- **Depocu (Ayşe):** menüde Bugün, Ürün Hikâyesi, Depo, Sevkiyat ve Ayarlar var. Bugün'de "Üretime hazırlanacak işler" ve "Yerine konacak parçalar" görünür.
- **Operatör (Ahmet):** Bugün'de "Makinelerdeki işler" görünür. Kalite'de yalnızca Karantina vardır (sekme çubuğu çıkmaz).
- **Şef (Mehmet):** Bugün'de "Duran işler" ve "Fabrikada durum" görünür.

### 8. GitHub
Şimdilik yapılmaz; bütün işler bitince birlikte gönderilecek. `kur.sh` çalıştırılmaz.

---

## Geri alma (beğenmezseniz)

Veritabanı değişmediği için veri geri yüklemek **gerekmez**. Bu sürümde girilen bütün kayıtlar eski sürümde aynen görünür.

**a) Eski ekranlara dön** (hızlı, 1 dakika):
```
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:paket2-oncesi iso-kys-api:latest
docker tag iso-kys-web:paket2-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
Beklenen: `api` ve `web` yeniden başlar. Cmd + Shift + R ile yenileyince eski menü (Genel Bakış, Formlar…) döner.

**b) Kodu geri al** (dosyalar da eski haline döner):
```
cd /opt/iso-kys && git apply -R iso-kys-paket2-sadelestirme.patch && echo "KOD GERI ALINDI"
```
Beklenen: `KOD GERI ALINDI`. Yalnızca bu patch'in değişikliklerini geri çeker; Tanımlar A/B, Depo Görünümü ve Depo Paket 1 kalır.
Kontrol: `git status --short | wc -l` sayısı, 2. adımda kaydedilen `sunucu/yedekler/kod_durumu_paket2_*.txt` dosyasının satır sayısına (`wc -l < dosya`) eşit olmalı.

a) ve b) birlikte yapılırsa sistem kurulumdan önceki haline döner.
