// Depo Gorunumu (18 Aralik 2026): depoda fiziksel olarak duran her parca, raf raf.
// YALNIZCA OKUR: hicbir kaydi yazmaz, silmez, degistirmez. Kurallar (onaysiz malzeme cekilemez vb.) eskisi gibi
// hammadde / depo islemleri uclarindadir; bu uc sadece "su an ne nerede" sorusunu cevaplar.
//
// Kural (ekrandaki karsiligi):
//  - Giris kontrolu bekleyen hammadde (KONTROL_BEKLIYOR) rafta SAYILMAZ: "Mal kabul alani"nda gorunur,
//    depocunun sectigi raf "hedef raf" olarak yazar. Kalite kabul edince o rafta gorunur.
//  - Kullanilamaz durumdaki parca (karantina, ret, karar bekliyor) karantina alaninda gorunur. Fiziksel olarak
//    hala raftaysa "tasinmali" isaretlenir (Depo Islemleri -> Rafa yerlestir -> karantina alani).
//  - Raf secilmemis kullanilabilir malzeme "Yeri belirsiz" alanindadir.
//  - Hattaki (makineye cekilmis) malzeme depoda degildir; yalnizca toplami verilir.
const express = require("express");
const crypto = require("crypto");
const { pool, tx, bir } = require("../config/db");
const { sar, hatalar } = require("../lib/hata");
const d = require("../lib/dogrula");
const { ROLLER } = require("../lib/sabitler");
const { rol } = require("../middleware/auth");
const { izYaz } = require("../services/iz");
const { yeniNumara } = require("../services/numara");
const { firmaAyarlari } = require("../services/birim");
const { hammaddeKabulEt } = require("../services/hammadde");
const { gecerliRecete } = require("../services/recete");
const { acikIsler, stokKontrol, ACIK_IS } = require("../services/stok");

const router = express.Router();

// Depoda olmayan ya da artik fiziksel olarak var olmayan durumlar
const DEPODA_DEGIL = ["TUKENDI", "BOLUNDU", "KESILDI", "SEVK_EDILDI", "IPTAL", "HURDA", "IMHA_EDILDI", "OLUMLU", "SARTLI_KABUL"];
// Kullanilamaz (karantina alaninda durmasi gereken) durumlar
const KULLANILAMAZ = ["KARANTINA", "RET", "KARAR_BEKLIYOR", "YENIDEN_ISLEME"];

const yuvarla = (x) => Math.round(Number(x) * 1000) / 1000;

// Bir parcanin depodaki bolgesi: RAF (rafKod ile) | KABUL_ALANI | KARANTINA | NUMUNE | SEVK | YERSIZ
function bolgeBul(b, raflar) {
  const yer = String(b.yer || "");
  const kod = yer.includes(":") ? yer.slice(yer.indexOf(":") + 1) : null;
  const rafMi = yer.startsWith("DEPO:") && raflar.has(kod);
  const sonuc = { bolge: "YERSIZ", rafKod: null, hedefRaf: null, tasinmali: false };
  if (b.tip === "RM" && b.durum === "KONTROL_BEKLIYOR") {
    return { ...sonuc, bolge: "KABUL_ALANI", hedefRaf: rafMi ? kod : null };
  }
  if (b.tip === "NM" || yer.startsWith("NUMUNE")) return { ...sonuc, bolge: "NUMUNE", rafKod: kod };
  if (yer.startsWith("SEVK:")) return { ...sonuc, bolge: "SEVK" };
  if (KULLANILAMAZ.includes(b.durum)) return { ...sonuc, bolge: "KARANTINA", tasinmali: yer.startsWith("DEPO") };
  if (yer.startsWith("KARANTINA")) return { ...sonuc, bolge: "KARANTINA" };
  if (rafMi) return { ...sonuc, bolge: "RAF", rafKod: kod };
  return sonuc;
}

// GET /api/depo/durum -> { yerler, birimler, bekleyenler, hatta, ozet, malzemeStogu }
router.get(
  "/durum",
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const [yerler, birimler, bekleyenler, hatta] = await Promise.all([
      pool.query("SELECT kod, ad, tip FROM depo_yeri WHERE firma_id = $1 AND aktif ORDER BY kod", [F]),
      pool.query(
        `SELECT b.barkod, b.tip, b.durum, b.bloke, b.miktar, b.ilk_miktar, b.olcu_birimi, b.yer,
                b.olusturma_zamani, b.guncelleme_zamani,
                l.no AS lot_no, l.tedarikci_lot, t.unvan AS tedarikci,
                m.kod AS malzeme_kod, m.ad AS malzeme_ad, u.kod AS urun_kod, u.ad AS urun_ad,
                COALESCE(lg.olusturma_zamani, b.olusturma_zamani) AS giris_zamani,
                (SELECT p.barkod FROM palet p WHERE p.id = b.palet_id) AS palet_barkod,
                ts.no AS teslimat_no,
                (SELECT count(*)::int FROM belge bl WHERE bl.iptal_zamani IS NULL
                    AND (bl.lot_id = b.lot_id OR (bl.teslimat_id IS NOT NULL AND bl.teslimat_id = l.teslimat_id))) AS belge_sayisi,
                (SELECT s.no FROM sevkiyat s WHERE b.yer = 'SEVK:' || s.no AND s.firma_id = b.firma_id) AS sevkiyat_no
           FROM birim b
           LEFT JOIN lot l ON l.id = b.lot_id
           LEFT JOIN lot lg ON lg.id = b.lot_id AND lg.tip = 'RM'
           LEFT JOIN tedarikci t ON t.id = l.tedarikci_id
           LEFT JOIN teslimat ts ON ts.id = l.teslimat_id
           LEFT JOIN malzeme m ON m.id = b.malzeme_id
           LEFT JOIN urun u ON u.id = b.urun_id
          WHERE b.firma_id = $1
            AND b.miktar > 0
            AND NOT (b.durum = ANY($2))
            AND (b.yer = 'DEPO' OR b.yer LIKE 'DEPO:%' OR b.yer LIKE 'KARANTINA%' OR b.yer LIKE 'NUMUNE%' OR b.yer LIKE 'SEVK:%')
            AND NOT EXISTS (SELECT 1 FROM is_emri_baglama g WHERE g.birim_id = b.id AND g.cikarma_zamani IS NULL)
          ORDER BY b.barkod`,
        [F, DEPODA_DEGIL],
      ),
      // Giris kontrolu bekleyen hammadde lotlari (depoya henuz girmedi)
      pool.query(
        `SELECT l.no AS lot_no, l.olusturma_zamani, l.tedarikci_lot, m.kod AS malzeme_kod, m.ad AS malzeme_ad, m.olcu_birimi,
                t.unvan AS tedarikci, ko.ad_soyad AS olusturan_ad, ka.ad_soyad AS atanan_ad, o.durum AS onay_durum,
                count(b.id)::int AS ambalaj, COALESCE(sum(b.miktar), 0) AS miktar,
                min(replace(b.yer, 'DEPO:', '')) FILTER (WHERE b.yer LIKE 'DEPO:%') AS hedef_raf
           FROM lot l
           JOIN malzeme m ON m.id = l.malzeme_id
           LEFT JOIN tedarikci t ON t.id = l.tedarikci_id
           LEFT JOIN kullanici ko ON ko.id = l.olusturan
           LEFT JOIN onay o ON o.firma_id = l.firma_id AND o.kayit_turu = 'HAMMADDE' AND o.kayit_no = l.no
           LEFT JOIN kullanici ka ON ka.id = o.atanan
           JOIN birim b ON b.lot_id = l.id AND b.durum = 'KONTROL_BEKLIYOR'
          WHERE l.firma_id = $1 AND l.tip = 'RM'
          GROUP BY l.id, m.id, t.id, ko.id, ka.id, o.id
          ORDER BY l.olusturma_zamani`,
        [F],
      ),
      // Hatta (makine basinda) duran hammadde: depoda degil, yalnizca toplam
      pool.query(
        `SELECT b.olcu_birimi, count(*)::int AS ambalaj, COALESCE(sum(b.miktar), 0) AS miktar
           FROM birim b WHERE b.firma_id = $1 AND b.tip IN ('RM','WIP') AND b.yer LIKE 'HAT:%' AND b.miktar > 0
            AND NOT (b.durum = ANY($2))
          GROUP BY b.olcu_birimi ORDER BY b.olcu_birimi`,
        [F, DEPODA_DEGIL],
      ),
    ]);

    const raflar = new Set(yerler.rows.filter((y) => y.tip === "RAF").map((y) => y.kod));
    const liste = birimler.rows.map((b) => ({ ...b, miktar: yuvarla(b.miktar), ilk_miktar: yuvarla(b.ilk_miktar), ...bolgeBul(b, raflar) }));

    // Ozet sayilar (ekrandaki kutular). Birim karisik olabilir (kg / m / adet): birime gore toplanir.
    const topla = (dizi) => {
      const m = new Map();
      for (const b of dizi) m.set(b.olcu_birimi, yuvarla((m.get(b.olcu_birimi) || 0) + b.miktar));
      return [...m.entries()].map(([birim, miktar]) => ({ birim, miktar }));
    };
    const raftaRm = liste.filter((b) => b.bolge === "RAF" && b.tip === "RM");
    const raftaUrun = liste.filter((b) => b.bolge === "RAF" && b.tip !== "RM");
    const karantina = liste.filter((b) => b.bolge === "KARANTINA");
    const ozet = {
      raf_sayisi: raflar.size,
      dolu_raf: new Set(liste.filter((b) => b.bolge === "RAF").map((b) => b.rafKod)).size,
      rafta_hammadde_ambalaj: raftaRm.length,
      rafta_hammadde: topla(raftaRm),
      rafta_urun_parca: raftaUrun.length,
      rafta_urun: topla(raftaUrun),
      bekleyen_lot: bekleyenler.rows.length,
      bekleyen_ambalaj: liste.filter((b) => b.bolge === "KABUL_ALANI").length,
      karantina_adet: karantina.length,
      tasinmali: liste.filter((b) => b.tasinmali).length,
      bloke: liste.filter((b) => b.bloke).length,
      yersiz: liste.filter((b) => b.bolge === "YERSIZ").length,
      numune: liste.filter((b) => b.bolge === "NUMUNE").length,
      sevk_alani: liste.filter((b) => b.bolge === "SEVK").length,
    };

    // Hammadde stogu malzeme malzeme: kullanilabilir (rafta + yeri belirsiz), bekleyen, karantina, hatta degil
    const stok = new Map();
    for (const b of liste.filter((x) => x.tip === "RM")) {
      const k = b.malzeme_kod;
      if (!stok.has(k)) stok.set(k, { malzeme_kod: k, malzeme_ad: b.malzeme_ad, olcu_birimi: b.olcu_birimi, kullanilabilir: 0, bekleyen: 0, kullanilamaz: 0, ambalaj: 0 });
      const s = stok.get(k);
      s.ambalaj += 1;
      if (b.bolge === "KABUL_ALANI") s.bekleyen = yuvarla(s.bekleyen + b.miktar);
      else if (b.bolge === "KARANTINA" || b.bloke) s.kullanilamaz = yuvarla(s.kullanilamaz + b.miktar);
      else s.kullanilabilir = yuvarla(s.kullanilabilir + b.miktar);
    }

    res.json({
      yerler: yerler.rows,
      birimler: liste,
      bekleyenler: bekleyenler.rows.map((x) => ({ ...x, miktar: yuvarla(x.miktar) })),
      hatta: hatta.rows.map((x) => ({ ...x, miktar: yuvarla(x.miktar) })),
      ozet,
      malzeme_stogu: [...stok.values()].sort((a, b) => a.malzeme_kod.localeCompare(b.malzeme_kod)),
      zaman: new Date().toISOString(),
    });
  }),
);


// =====================================================================================================
// Mal kabul: teslimat (bir kamyon / bir irsaliye) -> kalemler (her hammadde bir lot) -> paket / palet
// =====================================================================================================

// POST /api/depo/teslimatlar
// { tedarikciId, irsaliyeNo?, faturaNo?, gelisTarihi?, aciklama?, atananId,
//   kalemler: [{ malzemeId, tedarikciLot, coaVar?, ambalajTuru?, paketler: [{ miktar, depoYeri?, palet? }] }] }
// palet: ayni numarali paketler ayni palettedir (palet barkodu RM-...-P1). Palet butun halinde geldiyse tek paket
// gibi girilir (ambalajTuru "Palet"). Kalite her kalemi (lot) ayri onaylar.
router.post(
  "/teslimatlar",
  rol(ROLLER.DEPO, ROLLER.KALITE),
  sar(async (req, res) => {
    const b = req.body || {};
    const tedarikciId = d.metin(b.tedarikciId, "Tedarikci", { max: 40 });
    const irsaliyeNo = d.metin(b.irsaliyeNo, "Irsaliye no", { zorunlu: false, max: 60 });
    const faturaNo = d.metin(b.faturaNo, "Fatura no", { zorunlu: false, max: 60 });
    const gelisTarihi = d.metin(b.gelisTarihi, "Gelis tarihi", { zorunlu: false, max: 10 });
    if (gelisTarihi && !/^\d{4}-\d{2}-\d{2}$/.test(gelisTarihi)) throw hatalar.gecersiz("Gelis tarihi YYYY-AA-GG olmali");
    const aciklama = d.metin(b.aciklama, "Aciklama", { zorunlu: false, max: 1000 });
    const atananId = d.metin(b.atananId, "Giris kontrolunu yapacak kalite sorumlusu", { max: 40 });
    d.dizi(b.kalemler, "Kalemler", { min: 1, max: 30 });
    let paketToplam = 0;
    const kalemler = b.kalemler.map((k, i) => {
      const ad = `${i + 1}. kalem`;
      d.dizi(k?.paketler, `${ad} paketleri`, { min: 1, max: 500 });
      paketToplam += k.paketler.length;
      return {
        malzemeId: d.metin(k.malzemeId, `${ad} hammadde`, { max: 40 }),
        tedarikciLot: d.metin(k.tedarikciLot, `${ad} tedarikci lot no`, { max: 80 }),
        coaVar: k.coaVar === undefined || k.coaVar === null ? null : d.bool(k.coaVar),
        ambalajTuru: d.metin(k.ambalajTuru, `${ad} ambalaj turu`, { zorunlu: false, max: 30 }),
        paketler: k.paketler.map((p, j) => ({
          miktar: d.sayi(p?.miktar, `${ad}, ${j + 1}. paket miktari`, { pozitif: true }),
          depoYeri: p?.depoYeri ? d.kod(p.depoYeri, `${ad}, ${j + 1}. paket depo yeri`) : null,
          palet: p?.palet ? d.sayi(p.palet, `${ad}, ${j + 1}. paket palet no`, { min: 1, max: 1000 }) : null,
        })),
      };
    });
    if (paketToplam > 1000) throw hatalar.gecersiz("Bir teslimatta en fazla 1000 paket girilebilir");

    const sonuc = await tx(async (c) => {
      const F = req.ctx.firmaId;
      const ted = await bir(c, "SELECT * FROM tedarikci WHERE id = $1 AND firma_id = $2 AND aktif", [tedarikciId, F]);
      if (!ted) throw hatalar.gecersiz("Tedarikci bulunamadi veya pasif");
      const ayar = await firmaAyarlari(c, F);
      const no = await yeniNumara(c, F, "MK", ayar.saatDilimi);
      const t = await bir(
        c,
        `INSERT INTO teslimat (firma_id, no, tedarikci_id, irsaliye_no, fatura_no, gelis_tarihi, aciklama, olusturan)
         VALUES ($1,$2,$3,$4,$5,COALESCE($6::date, current_date),$7,$8) RETURNING *`,
        [F, no, ted.id, irsaliyeNo, faturaNo, gelisTarihi, aciklama, req.ctx.kullaniciId],
      );
      await izYaz(c, req.ctx, {
        tablo: "teslimat", kayitId: t.id, islem: "EKLEME",
        degisiklikler: [
          { alan: "teslimat", eski: null, yeni: `${no} - ${ted.unvan}` },
          { alan: "belgeler", eski: null, yeni: `irsaliye ${irsaliyeNo || "-"}, fatura ${faturaNo || "-"}` },
          { alan: "kalem", eski: null, yeni: `${kalemler.length} kalem, ${paketToplam} paket` },
        ],
        gerekce: aciklama,
      });
      const sonuclar = [];
      for (const k of kalemler) {
        const r = await hammaddeKabulEt(c, req.ctx, { ...k, tedarikciId: ted.id, aciklama, atananId, teslimatId: t.id, teslimatNo: no });
        sonuclar.push({
          lot: r.lot, onay: r.onay,
          birimler: r.birimler.map((x) => ({ barkod: x.barkod, ilk_miktar: x.ilk_miktar, olcu_birimi: x.olcu_birimi, yer: x.yer, palet_id: x.palet_id })),
          paletler: r.paletler.map((p) => ({ id: p.id, barkod: p.barkod, sira: p.sira })),
        });
      }
      return { teslimat: t, kalemler: sonuclar };
    });
    res.status(201).json(sonuc);
  }),
);

// Teslimatin lotlari (kalemler), paletleri ve belgeleri
async function teslimatAyrinti(db, F, t) {
  const [lotlar, paletler, belgeler] = await Promise.all([
    db.query(
      `SELECT l.no, l.durum, l.tedarikci_lot, l.coa_var, m.kod AS malzeme_kod, m.ad AS malzeme_ad, m.olcu_birimi,
              o.durum AS onay_durum, ka.ad_soyad AS onay_atanan_ad,
              count(b.id) FILTER (WHERE b.kaynak_birim_id IS NULL)::int AS paket_sayisi,
              COALESCE(sum(b.ilk_miktar) FILTER (WHERE b.kaynak_birim_id IS NULL), 0) AS giris_miktari
         FROM lot l JOIN malzeme m ON m.id = l.malzeme_id
         LEFT JOIN birim b ON b.lot_id = l.id
         LEFT JOIN onay o ON o.firma_id = l.firma_id AND o.kayit_turu = 'HAMMADDE' AND o.kayit_no = l.no
         LEFT JOIN kullanici ka ON ka.id = o.atanan
        WHERE l.teslimat_id = $1 GROUP BY l.id, m.id, o.id, ka.id ORDER BY l.no`,
      [t.id],
    ),
    db.query(
      `SELECT p.barkod, p.sira, l.no AS lot_no, count(b.id)::int AS paket_sayisi, COALESCE(sum(b.miktar), 0) AS miktar,
              min(b.olcu_birimi) AS olcu_birimi, min(replace(b.yer, 'DEPO:', '')) FILTER (WHERE b.yer LIKE 'DEPO:%') AS raf
         FROM palet p JOIN lot l ON l.id = p.lot_id LEFT JOIN birim b ON b.palet_id = p.id
        WHERE p.teslimat_id = $1 GROUP BY p.id, l.no ORDER BY l.no, p.sira`,
      [t.id],
    ),
    belgeListesi(db, F, { teslimatId: t.id }),
  ]);
  return { teslimat: t, lotlar: lotlar.rows, paletler: paletler.rows, belgeler };
}

// GET /api/depo/teslimatlar?ara=  -> son teslimatlar (kalemleriyle)
router.get(
  "/teslimatlar",
  sar(async (req, res) => {
    const ara = req.query.ara ? `%${String(req.query.ara).toUpperCase()}%` : null;
    const r = await pool.query(
      `SELECT t.*, td.unvan AS tedarikci, k.ad_soyad AS olusturan_ad,
              (SELECT count(*)::int FROM lot l WHERE l.teslimat_id = t.id) AS kalem_sayisi,
              (SELECT string_agg(l.no, ', ' ORDER BY l.no) FROM lot l WHERE l.teslimat_id = t.id) AS lotlar,
              (SELECT count(*)::int FROM belge bl WHERE bl.teslimat_id = t.id AND bl.iptal_zamani IS NULL) AS belge_sayisi
         FROM teslimat t JOIN tedarikci td ON td.id = t.tedarikci_id LEFT JOIN kullanici k ON k.id = t.olusturan
        WHERE t.firma_id = $1
          AND ($2::text IS NULL OR upper(t.no || ' ' || td.unvan || ' ' || COALESCE(t.irsaliye_no,'') || ' ' || COALESCE(t.fatura_no,'')) LIKE $2)
        ORDER BY t.olusturma_zamani DESC LIMIT 200`,
      [req.ctx.firmaId, ara],
    );
    res.json(r.rows);
  }),
);

// GET /api/depo/teslimatlar/:no
router.get(
  "/teslimatlar/:no",
  sar(async (req, res) => {
    const t = await bir(
      pool,
      `SELECT t.*, td.unvan AS tedarikci, k.ad_soyad AS olusturan_ad FROM teslimat t JOIN tedarikci td ON td.id = t.tedarikci_id
         LEFT JOIN kullanici k ON k.id = t.olusturan WHERE t.firma_id = $1 AND t.no = $2`,
      [req.ctx.firmaId, String(req.params.no).toUpperCase()],
    );
    if (!t) throw hatalar.bulunamadi("Teslimat bulunamadi");
    res.json(await teslimatAyrinti(pool, req.ctx.firmaId, t));
  }),
);

// GET /api/depo/lot/:no  -> hammadde lotunun teslimati, paletleri ve belgeleri (lot ayrintisi ve Depo Gorunumu icin)
router.get(
  "/lot/:no",
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const lot = await bir(pool, "SELECT id, no, teslimat_id FROM lot WHERE firma_id = $1 AND no = $2 AND tip = 'RM'", [F, String(req.params.no).toUpperCase()]);
    if (!lot) throw hatalar.bulunamadi("Hammadde lotu bulunamadi");
    const t = lot.teslimat_id
      ? await bir(pool, `SELECT t.*, td.unvan AS tedarikci FROM teslimat t JOIN tedarikci td ON td.id = t.tedarikci_id WHERE t.id = $1`, [lot.teslimat_id])
      : null;
    const paletler = await pool.query(
      `SELECT p.barkod, p.sira, count(b.id)::int AS paket_sayisi, COALESCE(sum(b.miktar), 0) AS miktar,
              min(replace(b.yer, 'DEPO:', '')) FILTER (WHERE b.yer LIKE 'DEPO:%') AS raf
         FROM palet p LEFT JOIN birim b ON b.palet_id = p.id WHERE p.lot_id = $1 GROUP BY p.id ORDER BY p.sira`,
      [lot.id],
    );
    res.json({ lotNo: lot.no, teslimat: t, paletler: paletler.rows, belgeler: await belgeListesi(pool, F, { lotId: lot.id, teslimatId: lot.teslimat_id }) });
  }),
);

// =====================================================================================================
// Belgeler: fatura, irsaliye, analiz sertifikasi... Her bicim kabul edilir (en fazla 20 MB). Dosya veritabaninda
// durur (gece yedegine girer). Silinmez; yanlis yuklenen gerekceyle iptal edilir.
// =====================================================================================================
const BELGE_EN_COK = 20 * 1024 * 1024;
const BELGE_TURLERI = ["FATURA", "IRSALIYE", "COA", "DIGER"];

// Liste (dosyanin kendisi olmadan). filtre: { teslimatId, lotId } (ikisi de verilirse ikisinden biri), ara, tur
async function belgeListesi(db, F, { teslimatId = null, lotId = null, ara = null, tur = null, iptalDahil = false } = {}) {
  const r = await db.query(
    `SELECT bl.id, bl.tur, bl.aciklama, bl.dosya_adi, bl.mime, bl.boyut, bl.sha256, bl.yukleme_zamani,
            bl.iptal_zamani, bl.iptal_gerekcesi, ki.ad_soyad AS iptal_eden_ad, ky.ad_soyad AS yukleyen_ad,
            t.no AS teslimat_no, t.irsaliye_no, t.fatura_no, l.no AS lot_no,
            COALESCE(td.unvan, tl.unvan) AS tedarikci,
            (SELECT string_agg(x.no, ', ' ORDER BY x.no) FROM lot x WHERE x.teslimat_id = bl.teslimat_id) AS teslimat_lotlari
       FROM belge bl
       LEFT JOIN teslimat t ON t.id = bl.teslimat_id
       LEFT JOIN tedarikci td ON td.id = t.tedarikci_id
       LEFT JOIN lot l ON l.id = bl.lot_id
       LEFT JOIN tedarikci tl ON tl.id = l.tedarikci_id
       LEFT JOIN kullanici ky ON ky.id = bl.yukleyen
       LEFT JOIN kullanici ki ON ki.id = bl.iptal_eden
      WHERE bl.firma_id = $1
        AND ($2::uuid IS NULL AND $3::uuid IS NULL OR bl.teslimat_id = $2 OR bl.lot_id = $3)
        AND ($4::text IS NULL OR upper(bl.dosya_adi || ' ' || COALESCE(bl.aciklama,'') || ' ' || COALESCE(t.no,'') || ' ' || COALESCE(t.irsaliye_no,'') || ' '
             || COALESCE(t.fatura_no,'') || ' ' || COALESCE(l.no,'') || ' ' || COALESCE(td.unvan, tl.unvan, '')
             || ' ' || COALESCE((SELECT string_agg(x.no, ' ') FROM lot x WHERE x.teslimat_id = bl.teslimat_id), '')) LIKE $4)
        AND ($5::text IS NULL OR bl.tur = $5)
        AND ($6::boolean OR bl.iptal_zamani IS NULL)
      ORDER BY bl.yukleme_zamani DESC LIMIT 500`,
    [F, teslimatId, lotId, ara ? `%${String(ara).toUpperCase()}%` : null, tur, iptalDahil],
  );
  return r.rows.map((x) => ({ ...x, boyut: Number(x.boyut) }));
}

// POST /api/depo/belgeler?teslimatNo=MK-...|lotNo=RM-...&tur=FATURA&aciklama=...
// Govde: dosyanin kendisi (Content-Type: application/octet-stream). Dosya adi: X-Dosya-Adi (encodeURIComponent),
// gercek tur: X-Dosya-Turu. Analiz sertifikasi (COA) bir lota yuklenirse lotta "CoA geldi" isaretlenir.
router.post(
  "/belgeler",
  rol(ROLLER.DEPO, ROLLER.KALITE),
  express.raw({ type: () => true, limit: BELGE_EN_COK }),
  sar(async (req, res) => {
    const icerik = req.body;
    if (!Buffer.isBuffer(icerik) || !icerik.length) throw hatalar.gecersiz("Dosya bos ya da okunamadi");
    if (icerik.length > BELGE_EN_COK) throw hatalar.gecersiz("Dosya en fazla 20 MB olabilir");
    let dosyaAdi = "belge";
    try {
      dosyaAdi = decodeURIComponent(String(req.headers["x-dosya-adi"] || "belge"));
    } catch {
      /* bozuk ad: varsayilan */
    }
    dosyaAdi = dosyaAdi.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || "belge";
    const mime = String(req.headers["x-dosya-turu"] || "").slice(0, 120) || null;
    const tur = d.secim(req.query.tur || "DIGER", "Belge turu", BELGE_TURLERI);
    const aciklama = d.metin(req.query.aciklama, "Aciklama", { zorunlu: false, max: 300 });
    const sonuc = await tx(async (c) => {
      const F = req.ctx.firmaId;
      let teslimat = null;
      let lot = null;
      if (req.query.teslimatNo) {
        teslimat = await bir(c, "SELECT id, no FROM teslimat WHERE firma_id = $1 AND no = $2", [F, String(req.query.teslimatNo).toUpperCase()]);
        if (!teslimat) throw hatalar.bulunamadi("Teslimat bulunamadi");
      }
      if (req.query.lotNo) {
        lot = await bir(c, "SELECT id, no, coa_var, teslimat_id FROM lot WHERE firma_id = $1 AND no = $2 AND tip = 'RM'", [F, String(req.query.lotNo).toUpperCase()]);
        if (!lot) throw hatalar.bulunamadi("Hammadde lotu bulunamadi");
      }
      if (!teslimat && !lot) throw hatalar.gecersiz("Belgenin baglanacagi teslimat ya da hammadde lotu secilmeli");
      const sha256 = crypto.createHash("sha256").update(icerik).digest("hex");
      const bl = await bir(
        c,
        `INSERT INTO belge (firma_id, teslimat_id, lot_id, tur, aciklama, dosya_adi, mime, boyut, sha256, yukleyen)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, tur, dosya_adi, boyut, sha256, yukleme_zamani`,
        [F, teslimat?.id || null, lot?.id || null, tur, aciklama, dosyaAdi, mime, icerik.length, sha256, req.ctx.kullaniciId],
      );
      await c.query("INSERT INTO belge_dosya (belge_id, icerik) VALUES ($1, $2)", [bl.id, icerik]);
      await izYaz(c, req.ctx, {
        tablo: "belge", kayitId: bl.id, islem: "EKLEME",
        degisiklikler: [{ alan: "belge", eski: null, yeni: `${tur}: ${dosyaAdi} (${icerik.length} bayt) -> ${teslimat?.no || lot?.no}` }],
        gerekce: aciklama,
      });
      if (tur === "COA" && lot && lot.coa_var !== true) {
        await c.query("UPDATE lot SET coa_var = true WHERE id = $1", [lot.id]);
        await izYaz(c, req.ctx, {
          tablo: "lot", kayitId: lot.id, islem: "GUNCELLEME",
          degisiklikler: [{ alan: "coa_var", eski: lot.coa_var, yeni: true }], gerekce: `Analiz sertifikasi yuklendi: ${dosyaAdi}`,
        });
      }
      return { ...bl, boyut: Number(bl.boyut), teslimatNo: teslimat?.no || null, lotNo: lot?.no || null };
    });
    res.status(201).json(sonuc);
  }),
);

// GET /api/depo/belgeler?ara=&tur=&iptal=1
router.get(
  "/belgeler",
  sar(async (req, res) => {
    const tur = req.query.tur ? d.secim(req.query.tur, "Belge turu", BELGE_TURLERI) : null;
    res.json(await belgeListesi(pool, req.ctx.firmaId, { ara: req.query.ara || null, tur, iptalDahil: req.query.iptal === "1" }));
  }),
);

// GET /api/depo/belgeler/:id/dosya  -> dosyanin kendisi (tarayicida acilir ya da indirilir)
router.get(
  "/belgeler/:id/dosya",
  sar(async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw hatalar.bulunamadi("Belge bulunamadi");
    const r = await bir(
      pool,
      `SELECT bl.dosya_adi, bl.mime, f.icerik FROM belge bl JOIN belge_dosya f ON f.belge_id = bl.id WHERE bl.id = $1 AND bl.firma_id = $2`,
      [req.params.id, req.ctx.firmaId],
    );
    if (!r) throw hatalar.bulunamadi("Belge bulunamadi");
    res.setHeader("Content-Type", r.mime || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(r.dosya_adi)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.send(r.icerik);
  }),
);

// POST /api/depo/belgeler/:id/iptal  { gerekce }  -> belge silinmez, iptal edilir (listede gorunmez, kayitta kalir)
router.post(
  "/belgeler/:id/iptal",
  rol(ROLLER.DEPO, ROLLER.KALITE),
  sar(async (req, res) => {
    const gerekce = d.metin(req.body.gerekce, "Iptal gerekcesi", { max: 500 });
    if (gerekce.length < 5) throw hatalar.gecersiz("Iptal gerekcesi en az 5 karakter olmali");
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw hatalar.bulunamadi("Belge bulunamadi");
    const sonuc = await tx(async (c) => {
      const bl = await bir(c, "SELECT * FROM belge WHERE id = $1 AND firma_id = $2 FOR UPDATE", [req.params.id, req.ctx.firmaId]);
      if (!bl) throw hatalar.bulunamadi("Belge bulunamadi");
      if (bl.iptal_zamani) throw hatalar.engel("Bu belge zaten iptal edilmis", "IPTAL_EDILMIS");
      await c.query("UPDATE belge SET iptal_eden = $2, iptal_zamani = now(), iptal_gerekcesi = $3 WHERE id = $1", [bl.id, req.ctx.kullaniciId, gerekce]);
      await izYaz(c, req.ctx, { tablo: "belge", kayitId: bl.id, islem: "IPTAL", degisiklikler: [{ alan: "durum", eski: "GECERLI", yeni: "IPTAL" }], gerekce });
      return { id: bl.id, iptal: true };
    });
    res.json(sonuc);
  }),
);

// =====================================================================================================
// Is emri hazirligi: sef is emrini acar -> depo hazirlayip kenara (makine yanina) koyar -> operator okutup yukler
// =====================================================================================================

// GET /api/depo/hazirlik  -> acik is emirlerinin hammadde durumu, depodan alinabilecek ambalaj onerileri
router.get(
  "/hazirlik",
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const ayar = await firmaAyarlari(pool, F);
    const isler = await acikIsler(pool, F);
    const ids = isler.map((x) => x.ie.id);
    const [hazirlar, oneriler, iadeBekleyen] = await Promise.all([
      ids.length
        ? pool.query(
            `SELECT h.is_emri_id, h.durum, h.miktar, h.zaman, b.barkod, b.miktar AS kalan, b.olcu_birimi, b.yer, m.kod AS malzeme_kod, k.ad_soyad AS hazirlayan_ad
               FROM is_emri_hazirlik h JOIN birim b ON b.id = h.birim_id LEFT JOIN malzeme m ON m.id = h.malzeme_id
               LEFT JOIN kullanici k ON k.id = h.hazirlayan
              WHERE h.is_emri_id = ANY($1) AND h.durum IN ('HAZIR','KULLANILDI') ORDER BY h.zaman`,
            [ids],
          )
        : { rows: [] },
      // Depoda alinabilecek ambalajlar (en eski once: once giren once cikar)
      pool.query(
        `SELECT b.malzeme_id, b.barkod, b.miktar, b.olcu_birimi, b.yer, l.no AS lot_no, p.barkod AS palet_barkod
           FROM birim b JOIN lot l ON l.id = b.lot_id LEFT JOIN palet p ON p.id = b.palet_id
          WHERE b.firma_id = $1 AND b.tip IN ('RM','WIP') AND b.durum = 'KABUL' AND NOT b.bloke AND b.miktar > 0
            AND (b.yer = 'DEPO' OR b.yer LIKE 'DEPO:%')
            AND NOT EXISTS (SELECT 1 FROM is_emri_baglama g WHERE g.birim_id = b.id AND g.cikarma_zamani IS NULL)
            AND NOT EXISTS (SELECT 1 FROM is_emri_hazirlik h WHERE h.birim_id = b.id AND h.durum = 'HAZIR')
          ORDER BY l.olusturma_zamani, b.barkod`,
        [F],
      ),
      // Isi kapanan / iptal edilen ama hazirlanip kenarda kalan ambalajlar: depoya geri alinmali
      pool.query(
        `SELECT b.barkod, b.miktar, b.olcu_birimi, b.yer, ie.no AS is_emri_no, ie.durum AS is_emri_durum
           FROM is_emri_hazirlik h JOIN birim b ON b.id = h.birim_id JOIN is_emri ie ON ie.id = h.is_emri_id
          WHERE h.firma_id = $1 AND h.durum = 'HAZIR' AND NOT (ie.durum = ANY($2)) ORDER BY h.zaman`,
        [F, ACIK_IS],
      ),
    ]);
    const sonuc = isler.map(({ ie, kalemler }) => ({
      ...ie,
      hazir: kalemler.length > 0 && kalemler.every((k) => k.kalan <= 0.001),
      kalemler: kalemler.map((k) => ({
        ...k,
        oneriler: k.kalan > 0.001 ? oneriler.rows.filter((o) => o.malzeme_id === k.malzeme_id).slice(0, 6).map((o) => ({ ...o, miktar: Number(o.miktar) })) : [],
      })),
      hazirlananlar: hazirlar.rows.filter((h) => h.is_emri_id === ie.id).map((h) => ({ ...h, miktar: Number(h.miktar), kalan: Number(h.kalan) })),
    }));
    res.json({
      ayar: { isEmriStokKontrolu: !!ayar.isEmriStokKontrolu, depoHazirlikZorunlu: !!ayar.depoHazirlikZorunlu },
      isler: sonuc,
      iadeBekleyen: iadeBekleyen.rows.map((x) => ({ ...x, miktar: Number(x.miktar) })),
    });
  }),
);

// POST /api/depo/stok-kontrol  { urunId, hedefMiktar, recete?: { kalemler: [{ malzemeId, gramMetre }], fireYuzde? }, isEmriNo? }
// Sefin is emri ekrani: bu is icin depoda yeterli onayli hammadde var mi? (hicbir sey kaydetmez)
router.post(
  "/stok-kontrol",
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const b = req.body || {};
    const hedef = d.sayi(b.hedefMiktar, "Hedef miktar", { pozitif: true });
    let kalemler;
    let fire = 0;
    if (b.recete && Array.isArray(b.recete.kalemler) && b.recete.kalemler.length) {
      fire = Number(b.recete.fireYuzde) || 0;
      kalemler = [];
      for (const k of b.recete.kalemler) {
        const m = await bir(pool, "SELECT id, kod, ad FROM malzeme WHERE id = $1 AND firma_id = $2", [String(k.malzemeId || ""), F]);
        const gram = d.sayi(k.gramMetre, "Gram", { pozitif: true });
        if (m) kalemler.push({ malzeme_id: m.id, kod: m.kod, ad: m.ad, gram_metre: gram });
      }
    } else {
      const urunId = d.metin(b.urunId, "Urun", { max: 40 });
      const u = await bir(pool, "SELECT id FROM urun WHERE id = $1 AND firma_id = $2", [urunId, F]);
      if (!u) throw hatalar.bulunamadi("Urun bulunamadi");
      const rc = await gecerliRecete(pool, u.id);
      kalemler = rc ? rc.kalemler : [];
      fire = Number(rc?.surum?.fire_yuzde) || 0;
    }
    const haric = b.isEmriNo ? await bir(pool, "SELECT id FROM is_emri WHERE firma_id = $1 AND no = $2", [F, String(b.isEmriNo).toUpperCase()]) : null;
    const s = await stokKontrol(
      pool, F,
      kalemler.map((k) => ({ malzemeId: k.malzeme_id, kod: k.kod, ad: k.ad, ihtiyacKg: ((hedef * Number(k.gram_metre)) / 1000) * (1 + fire / 100) })),
      { haricId: haric?.id || null },
    );
    const ayar = await firmaAyarlari(pool, F);
    res.json({ ayarAcik: !!ayar.isEmriStokKontrolu, yeterli: s.yeterli, satirlar: s.satirlar });
  }),
);

module.exports = router;
