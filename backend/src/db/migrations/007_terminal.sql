-- El terminali (Akin'in cihazi) icin 1. asama: cihaz anahtarlari, terminal oturumlari,
-- tekrar korumasi (Idempotency-Key) ve terminal ayarlari.
-- Yalnizca YENI tablolar eklenir; mevcut hicbir tabloya ve veriye dokunulmaz.
-- Geri alma: sunucu/geri-al-007.sql

-- Her terminalin kendi anahtari vardir. Anahtarin kendisi saklanmaz, yalnizca SHA-256 ozeti tutulur.
-- Cihaz kaybolursa anahtar iptal edilir (aktif = false); diger cihazlar etkilenmez.
CREATE TABLE terminal_cihaz (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id         uuid NOT NULL REFERENCES firma(id),
  ad               text NOT NULL,                 -- ET-01, ET-02 ... (ekranda gorunen ad)
  anahtar_ozeti    text NOT NULL UNIQUE,          -- sha256(anahtar), hex
  anahtar_onek     text NOT NULL,                 -- anahtarin ilk karakterleri (listede tanimak icin)
  cihaz_kimligi    text,                          -- X-Cihaz-Id basligi (UT-<MAC>), ilk istekte yazilir
  yazilim          text,                          -- X-Yazilim basligi (cihaz yazilim surumu)
  aktif            boolean NOT NULL DEFAULT true,
  son_gorulme      timestamptz,
  olusturan        uuid REFERENCES kullanici(id),
  olusturma_zamani timestamptz NOT NULL DEFAULT now(),
  iptal_zamani     timestamptz,
  UNIQUE (firma_id, ad)
);

-- Personel kartiyla acilan terminal oturumlari (kim, hangi cihazda, ne zaman)
CREATE TABLE terminal_oturum (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id     uuid NOT NULL REFERENCES firma(id),
  cihaz_id     uuid NOT NULL REFERENCES terminal_cihaz(id),
  kullanici_id uuid NOT NULL REFERENCES kullanici(id),
  baslangic    timestamptz NOT NULL DEFAULT now(),
  bitis        timestamptz
);
CREATE INDEX terminal_oturum_acik ON terminal_oturum (cihaz_id) WHERE bitis IS NULL;

-- Tekrar korumasi: ayni Idempotency-Key ikinci kez gelirse yeni kayit acilmaz, 409 doner.
-- Cihaz cevabi alamayip ayni okutmayi tekrar gonderirse cift kayit olusmaz.
CREATE TABLE terminal_istek (
  firma_id  uuid NOT NULL REFERENCES firma(id),
  anahtar   text NOT NULL,
  cihaz_id  uuid NOT NULL REFERENCES terminal_cihaz(id),
  yol       text NOT NULL,
  durum     integer,                              -- null: islem suruyor
  zaman     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (firma_id, anahtar)
);

-- Terminal ayarlari (Tanimlar -> Terminaller ekranindan degisir):
--   rol_eslesme: bizim rol -> terminalin tanidigi roller, ornek {"KALITE": ["OPERATOR"]}
--   pin_zorunlu: terminal girisinde kartla birlikte PIN istensin mi
CREATE TABLE terminal_ayar (
  firma_id    uuid PRIMARY KEY REFERENCES firma(id),
  rol_eslesme jsonb NOT NULL DEFAULT '{}',
  pin_zorunlu boolean NOT NULL DEFAULT false,
  guncelleme  timestamptz NOT NULL DEFAULT now()
);
