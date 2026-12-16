# Makara / karantina etiketi kiosk'tan: kurulum ve geri alma (16 Aralık 2026)

El terminali yazıcıya bağlı değil. Terminalden "Makara bitti" ya da "Karantinaya ayır" yapılınca kayıt oluşur, ama etiket kâğıda basılmaz; kayıt **"Etiket basılmadı"** olarak gelir. Personel etiketi kiosk'taki web ekranından basar.

- **Üretim Emri (F-02):** Makarası ya da karantinası olan iş emrinin satırında `Top 1 · KR 3` gibi bir düğme görünür. Basılmamış etiket varsa yanında kırmızı `3 etiket` yazar. Düğmeye basınca satırın altında o işin makaraları ve karantinaları listelenir: barkod, tür (hata koduyla), miktar, kaydeden, etiket durumu ve **Etiket bas** düğmesi.
- **Etiket bas:** Etiket önizlemesi 3 baskı düğmesiyle açılır (Tam / QR / Barkod). İlk baskı gerekçe istemez; yazdırma penceresi açılınca "basıldı" olarak kaydedilir (kopya 1, kim, ne zaman). Satırda `Basıldı · saat · kişi` yazar.
- **Yeniden bas:** Daha önce basılmış etikette neden sorulur. Bu, Depo → Etiket yeniden bas ile aynı kural; kopya numarası ve neden kayda geçer.
- **Üretim Lot (F-03) ve Karantina / Red (F-04):** Basılmamış makara ve karantina satırlarında da **Etiket bas** düğmesi görünür. Basılma bilgisi birimin kendisinde tutulur. Hangi sayfadan basılırsa basılsın diğer sayfalarda da "basıldı" görünür ve çift ilk baskı olmaz (sunucu ikinci "ilk baskı"yı reddeder).
- **Terminal mesajı:** "Etiketi kiosk'tan basın".
- **Liste yenilenmesi:** Üretim Emri listesi ve açık satırlar 10 saniyede bir yenilenir; terminalden gelen yeni makara kendiliğinden görünür.

Web'den yapılan makara ve karantina eskisi gibi çalışır: kayıt anında etiket ekranda açılır ve basılmış sayılır.

Veritabanı değişikliği yok. Yeni uçlar: `GET /api/is-emirleri/:no/ciktilar`, `POST /api/birimler/:barkod/ilk-etiket`.

## Kurulum

Mac'te:
```bash
scp ~/Downloads/iso-kys-etiket-kiosk.patch root@178.105.208.113:/opt/iso-kys/
```

Sunucuda:
```bash
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/etiketkiosk_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/etiketkiosk_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_etiketkiosk_$ZAMAN.txt && git diff > sunucu/yedekler/kod_oncesi_etiketkiosk_$ZAMAN.diff && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:etiketkiosk-oncesi && docker tag iso-kys-web:latest iso-kys-web:etiketkiosk-oncesi && echo "IMAJ YEDEGI TAMAM"
git apply --check iso-kys-etiket-kiosk.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-etiket-kiosk.patch && echo "PATCH UYGULANDI"
cd /opt/iso-kys/sunucu && docker compose build api web
docker compose up -d --no-deps api web
sleep 20; docker compose ps
docker compose logs --tail 30 api | grep -E "API calisiyor|HATA"
docker compose exec -T api node scripts/terminal-sozlesme-testi.js
```

## Geri alma

**Hızlı:**
```bash
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:etiketkiosk-oncesi iso-kys-api:latest
docker tag iso-kys-web:etiketkiosk-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```

**Kodu da geri almak için:**
```bash
cd /opt/iso-kys && git apply -R iso-kys-etiket-kiosk.patch && echo "KOD GERI ALINDI"
```
Geri alma sırasında kiosk'tan basılmış etiketlerin kayıtları (kim, ne zaman) silinmez.
