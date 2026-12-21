// Depo stogu ve is emri hammadde kontrolu (Depo Paket 1, 18 Aralik 2026).
//
// Kullanilabilir stok (malzeme basina): depoda duran (yer DEPO / DEPO:raf), kalitenin kabul ettigi (KABUL), bloke
// olmayan, bir ise bagli olmayan ve hicbir is icin hazir beklemeyen ambalajlarin toplami.
// Onay bekleyen, karantinadaki, reddedilen ve hattaki malzeme SAYILMAZ.
//
// Ayrilan: acik is emirlerinin (baslamamis ya da calisan) henuz hazirlanmamis ihtiyaci. Boylece ayni stok iki ise
// birden verilmez:  kalan ihtiyac = recete ihtiyaci (fire payiyla) - o ise teslim edilen
//   teslim edilen = depocunun hazirladigi (HAZIR + KULLANILDI) + hazirlik kaydi olmadan baglanan (eski akis).
//
// Yeni is emri: her hammadde icin  ihtiyac <= kullanilabilir - diger islere ayrilan  olmali; degilse acilmaz
// (firma ayari isEmriStokKontrolu acikken).
const { bir } = require("../config/db");
const { hatalar } = require("../lib/hata");
const { yuvarla } = require("../lib/miktar");

const ACIK_IS = ["PLANLANDI", "ILK_PARCA_BEKLIYOR", "URETIMDE", "OLCUM_BEKLIYOR", "DURAKLATILDI"];
const r2 = (n) => yuvarla(n, 2);

// Depoda kullanilabilir stok: Map(malzeme_id -> { kg, ambalaj })
async function depoStogu(c, F) {
  const r = await c.query(
    `SELECT b.malzeme_id, COALESCE(sum(b.miktar), 0) AS kg, count(*)::int AS ambalaj
       FROM birim b
      WHERE b.firma_id = $1 AND b.tip IN ('RM','WIP') AND b.durum = 'KABUL' AND NOT b.bloke AND b.miktar > 0
        AND (b.yer = 'DEPO' OR b.yer LIKE 'DEPO:%')
        AND NOT EXISTS (SELECT 1 FROM is_emri_baglama g WHERE g.birim_id = b.id AND g.cikarma_zamani IS NULL)
        AND NOT EXISTS (SELECT 1 FROM is_emri_hazirlik h WHERE h.birim_id = b.id AND h.durum = 'HAZIR')
      GROUP BY b.malzeme_id`,
    [F],
  );
  return new Map(r.rows.map((x) => [x.malzeme_id, { kg: r2(x.kg), ambalaj: x.ambalaj }]));
}

// Islere teslim edilen miktar: Map(`${is_emri_id}|${malzeme_id}` -> kg)
async function teslimEdilen(c, ieIdler) {
  if (!ieIdler.length) return new Map();
  const r = await c.query(
    `SELECT is_emri_id, malzeme_id, COALESCE(sum(kg), 0) AS kg FROM (
       SELECT h.is_emri_id, h.malzeme_id, h.miktar AS kg FROM is_emri_hazirlik h
        WHERE h.is_emri_id = ANY($1) AND h.durum IN ('HAZIR','KULLANILDI')
       UNION ALL
       SELECT g.is_emri_id, b.malzeme_id, g.baglama_miktari FROM is_emri_baglama g JOIN birim b ON b.id = g.birim_id
        WHERE g.is_emri_id = ANY($1)
          AND NOT EXISTS (SELECT 1 FROM is_emri_hazirlik h WHERE h.is_emri_id = g.is_emri_id AND h.birim_id = g.birim_id)
     ) x GROUP BY 1, 2`,
    [ieIdler],
  );
  return new Map(r.rows.map((x) => [`${x.is_emri_id}|${x.malzeme_id}`, r2(x.kg)]));
}

// Acik is emirlerinin hammadde durumu (haricId verilirse o is haric)
// -> [{ ie: {...}, kalemler: [{ malzeme_id, kod, ad, gram_metre, ihtiyac, teslim, kalan }] }]
async function acikIsler(c, F, haricId = null) {
  const ies = (
    await c.query(
      `SELECT ie.id, ie.no, ie.durum, ie.hedef_miktar, ie.fire_yuzde, ie.planlanan_tarih, ie.oncelik, ie.olusturma_zamani,
              m.kod AS makine_kod, u.kod AS urun_kod, u.ad AS urun_ad, u.olcu_birimi AS urun_birimi, o.durum AS onay_durum
         FROM is_emri ie JOIN makine m ON m.id = ie.makine_id JOIN urun u ON u.id = ie.urun_id
         LEFT JOIN onay o ON o.firma_id = ie.firma_id AND o.kayit_turu = 'IS_EMRI' AND o.kayit_no = ie.no
        WHERE ie.firma_id = $1 AND ie.durum = ANY($2) AND ($3::uuid IS NULL OR ie.id <> $3)
        ORDER BY ie.planlanan_tarih NULLS LAST, ie.oncelik, ie.olusturma_zamani`,
      [F, ACIK_IS, haricId],
    )
  ).rows;
  if (!ies.length) return [];
  const ids = ies.map((x) => x.id);
  const rc = await c.query(
    `SELECT r.is_emri_id, r.malzeme_id, m.kod, m.ad, m.olcu_birimi, r.gram_metre, r.sira
       FROM is_emri_recete r JOIN malzeme m ON m.id = r.malzeme_id
      WHERE r.is_emri_id = ANY($1) AND r.aktif ORDER BY r.sira, m.kod`,
    [ids],
  );
  const teslim = await teslimEdilen(c, ids);
  return ies.map((ie) => {
    const kat = 1 + (Number(ie.fire_yuzde) || 0) / 100;
    const kalemler = rc.rows
      .filter((k) => k.is_emri_id === ie.id)
      .map((k) => {
        const ihtiyac = r2(((Number(ie.hedef_miktar) * Number(k.gram_metre)) / 1000) * kat);
        const t = teslim.get(`${ie.id}|${k.malzeme_id}`) || 0;
        return { malzeme_id: k.malzeme_id, kod: k.kod, ad: k.ad, olcu_birimi: k.olcu_birimi, gram_metre: Number(k.gram_metre), ihtiyac, teslim: t, kalan: r2(Math.max(0, ihtiyac - t)) };
      });
    return { ie, kalemler };
  });
}

// Bir isin hammadde ihtiyaci depodan karsilanabilir mi?
// kalemler: [{ malzemeId, kod, ad, ihtiyacKg }] ; haricId: bu isin kendisi (duzenlemede); teslim: bu ise teslim edilen
// -> { yeterli, satirlar: [{ malzemeId, kod, ad, ihtiyacKg, teslimKg, gerekenKg, depoda, ayrilan, kullanilabilir, eksik, yeterli }] }
async function stokKontrol(c, F, kalemler, { haricId = null } = {}) {
  const stok = await depoStogu(c, F);
  const digerleri = await acikIsler(c, F, haricId);
  const ayrilan = new Map();
  for (const x of digerleri) for (const k of x.kalemler) ayrilan.set(k.malzeme_id, r2((ayrilan.get(k.malzeme_id) || 0) + k.kalan));
  const buIs = haricId ? await teslimEdilen(c, [haricId]) : new Map();
  const satirlar = kalemler.map((k) => {
    const depoda = stok.get(k.malzemeId)?.kg || 0;
    const ay = ayrilan.get(k.malzemeId) || 0;
    const kullanilabilir = r2(Math.max(0, depoda - ay));
    const teslimKg = buIs.get(`${haricId}|${k.malzemeId}`) || 0;
    const gerekenKg = r2(Math.max(0, Number(k.ihtiyacKg) - teslimKg));
    const eksik = r2(Math.max(0, gerekenKg - kullanilabilir));
    return { malzemeId: k.malzemeId, kod: k.kod, ad: k.ad, ihtiyacKg: r2(k.ihtiyacKg), teslimKg, gerekenKg, depoda, ayrilan: ay, kullanilabilir, eksik, yeterli: eksik <= 0.001 };
  });
  return { yeterli: satirlar.every((s) => s.yeterli), satirlar };
}

// Is emrinin kendi recetesine gore stok kontrolu; yetersizse acilmaz / degistirilmez
async function isEmriStokKontrolEt(c, F, ieId) {
  const ie = await bir(c, "SELECT id, no, hedef_miktar, fire_yuzde FROM is_emri WHERE id = $1", [ieId]);
  const rc = await c.query(
    `SELECT r.malzeme_id, m.kod, m.ad, r.gram_metre FROM is_emri_recete r JOIN malzeme m ON m.id = r.malzeme_id
      WHERE r.is_emri_id = $1 AND r.aktif ORDER BY r.sira`,
    [ieId],
  );
  const kat = 1 + (Number(ie.fire_yuzde) || 0) / 100;
  const kalemler = rc.rows.map((k) => ({ malzemeId: k.malzeme_id, kod: k.kod, ad: k.ad, ihtiyacKg: ((Number(ie.hedef_miktar) * Number(k.gram_metre)) / 1000) * kat }));
  const s = await stokKontrol(c, F, kalemler, { haricId: ieId });
  if (!s.yeterli) {
    const eksik = s.satirlar.filter((x) => !x.yeterli).map((x) => `${x.kod}: gereken ${x.gerekenKg} kg, kullanilabilir ${x.kullanilabilir} kg`);
    throw hatalar.engel(`Depoda yeterli onayli hammadde yok (${eksik.join("; ")}). Is emri acilamaz.`, "STOK_YETERSIZ", { satirlar: s.satirlar });
  }
  return s;
}

module.exports = { ACIK_IS, depoStogu, teslimEdilen, acikIsler, stokKontrol, isEmriStokKontrolEt };
