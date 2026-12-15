# El terminali 2. aşama: kurulum ve geri alma (15 Aralık 2026)

Bu güncelleme yalnızca **okuyan** uçlar ekler. Terminal hiçbir iş emrini, lotu ya da bobini değiştiremez.

Yeni uçlar:
- `GET /is-emirleri`, `/is-emirleri/{id}`, `/is-emirleri/{id}/akis`, `/is-emirleri/{id}/malzeme`
- `GET /secenekler/durus`, `/secenekler/hata`
- `GET /bildirimler`
- `POST /okutma`: yalnızca serbest okutma, yani barkodun ne olduğunu söyler, kayıt yazmaz.

Henüz açılmayan yazma işlemleri (iş emri okutması, başlat/duraklat, top bitir...) terminale "HENÜZ AÇIK DEĞİL" mesajı döndürür. Kayıt yazılmaz. Bu işlemler 3. aşamada açılacak.

1. aşamada yapılan iki düzeltme:
- Tanınmayan kartın hata kodu artık `KART_TANINMADI` (Akın'ın sunucusuyla aynı).
- Aynı işlem tekrar gelirse (409) terminal ilk cevabın aynısını alır. Tekrar anahtarı gövdedeki `olay_id` alanından da okunur.

Kurallar tek dosyada durur: `backend/src/services/terminal-kurallar.js`. Bu dosyada şunlar var: durum eşlemesi, akış adımları, duruş nedenleri, seçenek sınırları, bildirim süresi, sayfa boyu.

Tanımlar → Terminaller → **Test barkodları**: sistemdeki gerçek kayıtların barkodları. Terminalle ekrandan okutulabilir.

Veritabanında `008_terminal_okuma.sql` çalışır. Bu dosya `terminal_istek` tablosuna `cevap` sütununu ekler ve yeni `terminal_bildirim_okundu` tablosunu oluşturur. Mevcut tablolara dokunulmaz.

## Kurulum

Mac'te:
```bash
scp ~/Downloads/iso-kys-terminal-asama2.patch root@178.105.208.113:/opt/iso-kys/
```

Sunucuda:
```bash
# 1) Yedek
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/terminal2_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/terminal2_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_terminal2_$ZAMAN.txt && git diff > sunucu/yedekler/kod_oncesi_terminal2_$ZAMAN.diff && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:terminal2-oncesi && docker tag iso-kys-web:latest iso-kys-web:terminal2-oncesi && echo "IMAJ YEDEGI TAMAM"

# 2) Kontrol ve uygulama
git apply --check iso-kys-terminal-asama2.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-terminal-asama2.patch && echo "PATCH UYGULANDI"

# 3) Derleme (calisan sistem bu sirada etkilenmez)
cd /opt/iso-kys/sunucu && docker compose build api web

# 4) Calistirma ve test
docker compose up -d --no-deps api web
sleep 20; docker compose ps
docker compose logs --tail 30 api | grep -E "008|API calisiyor|HATA"
docker compose exec -T api node scripts/terminal-sozlesme-testi.js
```

## Geri alma

**Hızlı (derleme yok, birkaç saniye):** 1. aşamanın çalışan haline döner.
```bash
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:terminal2-oncesi iso-kys-api:latest
docker tag iso-kys-web:terminal2-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```

**Tam temizlik (kod ve veritabanı):** SQL, kod geri alınmadan önce çalışır, çünkü `geri-al-008.sql` dosyası yamayla gelir.
```bash
cd /opt/iso-kys/sunucu
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/terminal2_geri_alma_oncesi_$(date +%Y%m%d_%H%M).dump" && echo "SU ANKI DURUM YEDEKLENDI"
docker compose stop api
docker compose exec -T yedek psql -v ON_ERROR_STOP=1 < geri-al-008.sql && echo "VERITABANI GERI ALINDI"
cd /opt/iso-kys && git apply -R iso-kys-terminal-asama2.patch && echo "KOD GERI ALINDI"
cd sunucu
docker tag iso-kys-api:terminal2-oncesi iso-kys-api:latest
docker tag iso-kys-web:terminal2-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
Bu geri alma yalnızca 2. aşamayı kaldırır, 1. aşama çalışmaya devam eder.
