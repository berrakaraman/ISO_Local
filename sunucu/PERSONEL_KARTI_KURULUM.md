# Personel kartı: kurulum ve geri alma (16 Aralık 2026)

Bu güncelleme, her personel için 100×50 mm etikete basılan bir kart ekler. Kartı el terminalinde okutan kişi o personel olarak işlem yapar.

Ekranda ne değişir (Tanımlar → Kullanıcılar):
- Yeni sütun: **Sicil / personel kartı**. Kartı olan kişinin kodu yeşil görünür, kartı olmayanda "Kart basılmadı" yazar.
- **Kart bas**: Kişinin kartı yoksa önce kart oluşturulur, sonra yazdırma penceresi açılır. Kartı varsa aynı kart yeniden basılır ve kod değişmez.
- **Yenile**: Kart kaybolursa ya da çalınırsa kullanılır. Gerekçe istenir. Yeni kod üretilir ve eski kart o an geçersiz olur.
- **Tüm kartları bas**: Sicil numarası olan bütün aktif kişileri basar. Kartı olmayanlara önce kart oluşturulur, var olan kartlar değişmez. Her kart ayrı bir etikete basılır.
- Kullanıcı penceresine **Sicil no** ve **PIN** alanları eklendi. Yalnızca el terminali kullanacak bir kişi, kullanıcı adı ve şifre olmadan sicil no ve PIN ile tanımlanabilir.

Güvenli kural:
- Kart kodu `PR-<sicil>-<4 karakter>` biçimindedir, örneğin `PR-1215-TMNP`. Son 4 karakter rastgeledir. Birbirine benzeyen harfler kullanılmaz (0/O, 1/I gibi).
- Kartı basılan kişi yalnızca tam kart koduyla tanınır. Biri `PR-1215` yazıp barkod basarsa sistem bu barkodu kabul etmez.
- Kartı henüz basılmamış kişi eskisi gibi sicil numarasıyla tanınır. Bu yüzden kurulumdan sonra bugünkü çalışma bozulmaz.
- Kiosk ekranında kartla giriş henüz yok, orada herkes yine kullanıcı adı ve şifreyle girer. Sunucu tarafı (kart + PIN) hazır, ekranı kiosk aşamasında yapılacak.
- Sicil numarası değişirse eski kart geçersiz olur ve yeni kart basılmalıdır.
- Değişiklik izinde kart kodu maskeli görünür (`PR-1215-••••`). Gerçek kod ekranda yalnızca yöneticiye görünür.

Veritabanında `009_personel_karti.sql` çalışır. Bu dosya `kullanici` tablosuna iki boş sütun ekler: `kart_kodu` ve `kart_zamani`. Başka hiçbir tabloya dokunmaz.

## Kurulum

Mac'te:
```bash
scp ~/Downloads/iso-kys-personel-karti.patch root@178.105.208.113:/opt/iso-kys/
```

Sunucuda:
```bash
# 1) Yedek
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/kart_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/kart_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_kart_$ZAMAN.txt && git diff > sunucu/yedekler/kod_oncesi_kart_$ZAMAN.diff && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:kart-oncesi && docker tag iso-kys-web:latest iso-kys-web:kart-oncesi && echo "IMAJ YEDEGI TAMAM"

# 2) Kontrol ve uygulama
git apply --check iso-kys-personel-karti.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-personel-karti.patch && echo "PATCH UYGULANDI"

# 3) Derleme (calisan sistem bu sirada etkilenmez)
cd /opt/iso-kys/sunucu && docker compose build api web

# 4) Calistirma ve test
docker compose up -d --no-deps api web
sleep 20; docker compose ps
docker compose logs --tail 30 api | grep -E "009|API calisiyor|HATA"
docker compose exec -T api node scripts/terminal-sozlesme-testi.js
```

## Geri alma

**Hızlı (derleme yok, birkaç saniye):** Program bir önceki haline döner. Veritabanındaki iki yeni sütun yerinde kalır ama eski program bunları kullanmaz. Bu durumda basılmış kartlar terminalde çalışmaz, web girişi etkilenmez.
```bash
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:kart-oncesi iso-kys-api:latest
docker tag iso-kys-web:kart-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```

**Tam temizlik (kod ve veritabanı):** SQL komutu, kod geri alınmadan önce çalıştırılır, çünkü `geri-al-009.sql` dosyası yamayla gelir. Bu işlemden sonra basılmış bütün kartlar geçersiz olur.
```bash
cd /opt/iso-kys/sunucu
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/kart_geri_alma_oncesi_$(date +%Y%m%d_%H%M).dump" && echo "SU ANKI DURUM YEDEKLENDI"
docker compose stop api
docker compose exec -T yedek psql -v ON_ERROR_STOP=1 < geri-al-009.sql && echo "VERITABANI GERI ALINDI"
cd /opt/iso-kys && git apply -R iso-kys-personel-karti.patch && echo "KOD GERI ALINDI"
cd sunucu
docker tag iso-kys-api:kart-oncesi iso-kys-api:latest
docker tag iso-kys-web:kart-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
Bu geri alma yalnızca personel kartını kaldırır. Etiket baskısı ile terminalin 1. ve 2. aşaması çalışmaya devam eder.
