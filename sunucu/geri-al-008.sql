-- 008_terminal_okuma.sql'i geri alir. Mevcut tablolara dokunmaz.
-- Calistirmadan once API durdurulmali:  docker compose stop api
BEGIN;
DROP TABLE IF EXISTS terminal_bildirim_okundu;
ALTER TABLE terminal_istek DROP COLUMN IF EXISTS cevap;
DELETE FROM _migration WHERE ad = '008_terminal_okuma.sql';
COMMIT;
