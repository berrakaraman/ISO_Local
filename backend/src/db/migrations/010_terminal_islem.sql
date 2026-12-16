-- El terminali 3a: makine dogrulama, baslat / duraklat / devam, hammadde baglama.
-- Yalnizca terminal tablolarina dokunur; mevcut tablolara ve veriye dokunulmaz.
-- Geri alma: sunucu/geri-al-010.sql

-- Ayar: is emri terminalden baslatilmadan once makine etiketi okutulmali mi? (web etkilenmez)
ALTER TABLE terminal_ayar ADD COLUMN makine_dogrulama_zorunlu boolean NOT NULL DEFAULT true;

-- Makine etiketi okutmalari: hangi is emri, hangi makine, kim, hangi cihaz, ne zaman
CREATE TABLE terminal_makine_dogrulama (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id     uuid NOT NULL REFERENCES firma(id),
  is_emri_id   uuid NOT NULL REFERENCES is_emri(id),
  makine_id    uuid NOT NULL REFERENCES makine(id),
  kullanici_id uuid REFERENCES kullanici(id),
  cihaz_id     uuid REFERENCES terminal_cihaz(id),
  zaman        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX terminal_makine_dogrulama_is_emri ON terminal_makine_dogrulama (is_emri_id, makine_id);

-- Baglanti yokken okutulup sonradan gelen ve kurala uymayan okutmalar (kayit yazilmadi).
-- Tanimlar -> Terminaller -> "Sorunlu okutmalar" listesinde gorunur.
CREATE TABLE terminal_sorun (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id       uuid NOT NULL REFERENCES firma(id),
  cihaz_id       uuid REFERENCES terminal_cihaz(id),
  kullanici_id   uuid REFERENCES kullanici(id),
  olay_zamani    timestamptz,                         -- terminalin okuttugu an (cihaz saati, bos olabilir)
  kayit_zamani   timestamptz NOT NULL DEFAULT now(),  -- sunucuya ulastigi an
  is_emri_no     text,
  barkod         text,
  baslik         text NOT NULL,
  satirlar       jsonb NOT NULL DEFAULT '[]',
  goruldu        boolean NOT NULL DEFAULT false,
  goren          uuid REFERENCES kullanici(id),
  gorulme_zamani timestamptz
);
CREATE INDEX terminal_sorun_firma ON terminal_sorun (firma_id, goruldu, kayit_zamani DESC);
