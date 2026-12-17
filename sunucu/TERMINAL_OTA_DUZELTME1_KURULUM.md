# El terminali OTA, düzeltme 1: raftan kaldır + yükleme takılması (17 Aralık 2026)

**Ne geliyor:**
1. Raftaki her paketin yanında **"Raftan kaldır"** düğmesi (onay sorar). Kayıt silinmez, geçmişi durur; dosyası sunucudan silinir ve **sürüm numarası boşa çıkar**: aynı numarayla doğru dosya yeniden yüklenebilir. Yayındaki paket kaldırılamaz (önce "Yayından kaldır").
2. **Yükleme takılması düzeldi.** Rafta olan bir sürüm numarasıyla yükleme yapılınca sayfa %14'te takılıyordu; artık sunucu dosyayı alıp "rafta zaten var" diye cevap veriyor. Sayfa da numara raftaysa daha göndermeden uyarıyor.
3. Dosya adında başka bir sürüm geçiyorsa uyarı (ör. `unity-et-1.5.1.utpk` dosyası 1.5.2 diye yükleniyorsa).
4. Yayındaki paketin dosya adı ve boyutu görünüyor.

**Veritabanı:** `terminal_yazilim` tablosuna 2 boş kolon (`kaldirildi`, `kaldiran`); "aynı sürüm bir kez" kuralı yalnızca raftakiler için geçerli olacak şekilde değişiyor. Mevcut kayıtlar aynen kalır. API açılırken kendiliğinden uygulanır (`012_terminal_yazilim_kaldir.sql`).

**API ve web** derlenir. `db` ve `yedek` yeniden başlamaz.

## Adım 1: Patch'i sunucuya gönder (MAC'TE)

```
scp ~/Downloads/iso-kys-terminal-ota-duzeltme1.patch root@178.105.208.113:/opt/iso-kys/
```
Beklenen: `100%` ile biten satır.

## Adım 2: Yedekler (SUNUCUDA)

```
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/ota_duzeltme1_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/ota_duzeltme1_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_ota_d1_$ZAMAN.txt && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:ota-d1-oncesi && docker tag iso-kys-web:latest iso-kys-web:ota-d1-oncesi && echo "IMAJ YEDEGI TAMAM"
```
Beklenen: tarih, sonra `VERITABANI YEDEGI TAMAM`, `KOD DURUMU KAYDEDILDI`, `IMAJ YEDEGI TAMAM`.

## Adım 3: Patch'i uygula (SUNUCUDA)

```
cd /opt/iso-kys
git apply --check iso-kys-terminal-ota-duzeltme1.patch && echo "PATCH UYGULANABILIR"
```
Beklenen: `PATCH UYGULANABILIR`. Çıkarsa:
```
git apply iso-kys-terminal-ota-duzeltme1.patch && echo "PATCH UYGULANDI"
```

## Adım 4: Derle ve başlat (SUNUCUDA)

```
cd /opt/iso-kys/sunucu
docker compose build api web
docker compose up -d --no-deps api web
sleep 25; docker compose ps --format 'table {{.Service}}\t{{.Status}}'
```
Beklenen: `✔ Image iso-kys-api Built`, `✔ Image iso-kys-web Built`, sonra tabloda `api` ve `web` `Up ...`; `db` ve `yedek` eski süreleriyle (`Up ... days`).

## Adım 5: Kontrol (SUNUCUDA)

```
cd /opt/iso-kys/sunucu
docker compose logs --tail 40 api | grep -E "012_terminal_yazilim|API calisiyor|HATA"
docker compose exec -T api node scripts/terminal-sozlesme-testi.js | tail -3
```
Beklenen: `-> 012_terminal_yazilim_kaldir.sql ... tamam`, `API calisiyor: ...` ve `SONUC: ... gecti, 0 kaldi`.

## Adım 6: Ekranda (TARAYICIDA)

Sayfayı yenile (Cmd + R). Tanımlar → Terminaller → Yazılım güncelleme → **Raftaki sürümler**: her paketin yanında "Raftan kaldır".

## Geri alma

Hızlı (eski imajlara dön; yeni kolonlar kalır, zararsız):
```
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:ota-d1-oncesi iso-kys-api:latest
docker tag iso-kys-web:ota-d1-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
Veritabanını da geri almak için (önce hızlı geri alma; kodu geri almadan ÖNCE, `geri-al-012.sql` bu patch ile geliyor). Dikkat: raftan kaldırılmış paketlerin kayıtları da silinir.
```
cd /opt/iso-kys/sunucu
docker compose stop api
docker compose exec -T db psql -U iso -d iso_db < geri-al-012.sql
docker compose up -d --no-deps api
cd /opt/iso-kys && git apply -R iso-kys-terminal-ota-duzeltme1.patch && echo "KOD GERI ALINDI"
```
