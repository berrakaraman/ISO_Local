-- 011_terminal_yazilim.sql'i geri alir. Mevcut tablolara dokunmaz (terminal_cihaz'a eklenen bos kolon disinda).
-- Yuklenen paket dosyalari docker volume'da kalir (iso-kys_terminal-yazilim); veritabanindan yalnizca kayitlari silinir.
-- Calistirmadan once API durdurulmali:  docker compose stop api
BEGIN;
DROP TABLE IF EXISTS terminal_guncelleme_olay;
DROP TABLE IF EXISTS terminal_yazilim_yayin;
DROP TABLE IF EXISTS terminal_yazilim;
ALTER TABLE terminal_cihaz DROP COLUMN IF EXISTS ekran_yazilim;
DELETE FROM _migration WHERE ad = '011_terminal_yazilim.sql';
COMMIT;
