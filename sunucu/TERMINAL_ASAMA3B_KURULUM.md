# El terminali 3b: kurulum ve geri alma (16 Aralık 2026)

Bu aşamada terminaldeki "İş emri işlemi seçin" ekranının işlemleri açılıyor. Kurallar web'deki "makara bitti", "karantina" ve "işi bitir" ile aynı; kod ortak (`services/isemri-islem.js`).

- **Makara bitti:** Operatör metrajı girer. Başarılı olursa `MAKARA KAPATILDI` çıkar, altında lot numarası ve toplam üretim yazar. Kurallar:
  - İlk parça onayı yoksa, proses ölçümü gecikmiş ya da uygun değilse, makara ölçümü bekleniyorsa ya da makinedeki bobin kullanılamaz durumdaysa terminal `HATA` verir ve nedenini gösterir.
  - Makaraya ölçüm gerekiyorsa iş "ölçüm bekliyor"a geçer ve terminal "Kalite ölçümünü bekleyin" der.
- **Karantinaya ayır:** Operatör hata kodunu ve miktarı girer. Başarılı olursa `KARANTİNAYA ALINDI` çıkar ve KR numarası yazar. Web'deki gibi Kalite rolü de yapabilir.
  - Terminalin bağlantı yokken kullandığı kendi kodları (OLCU, YUZEY, RENK, KOPMA, DIGER) bizde yoksa kayıt "Diğer" koduna yazılır ve terminalin gönderdiği kod nota eklenir. "Diğer" kodu da tanımlı değilse `HATA KODU YOK` çıkar.
- **İşi bitir:** Operatör artan hammadde kilosunu girer.
  - Tek bobin bağlıysa artan o bobine yazılır ve bobin depoya iade edilir.
  - Artan 0 girilirse bağlı bütün bobinler tükendi sayılır.
  - Birden fazla bobin bağlıyken artan 0'dan büyükse `BİRDEN FAZLA BOBİN · Web'den bitirin` çıkar.
  - Malzeme farkı toleransı aşarsa `İŞ BİTTİ · FARK VAR` çıkar; şef açıklamayı web'den yazar.
- **Kabul:** Bizde iş havuzu yok, bu yüzden kayıt yazılmaz ve `ZATEN ATANMIŞ` çıkar.
- **Onay bildirimi:** Kaliteci iş emrini onaylayınca ya da reddedince terminalin bildirimlerine `İŞ EMRİ ONAYLANDI · IE-…` ya da `İŞ EMRİ REDDEDİLDİ · IE-…` düşer. Ret bildiriminde neden de yazar.
- **Etiket:** Makara ve karantina etiketleri terminalden basılmaz. Terminal "Etiketi web'den basın" der; etiket o barkodun İzle sayfasından basılır. Kiosk'tan otomatik baskı 4. aşamada yapılacak.

Veritabanı değişikliği yok, yeni migration yok.

Testler:

- `scripts/terminal-sozlesme-testi.js` sunucuda çalışır. 3b'yi yalnızca kayıt yazmayan yollarla dener: başlamamış iş, tanımsız kod, kabul. Gerçek veriye dokunmaz.
- `scripts/terminal-islem-testi.js` 3a ve 3b'nin uçtan uca akışını (98 kontrol) yalnızca **boş test veritabanında** dener. Bu test **sunucuda çalıştırılmaz**.

## Kurulum

Mac'te:
```bash
scp ~/Downloads/iso-kys-terminal-asama3b.patch root@178.105.208.113:/opt/iso-kys/
```

Sunucuda:
```bash
# 1) Yedek
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/terminal3b_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/terminal3b_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_terminal3b_$ZAMAN.txt && git diff > sunucu/yedekler/kod_oncesi_terminal3b_$ZAMAN.diff && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:terminal3b-oncesi && docker tag iso-kys-web:latest iso-kys-web:terminal3b-oncesi && echo "IMAJ YEDEGI TAMAM"

# 2) Kontrol ve uygulama
git apply --check iso-kys-terminal-asama3b.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-terminal-asama3b.patch && echo "PATCH UYGULANDI"

# 3) Derleme
cd /opt/iso-kys/sunucu && docker compose build api web

# 4) Calistirma ve test
docker compose up -d --no-deps api web
sleep 20; docker compose ps
docker compose logs --tail 30 api | grep -E "API calisiyor|HATA"
docker compose exec -T api node scripts/terminal-sozlesme-testi.js
```

## Geri alma

**Hızlı (birkaç saniye):** Program 3a haline döner. Terminal bu işlemlerde yine "HENÜZ AÇIK DEĞİL" der.
```bash
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:terminal3b-oncesi iso-kys-api:latest
docker tag iso-kys-web:terminal3b-oncesi iso-kys-web:latest
docker compose up -d --no-deps --force-recreate api web
```

**Kodu da geri almak için:** Veritabanı değişikliği olmadığı için SQL adımı yok.
```bash
cd /opt/iso-kys && git apply -R iso-kys-terminal-asama3b.patch && echo "KOD GERI ALINDI"
```

Terminalden kapatılmış makaralar, karantina parçaları ve bitirilmiş işler gerçek üretim kaydıdır. Geri almada silinmezler.
