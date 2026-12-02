# Makara ölçümü güncellemesi: kurulum ve geri alma (12 Kasım 2026)

Bu güncelleme şunları getirir:

- **Makine cinsleri** (Tanımlar → Makine cinsleri): Her fabrika kendi cinslerini tanımlar. Proses ölçümünün ne zaman yapılacağı (makara değişiminde, süreye göre, ikisi birden, yok) ve ilk parça ile makara ölçümünü kimin yapacağı cinse göre belirlenir.
- **Makine kartı**: cinsi, ürettiği ürün, makineden çıkanın adı (Top, Makara, Bobin) ve kesilen parçanın adı.
- **İş emri**: Ürün seçilmez, makineden gelir.
- **Makara değişimi**: Makara bitince iş "Ölçüm bekliyor" olur ve kaliteye paslanır. Yeni makaranın ölçümü uygun çıkmadan sonraki makara kapatılamaz. Kalite gecikirse uyarı verilir.
- **Ekranlar**: F-03'te "Makara bitti" düğmesi. Makineler ekranından ürün değiştirilebilir. Makara etiketine ve Ürün Hikâyesi'ne o makaranın ölçümü yazılır.

Veritabanında `006_makine_cinsi_makara_olcumu.sql` çalışır. API açılırken bu işlem kendiliğinden yapılır. Mevcut makineler eski tiplerinin adıyla cinslere taşınır ve kural bugünkü gibi "süreye göre, 120 dk" olarak kalır. Makara kuralını açmak için Tanımlar → Makine cinsleri ekranından Örgü ve Ekstrüzyon'u "Makara değişiminde" yapın. Demo yenilenirse bu ayar kendiliğinden yapılır.

## Kurulum (sunucuda, `/opt/iso-kys`)

```bash
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M)
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/guncelleme_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/guncelleme_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM: guncelleme_oncesi_$ZAMAN.dump"
cd /opt/iso-kys && git diff > sunucu/yedekler/kod_oncesi_$ZAMAN.diff && echo "KOD DURUMU KAYDEDILDI"
git apply --check iso-kys-makara-olcumu.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-makara-olcumu.patch && echo "PATCH UYGULANDI"
cd sunucu && docker compose up -d --build
docker compose logs --tail 30 api | grep -E "006|API calisiyor|HATA"
```

## Geri alma

Bu işlemde kayıtlar silinmez. "Ölçüm bekliyor" durumundaki işler "Üretimde"ye döner.

```bash
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M)
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/geri_alma_oncesi_$ZAMAN.dump" && echo "SU ANKI DURUM YEDEKLENDI"
docker compose stop api
docker compose exec -T yedek psql -v ON_ERROR_STOP=1 < geri-al-006.sql && echo "VERITABANI GERI ALINDI"
cd /opt/iso-kys && git apply -R iso-kys-makara-olcumu.patch && echo "KOD GERI ALINDI"
cd sunucu && docker compose up -d --build
```

Güncellemeden önceki veriye birebir dönmek isterseniz, `geri-al-006.sql` çalıştırıldıktan sonra ve API durmuşken şunu çalıştırın:

```bash
docker compose exec -T yedek pg_restore --clean --if-exists --no-owner --single-transaction -d iso_db /yedekler/guncelleme_oncesi_XXXXXXXX_XXXX.dump
```

Bu durumda güncellemeden sonra girilen kayıtlar gider. Bu yedek, 006 uygulanmış bir şemanın üstüne doğrudan **yüklenemez**. Yeni bağlantılar yüzünden işlem iptal olur (veri bozulmaz). Bu yüzden önce `geri-al-006.sql` çalıştırılmalı.
