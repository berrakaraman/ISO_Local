-- 013_recete_surum.sql'i geri alir (Tanimlar Paket B: recete surumleri, is emri recetesi).
-- DIKKAT: Yeni surumde girilen recete surumleri ve is emirlerine ozel receteler silinir. Eski "recete" tablosu
-- hic degismedigi icin eski surum, kurulumdan onceki recetelerle calisir.
-- Calistirmadan once API durdurulmali ve eski imaja donulmus olmali:  docker compose stop api
BEGIN;
DROP TABLE IF EXISTS is_emri_recete;
ALTER TABLE is_emri DROP COLUMN IF EXISTS recete_surum_id;
ALTER TABLE is_emri DROP COLUMN IF EXISTS recete_ozel;
ALTER TABLE is_emri DROP COLUMN IF EXISTS recete_gerekce;
ALTER TABLE is_emri DROP COLUMN IF EXISTS fire_yuzde;
DROP TABLE IF EXISTS recete_kalem;
DROP TABLE IF EXISTS recete_surum;
DELETE FROM _migration WHERE ad = '013_recete_surum.sql';
COMMIT;
