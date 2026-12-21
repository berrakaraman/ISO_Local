-- 014_depo_teslimat_hazirlik.sql'i geri alir (Depo Paket 1: teslimat, palet, belge, is emri hazirligi).
-- DIKKAT: Yeni surumde girilen teslimat bilgileri (irsaliye / fatura no), palet kayitlari, YUKLENEN BELGELER ve
-- hazirlik kayitlari silinir. Lotlar, ambalajlar, onaylar, cekisler ve uretim kayitlari KALIR (eski surum onlari
-- aynen gosterir). Belgeleri saklamak istiyorsaniz once Depo -> Belgeler'den indirin.
-- Calistirmadan once API durdurulmali ve eski imaja donulmus olmali:  docker compose stop api
BEGIN;
SET LOCAL iso.silme_izni = 'evet';
DROP TABLE IF EXISTS is_emri_hazirlik;
DROP TABLE IF EXISTS belge_dosya;
DROP TABLE IF EXISTS belge;
ALTER TABLE birim DROP COLUMN IF EXISTS palet_id;
DROP TABLE IF EXISTS palet;
ALTER TABLE lot DROP COLUMN IF EXISTS teslimat_id;
DROP TABLE IF EXISTS teslimat;
UPDATE firma SET ayarlar = ayarlar - 'isEmriStokKontrolu' - 'depoHazirlikZorunlu';
DELETE FROM _migration WHERE ad = '014_depo_teslimat_hazirlik.sql';
COMMIT;
