-- Depo Paket 1 (18 Aralik 2026): mal kabul (teslimat, palet), belgeler, is emri hazirligi.
--
--  * teslimat        : bir kamyon / bir irsaliye. Tedarikci, irsaliye no, fatura no, gelis tarihi.
--                      Icindeki her hammadde (kalem) ayri bir lottur (lot.teslimat_id); kalite kalem kalem onaylar.
--  * palet           : paletle gelen paketler. Paletin kendi barkodu vardir (RM-...-P1); icindeki her paket
--                      ayri birimdir (birim.palet_id). Palet okutularak butun paketler birlikte rafa konur.
--                      "Palet butun halinde" gelen mal ise tek birimdir (ambalaj turu: Palet), palet tablosu kullanilmaz.
--  * belge           : fatura, irsaliye, analiz sertifikasi... Her dosya bicimi kabul edilir (en fazla 20 MB).
--  * belge_dosya     : dosyanin kendisi (veritabaninda durur, boylece gece yedegine kendiliginden girer).
--                      Belge SILINMEZ ve degistirilmez; yanlissa gerekceyle iptal edilir.
--  * is_emri_hazirlik: depocunun is emri icin hazirlayip kenara (makine yanina) koydugu ambalajlar.
--                      durum HAZIR -> operator makineye okutunca KULLANILDI; depoya geri alinirsa IADE.
--  * Firma ayarlari  : isEmriStokKontrolu (depoda yeterli onayli hammadde yoksa is emri acilmaz) ve
--                      depoHazirlikZorunlu (operator yalnizca depo hazirladiktan sonra okutabilir).
--                      Mevcut firmada ikisi de ACIK gelir; Tanimlar -> Firma ayarlari'ndan kapatilabilir.
-- Geri alma: sunucu/geri-al-014.sql

CREATE TABLE teslimat (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id         uuid NOT NULL REFERENCES firma(id),
  no               text NOT NULL,
  tedarikci_id     uuid NOT NULL REFERENCES tedarikci(id),
  irsaliye_no      text,
  fatura_no        text,
  gelis_tarihi     date NOT NULL DEFAULT current_date,
  aciklama         text,
  olusturan        uuid REFERENCES kullanici(id),
  olusturma_zamani timestamptz NOT NULL DEFAULT now(),
  UNIQUE (firma_id, no)
);

ALTER TABLE lot ADD COLUMN teslimat_id uuid REFERENCES teslimat(id);
CREATE INDEX ON lot (teslimat_id);

CREATE TABLE palet (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id         uuid NOT NULL REFERENCES firma(id),
  barkod           text NOT NULL CHECK (barkod ~ '^[A-Z0-9-]+$'),
  teslimat_id      uuid REFERENCES teslimat(id),
  lot_id           uuid NOT NULL REFERENCES lot(id),
  sira             int NOT NULL,
  olusturan        uuid REFERENCES kullanici(id),
  olusturma_zamani timestamptz NOT NULL DEFAULT now(),
  UNIQUE (firma_id, barkod)
);
CREATE INDEX ON palet (lot_id);

ALTER TABLE birim ADD COLUMN palet_id uuid REFERENCES palet(id);
CREATE INDEX ON birim (palet_id);

CREATE TABLE belge (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id         uuid NOT NULL REFERENCES firma(id),
  teslimat_id      uuid REFERENCES teslimat(id),
  lot_id           uuid REFERENCES lot(id),
  tur              text NOT NULL DEFAULT 'DIGER',
  aciklama         text,
  dosya_adi        text NOT NULL,
  mime             text,
  boyut            bigint NOT NULL CHECK (boyut > 0),
  sha256           text NOT NULL,
  yukleyen         uuid REFERENCES kullanici(id),
  yukleme_zamani   timestamptz NOT NULL DEFAULT now(),
  iptal_eden       uuid REFERENCES kullanici(id),
  iptal_zamani     timestamptz,
  iptal_gerekcesi  text,
  CHECK (teslimat_id IS NOT NULL OR lot_id IS NOT NULL)
);
CREATE INDEX ON belge (firma_id, yukleme_zamani);
CREATE INDEX ON belge (teslimat_id);
CREATE INDEX ON belge (lot_id);

CREATE TABLE belge_dosya (
  belge_id  uuid PRIMARY KEY REFERENCES belge(id),
  icerik    bytea NOT NULL
);

CREATE TABLE is_emri_hazirlik (
  id           bigserial PRIMARY KEY,
  firma_id     uuid NOT NULL REFERENCES firma(id),
  is_emri_id   uuid NOT NULL REFERENCES is_emri(id),
  birim_id     uuid NOT NULL REFERENCES birim(id),
  malzeme_id   uuid REFERENCES malzeme(id),
  miktar       numeric NOT NULL CHECK (miktar > 0),
  durum        text NOT NULL DEFAULT 'HAZIR' CHECK (durum IN ('HAZIR','KULLANILDI','IADE')),
  hazirlayan   uuid REFERENCES kullanici(id),
  zaman        timestamptz NOT NULL DEFAULT now(),
  kapanma_zamani timestamptz
);
-- Bir ambalaj ayni anda yalnizca bir is icin hazir bekleyebilir
CREATE UNIQUE INDEX is_emri_hazirlik_tek_hazir ON is_emri_hazirlik (birim_id) WHERE durum = 'HAZIR';
CREATE INDEX ON is_emri_hazirlik (is_emri_id);

-- Silme korumasi
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['teslimat','palet','belge','belge_dosya','is_emri_hazirlik'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION silme_yasak()', t || '_silinemez', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION silme_yasak()', t || '_bosaltilamaz', t);
  END LOOP;
END $$;
-- Yuklenen dosya degistirilemez
CREATE TRIGGER belge_dosya_degismez BEFORE UPDATE ON belge_dosya FOR EACH ROW EXECUTE FUNCTION yalnizca_ekleme();

-- Mevcut firmada yeni kurallar acik gelir (yeni kurulumda seed karar verir)
UPDATE firma SET ayarlar = ayarlar || '{"isEmriStokKontrolu": true, "depoHazirlikZorunlu": true}'::jsonb
 WHERE NOT (ayarlar ? 'isEmriStokKontrolu');
