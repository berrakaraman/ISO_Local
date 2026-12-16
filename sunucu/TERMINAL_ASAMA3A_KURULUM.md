# El terminali 3a: kurulum ve geri alma (16 Aralık 2026)

Bu aşamayla terminal ilk kez kayıt yazıyor. Açılan işlemler:

- **Makine doğrulama:** İş emri ekranında makine etiketi okutulur. Doğru makine okutulursa `MAKİNE ONAYLANDI`, başka bir makine okutulursa `YANLIŞ MAKİNE` çıkar. Aynı etiket tekrar okutulursa `ZATEN OKUTULDU` çıkar.
- **Başlat / Duraklat (nedenli) / Devam et:** Web'deki kodun aynısı çalışır (`services/isemri-islem.js`). Onaylanmamış iş başlatılamaz. Aynı makinede başka iş çalışıyorsa başlatılamaz. İlk parça ve makara kuralları web'deki gibi işler.
- **Hammadde bobini okutma (makineye bağlama):** Kurallar web'deki "bağla" ile aynıdır. Uygun bobin `KABUL EDİLDİ` olur. Kalite onayı olmayan, karantinadaki, reçetede olmayan, sistemde bulunmayan ya da başka bir işe bağlı bobin `HATA` verir. Aynı bobin tekrar okutulursa `ZATEN OKUTULDU` çıkar.
- **Onay bekleyen iş emri** terminalde `ONAY BEKLİYOR` olarak görünür ve başlatılamaz.

Verilen kararlar (hepsi sonradan değiştirilebilir):

1. Makine okutulmadan terminalden başlatılamaz. Ayar: Tanımlar → Terminaller → "Terminalden başlatmadan önce makine etiketi okutulsun" (varsayılan açık). Web bu ayardan etkilenmez. Şef iş emrinin makinesini değiştirirse yeni makinenin okutulması gerekir.
2. Sıra web'deki gibidir: makine okutulur, BAŞLAT'a basılır, sonra hammadde okutulur, sonra kalite ilk parçayı onaylar. Başlamadan bobin okutulursa terminalde `ÖNCE BAŞLATIN` çıkar.
3. Onay bekleyen iş listede görünür ama başlatılamaz.

Diğer kurallar:

- Her kayıt kartı okutan personelin adına yazılır. Değişiklik izinde cihaz adı görünür (örneğin `ET-01`). Yetki web'deki gibidir: Operatör ya da Üretim şefi yapabilir (Yönetici her şeyi yapabilir). Yalnızca Kalite rolü olan kişi bu işlemleri yapamaz.
- Bağlantı yokken okutulup sonradan gelen kayıtlarda kurallar yeniden kontrol edilir. Kurala uymayan kayıt **yazılmaz** ve **Sorunlu okutmalar** listesine düşer. Bu liste Yönetici için Tanımlar → Terminaller'de, Üretim şefi için Tanımlar → Terminal okutmaları'nda görünür.
- Duraklatma nedeni değişiklik izine "Duruş nedeni: Arıza" gibi yazılır. Terminalin kendi kodları da tanınır: `MALZEME` "Malzeme bekleniyor", `AYAR` "Ayar / kalıp değişimi" olarak kaydedilir.
- Henüz açık olmayanlar: top bitir, karantina, işi bitir, kabul (3b) ve depo okutmaları (5. aşama). Bunlar eskisi gibi "HENÜZ AÇIK DEĞİL" der ve kayıt yazmaz.

Veritabanında `010_terminal_islem.sql` çalışır. Bu dosya `terminal_ayar` tablosuna bir sütun ekler ve iki yeni tablo oluşturur: `terminal_makine_dogrulama` ve `terminal_sorun`. Mevcut tablolara dokunmaz.

Testler:

- `scripts/terminal-sozlesme-testi.js` sunucuda çalışır. 3a'yı yalnızca kayıt yazmayan yollarla dener: yanlış makine, oturum olmadan istek, başlamamış işi duraklatmak, makine okutulmadan başlatmak. Gerçek veriye dokunmaz. Kendi geçici cihazının kayıtlarını siler.
- `scripts/terminal-islem-testi.js` uçtan uca akışı (58 kontrol) yalnızca **boş test veritabanında** dener. Bu test **sunucuda çalıştırılmaz**.

## Kurulum

Mac'te:
```bash
scp ~/Downloads/iso-kys-terminal-asama3a.patch root@178.105.208.113:/opt/iso-kys/
```

Sunucuda:
```bash
# 1) Yedek
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/terminal3a_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/terminal3a_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_terminal3a_$ZAMAN.txt && git diff > sunucu/yedekler/kod_oncesi_terminal3a_$ZAMAN.diff && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:terminal3a-oncesi && docker tag iso-kys-web:latest iso-kys-web:terminal3a-oncesi && echo "IMAJ YEDEGI TAMAM"

# 2) Kontrol ve uygulama
git apply --check iso-kys-terminal-asama3a.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-terminal-asama3a.patch && echo "PATCH UYGULANDI"

# 3) Derleme (calisan sistem bu sirada etkilenmez)
cd /opt/iso-kys/sunucu && docker compose build api web

# 4) Calistirma ve test
docker compose up -d --no-deps api web
sleep 20; docker compose ps
docker compose logs --tail 30 api | grep -E "010|API calisiyor|HATA"
docker compose exec -T api node scripts/terminal-sozlesme-testi.js
```

## Geri alma

**Hızlı (derleme yok, birkaç saniye):** Program personel kartı aşamasındaki haline döner. Yeni tablolar veritabanında kalır ama eski program onları kullanmaz. Terminal yine "HENÜZ AÇIK DEĞİL" der.
```bash
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:terminal3a-oncesi iso-kys-api:latest
docker tag iso-kys-web:terminal3a-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```

**Tam temizlik (kod ve veritabanı):** SQL komutu, kod geri alınmadan önce çalıştırılır, çünkü `geri-al-010.sql` dosyası yamayla gelir. Terminalden yapılmış başlat, duraklat ve bobin bağlama kayıtları silinmez; bunlar iş emri ve bobin kayıtlarında kalır. Silinen yalnızca makine okutma kayıtları ve sorunlu okutma listesidir.
```bash
cd /opt/iso-kys/sunucu
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/terminal3a_geri_alma_oncesi_$(date +%Y%m%d_%H%M).dump" && echo "SU ANKI DURUM YEDEKLENDI"
docker compose stop api
docker compose exec -T yedek psql -v ON_ERROR_STOP=1 < geri-al-010.sql && echo "VERITABANI GERI ALINDI"
cd /opt/iso-kys && git apply -R iso-kys-terminal-asama3a.patch && echo "KOD GERI ALINDI"
cd sunucu
docker tag iso-kys-api:terminal3a-oncesi iso-kys-api:latest
docker tag iso-kys-web:terminal3a-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```
Bu geri alma yalnızca 3a'yı kaldırır. Personel kartı, etiket baskısı ve terminalin 1. ve 2. aşaması çalışmaya devam eder.
