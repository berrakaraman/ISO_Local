-- 007_terminal.sql'i geri alir: terminal tablolarini siler ve migration kaydini kaldirir.
-- Mevcut tablolara (kullanici, birim, is_emri ...) dokunmaz. Terminal oturumlari ve cihaz anahtarlari gider.
-- Calistirmadan once API durdurulmali:  docker compose stop api
BEGIN;
DROP TABLE IF EXISTS terminal_istek;
DROP TABLE IF EXISTS terminal_oturum;
DROP TABLE IF EXISTS terminal_cihaz;
DROP TABLE IF EXISTS terminal_ayar;
DELETE FROM _migration WHERE ad = '007_terminal.sql';
COMMIT;
