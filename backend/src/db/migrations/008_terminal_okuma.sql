-- El terminali 2. asama: okuma ekranlari icin kucuk eklemeler.
-- Yalnizca terminal tablolarina dokunur; mevcut tablolara ve veriye dokunulmaz.
-- Geri alma: sunucu/geri-al-008.sql

-- Ayni islem tekrar gelince (cevap yolda kaybolmus) terminal ILK cevabin aynisini 409 ile alir.
ALTER TABLE terminal_istek ADD COLUMN cevap json;   -- json (jsonb degil): alan sirasi ilk cevaptaki gibi korunur

-- Terminalde okunan bildirimler (kisi basina). Bildirim kaynagi degisse de bu tablo ayni kalir.
CREATE TABLE terminal_bildirim_okundu (
  firma_id     uuid NOT NULL REFERENCES firma(id),
  kullanici_id uuid NOT NULL REFERENCES kullanici(id),
  bildirim_id  text NOT NULL,
  zaman        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kullanici_id, bildirim_id)
);
