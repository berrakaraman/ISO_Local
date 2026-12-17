-- 012_terminal_yazilim_kaldir.sql'i geri alir.
-- DIKKAT: Raftan kaldirilmis paketlerin kayitlari da silinir (dosyalari zaten silinmisti) ve onlara bagli
-- guncelleme olaylarinin paket baglantisi bosaltilir. Ayni surum iki kez varsa geri alma durur.
-- Calistirmadan once API durdurulmali:  docker compose stop api
BEGIN;
UPDATE terminal_guncelleme_olay SET yazilim_id = NULL
 WHERE yazilim_id IN (SELECT id FROM terminal_yazilim WHERE kaldirildi IS NOT NULL);
DELETE FROM terminal_yazilim WHERE kaldirildi IS NOT NULL;
DROP INDEX IF EXISTS terminal_yazilim_surum_tekil;
ALTER TABLE terminal_yazilim ADD CONSTRAINT terminal_yazilim_firma_id_surum_key UNIQUE (firma_id, surum);
ALTER TABLE terminal_yazilim DROP COLUMN kaldiran;
ALTER TABLE terminal_yazilim DROP COLUMN kaldirildi;
DELETE FROM _migration WHERE ad = '012_terminal_yazilim_kaldir.sql';
COMMIT;
