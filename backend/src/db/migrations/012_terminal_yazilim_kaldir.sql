-- El terminali yazilim rafi: "Raftan kaldir".
-- Kayit silinmez (guncelleme gecmisi ona bagli); yalnizca kaldirildi isaretlenir ve dosyasi diskten silinir.
-- Kaldirilan paketin surum numarasi bosa cikar: ayni numarayla dogru dosya yeniden yuklenebilir.
-- Geri alma: sunucu/geri-al-012.sql
ALTER TABLE terminal_yazilim ADD COLUMN kaldirildi timestamptz;
ALTER TABLE terminal_yazilim ADD COLUMN kaldiran uuid REFERENCES kullanici(id);
ALTER TABLE terminal_yazilim DROP CONSTRAINT terminal_yazilim_firma_id_surum_key;
CREATE UNIQUE INDEX terminal_yazilim_surum_tekil ON terminal_yazilim (firma_id, surum) WHERE kaldirildi IS NULL;
