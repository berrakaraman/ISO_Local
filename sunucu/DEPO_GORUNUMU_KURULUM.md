# Depo Görünümü (18 Aralık 2026)

Patch: `iso-kys-depo-gorunumu.patch`. Sunucudaki bugünkü kodun (`79de7eb3` + commitlenmemiş Tanımlar A/B değişiklikleri) üzerine hazırlandı.
**Veritabanı yapısı DEĞİŞMEZ** (yeni tablo / kolon / migrasyon yok). Hiçbir kural değişmez.

## Ne değişiyor?

**Menü:** yeni **DEPO** başlığı → *Depo Görünümü* (yeni), *F-01 Hammadde Giriş* (Formlar'dan buraya taşındı, adresi aynı: `/tablo/hammadde`), *Depo İşlemleri* (İşlemler'den buraya taşındı, adresi aynı: `/depo`). İşlemler başlığında Geri Çağırma kalır.

**Depo Görünümü (`/depo-gorunumu`)**, yalnızca gösterir:
- Bilgi kutuları: raftaki hammadde ve ürün, giriş kontrolü bekleyen, karantinada, dolu raf, yeri belirsiz, hatta, taşınması gereken.
- 3D depo. Rafa ya da alana tıklayınca içindekiler listelenir. Barkod, lot ya da malzeme aranınca bulunan parçalar işaretlenir.
- **Kural:**
  - Kalite onaylamadan hammadde rafta görünmez; "Mal kabul alanı"nda bekler ve hedef rafı yazılır.
  - Kalite kabul edince seçilen rafta görünür.
  - Karantina, ret ya da karar bekleyen parça karantina alanında görünür. Kayıtta hâlâ raftaysa "taşınmalı" uyarısı çıkar.
- Giriş kontrolü bekleyenler listesi: kaliteciye "Kontrol et" düğmesi çıkar, F-01'de o kaydı açar. Altında malzeme malzeme hammadde stoğu.
- **Örnek plan:** `frontend/src/components/depo3d/depoYerlesim.ts`. Gerçek plan gelince yalnızca bu dosya değişir. Tanımlı raflar (`YR-D1-R01`, `R02`) renkli çizilir; planda olup sistemde tanımlı olmayan `R03`–`R06` gri çizilir.

**F-01 Hammadde Giriş:** yeni kayıtta "Depo yeri (raf)" seçimi zorunlu olur. Arka taraf aynen kalır; el terminali etkilenmez.

**Arka taraf:** yeni `GET /api/depo/durum` ucu yalnızca okur. Dosyalar:
- yeni: `backend/src/routes/depo.routes.js`
- `backend/src/app.js` dosyasına +1 satır

**Dokunulmayanlar:** veritabanı, Makineler 3D'si, Depo İşlemleri sekmeleri, el terminali, seed, demo verisi, mevcut testler.

**Test:** `backend/scripts/depo-testi.js` (52 kontrol). Eski testler aynen geçer: akış 449, karantina 142, terminal işlem 118, reçete 88, demo 15/15.

---

## Kurulum, test, canlıya alma, geri alma

Adımları sırayla çalıştırın. Her adımın beklenen çıktısı yazılı; beklenmeyen bir şey çıkarsa durun ve çıktıyı gönderin.
Komutlar yalnızca `/opt/iso-kys` ve `/opt/iso-kys/sunucu` içinde çalışır. Başka projelere dokunmaz.

### 1. Patch'i gönder (MAC'TE, yeni bir Terminal penceresinde)
```
scp ~/Downloads/iso-kys-depo-gorunumu.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: `100%` ile biten satır.

### 2. Yedekler (SUNUCUDA)
```
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/depo_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/depo_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_depo_$ZAMAN.txt && git diff > sunucu/yedekler/kod_farki_depo_$ZAMAN.patch && git log -1 --format=%h && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:depo-oncesi && docker tag iso-kys-web:latest iso-kys-web:depo-oncesi && echo "IMAJ YEDEGI TAMAM"
```
Beklenen: tarih, `VERITABANI YEDEGI TAMAM`, `79de7eb3`, `KOD DURUMU KAYDEDILDI`, `IMAJ YEDEGI TAMAM`.

### 3. Patch'i uygula (SUNUCUDA)
```
cd /opt/iso-kys
git apply --check iso-kys-depo-gorunumu.patch && echo "PATCH UYGULANABILIR"
```
Beklenen: `PATCH UYGULANABILIR`. Hata çıkarsa durun ve çıktıyı gönderin. Çıktıysa:
```
git apply iso-kys-depo-gorunumu.patch && echo "PATCH UYGULANDI"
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

Testler (her biri boş veritabanıyla başlar):
```
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/depo-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/akis-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/karantina-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/terminal-islem-testi.js" | grep SONUC
docker exec iso-kys-test-api sh -c "node src/db/migrate.js --sifirla >/dev/null && node src/db/seed.js >/dev/null && node scripts/recete-testi.js" | grep Sonuc
docker exec iso-kys-test-api sh -c "node scripts/demo-sifirla.js --evet" | grep Matematik
```
Beklenen, sırayla:
- `Sonuc: 52 basarili, 0 basarisiz`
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
Beklenen:
- `api` ve `web` `Up ...` görünür (api birazdan `healthy` olur).
- `db` ve `yedek` eski süreleriyle çalışmaya devam eder.
- Logda `API calisiyor` var, `HATA` yok.

### 7. Ekranda kontrol (TARAYICIDA, Cmd + Shift + R ile yenileyin)
- Sol menüde **DEPO** başlığı ve altında *Depo Görünümü*, *F-01 Hammadde Giriş*, *Depo İşlemleri* var. Formlar F-02'den başlar.
- Depo Görünümü'nde (canlıda demo verisi varsa; numaralardaki `26xx`, demonun yüklendiği aya göre `2611` ya da `2612` olur, sonradan girilen kayıtlar sayıları değiştirir):
  - R01 ve R02 dolu görünür; `RM-26xx-0007`'nin iki ambalajı "Mal kabul alanı"nda bekler.
  - Karantina alanında 9 parça ve "4 taşınmalı" uyarısı var.
  - R02'ye tıklayınca altta 3 parça listelenir.
- Arama kutusuna `RM-26xx-0006` yazınca karantinadaki 2 parça işaretlenir.
- F-01 → Yeni Kayıt: "Depo yeri (raf)" seçilmeden kaydet düğmesi açılmaz.
- Makineler, Depo İşlemleri ve Ürün Hikâyesi eskisi gibi çalışır.

### 8. GitHub
Şimdilik yapılmaz; bütün işler bitince birlikte gönderilecek. `kur.sh` çalıştırılmaz.

---

## Geri alma (beğenmezseniz)

Veritabanı değişmediği için veri geri yüklemek **gerekmez**. Bu sürümde girilen kayıtlar (mal kabul, onay, çekiş...) eski sürümde de aynen görünür.

**a) Eski ekranlara dön** (hızlı, 1 dakika):
```
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:depo-oncesi iso-kys-api:latest
docker tag iso-kys-web:depo-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
Beklenen: `api` ve `web` yeniden başlar; menüde DEPO başlığı kalkar (Cmd + Shift + R).

**b) Kodu geri al** (dosyalar da eski haline döner):
```
cd /opt/iso-kys && git apply -R iso-kys-depo-gorunumu.patch && echo "KOD GERI ALINDI"
```
Beklenen: `KOD GERI ALINDI`. Sunucudaki Tanımlar A/B değişikliklerine dokunmaz; yalnızca bu patch'in eklediklerini geri çeker.
Kontrol: `git status --short | wc -l` sayısı, 2. adımda kaydedilen `sunucu/yedekler/kod_durumu_depo_*.txt` dosyasının satır sayısına (`wc -l < dosya`) eşit olmalı.

a) ve b) birlikte yapılırsa sistem kurulumdan önceki haline döner.
