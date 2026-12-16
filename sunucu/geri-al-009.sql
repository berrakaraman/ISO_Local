-- 009_personel_karti.sql'i geri alir: kart kodlari silinir, herkes yeniden sicil numarasiyla girer.
-- Basilmis kartlar gecersiz olur. Calistirmadan once API durdurulmali:  docker compose stop api
BEGIN;
DROP INDEX IF EXISTS kullanici_kart_kodu;
ALTER TABLE kullanici DROP COLUMN IF EXISTS kart_kodu, DROP COLUMN IF EXISTS kart_zamani;
DELETE FROM _migration WHERE ad = '009_personel_karti.sql';
COMMIT;
