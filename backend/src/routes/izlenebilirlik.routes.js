// Barkod sorgusu, soy agaci, zaman cizelgesi, etiket ve yerlestirme (bolum 10, 13)
const express = require("express");
const { pool, tx, bir } = require("../config/db");
const { sar, hatalar } = require("../lib/hata");
const d = require("../lib/dogrula");
const { ROLLER, BIRIM_DURUM: D, OLAY } = require("../lib/sabitler");
const { rol } = require("../middleware/auth");
const { olayYaz, birimDurumu } = require("../services/iz");
const { etiketBas, etiketVerisi, zplUret } = require("../services/etiket");
const { birimBul, birimGuncelle } = require("../services/birim");
const { cozumle, agac, zamanCizelgesi } = require("../services/izlenebilirlik");
const { ozet } = require("../services/hikaye");

const router = express.Router();
const yonOku = (q) => d.secim(q || "ikisi", "Yon", ["geri", "ileri", "ikisi"]);

// GET /api/barkod/:barkod  -> okutulan seyin ne oldugu (kiosk ve arama cubugu bunu kullanir)
router.get(
  "/barkod/:barkod",
  sar(async (req, res) => {
    res.json(await cozumle(pool, req.ctx.firmaId, req.params.barkod));
  }),
);

// GET /api/izlenebilirlik/:barkod?yon=ikisi  -> soy agaci (dugumler + baglar)
router.get(
  "/izlenebilirlik/:barkod",
  sar(async (req, res) => {
    const bas = Date.now();
    const sonuc = await agac(pool, req.ctx.firmaId, req.params.barkod, yonOku(req.query.yon));
    res.json({ ...sonuc, sureMs: Date.now() - bas });
  }),
);

// GET /api/izlenebilirlik/:barkod/olaylar?yon=ikisi  -> zaman cizelgesi
router.get(
  "/izlenebilirlik/:barkod/olaylar",
  sar(async (req, res) => {
    res.json(await zamanCizelgesi(pool, req.ctx.firmaId, req.params.barkod, yonOku(req.query.yon)));
  }),
);

// GET /api/birimler/:barkod/etiket  -> etiket onizlemesi (kayit olusturmaz)
// GET /api/izlenebilirlik/:barkod/ozet  -> duz cumlelerle hikaye + uretim lotu / hammadde lotu dokumu (services/hikaye.js)
router.get(
  "/izlenebilirlik/:barkod/ozet",
  sar(async (req, res) => {
    res.json(await ozet(pool, req.ctx.firmaId, req.params.barkod));
  }),
);

router.get(
  "/birimler/:barkod/etiket",
  sar(async (req, res) => {
    const b = await birimBul(pool, req.ctx.firmaId, req.params.barkod, { kilit: false });
    const veri = await etiketVerisi(pool, req.ctx.firmaId, b.id);
    res.json({ barkod: b.barkod, tip: b.tip, zpl: zplUret(veri), veri });
  }),
);

// Gecersiz etiket basilmasin: iptal edilen parca (karantina karari / bolme geri alindi) ve karari verilmis
// karantina parcasi (olumlu: yeni FG etiketi gecerli; hurda; parcalara ayrildi: alt parcalarin etiketi gecerli)
function baskiKontrol(b) {
  if (b.durum === "IPTAL") throw hatalar.engel(`${b.barkod} iptal edildi; etiketi gecersiz, basilamaz.`, "ETIKET_GECERSIZ");
  if (b.tip === "KR" && !["KARAR_BEKLIYOR", "YENIDEN_ISLEME"].includes(b.durum)) {
    throw hatalar.engel(`${b.barkod} icin kalite karari verildi (${b.durum}); karantina etiketi artik basilmaz.`, "ETIKET_GECERSIZ");
  }
}

// POST /api/birimler/:barkod/etiket  { neden }  -> yeniden baski (Kopya 2, 3...)
router.post(
  "/birimler/:barkod/etiket",
  sar(async (req, res) => {
    // Yeniden baskinin nedeni zorunlu (ayni barkodlu iki etiket dolasabilir; neden izlenmeli)
    const neden = d.metin(req.body.neden, "Yeniden baski nedeni", { max: 200 });
    if (neden.length < 3) throw hatalar.gecersiz("Yeniden baski nedeni en az 3 karakter olmali");
    const sonuc = await tx(async (c) => {
      const b = await birimBul(c, req.ctx.firmaId, req.params.barkod);
      baskiKontrol(b);
      const etiket = await etiketBas(c, req.ctx, b.id, neden);
      await olayYaz(c, req.ctx, { tip: OLAY.ETIKET_BASKISI, birimId: b.id, aciklama: `Kopya ${etiket.kopyaNo} - ${neden}` });
      return etiket;
    });
    res.json(sonuc);
  }),
);

// POST /api/birimler/:barkod/ilk-etiket -> etiketi hic basilmamis birimin ILK baskisi (gerekce istemez).
// El terminalinden kapatilan makara / karantina kiosk'ta ilk kez basilinca kaydedilir. Daha once basilmissa
// 409 ZATEN_BASILDI: yeniden baski gerekceyle POST /birimler/:barkod/etiket ile yapilir.
router.post(
  "/birimler/:barkod/ilk-etiket",
  sar(async (req, res) => {
    const sonuc = await tx(async (c) => {
      const b = await birimBul(c, req.ctx.firmaId, req.params.barkod); // birim satiri kilitlenir: ayni anda iki ilk baski olmaz
      baskiKontrol(b);
      const onceki = await c.query("SELECT 1 FROM etiket_baskisi WHERE birim_id = $1 LIMIT 1", [b.id]);
      if (onceki.rowCount) throw hatalar.engel("Bu etiket daha once basildi. Yeniden basmak icin neden girin.", "ZATEN_BASILDI");
      const etiket = await etiketBas(c, req.ctx, b.id);
      await olayYaz(c, req.ctx, { tip: OLAY.ETIKET_BASKISI, birimId: b.id, aciklama: "Kopya 1 - ilk baski" });
      return etiket;
    });
    res.json(sonuc);
  }),
);

// Bir parcayi depo yerine koyar (asagidaki uc; palet okutulunca icindeki her paket icin ayri ayri)
async function birimiYerlestir(c, ctx, b, yer) {
  const aktif = await bir(c, "SELECT 1 FROM is_emri_baglama WHERE birim_id = $1 AND cikarma_zamani IS NULL", [b.id]);
  if (aktif) throw hatalar.engel(`${b.barkod} su an bir is emrine bagli`, "ZATEN_BAGLI");
  // Yer tipi ile birimin durumu uyusmali: onaysiz/karantinadaki malzeme rafa, numune disindaki sey numune dolabina konmaz
  const KULLANILABILIR = { RM: [D.KABUL, D.KONTROL_BEKLIYOR], WIP: [D.KABUL], FG: [D.SERBEST, D.DEPODA, D.SIPARISE_AYRILDI] };
  if (yer.tip === "RAF" && !(KULLANILABILIR[b.tip] || []).includes(b.durum)) {
    throw hatalar.engel(`${b.barkod} rafa konamaz (durum: ${b.durum}). Onaysiz ya da karantinadaki malzeme karantina alanina konur.`, "RAFA_UYGUN_DEGIL");
  }
  if (String(b.yer || "").startsWith("HAT:")) throw hatalar.engel(`${b.barkod} hatta. Hattaki ambalaj 'Iade' ile depoya alinir (kalan miktar tartilir).`, "HATTA");
  if (yer.tip === "NUMUNE" && b.tip !== "NM") throw hatalar.engel("Numune dolabina yalnizca sahit numune konur", "RAFA_UYGUN_DEGIL");
  if (b.tip === "NM" && yer.tip !== "NUMUNE") throw hatalar.engel("Sahit numune yalnizca numune dolabina konur", "RAFA_UYGUN_DEGIL");
  if ([D.SEVK_EDILDI, D.IPTAL, D.TUKENDI, D.HURDA, D.BOLUNDU, D.RET, D.IMHA_EDILDI].includes(b.durum)) {
    throw hatalar.engel(`${b.barkod} artik fiziksel olarak depoda degil (durum: ${b.durum})`, "YANLIS_DURUM");
  }
  const onek = yer.tip === "NUMUNE" ? "NUMUNE" : yer.tip === "KARANTINA" ? "KARANTINA" : "DEPO";
  const g = await birimGuncelle(c, ctx, b.id, { yer: `${onek}:${yer.kod}` });
  await olayYaz(c, ctx, { tip: OLAY.YERLESTIRME, birimId: b.id, aciklama: yer.kod });
  if (b.tip === "FG" && b.durum === D.SERBEST && yer.tip === "RAF") await birimDurumu(c, ctx, b, D.DEPODA);
  return g;
}

// POST /api/birimler/:barkod/yerlestir  { yerKodu }  -> rafa yerlestirme (bolum 9.3)
// Depo Paket 1: palet barkodu (RM-...-P1) okutulursa paletteki depoda duran butun paketler birlikte tasinir.
router.post(
  "/birimler/:barkod/yerlestir",
  rol(ROLLER.DEPO, ROLLER.SEF, ROLLER.KALITE),
  sar(async (req, res) => {
    const yerKodu = d.kod(req.body.yerKodu, "Yer kodu");
    const sonuc = await tx(async (c) => {
      const F = req.ctx.firmaId;
      const yer = await bir(c, "SELECT * FROM depo_yeri WHERE firma_id = $1 AND kod = $2 AND aktif", [F, yerKodu]);
      if (!yer) throw hatalar.bulunamadi(`Depo yeri bulunamadi: ${yerKodu}`);
      const okunan = String(req.body.barkod || req.params.barkod).trim().toUpperCase();
      const palet = await bir(c, "SELECT * FROM palet WHERE firma_id = $1 AND barkod = $2", [F, okunan]);
      if (palet) {
        const paketler = (
          await c.query(
            `SELECT b.*, l.no AS lot_no FROM birim b LEFT JOIN lot l ON l.id = b.lot_id
              WHERE b.palet_id = $1 AND b.miktar > 0 AND b.durum NOT IN ('TUKENDI','BOLUNDU','IPTAL','HURDA','RET','SEVK_EDILDI')
                AND b.yer NOT LIKE 'HAT:%' ORDER BY b.sira FOR UPDATE OF b`,
            [palet.id],
          )
        ).rows;
        if (!paketler.length) throw hatalar.engel(`${palet.barkod} paletinde depoda duran paket kalmadi`, "PALET_BOS");
        const tasinan = [];
        for (const b of paketler) tasinan.push(await birimiYerlestir(c, req.ctx, b, yer));
        return { palet: palet.barkod, yer: `DEPO:${yer.kod}`, tasinan: tasinan.map((x) => x.barkod), barkod: palet.barkod, miktar: tasinan.length, olcuBirimi: "paket" };
      }
      const b = await birimBul(c, F, okunan);
      return birimiYerlestir(c, req.ctx, b, yer);
    });
    res.json(sonuc);
  }),
);

module.exports = router;
