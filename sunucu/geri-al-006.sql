-- =====================================================================
-- GERI ALMA: 006_makine_cinsi_makara_olcumu.sql oncesine doner (12 Kasim 2026)
-- YALNIZCA bu projenin veritabaninda (iso_db) calistirin. Girilen kayitlar SILINMEZ; yalnizca
-- 006'nin ekledigi tablo / kolon / durum geri alinir. Tek transaction: hata olursa hicbir sey degismez.
--
-- Sunucuda (once API durdurulur, sonra kod geri alinir; README: sunucu/MAKARA_OLCUMU_KURULUM.md):
--   cd /opt/iso-kys/sunucu && docker compose stop api
--   docker compose exec -T db psql -U iso -d iso_db -v ON_ERROR_STOP=1 < geri-al-006.sql
-- =====================================================================
BEGIN;

-- 006 uygulanmamissa dokunma
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _migration WHERE ad = '006_makine_cinsi_makara_olcumu.sql') THEN
    RAISE EXCEPTION '006 uygulanmamis; geri alinacak bir sey yok.';
  END IF;
END $$;

-- 1) Makine tipi kolonu geri gelir (cins kodu eski listedeyse o, degilse DIGER)
ALTER TABLE makine ADD COLUMN tip text;
UPDATE makine m SET tip = CASE WHEN mc.kod IN ('ORGU','EKSTRUZYON','METRAJ','MASURA') THEN mc.kod ELSE 'DIGER' END
  FROM makine_cinsi mc WHERE mc.id = m.cinsi_id;
UPDATE makine SET tip = 'DIGER' WHERE tip IS NULL;
ALTER TABLE makine ALTER COLUMN tip SET NOT NULL;
ALTER TABLE makine ADD CONSTRAINT makine_tip_check CHECK (tip IN ('ORGU','EKSTRUZYON','METRAJ','MASURA','DIGER'));

-- 2) Firma ayarlari geri gelir: orgu cinsinin (yoksa ilk cinsin) suresi ve ilk parca yetkisi
UPDATE firma f SET ayarlar = f.ayarlar
    || jsonb_build_object('prosesOlcumAraligiDk', COALESCE(
         (SELECT CASE WHEN mc.olcum_kurali = 'YOK' THEN 0 ELSE COALESCE(mc.olcum_araligi_dk, 120) END
            FROM makine_cinsi mc WHERE mc.firma_id = f.id ORDER BY (mc.kod = 'ORGU') DESC, mc.kod LIMIT 1), 120))
    || jsonb_build_object('ilkParcaOperatorOnaylayabilir', COALESCE(
         (SELECT mc.olcumu_yapan = 'IKISI' FROM makine_cinsi mc WHERE mc.firma_id = f.id ORDER BY (mc.kod = 'ORGU') DESC, mc.kod LIMIT 1), false));

-- 3) Yeni makine kolonlari ve makine_cinsi tablosu kalkar
ALTER TABLE makine DROP COLUMN cinsi_id, DROP COLUMN urun_id, DROP COLUMN cikti_adi, DROP COLUMN parca_adi;
DROP TABLE makine_cinsi;

-- 4) "Olcum bekliyor" durumundaki isler "Uretimde"ye doner; eski durum listesi geri gelir
UPDATE is_emri SET durum = 'URETIMDE' WHERE durum = 'OLCUM_BEKLIYOR';
ALTER TABLE is_emri DROP CONSTRAINT is_emri_durum_check;
ALTER TABLE is_emri ADD CONSTRAINT is_emri_durum_check CHECK (durum IN
  ('PLANLANDI','ILK_PARCA_BEKLIYOR','URETIMDE','DURAKLATILDI','TAMAMLANDI','TAMAMLANDI_FARK','IPTAL'));

DROP INDEX IF EXISTS olcum_is_emri_zaman;

-- 5) Migration kaydi silinir (eski kod 006'yi bilmez; yeniden kurulursa tekrar uygulanir)
DELETE FROM _migration WHERE ad = '006_makine_cinsi_makara_olcumu.sql';

COMMIT;
