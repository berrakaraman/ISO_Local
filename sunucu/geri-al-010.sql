-- 010_terminal_islem.sql'i geri alir. Mevcut tablolara dokunmaz.
-- Terminalden yapilan baslat / duraklat / hammadde baglama kayitlari SILINMEZ (is emri ve bobin
-- kayitlarinda kalir); yalnizca makine okutma kayitlari ve sorunlu okutma listesi silinir.
-- Calistirmadan once API durdurulmali:  docker compose stop api
BEGIN;
DROP TABLE IF EXISTS terminal_sorun;
DROP TABLE IF EXISTS terminal_makine_dogrulama;
ALTER TABLE terminal_ayar DROP COLUMN IF EXISTS makine_dogrulama_zorunlu;
DELETE FROM _migration WHERE ad = '010_terminal_islem.sql';
COMMIT;
