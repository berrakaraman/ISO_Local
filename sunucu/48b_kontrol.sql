-- =====================================================================
-- 48-B (TR_Slave_S04) — 27.11.2026 metraj teşhisi  (SADECE OKUMA, hiçbir şey yazmaz)
-- Çalıştırma (sunucuda, dosyanın bulunduğu klasörde):
--   docker exec -i global_timescaledb sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
--       < 48b_kontrol.sql > 48b_sonuc.txt 2>&1
-- =====================================================================
\pset pager off
\pset footer off
SET TIME ZONE 'Europe/Istanbul';
SET statement_timeout = '120s';
\set m 'TR_Slave_S04'

\echo
\echo '=== 0) Ayarlar (vardiyalar, mola, çalışma başlama süresi) ==='
SELECT id, ad, baslangic, bitis, aktif FROM mes_shifts ORDER BY baslangic, id;
SELECT anahtar, deger FROM mes_veri_ayar ORDER BY anahtar;

\echo
\echo '=== 1) Kullanılan katsayı (metraj_metre / encoder_1) — 26.11 12:00 → 28.11 08:00 ==='
\echo '    Beklenen: 0.003831562 (katsayı v2). Başka değer varsa yanlış katsayı yazılmış demektir.'
SELECT round((metraj_metre / NULLIF(encoder_1, 0))::numeric, 9) AS katsayi,
       gecmis_mi, count(*) AS satir, min(time) AS ilk, max(time) AS son
FROM makine_verileri
WHERE makine_id = :'m' AND time >= '2026-11-26 12:00' AND time < '2026-11-28 08:00' AND encoder_1 <> 0
GROUP BY 1, 2 ORDER BY ilk;

\echo
\echo '=== 2) ÖZET — /veri mantığıyla ve alternatif hesaplarla metraj ==='
\echo '    veri_sayfasi_m : /veri ile aynı kural (fark>0 ve fark <= max(50 m, 3.75 m/sn x aralık))'
\echo '    siki_filtre_m  : 3 m/dk üstü sıçramalar atılır (makine ~0.3-0.8 m/dk çalışır)'
\echo '    tum_pozitif_m  : filtresiz tüm pozitif farklar'
\echo '    son_eksi_ilk_m : son sayaç - ilk sayaç (arada sıfırlanma yoksa gerçek net üretim)'
WITH pencere(ad, bas, bit) AS (VALUES
    ('a) V1 27.11 08:10-17:30', timestamptz '2026-11-27 08:10', timestamptz '2026-11-27 17:30'),
    ('b) V2 27.11 20:40-05:35', timestamptz '2026-11-27 20:40', timestamptz '2026-11-28 05:35'),
    ('c) 27.11 00:00-24:00',    timestamptz '2026-11-27 00:00', timestamptz '2026-11-28 00:00'),
    ('d) V1 basi -> V2 sonu',   timestamptz '2026-11-27 08:10', timestamptz '2026-11-28 05:35')
),
akim(ad) AS (VALUES ('hepsi'), ('sadece_canli')),
d AS (
    SELECT p.ad AS pencere, a.ad AS akim, p.bas, v.time, v.gecmis_mi, v.metraj_metre,
           v.metraj_metre - LAG(v.metraj_metre) OVER w AS fark,
           EXTRACT(EPOCH FROM v.time - LAG(v.time) OVER w) AS ara_sn
    FROM pencere p CROSS JOIN akim a
    JOIN makine_verileri v
      ON v.makine_id = :'m' AND v.time >= p.bas - interval '3 minutes' AND v.time < p.bit
     AND (a.ad = 'hepsi' OR v.gecmis_mi = 0)
    WINDOW w AS (PARTITION BY p.ad, a.ad ORDER BY v.time)
)
SELECT pencere, akim,
       count(*) FILTER (WHERE time >= bas)                                   AS satir,
       count(*) FILTER (WHERE time >= bas AND gecmis_mi = 1)                 AS gecmis_satir,
       count(*) FILTER (WHERE time >= bas) - count(DISTINCT time) FILTER (WHERE time >= bas) AS ayni_zamanli,
       round(SUM(fark) FILTER (WHERE time >= bas AND fark > 0 AND fark <= GREATEST(50, 3.75 * ara_sn))::numeric, 1) AS veri_sayfasi_m,
       round(SUM(fark) FILTER (WHERE time >= bas AND fark > 0 AND fark <= 0.05 * GREATEST(ara_sn, 1))::numeric, 1)    AS siki_filtre_m,
       round(SUM(fark) FILTER (WHERE time >= bas AND fark > 0)::numeric, 1)  AS tum_pozitif_m,
       count(*) FILTER (WHERE time >= bas AND fark < 0)                      AS negatif_adet,
       round(SUM(fark) FILTER (WHERE time >= bas AND fark < 0)::numeric, 1)  AS negatif_m,
       round(((array_agg(metraj_metre ORDER BY time DESC) FILTER (WHERE time >= bas))[1]
            - (array_agg(metraj_metre ORDER BY time)      FILTER (WHERE time >= bas))[1])::numeric, 1) AS son_eksi_ilk_m
FROM d GROUP BY pencere, akim ORDER BY pencere, akim;

\echo
\echo '=== 3) Satır başı hız dağılımı (V1 ve V2, tüm akış) — sıçramalar nerede? ==='
WITH pencere(ad, bas, bit) AS (VALUES
    ('V1', timestamptz '2026-11-27 08:10', timestamptz '2026-11-27 17:30'),
    ('V2', timestamptz '2026-11-27 20:40', timestamptz '2026-11-28 05:35')
),
d AS (
    SELECT p.ad AS pencere, p.bas, v.time,
           v.metraj_metre - LAG(v.metraj_metre) OVER w AS fark,
           EXTRACT(EPOCH FROM v.time - LAG(v.time) OVER w) AS ara_sn
    FROM pencere p JOIN makine_verileri v
      ON v.makine_id = :'m' AND v.time >= p.bas - interval '3 minutes' AND v.time < p.bit
    WINDOW w AS (PARTITION BY p.ad ORDER BY v.time)
)
SELECT pencere,
       CASE WHEN fark < 0 THEN '0) negatif'
            WHEN fark = 0 THEN '1) 0'
            WHEN fark * 60 / GREATEST(ara_sn, 1) <= 1   THEN '2) 0-1 m/dk'
            WHEN fark * 60 / GREATEST(ara_sn, 1) <= 3   THEN '3) 1-3 m/dk'
            WHEN fark * 60 / GREATEST(ara_sn, 1) <= 10  THEN '4) 3-10 m/dk'
            WHEN fark * 60 / GREATEST(ara_sn, 1) <= 100 THEN '5) 10-100 m/dk'
            ELSE '6) >100 m/dk' END AS hiz_sinifi,
       count(*) AS satir, round(SUM(fark)::numeric, 2) AS toplam_m,
       round(avg(ara_sn)::numeric, 1) AS ort_ara_sn
FROM d WHERE time >= bas AND fark IS NOT NULL
GROUP BY 1, 2 ORDER BY 1, 2;

\echo
\echo '=== 4) En büyük 30 pozitif sıçrama (V1+V2) ==='
WITH d AS (
    SELECT v.time, v.gecmis_mi, v.encoder_1,
           LAG(v.encoder_1) OVER w AS onceki_enc,
           v.metraj_metre - LAG(v.metraj_metre) OVER w AS fark,
           EXTRACT(EPOCH FROM v.time - LAG(v.time) OVER w) AS ara_sn,
           LAG(v.gecmis_mi) OVER w AS onceki_gecmis
    FROM makine_verileri v
    WHERE v.makine_id = :'m' AND v.time >= '2026-11-27 08:00' AND v.time < '2026-11-28 05:35'
    WINDOW w AS (ORDER BY v.time)
)
SELECT time, onceki_gecmis, gecmis_mi, onceki_enc, encoder_1, round(fark::numeric, 3) AS fark_m,
       ara_sn, round((fark * 60 / GREATEST(ara_sn, 1))::numeric, 2) AS m_dk
FROM d WHERE fark > 0 ORDER BY fark DESC LIMIT 30;

\echo
\echo '=== 5) Negatif farklar (sayaç geri gitmiş) — ilk 40, ve hemen sonraki satır ==='
WITH d AS (
    SELECT v.time, v.gecmis_mi, v.encoder_1,
           LAG(v.encoder_1)  OVER w AS onceki_enc,
           LEAD(v.encoder_1) OVER w AS sonraki_enc,
           LEAD(v.time)      OVER w AS sonraki_zaman,
           LEAD(v.gecmis_mi) OVER w AS sonraki_gecmis,
           EXTRACT(EPOCH FROM v.time - LAG(v.time) OVER w) AS ara_sn
    FROM makine_verileri v
    WHERE v.makine_id = :'m' AND v.time >= '2026-11-27 08:00' AND v.time < '2026-11-28 05:35'
    WINDOW w AS (ORDER BY v.time)
)
SELECT time, gecmis_mi, onceki_enc, encoder_1, encoder_1 - onceki_enc AS enc_fark,
       sonraki_zaman, sonraki_gecmis, sonraki_enc, ara_sn
FROM d WHERE encoder_1 < onceki_enc ORDER BY time LIMIT 40;

\echo
\echo '=== 6) Saatlik döküm (V1 başı → V2 sonu) ==='
WITH d AS (
    SELECT v.time, v.gecmis_mi,
           v.metraj_metre - LAG(v.metraj_metre) OVER w AS fark,
           EXTRACT(EPOCH FROM v.time - LAG(v.time) OVER w) AS ara_sn,
           v.operator_ad_soyad, v.urun_adi
    FROM makine_verileri v
    WHERE v.makine_id = :'m' AND v.time >= '2026-11-27 08:07' AND v.time < '2026-11-28 05:35'
    WINDOW w AS (ORDER BY v.time)
)
SELECT date_trunc('hour', time) AS saat,
       count(*) FILTER (WHERE gecmis_mi = 0) AS canli, count(*) FILTER (WHERE gecmis_mi = 1) AS gecmis,
       count(*) FILTER (WHERE fark < 0) AS negatif,
       round(SUM(fark) FILTER (WHERE fark > 0 AND fark <= GREATEST(50, 3.75 * ara_sn))::numeric, 1) AS veri_m,
       round(SUM(fark) FILTER (WHERE fark > 0 AND fark <= 0.05 * GREATEST(ara_sn, 1))::numeric, 1)  AS siki_m,
       count(DISTINCT date_trunc('minute', time)) FILTER (WHERE fark > 0) AS hareketli_dk,
       max(operator_ad_soyad) AS operator, max(urun_adi) AS urun
FROM d WHERE time >= '2026-11-27 08:10'
GROUP BY 1 ORDER BY 1;

\echo
\echo '=== 7) HAM tablo: slave 4 hangi konulardan geliyor? (M1 slave 4 = 48-B, M2 slave 4 = 16-B) ==='
SELECT topic,
       raw_payload->>'GECMIS' AS gecmis,
       count(*) AS satir, min(time) AS ilk, max(time) AS son,
       min((raw_payload->'ENCODER_COUNTER'->>0)::bigint) AS enc_min,
       max((raw_payload->'ENCODER_COUNTER'->>0)::bigint) AS enc_max
FROM makine_verileri_raw
WHERE time >= '2026-11-27 08:00' AND time < '2026-11-28 05:35'
  AND raw_payload->>'ESPNOW_SLAVE_ID' = '4'
GROUP BY 1, 2 ORDER BY 1, 2;

\echo
\echo '=== 8) HAM tablo: tekrar eden depo kayıtları (aynı oturum + DEPO_ID birden fazla) ==='
SELECT topic, raw_payload->>'DEPO_OTURUM' AS oturum, raw_payload->>'DEPO_ID' AS depo_id, count(*) AS adet,
       min(time) AS ilk, max(time) AS son
FROM makine_verileri_raw
WHERE time >= '2026-11-27 08:00' AND time < '2026-11-28 05:35'
  AND raw_payload->>'ESPNOW_SLAVE_ID' = '4' AND raw_payload->>'GECMIS' = '1'
GROUP BY 1, 2, 3 HAVING count(*) > 1 ORDER BY adet DESC LIMIT 20;

\echo
\echo '=== 9) Buton olayları (27.11 08:00 → 28.11 06:00) ==='
SELECT basis_zaman, etiket, makara_adet, durum, operator_ad_soyad
FROM mes_button_events
WHERE makine_id = :'m' AND basis_zaman >= '2026-11-27 08:00' AND basis_zaman < '2026-11-28 06:00'
ORDER BY basis_zaman;

\echo
\echo '=== 10) Makara Değişimi butonları arasındaki metraj (manuel makara kayıtlarıyla karşılaştırmak için) ==='
WITH sinir AS (
    SELECT basis_zaman AS t, etiket FROM mes_button_events
    WHERE makine_id = :'m' AND durum = 'KESIN' AND etiket LIKE 'Makara%'
      AND basis_zaman >= '2026-11-27 00:00' AND basis_zaman < '2026-11-28 08:00'
    UNION ALL SELECT timestamptz '2026-11-27 00:00', 'GUN BASI'
    UNION ALL SELECT timestamptz '2026-11-28 08:00', 'SON'
),
seg AS (SELECT t AS bas, LEAD(t) OVER (ORDER BY t) AS bit, etiket FROM sinir),
d AS (
    SELECT v.time,
           v.metraj_metre - LAG(v.metraj_metre) OVER w AS fark,
           EXTRACT(EPOCH FROM v.time - LAG(v.time) OVER w) AS ara_sn
    FROM makine_verileri v
    WHERE v.makine_id = :'m' AND v.time >= '2026-11-27 00:00' AND v.time < '2026-11-28 08:00'
    WINDOW w AS (ORDER BY v.time)
)
SELECT s.bas, s.bit, s.etiket AS baslangic_olayi,
       round(SUM(d.fark) FILTER (WHERE d.fark > 0 AND d.fark <= GREATEST(50, 3.75 * d.ara_sn))::numeric, 1) AS veri_m,
       round(SUM(d.fark) FILTER (WHERE d.fark > 0 AND d.fark <= 0.05 * GREATEST(d.ara_sn, 1))::numeric, 1)  AS siki_m
FROM seg s LEFT JOIN d ON d.time >= s.bas AND d.time < s.bit
WHERE s.bit IS NOT NULL
GROUP BY s.bas, s.bit, s.etiket ORDER BY s.bas;

\echo
\echo '=== 11) 48-B ve kardeşleri (48-A/C/D) — gün/vardiya bazında metraj ve hareketli hız, 24.11 → 29.11 ==='
WITH gunler AS (SELECT generate_series(date '2026-11-24', date '2026-11-29', interval '1 day')::date AS g),
pencere AS (
    SELECT g, 'V1' AS v, (g + time '08:10')::timestamp AT TIME ZONE 'Europe/Istanbul' AS bas,
                         (g + time '17:30')::timestamp AT TIME ZONE 'Europe/Istanbul' AS bit FROM gunler
    UNION ALL
    SELECT g, 'V2', (g + time '20:40')::timestamp AT TIME ZONE 'Europe/Istanbul',
                    (g + 1 + time '05:35')::timestamp AT TIME ZONE 'Europe/Istanbul' FROM gunler
),
d AS (
    SELECT p.g, p.v, p.bas, v.makine_id, v.time, v.urun_adi,
           v.metraj_metre - LAG(v.metraj_metre) OVER w AS fark,
           EXTRACT(EPOCH FROM v.time - LAG(v.time) OVER w) AS ara_sn
    FROM pencere p JOIN makine_verileri v
      ON v.makine_id IN ('TR_Slave_S03', 'TR_Slave_S04', 'TR_Slave_S05', 'TR_Slave_S06')
     AND v.time >= p.bas - interval '3 minutes' AND v.time < p.bit
    WINDOW w AS (PARTITION BY p.g, p.v, v.makine_id ORDER BY v.time)
)
SELECT g AS gun, v AS vardiya,
       CASE makine_id WHEN 'TR_Slave_S03' THEN '48-A' WHEN 'TR_Slave_S04' THEN '48-B'
                      WHEN 'TR_Slave_S05' THEN '48-C' ELSE '48-D' END AS makine,
       max(urun_adi) AS urun,
       round(SUM(fark) FILTER (WHERE time >= bas AND fark > 0 AND fark <= GREATEST(50, 3.75 * ara_sn))::numeric, 0) AS veri_m,
       round(SUM(fark) FILTER (WHERE time >= bas AND fark > 0 AND fark <= 0.05 * GREATEST(ara_sn, 1))::numeric, 0)  AS siki_m,
       count(DISTINCT date_trunc('minute', time)) FILTER (WHERE time >= bas AND fark > 0) AS hareketli_dk,
       round((SUM(fark) FILTER (WHERE time >= bas AND fark > 0 AND fark <= 0.05 * GREATEST(ara_sn, 1))
             / NULLIF(count(DISTINCT date_trunc('minute', time)) FILTER (WHERE time >= bas AND fark > 0), 0))::numeric, 3) AS m_dk
FROM d GROUP BY g, v, makine_id ORDER BY g, v, makine;

\echo
\echo '=== BİTTİ ==='
