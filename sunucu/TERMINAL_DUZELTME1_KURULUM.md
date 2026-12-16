# El terminali düzeltme 1: kurulum ve geri alma (16 Aralık 2026)

Sahadaki testten sonra yapılan 3 küçük düzeltme. Veritabanı değişikliği yok.

1. **Malzeme ekranı depodaki uygun bobinleri de gösterir.** Bunlar reçetedeki malzemeden, kalite kabul etmiş ve bir işe bağlı olmayan bobinlerdir; raf yeriyle ve en eski bobin önce listelenir. Liste sırası: makineye bağlı (`baglandi`), hatta (`cekildi`), depoda (`depoda`). Depodan en çok 20 bobin listelenir. Durum yazıları ve bu sınır `services/terminal-kurallar.js` dosyasında (`MALZEME_DURUM`, `MALZEME_DEPO_EN_COK`) değiştirilebilir.
2. **Hammadde adımında bobin yerine başka bir barkod okutulursa doğru mesaj çıkar.** Örneğin iş emri, makara, karantina, numune, makine, raf ya da personel kartı okutulursa ekranda `YANLIŞ BARKOD · Bu bir iş emri barkodu · Hammadde bobini okutun` yazar. `LOT BULUNAMADI` yalnızca gerçekten tanınmayan barkodda çıkar.
3. **`YANLIŞ MALZEME` mesajı beklenen malzemeyi de söyler.** Örnek: `Beklenen: PA6 granül, Siyah masterbatch`.

## Kurulum

Mac'te:
```bash
scp ~/Downloads/iso-kys-terminal-duzeltme1.patch root@178.105.208.113:/opt/iso-kys/
```

Sunucuda:
```bash
cd /opt/iso-kys/sunucu
ZAMAN=$(date +%Y%m%d_%H%M); echo $ZAMAN
docker compose exec -T yedek sh -c "pg_dump -Fc -f /yedekler/duzeltme1_oncesi_$ZAMAN.dump && pg_restore --list /yedekler/duzeltme1_oncesi_$ZAMAN.dump >/dev/null" && echo "VERITABANI YEDEGI TAMAM"
cd /opt/iso-kys && git status --short > sunucu/yedekler/kod_durumu_duzeltme1_$ZAMAN.txt && git diff > sunucu/yedekler/kod_oncesi_duzeltme1_$ZAMAN.diff && echo "KOD DURUMU KAYDEDILDI"
docker tag iso-kys-api:latest iso-kys-api:duzeltme1-oncesi && docker tag iso-kys-web:latest iso-kys-web:duzeltme1-oncesi && echo "IMAJ YEDEGI TAMAM"
git apply --check iso-kys-terminal-duzeltme1.patch && echo "PATCH UYGULANABILIR"
git apply iso-kys-terminal-duzeltme1.patch && echo "PATCH UYGULANDI"
cd /opt/iso-kys/sunucu && docker compose build api
docker compose up -d --no-deps api
sleep 20; docker compose ps
docker compose logs --tail 30 api | grep -E "API calisiyor|HATA"
docker compose exec -T api node scripts/terminal-sozlesme-testi.js
```

Bu düzeltme yalnızca API'yi değiştiriyor; web ekranı aynı kalıyor. Bu yüzden yalnızca `api` derlenir.

## Geri alma

**Hızlı:**
```bash
cd /opt/iso-kys/sunucu
docker tag iso-kys-api:duzeltme1-oncesi iso-kys-api:latest
docker compose up -d --no-deps --force-recreate api
```

**Kodu da geri almak için:**
```bash
cd /opt/iso-kys && git apply -R iso-kys-terminal-duzeltme1.patch && echo "KOD GERI ALINDI"
```
