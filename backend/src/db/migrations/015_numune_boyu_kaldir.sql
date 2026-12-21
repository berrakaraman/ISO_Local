-- =====================================================================
-- 015 - Sahit numune boyu artik urun tanimindan gelmez
--
-- Numune alinirken kesilen boyu operator / kalite kendisi yazar (Uretim -> Toplar ve kesim
-- -> Sahit numune). Urundeki sabit "numune boyu" alani kaldirilir.
-- Alinmis numunelerin boyu numune kaydinda (birim) ve olay gunlugunde durur; bunlara dokunulmaz.
-- Geri alma: sunucu/geri-al-015.sql
-- =====================================================================
ALTER TABLE urun DROP COLUMN IF EXISTS numune_boyu;
