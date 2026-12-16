-- Personel karti: her kisiye tahmin edilemeyen, yenilenebilir bir kart kodu (PR-1215-7K3Q).
-- Kart kaybolursa "Karti yenile" ile yeni kod verilir; eski kart o an gecersiz olur.
-- Kart kodu olmayan kisi (henuz kart basilmamis) eskisi gibi sicil numarasiyla girer.
-- Yalnizca kullanici tablosuna iki sutun eklenir; mevcut veri degismez.
-- Geri alma: sunucu/geri-al-009.sql
ALTER TABLE kullanici
  ADD COLUMN kart_kodu   text,
  ADD COLUMN kart_zamani timestamptz;
CREATE UNIQUE INDEX kullanici_kart_kodu ON kullanici (firma_id, kart_kodu) WHERE kart_kodu IS NOT NULL;
