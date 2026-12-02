-- =====================================================================
-- 006 - Makine cinsleri, makinenin urunu, makara degisiminde olcum (12 Kasim 2026 toplantisi)
--
--  1) makine_cinsi: her firma kendi makine cinslerini tanimlar (Orgu, Ekstruder, Bobinoz...).
--     Proses olcum kurali cinse gore belirlenir:
--       MAKARA  -> her N makara (top) degisiminde yeni makaranin basindan olcum
--       SURE    -> en gec X dakikada bir olcum (eski firma ayari)
--       IKISI   -> ikisi birden (hangisi once gelirse)
--       YOK     -> proses olcumu istenmez
--     Ilk parca ve makara olcumunu kim yapar: KALITE ya da IKISI (kalite veya operator).
--  2) makine: cinsi, urettigi urun, makineden cikanin adi (Top / Makara / Bobin) ve
--     kesilen parcanin adi (Makara / Kangal / Paket). Is emrinde urun artik makineden gelir.
--  3) is_emri durumuna OLCUM_BEKLIYOR eklenir (makara degisti, kalitenin olcumu bekleniyor).
--  4) Firma ayarlarindaki prosesOlcumAraligiDk ve ilkParcaOperatorOnaylayabilir makine cinsine tasinir.
-- Eski sabit makine tipi listesi (ORGU, EKSTRUZYON, METRAJ, MASURA, DIGER) kalkar; mevcut makineler
-- ayni isimli cinslere otomatik tasinir. Mevcut davranis degismez (kural: SURE, ayni dakika).
-- =====================================================================

-- 1) Makine cinsleri
CREATE TABLE makine_cinsi (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id         uuid NOT NULL REFERENCES firma(id),
  kod              text NOT NULL CHECK (kod ~ '^[A-Z0-9-]+$'),
  ad               text NOT NULL,
  olcum_kurali     text NOT NULL DEFAULT 'MAKARA' CHECK (olcum_kurali IN ('MAKARA','SURE','IKISI','YOK')),
  olcum_her_makara int  NOT NULL DEFAULT 1 CHECK (olcum_her_makara BETWEEN 1 AND 100),
  olcum_araligi_dk int  CHECK (olcum_araligi_dk IS NULL OR olcum_araligi_dk BETWEEN 1 AND 1440),
  olcum_uyari_dk   int  NOT NULL DEFAULT 15 CHECK (olcum_uyari_dk BETWEEN 0 AND 1440),
  olcumu_yapan     text NOT NULL DEFAULT 'KALITE' CHECK (olcumu_yapan IN ('KALITE','IKISI')),
  aktif            boolean NOT NULL DEFAULT true,
  UNIQUE (firma_id, kod),
  CHECK (olcum_kurali NOT IN ('SURE','IKISI') OR olcum_araligi_dk IS NOT NULL)
);
CREATE TRIGGER makine_cinsi_silinemez BEFORE DELETE ON makine_cinsi FOR EACH ROW EXECUTE FUNCTION silme_yasak();
CREATE TRIGGER makine_cinsi_bosaltilamaz BEFORE TRUNCATE ON makine_cinsi FOR EACH STATEMENT EXECUTE FUNCTION silme_yasak();

-- 2) Makine karti
ALTER TABLE makine
  ADD COLUMN cinsi_id  uuid REFERENCES makine_cinsi(id),
  ADD COLUMN urun_id   uuid REFERENCES urun(id),
  ADD COLUMN cikti_adi text NOT NULL DEFAULT 'Top' CHECK (length(trim(cikti_adi)) BETWEEN 1 AND 30),
  ADD COLUMN parca_adi text NOT NULL DEFAULT 'Makara' CHECK (length(trim(parca_adi)) BETWEEN 1 AND 30);

-- Mevcut makineler: eski tipten ayni isimli cins. Kural bugunku firma ayarindan (davranis degismez).
INSERT INTO makine_cinsi (firma_id, kod, ad, olcum_kurali, olcum_araligi_dk, olcumu_yapan)
SELECT DISTINCT
       m.firma_id,
       m.tip,
       CASE m.tip WHEN 'ORGU' THEN 'Örgü' WHEN 'EKSTRUZYON' THEN 'Ekstrüzyon' WHEN 'METRAJ' THEN 'Metraj'
                  WHEN 'MASURA' THEN 'Masura' ELSE 'Diğer' END,
       CASE WHEN COALESCE((f.ayarlar->>'prosesOlcumAraligiDk')::numeric, 120) > 0 THEN 'SURE' ELSE 'YOK' END,
       CASE WHEN COALESCE((f.ayarlar->>'prosesOlcumAraligiDk')::numeric, 120) > 0
            THEN LEAST(1440, GREATEST(1, round(COALESCE((f.ayarlar->>'prosesOlcumAraligiDk')::numeric, 120))))::int END,
       CASE WHEN COALESCE((f.ayarlar->>'ilkParcaOperatorOnaylayabilir')::boolean, false) THEN 'IKISI' ELSE 'KALITE' END
  FROM makine m JOIN firma f ON f.id = m.firma_id;

UPDATE makine m SET cinsi_id = mc.id
  FROM makine_cinsi mc WHERE mc.firma_id = m.firma_id AND mc.kod = m.tip;

-- Makinenin urunu: o makinede acilmis son is emrinin urunu
UPDATE makine m SET urun_id = x.urun_id
  FROM (SELECT DISTINCT ON (makine_id) makine_id, urun_id FROM is_emri ORDER BY makine_id, olusturma_zamani DESC) x
 WHERE x.makine_id = m.id;

ALTER TABLE makine ALTER COLUMN cinsi_id SET NOT NULL;
ALTER TABLE makine DROP COLUMN tip;
CREATE INDEX ON makine (firma_id, cinsi_id);

-- 3) Is emri durumu: OLCUM_BEKLIYOR
DO $$
DECLARE ad text;
BEGIN
  SELECT conname INTO ad FROM pg_constraint
   WHERE conrelid = 'is_emri'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%ILK_PARCA_BEKLIYOR%';
  IF ad IS NOT NULL THEN
    EXECUTE format('ALTER TABLE is_emri DROP CONSTRAINT %I', ad);
  END IF;
END $$;
ALTER TABLE is_emri ADD CONSTRAINT is_emri_durum_check CHECK (durum IN
  ('PLANLANDI','ILK_PARCA_BEKLIYOR','URETIMDE','OLCUM_BEKLIYOR','DURAKLATILDI','TAMAMLANDI','TAMAMLANDI_FARK','IPTAL'));

-- Olcumleri makara (top) zaman araliginda aramak icin
CREATE INDEX IF NOT EXISTS olcum_is_emri_zaman ON olcum (is_emri_id, zaman);

-- 4) Tasinan firma ayarlari
UPDATE firma SET ayarlar = ayarlar - 'prosesOlcumAraligiDk' - 'ilkParcaOperatorOnaylayabilir';
