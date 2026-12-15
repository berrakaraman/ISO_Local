# El terminali 1. aşama: kurulum ve geri alma (15 Aralık 2026)

Bu güncelleme şunları getirir:

- **Terminal uçları** (`/api/terminal/v1`): `GET /ping`, `POST /oturum`, `DELETE /oturum`. Biçim, Akın'ın "Sunucu Entegrasyon Şablonu"na göre.
- **Cihaz anahtarı:** Her terminalin kendi anahtarı var, tek tek iptal edilebilir. Anahtarın kendisi saklanmaz, yalnızca özeti tutulur.
- **Tekrar koruması:** Aynı `Idempotency-Key` ikinci kez gelirse 409 döner, çift kayıt oluşmaz.
- **Tanımlar → Terminaller** (yalnızca yönetici): terminal ekleme/iptal, rol eşlemesi (bizim rol → terminal menüsü), "PIN sor" ayarı.
- **Kart öneki koda bağlı değil:** `PR-1215`, `S-1215` ve `1215` aynı kişiyi bulur. Kiosk girişi de aynı kuralı kullanır.
- **Sözleşme testi:** `scripts/terminal-sozlesme-testi.js`, terminal uçlarının biçimini kontrol eder.

Veritabanında `007_terminal.sql` çalışır: yalnızca **yeni** tablolar eklenir (`terminal_cihaz`, `terminal_oturum`, `terminal_istek`, `terminal_ayar`). Mevcut tablolara ve veriye dokunulmaz. Eski kod bu tabloları görmezden gelir.

## Kurulum

Mac'te yamayı sunucuya gönder:
```bash
scp ~/Downloads/iso-kys-terminal-asama1.patch root@178.105.208.113:/opt/iso-kys/
```

Sunucuda:
```bash
# 1) Yedek (veritabani + kod durumu + calisan imajlar)
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/terminal_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/terminal_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_terminal_$ZAMAN.txt && git diff > sunucu/yedekler/kod_oncesi_terminal_$ZAMAN.diff && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:terminal-oncesi && docker tag iso-kys-web:latest iso-kys-web:terminal-oncesi && echo "IMAJ YEDEGI TAMAM"

# 2) Kontrol ve uygulama
git apply --check iso-kys-terminal-asama1.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-terminal-asama1.patch && echo "PATCH UYGULANDI"

# 3) Derleme (calisan sistem bu sirada etkilenmez)
cd /opt/iso-kys/sunucu && docker compose build api web

# 4) Calistirma ve test
docker compose up -d --no-deps api web
sleep 20; docker compose ps
docker compose logs --tail 30 api | grep -E "007|API calisiyor|HATA"
docker compose exec -T api node scripts/terminal-sozlesme-testi.js
```

## Geri alma

**Hızlı (derleme yok, birkaç saniye):** Eski imajlara döner. Yeni tablolar veritabanında kalır ama eski kod onları kullanmaz.
```bash
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:terminal-oncesi iso-kys-api:latest
docker tag iso-kys-web:terminal-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```

**Tam temizlik (kod ve veritabanı):** Terminal tabloları silinir. Diğer veriler (iş emirleri, lotlar, kullanıcılar) değişmez. Sıra önemli: SQL, kod geri alınmadan önce çalışır, çünkü `geri-al-007.sql` dosyası yamayla gelir.
```bash
cd /opt/iso-kys/sunucu
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/terminal_geri_alma_oncesi_$(date +%Y%m%d_%H%M).dump" && echo "SU ANKI DURUM YEDEKLENDI"
docker compose stop api
docker compose exec -T yedek psql -v ON_ERROR_STOP=1 < geri-al-007.sql && echo "VERITABANI GERI ALINDI"
cd /opt/iso-kys && git apply -R iso-kys-terminal-asama1.patch && echo "KOD GERI ALINDI"
cd sunucu
docker tag iso-kys-api:terminal-oncesi iso-kys-api:latest
docker tag iso-kys-web:terminal-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```

Değişiklik izine (`degisiklik_izi`) yazılmış terminal satırları silinmez. Bu tablo tasarım gereği yalnızca eklemeye açık; satırlar zararsızdır.
