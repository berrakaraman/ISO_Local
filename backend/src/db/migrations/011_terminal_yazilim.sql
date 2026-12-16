-- El terminali uzaktan yazilim guncelleme (OTA).
-- Yonetici paketi yukler (raf), yayina alir (once secili cihazlara ya da hepsine); terminal ping'de
-- "guncelleme": true gorunce paketi ister, indirir, kurar ve sonucu bildirir.
-- Sunucu paketin icine bakmaz: ESP yazilimi ve ekran dosyalarini ayirmak terminalin isidir.
-- Paket dosyalari veritabaninda DEGIL, API'nin "terminal-yazilim" klasorunde durur (docker volume).
-- Yalnizca YENI tablolar ve terminal_cihaz'a bos bir kolon eklenir; mevcut veriye dokunulmaz.
-- Geri alma: sunucu/geri-al-011.sql

-- Raf: yuklenen paketler. Silinmez; yanlis paket yayina alinmaz, o kadar.
CREATE TABLE terminal_yazilim (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id       uuid NOT NULL REFERENCES firma(id),
  surum          text NOT NULL,                  -- terminalin kurulumdan sonra X-Yazilim'de bildirecegi surum
  dosya_adi      text NOT NULL,                  -- yuklenen dosyanin adi (bilgi icin)
  boyut          bigint NOT NULL CHECK (boyut > 0),
  sha256         text NOT NULL,                  -- dosyanin parmak izi (hex, 64 karakter)
  notlar         text,
  yukleyen       uuid REFERENCES kullanici(id),
  yukleme_zamani timestamptz NOT NULL DEFAULT now(),
  UNIQUE (firma_id, surum)
);

-- Yayin: firma basina tek satir. yazilim_id bos ise yayinda paket yok.
-- hedef_tumu = false ise yalnizca hedef_cihazlar'daki terminaller paketi gorur (once tek cihazda deneme).
CREATE TABLE terminal_yazilim_yayin (
  firma_id       uuid PRIMARY KEY REFERENCES firma(id),
  yazilim_id     uuid REFERENCES terminal_yazilim(id),
  hedef_tumu     boolean NOT NULL DEFAULT false,
  hedef_cihazlar uuid[] NOT NULL DEFAULT '{}',
  yayinlayan     uuid REFERENCES kullanici(id),
  guncelleme     timestamptz NOT NULL DEFAULT now()
);

-- Guncelleme olaylari: terminalin bildirdigi sonuclar (BASLADI, TAMAM, GERI_DONULDU, HATA, ERTELENDI)
-- ve yoneticinin "yeniden dene" kaydi (YENIDEN_DENE). Yalnizca eklenir.
CREATE TABLE terminal_guncelleme_olay (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id    uuid NOT NULL REFERENCES firma(id),
  cihaz_id    uuid NOT NULL REFERENCES terminal_cihaz(id),
  yazilim_id  uuid REFERENCES terminal_yazilim(id),
  surum       text,                               -- terminalin bildirdigi hedef surum
  eski_surum  text,                               -- o an cihazin X-Yazilim degeri
  sonuc       text NOT NULL CHECK (sonuc IN ('BASLADI','TAMAM','GERI_DONULDU','HATA','ERTELENDI','YENIDEN_DENE')),
  neden       text,
  parcalar    jsonb,                              -- terminalin istedigi gibi: {"esp": "TAMAM", "ekran": "ATLANDI"}
  sure_ms     integer,
  olay_id     text,                               -- terminalin olay numarasi (ayni bildirim iki kez yazilmaz)
  kullanici_id uuid REFERENCES kullanici(id),     -- YENIDEN_DENE'yi yapan yonetici
  zaman       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX terminal_guncelleme_olay_cihaz ON terminal_guncelleme_olay (cihaz_id, yazilim_id, zaman DESC);

-- Ekran surumu: terminal X-Ekran basligini gonderirse yazilir (istege bagli, yalnizca bilgi)
ALTER TABLE terminal_cihaz ADD COLUMN ekran_yazilim text;
