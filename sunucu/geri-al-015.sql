-- 015_numune_boyu_kaldir.sql'i geri alir: urun tablosuna numune_boyu kolonunu geri ekler.
-- Butun urunlerde deger 1 olur (eski surum bos degeri zaten 1 m sayiyordu; davranis ayni kalir).
-- Alinmis numunelerin kayitlarina dokunmaz.
-- Calistirmadan once API durdurulmali:  docker compose stop api
BEGIN;
ALTER TABLE urun ADD COLUMN IF NOT EXISTS numune_boyu numeric DEFAULT 1;
DELETE FROM _migration WHERE ad = '015_numune_boyu_kaldir.sql';
COMMIT;
