-- Recete surumleri ve is emrinin kendi recetesi (17 Aralik 2026, Tanimlar Paket B).
--
--  * recete_surum : urunun recetesi. Her kayit YENI surum olur (Rev 1, 2, 3...); eski surum silinmez,
--                   yalnizca gecerliligi biter. Boylece receteden hammadde cikarilabilir ve gecmis durur.
--                   Fire payi (%) isteğe baglidir: hammadde ihtiyaci bu payla fazla hesaplanir.
--  * recete_kalem : surumun satirlari. Bir urun 1, 2, 3, 4... hammaddeyle (farkli gramajlarla) uretilebilir.
--                   gram_metre = urunun 1 biriminde (m / kg / adet) bu hammaddeden kac gram var.
--                   oran_yuzde: recete yuzdeyle girildiyse girilen oran (bilgi; hesap gram_metre ile yapilir).
--  * is_emri_recete: is emri acilirken recetenin KOPYASI. Ihtiyac, bobin baglama kontrolu, miktar dengesi ve
--                   el terminali bunu kullanir; urunun recetesi sonradan degisse de eski islerin hesabi bozulmaz.
--                   Sef bu ise ozel recete girebilir (gerekceyle). Satir silinmez: degisirse aktif = false olur.
--
-- Eski "recete" tablosu SILINMEZ ve degistirilmez (geri donus icin); yeni kod onu okumaz.
-- Mevcut receteler Rev 1 olarak, mevcut is emirleri de o anki receteyle kopyalanarak tasinir.
-- Geri alma: sunucu/geri-al-013.sql

CREATE TABLE recete_surum (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id         uuid NOT NULL REFERENCES firma(id),
  urun_id          uuid NOT NULL REFERENCES urun(id),
  surum_no         int NOT NULL CHECK (surum_no > 0),
  gecerli          boolean NOT NULL DEFAULT true,
  fire_yuzde       numeric CHECK (fire_yuzde IS NULL OR (fire_yuzde >= 0 AND fire_yuzde < 100)),
  giris            text NOT NULL DEFAULT 'GRAM' CHECK (giris IN ('GRAM','YUZDE')),
  toplam_gram      numeric CHECK (toplam_gram IS NULL OR toplam_gram > 0), -- yuzdeyle girildiyse toplam gram / birim
  gerekce          text,
  olusturan        uuid REFERENCES kullanici(id),
  olusturma_zamani timestamptz NOT NULL DEFAULT now(),
  UNIQUE (urun_id, surum_no)
);
-- Bir urunun ayni anda tek gecerli surumu olur
CREATE UNIQUE INDEX recete_surum_tek_gecerli ON recete_surum (urun_id) WHERE gecerli;

CREATE TABLE recete_kalem (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id    uuid NOT NULL REFERENCES firma(id),
  surum_id    uuid NOT NULL REFERENCES recete_surum(id),
  malzeme_id  uuid NOT NULL REFERENCES malzeme(id),
  gram_metre  numeric NOT NULL CHECK (gram_metre > 0),
  oran_yuzde  numeric CHECK (oran_yuzde IS NULL OR (oran_yuzde > 0 AND oran_yuzde <= 100)),
  sira        int NOT NULL DEFAULT 1,
  UNIQUE (surum_id, malzeme_id)
);
CREATE INDEX ON recete_kalem (surum_id);

ALTER TABLE is_emri
  ADD COLUMN recete_surum_id uuid REFERENCES recete_surum(id),       -- kopyalanan standart surum
  ADD COLUMN recete_ozel     boolean NOT NULL DEFAULT false,          -- sef bu ise ozel recete girdi
  ADD COLUMN recete_gerekce  text,                                    -- ozel recetenin gerekcesi
  ADD COLUMN fire_yuzde      numeric CHECK (fire_yuzde IS NULL OR (fire_yuzde >= 0 AND fire_yuzde < 100));

CREATE TABLE is_emri_recete (
  id           bigserial PRIMARY KEY,
  firma_id     uuid NOT NULL REFERENCES firma(id),
  is_emri_id   uuid NOT NULL REFERENCES is_emri(id),
  malzeme_id   uuid NOT NULL REFERENCES malzeme(id),
  gram_metre   numeric NOT NULL CHECK (gram_metre > 0),
  sira         int NOT NULL DEFAULT 1,
  aktif        boolean NOT NULL DEFAULT true,
  olusturma_zamani timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX is_emri_recete_tek_aktif ON is_emri_recete (is_emri_id, malzeme_id) WHERE aktif;
CREATE INDEX ON is_emri_recete (is_emri_id);

-- Silme korumasi (diger tanim tablolari gibi)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['recete_surum','recete_kalem','is_emri_recete'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION silme_yasak()', t || '_silinemez', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION silme_yasak()', t || '_bosaltilamaz', t);
  END LOOP;
END $$;

-- Tasima 1: her urunun mevcut recetesi Rev 1
INSERT INTO recete_surum (firma_id, urun_id, surum_no, gecerli, gerekce)
SELECT DISTINCT r.firma_id, r.urun_id, 1, true, 'Ilk surum (onceki receteden aktarildi)'
  FROM recete r;
INSERT INTO recete_kalem (firma_id, surum_id, malzeme_id, gram_metre, sira)
SELECT r.firma_id, s.id, r.malzeme_id, r.gram_metre,
       row_number() OVER (PARTITION BY r.urun_id ORDER BY r.gram_metre DESC, r.malzeme_id)
  FROM recete r JOIN recete_surum s ON s.urun_id = r.urun_id AND s.surum_no = 1;

-- Tasima 2: mevcut is emirleri o anki receteyle (Rev 1) kopyalanir; dengeleri ayni kalir
UPDATE is_emri ie SET recete_surum_id = s.id
  FROM recete_surum s WHERE s.urun_id = ie.urun_id AND s.surum_no = 1;
INSERT INTO is_emri_recete (firma_id, is_emri_id, malzeme_id, gram_metre, sira, olusturma_zamani)
SELECT ie.firma_id, ie.id, k.malzeme_id, k.gram_metre, k.sira, ie.olusturma_zamani
  FROM is_emri ie JOIN recete_kalem k ON k.surum_id = ie.recete_surum_id;
