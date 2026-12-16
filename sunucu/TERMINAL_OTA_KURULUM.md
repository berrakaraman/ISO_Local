# El terminali uzaktan yazılım güncelleme (OTA): kurulum ve geri alma (16 Aralık 2026)

**Ne geliyor:** Tanımlar → Terminaller ekranında, cihaz listesinin altında **Yazılım güncelleme** kartı (1. Dosyayı yükle → 2. Yayına al → 3. Terminal kendisi alır) ve terminalin kullanacağı 3 yeni uç (`/guncelleme`, `/guncelleme/paket/{id}`, `/guncelleme/sonuc`). Ping cevabına `"guncelleme": true/false` eklendi. Sözleşme: `docs/TERMINAL_OTA_SOZLESMESI.md` (Akın'a gidecek).

**Veritabanı:** 3 yeni tablo (`terminal_yazilim`, `terminal_yazilim_yayin`, `terminal_guncelleme_olay`) ve `terminal_cihaz`'a boş bir kolon (`ekran_yazilim`). Mevcut veriye dokunulmaz. API açılırken kendiliğinden uygulanır.

**Dosyalar:** Paketler veritabanında değil, yeni bir docker volume'da durur: `iso-kys_terminal-yazilim` (adı `iso-kys` ile başlar, diğer projelerle karışmaz). `docker-compose.yml`'e yalnızca bu volume eklendi.

**Bu sefer hem API hem web değişiyor**, ikisi de derlenir. Her adımı çalıştırıp çıktısını kontrol edin, sonra sonrakine geçin.

## Adım 1: Patch'i sunucuya gönder (MAC'TE)

```bash
scp ~/Downloads/iso-kys-terminal-ota.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: hata yok, satır `100%` ile biter.

## Adım 2: Yedekler (SUNUCUDA)

```bash
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/ota_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/ota_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_ota_$ZAMAN.txt && git diff > sunucu/yedekler/kod_oncesi_ota_$ZAMAN.diff && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:ota-oncesi && docker tag iso-kys-web:latest iso-kys-web:ota-oncesi && echo "IMAJ YEDEGI TAMAM"
```
Beklenen: tarih satırı ve sırayla `VERITABANI YEDEGI TAMAM`, `KOD DURUMU KAYDEDILDI`, `IMAJ YEDEGI TAMAM`.

## Adım 3: Patch'i uygula (SUNUCUDA)

```bash
cd /opt/iso-kys
git apply --check iso-kys-terminal-ota.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-terminal-ota.patch && echo "PATCH UYGULANDI"
```
Beklenen: `PATCH UYGULANABILIR`, sonra `PATCH UYGULANDI`. İlk satır hata verirse durun, ikinciyi çalıştırmayın; hatayı bana gönderin.

## Adım 4: Derle (SUNUCUDA, birkaç dakika sürer)

```bash
cd /opt/iso-kys/sunucu
docker compose build api web
```
Beklenen: sonda `iso-kys-api  Built` ve `iso-kys-web  Built` (ya da `naming to docker.io/library/iso-kys-api` benzeri satırlar), kırmızı `ERROR` yok.

## Adım 5: Yeni sürümü başlat (SUNUCUDA)

```bash
cd /opt/iso-kys/sunucu
docker compose up -d --no-deps api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
```
Beklenen: `Volume "iso-kys_terminal-yazilim" Created` satırı (yalnızca ilk sefer), sonra tabloda `api` ve `web` için `Up ... (healthy)` ya da `Up ...`. `db` ve `yedek` aynı kalır (yeniden başlamaz).

## Adım 6: Kontroller (SUNUCUDA)

```bash
cd /opt/iso-kys/sunucu
docker compose logs --tail 40 api | grep -E "011_terminal_yazilim|API calisiyor|HATA"
docker compose exec -T api sh -c 'touch /app/veri/terminal-yazilim/.dene && rm /app/veri/terminal-yazilim/.dene && echo "PAKET KLASORU YAZILABILIR"'
docker compose exec -T api node scripts/terminal-sozlesme-testi.js | tail -15
```
Beklenen:
- `-> 011_terminal_yazilim.sql ... tamam` ve `API calisiyor: ...`
- `PAKET KLASORU YAZILABILIR`
- Testin sonunda `SONUC: ... gecti, 0 kaldi` (uyarılar olabilir). OTA bölümünde `✔ Ping'de guncelleme alani true/false` ve `✔ GET /guncelleme 200 ...` satırları görünür.

## Adım 7: Ekranda kontrol (TARAYICIDA)

https://178.105.208.113/tablo/tanimlar → **Terminaller**. Cihaz listesinin altında **Yazılım güncelleme** kartı görünür; ET-01 satırında `1.4.4` ve "Yayında paket yok" yazar.

Akın'ın paketi gelene kadar **gerçek bir paket yayına almayın**: ET-01'in şu anki yazılımı güncellemeyi bilmediği için hiçbir şey olmaz ama panelde "Sırada" olarak bekler.

## Geri alma

**Hızlı (yalnızca eski imajlara dön):**
```bash
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:ota-oncesi iso-kys-api:latest
docker tag iso-kys-web:ota-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
Yeni tablolar veritabanında kalır, eski sürüm onları kullanmaz; zararsızdır.

**Tabloları da silmek için** (önce hızlı geri alma yapılmış olmalı; kodu geri almadan ÖNCE, çünkü `geri-al-011.sql` bu patch ile geliyor):
```bash
cd /opt/iso-kys/sunucu
docker compose stop api
docker compose exec -T db psql -U iso -d iso_db < geri-al-011.sql
docker compose up -d --no-deps api
```
**Kodu da geri almak için:**
```bash
cd /opt/iso-kys && git apply -R iso-kys-terminal-ota.patch && echo "KOD GERI ALINDI"
```

Paket dosyalarının durduğu volume (`iso-kys_terminal-yazilim`) silinmez; gerekirse sonra konuşuruz.
