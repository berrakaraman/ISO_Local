// Etiketler (18 Aralik 2026): sistemde kullanilan her etiketin icerigi tek yerden.
// Her etiket, ait oldugu seyin sayfasinda basilir (raf -> Tanimlar/Depo, makine -> Tanimlar/Makineler, is emri ->
// is emri penceresi, sevkiyat -> sevkiyat penceresi, olcum aleti -> KYS/Kalibrasyon, palet -> mal kabul lotu).
// Depo -> Hareketler -> "Etiket bas" ise hangi barkod okutulursa onun etiketini basar.
//
// Etiket turleri:
//   BIRIM    : ambalaj, top, makara/parca, karantina, numune (icerik services/etiket.js ile ayni; basilinca kaydedilir)
//   PALET    : mal kabulde palet (RM-...-P1)
//   RAF      : depo yeri (raf, karantina alani, numune dolabi, sevk alani). Barkod = yer kodu (terminal tanir)
//   MAKINE   : makine. Barkod = makine kodu (terminal "once makine etiketini okutun" der)
//   IS_EMRI  : is emri (terminal is emri barkodunu okur; depocu hazirladigi malzemenin yanina koyar)
//   SEVKIYAT : giden palet / koli
//   ALET     : olcum aleti; kalibrasyon durumu (ISO 9001 7.1.5). Kalibrasyonu gecmisse "KULLANIM DISI"
// Durum etiketi (ISO 9001 8.7, uygunsuz urunun tanimlanmasi): kullanilamaz parcanin ustune yapistirilir:
//   BLOKE, RET (hammaddede "iade edilecek"), KARANTINA, HURDA. Barkod parcanin kendi barkodudur.
//
// Raf, makine, is emri, sevkiyat, alet, palet ve durum etiketlerinin basilmasi kaydedilmez (sabit etiketler).
// Parca / ambalaj etiketi bugunku gibi kaydedilir (POST /baski): ilk baski kopya 1, sonrakiler nedenle.
const express = require("express");
const { pool, tx, bir } = require("../config/db");
const env = require("../config/env");
const { sar, hatalar } = require("../lib/hata");
const d = require("../lib/dogrula");
const { OLAY } = require("../lib/sabitler");
const { barkodCoz } = require("../lib/barkod");
const { olayYaz } = require("../services/iz");
const { etiketBas, etiketVerisi } = require("../services/etiket");
const { firmaAyarlari } = require("../services/birim");

const router = express.Router();

const RAF_TURU = { RAF: "RAF", KARANTINA: "KARANTİNA ALANI", NUMUNE: "NUMUNE DOLABI", SEVK: "SEVK ALANI" };
const EN_COK = 500;

const sayiYaz = (n) => (n === null || n === undefined ? "-" : Number(n).toLocaleString("tr-TR", { maximumFractionDigits: 3 }));
const tarihYaz = (t, tz) => (t ? new Intl.DateTimeFormat("tr-TR", { timeZone: tz, dateStyle: "short" }).format(new Date(t)) : "-");
const gunYaz = (g) => (g ? new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", dateStyle: "short" }).format(new Date(g)) : "-");
const qr = (kod) => `${env.etiketUrl}/${kod}`;

// Uzun yaziyi etiket satirlarina boler (kelime kelime; sigmayan kisim "..." ile biter)
function satirlaraBol(metin, genislik, enCok) {
  const kelimeler = String(metin || "").split(/\s+/).filter(Boolean);
  const satirlar = [];
  let satir = "";
  for (const k of kelimeler) {
    if (!satir) satir = k;
    else if (`${satir} ${k}`.length <= genislik) satir = `${satir} ${k}`;
    else {
      satirlar.push(satir);
      satir = k;
    }
  }
  if (satir) satirlar.push(satir);
  if (satirlar.length > enCok) {
    const son = satirlar.slice(enCok - 1).join(" ");
    return [...satirlar.slice(0, enCok - 1), `${son.slice(0, genislik - 3)}...`];
  }
  return satirlar;
}

// Gecersiz etiket basilmasin (izlenebilirlik.routes.js baskiKontrol ile ayni kural)
function gecersizMi(b) {
  if (b.durum === "IPTAL") return `${b.barkod} iptal edildi; etiketi geçersiz.`;
  if (b.tip === "KR" && !["KARAR_BEKLIYOR", "YENIDEN_ISLEME"].includes(b.durum)) return `${b.barkod} için kalite kararı verildi; karantina etiketi artık basılmaz.`;
  return null;
}

// Kullanilamaz parcanin durum etiketi (yoksa null). KR'nin kendi KARANTINA etiketi var.
async function durumEtiketi(c, F, v, tz) {
  if (v.tip === "KR" || v.durum === "IPTAL") return null;
  let baslik = null;
  let neden = null;
  let kim = null;
  let zaman = null;
  if (v.bloke) {
    const bl = await bir(
      c,
      `SELECT bl.neden, bl.acilma_zamani, k.ad_soyad FROM bloke bl JOIN bloke_birim bb ON bb.bloke_id = bl.id
         LEFT JOIN kullanici k ON k.id = bl.acan
        WHERE bb.birim_id = $1 AND bl.kapanma_zamani IS NULL ORDER BY bl.acilma_zamani DESC LIMIT 1`,
      [v.id],
    );
    baslik = "BLOKE - KULLANMAYIN";
    neden = bl?.neden;
    kim = bl?.ad_soyad;
    zaman = bl?.acilma_zamani;
  } else if (v.durum === "RET" || (v.tip === "RM" && v.lot_durum === "RET")) {
    baslik = v.tip === "RM" ? "RET - İADE EDİLECEK" : "RET";
  } else if (v.durum === "KARANTINA" || (v.tip === "RM" && v.lot_durum === "KARANTINA")) {
    baslik = "KARANTİNA - KULLANMAYIN";
  } else if (v.durum === "HURDA") {
    baslik = "HURDA";
  }
  if (!baslik) return null;
  if (!v.bloke) {
    // Neden: hammaddede kalitenin onay notu, digerlerinde son kalite olayinin aciklamasi
    const o =
      v.tip === "RM"
        ? await bir(
            c,
            `SELECT o.karar_notu AS neden, o.karar_zamani AS zaman, k.ad_soyad FROM onay o LEFT JOIN kullanici k ON k.id = o.karar_veren
              WHERE o.firma_id = $1 AND o.kayit_turu = 'HAMMADDE' AND o.kayit_no = $2`,
            [F, v.lot_no],
          )
        : await bir(
            c,
            `SELECT o.aciklama AS neden, o.zaman, k.ad_soyad FROM olay o LEFT JOIN kullanici k ON k.id = o.kullanici_id
              WHERE o.birim_id = $1 AND o.aciklama IS NOT NULL AND o.tip NOT IN ('ETIKET_BASKISI','YERLESTIRME') ORDER BY o.zaman DESC, o.id DESC LIMIT 1`,
            [v.id],
          );
    neden = o?.neden;
    kim = o?.ad_soyad;
    zaman = o?.zaman;
  }
  const ad = v.tip === "RM" || v.tip === "WIP" ? `${v.malzeme_kod} ${v.malzeme_ad}` : `${v.urun_kod || ""} ${v.urun_ad || ""}`.trim();
  return {
    baslik,
    vurgulu: true,
    satirlar: [
      ad,
      `Lot: ${v.lot_no || "-"}   Miktar: ${sayiYaz(v.miktar)} ${v.olcu_birimi}`,
      ...satirlaraBol(`Neden: ${neden || "-"}`, 46, 2),
      `${zaman ? tarihYaz(zaman, tz) : ""}${kim ? `   ${kim}` : ""}`.trim() || null,
    ].filter(Boolean),
  };
}

// Bir kodun etiketi. Bulunamazsa { kod, hata }.
async function etiketBul(c, F, ham, tz) {
  const kod = barkodCoz(ham);
  if (!kod) return null;

  const birim = await bir(c, "SELECT b.id, l.durum AS lot_durum FROM birim b LEFT JOIN lot l ON l.id = b.lot_id WHERE b.firma_id = $1 AND b.barkod = $2", [F, kod]);
  if (birim) {
    const v = await etiketVerisi(c, F, birim.id);
    v.lot_durum = birim.lot_durum;
    const kopya = await bir(c, "SELECT count(*)::int AS n FROM etiket_baskisi WHERE birim_id = $1", [birim.id]);
    return {
      tur: "BIRIM",
      kod,
      qrAdresi: qr(kod),
      veri: v,
      kopya: kopya.n,
      gecersiz: gecersizMi(v),
      durumEtiketi: await durumEtiketi(c, F, v, tz),
      hedef: { to: "/izle/$barkod", params: { barkod: kod } },
    };
  }

  const palet = await bir(
    c,
    `SELECT p.barkod, l.no AS lot_no, l.tedarikci_lot, m.kod AS malzeme_kod, m.ad AS malzeme_ad, t.unvan AS tedarikci, ts.no AS teslimat_no,
            ts.irsaliye_no, (SELECT count(*)::int FROM birim b WHERE b.palet_id = p.id) AS paket,
            (SELECT COALESCE(sum(b.ilk_miktar), 0) FROM birim b WHERE b.palet_id = p.id) AS toplam,
            (SELECT min(b.olcu_birimi) FROM birim b WHERE b.palet_id = p.id) AS olcu_birimi, p.olusturma_zamani
       FROM palet p JOIN lot l ON l.id = p.lot_id LEFT JOIN malzeme m ON m.id = l.malzeme_id
       LEFT JOIN tedarikci t ON t.id = l.tedarikci_id LEFT JOIN teslimat ts ON ts.id = p.teslimat_id
      WHERE p.firma_id = $1 AND p.barkod = $2`,
    [F, kod],
  );
  if (palet) {
    return {
      tur: "PALET",
      kod,
      qrAdresi: qr(kod),
      etiket: {
        baslik: `PALET · ${palet.malzeme_kod} ${palet.malzeme_ad}`,
        satirlar: [
          `Lot: ${palet.lot_no}${palet.teslimat_no ? `   Teslimat: ${palet.teslimat_no}` : ""}`,
          `Tedarikçi: ${palet.tedarikci || "-"}`,
          `Tedarikçi lot: ${palet.tedarikci_lot || "-"}${palet.irsaliye_no ? `   İrsaliye: ${palet.irsaliye_no}` : ""}`,
          `İçinde: ${palet.paket} paket · ${sayiYaz(palet.toplam)} ${palet.olcu_birimi || ""}`,
          `Kabul: ${tarihYaz(palet.olusturma_zamani, tz)}`,
        ],
      },
      hedef: { to: "/depo", search: { sekme: "mal-kabul", ac: palet.lot_no } },
    };
  }

  const yer = await bir(c, "SELECT kod, ad, tip, aktif FROM depo_yeri WHERE firma_id = $1 AND kod = $2", [F, kod]);
  if (yer) {
    return {
      tur: "RAF",
      kod,
      qrAdresi: qr(kod),
      etiket: { ustYazi: RAF_TURU[yer.tip] || yer.tip, buyukKod: kod, baslik: "", satirlar: [yer.ad || "", yer.aktif ? "" : "PASİF"].filter(Boolean) },
      hedef: { to: "/depo", search: { sekme: "gorunum" } },
    };
  }

  const makine = await bir(
    c,
    "SELECT m.kod, m.ad, m.aktif, mc.ad AS cins FROM makine m LEFT JOIN makine_cinsi mc ON mc.id = m.cinsi_id WHERE m.firma_id = $1 AND m.kod = $2",
    [F, kod],
  );
  if (makine) {
    return {
      tur: "MAKINE",
      kod,
      qrAdresi: qr(kod),
      etiket: { ustYazi: "MAKİNE", buyukKod: kod, baslik: "", satirlar: [makine.ad, makine.cins ? `Cinsi: ${makine.cins}` : null, makine.aktif ? null : "PASİF"].filter(Boolean) },
      hedef: { to: "/uretim", search: { sekme: "makineler", ac: kod } },
    };
  }

  const ie = await bir(
    c,
    `SELECT ie.no, ie.durum, ie.hedef_miktar, ie.planlanan_tarih, ie.siparis_no, u.kod AS urun_kod, u.ad AS urun_ad, u.olcu_birimi,
            m.kod AS makine_kod, mu.unvan AS musteri, k.ad_soyad AS olusturan
       FROM is_emri ie JOIN urun u ON u.id = ie.urun_id JOIN makine m ON m.id = ie.makine_id
       LEFT JOIN musteri mu ON mu.id = ie.musteri_id LEFT JOIN kullanici k ON k.id = ie.olusturan
      WHERE ie.firma_id = $1 AND ie.no = $2`,
    [F, kod],
  );
  if (ie) {
    return {
      tur: "IS_EMRI",
      kod,
      qrAdresi: qr(kod),
      etiket: {
        baslik: `İŞ EMRİ · ${ie.makine_kod}`,
        vurgulu: ie.durum === "IPTAL",
        satirlar: [
          `${ie.urun_kod} ${ie.urun_ad}`,
          `Hedef: ${sayiYaz(ie.hedef_miktar)} ${ie.olcu_birimi}   Plan: ${gunYaz(ie.planlanan_tarih)}`,
          `Müşteri: ${ie.musteri || "Stok için"}${ie.siparis_no ? `   Sipariş: ${ie.siparis_no}` : ""}`,
          `Açan: ${ie.olusturan || "-"}`,
          ie.durum === "IPTAL" ? "İPTAL EDİLDİ" : null,
        ].filter(Boolean),
      },
      hedef: { to: "/uretim", search: { sekme: "is-emirleri", ac: kod } },
    };
  }

  const sv = await bir(
    c,
    `SELECT s.no, s.durum, s.irsaliye_no, s.siparis_no, s.olusturma_zamani, s.onay_zamani, mu.unvan AS musteri,
            x.parca, x.toplam, x.olcu_birimi, x.urunler, x.lotlar
       FROM sevkiyat s JOIN musteri mu ON mu.id = s.musteri_id
       LEFT JOIN LATERAL (SELECT count(*)::int AS parca, COALESCE(sum(ss.miktar), 0) AS toplam, min(b.olcu_birimi) AS olcu_birimi,
                                 string_agg(DISTINCT u.kod, ', ') AS urunler, string_agg(DISTINCT l.no, ', ') AS lotlar
                            FROM sevkiyat_satiri ss JOIN birim b ON b.id = ss.birim_id LEFT JOIN urun u ON u.id = b.urun_id
                            LEFT JOIN lot l ON l.id = b.lot_id WHERE ss.sevkiyat_id = s.id) x ON true
      WHERE s.firma_id = $1 AND s.no = $2`,
    [F, kod],
  );
  if (sv) {
    return {
      tur: "SEVKIYAT",
      kod,
      qrAdresi: qr(kod),
      etiket: {
        baslik: `SEVKİYAT · ${sv.musteri}`,
        vurgulu: sv.durum === "IPTAL",
        satirlar: [
          `İrsaliye: ${sv.irsaliye_no || "-"}${sv.siparis_no ? `   Sipariş: ${sv.siparis_no}` : ""}`,
          `${sv.parca} parça · ${sayiYaz(sv.toplam)} ${sv.olcu_birimi || ""}`,
          `Ürün: ${sv.urunler || "-"}`,
          `Lot: ${sv.lotlar || "-"}`,
          sv.durum === "IPTAL" ? "İPTAL EDİLDİ" : `Tarih: ${tarihYaz(sv.durum === "SEVK_EDILDI" ? sv.onay_zamani : sv.olusturma_zamani, tz)}${sv.durum === "SEVK_EDILDI" ? "" : " (hazırlanıyor)"}`,
        ],
      },
      hedef: { to: "/tablo/sevkiyat", search: { ac: kod } },
    };
  }

  const alet = await bir(
    c,
    `SELECT a.kod, a.ad, a.konum, a.durum, a.aktif, a.son_kalibrasyon, a.sonraki_kalibrasyon,
            (a.sonraki_kalibrasyon < (now() AT TIME ZONE f.saat_dilimi)::date) AS gecmis
       FROM olcum_aleti a JOIN firma f ON f.id = a.firma_id WHERE a.firma_id = $1 AND a.kod = $2`,
    [F, kod],
  );
  if (alet) {
    const kullanilamaz = alet.durum !== "KULLANIMDA" || alet.gecmis || !alet.sonraki_kalibrasyon || !alet.aktif; // kalibrasyonsuz yeni alet de kullanilamaz
    return {
      tur: "ALET",
      kod,
      qrAdresi: qr(kod),
      etiket: {
        ustYazi: kullanilamaz ? "KULLANIM DIŞI" : "ÖLÇÜM ALETİ",
        vurgulu: kullanilamaz,
        buyukKod: kod,
        baslik: "",
        satirlar: [
          `${alet.ad}${alet.konum ? ` · ${alet.konum}` : ""}`,
          `Kalibrasyon: ${gunYaz(alet.son_kalibrasyon)}   Sonraki: ${gunYaz(alet.sonraki_kalibrasyon)}`,
        ],
      },
      hedef: { to: "/kalite", search: { sekme: "kys" } },
    };
  }

  return { kod, hata: `Bu numaranın etiketi yok: ${kod}` };
}

async function etiketler(c, F, kodlar) {
  const { saatDilimi } = await firmaAyarlari(c, F);
  const sonuc = [];
  for (const k of kodlar) {
    const e = await etiketBul(c, F, k, saatDilimi);
    if (e) sonuc.push(e);
  }
  return sonuc;
}

// GET /api/etiketler?kodlar=A,B,C  -> her kodun etiketi (sirasiyla). Hicbir sey yazmaz.
router.get(
  "/",
  sar(async (req, res) => {
    const kodlar = String(req.query.kodlar || "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    if (!kodlar.length) throw hatalar.gecersiz("Kod verilmedi");
    if (kodlar.length > EN_COK) throw hatalar.gecersiz(`Bir seferde en fazla ${EN_COK} etiket`);
    res.json(await etiketler(pool, req.ctx.firmaId, [...new Set(kodlar)]));
  }),
);

// GET /api/etiketler/lot/:no  -> hammadde lotunun depoda duran butun etiketleri: once paletler, sonra ambalajlar
router.get(
  "/lot/:no",
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const lot = await bir(pool, "SELECT id, no, durum FROM lot WHERE firma_id = $1 AND no = $2", [F, barkodCoz(req.params.no)]);
    if (!lot) throw hatalar.bulunamadi("Lot bulunamadi");
    const paletler = await pool.query("SELECT barkod FROM palet WHERE lot_id = $1 ORDER BY sira", [lot.id]);
    const birimler = await pool.query(
      `SELECT barkod FROM birim WHERE lot_id = $1 AND tip IN ('RM','WIP') AND miktar > 0 AND durum NOT IN ('IPTAL','TUKENDI','BOLUNDU')
        ORDER BY barkod`,
      [lot.id],
    );
    res.json({ lot, etiketler: await etiketler(pool, F, [...paletler.rows, ...birimler.rows].map((x) => x.barkod)) });
  }),
);

// GET /api/etiketler/bloke/:id  -> bir blokedeki parcalar (durum etiketi "BLOKE")
router.get(
  "/bloke/:id",
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const id = d.metin(req.params.id, "Bloke", { max: 64 });
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw hatalar.gecersiz("Bloke numarasi gecersiz");
    const bl = await bir(pool, "SELECT id FROM bloke WHERE firma_id = $1 AND id = $2", [F, id]);
    if (!bl) throw hatalar.bulunamadi("Bloke bulunamadi");
    const r = await pool.query(
      `SELECT b.barkod FROM bloke_birim bb JOIN birim b ON b.id = bb.birim_id
        WHERE bb.bloke_id = $1 AND b.bloke AND b.durum NOT IN ('IPTAL','SEVK_EDILDI') ORDER BY b.barkod`,
      [id],
    );
    res.json({ etiketler: await etiketler(pool, F, r.rows.map((x) => x.barkod)) });
  }),
);

// POST /api/etiketler/baski  { barkodlar: [...], neden? }
// Parca / ambalaj etiketinin basildigini kaydeder (yazdirma penceresi acilmadan once). Hic basilmamis olan kopya 1
// (neden istemez); daha once basilmis olan yeniden baskidir: neden zorunlu (ayni barkodlu iki etiket dolasabilir).
router.post(
  "/baski",
  sar(async (req, res) => {
    const barkodlar = d.dizi(req.body.barkodlar, "Barkodlar", { min: 1, max: EN_COK }).map((x) => barkodCoz(x));
    const neden = req.body.neden ? d.metin(req.body.neden, "Yeniden baski nedeni", { max: 200 }) : "";
    const sonuc = await tx(async (c) => {
      const F = req.ctx.firmaId;
      const liste = [];
      for (const kod of [...new Set(barkodlar)]) {
        const b = await bir(c, "SELECT * FROM birim WHERE firma_id = $1 AND barkod = $2 FOR UPDATE", [F, kod]);
        if (!b) throw hatalar.bulunamadi(`Barkod bulunamadi: ${kod}`);
        const g = gecersizMi(b);
        if (g) throw hatalar.engel(g, "ETIKET_GECERSIZ");
        const onceki = await c.query("SELECT 1 FROM etiket_baskisi WHERE birim_id = $1 LIMIT 1", [b.id]);
        if (onceki.rowCount && neden.length < 3) {
          throw hatalar.engel(`${kod} daha once basildi. Yeniden basmak icin neden yazin (en az 3 karakter).`, "NEDEN_GEREKLI");
        }
        const e = await etiketBas(c, req.ctx, b.id, onceki.rowCount ? neden : undefined);
        await olayYaz(c, req.ctx, { tip: OLAY.ETIKET_BASKISI, birimId: b.id, aciklama: e.kopyaNo === 1 ? "Kopya 1 - ilk baski" : `Kopya ${e.kopyaNo} - ${neden}` });
        liste.push({ barkod: kod, kopyaNo: e.kopyaNo });
      }
      return liste;
    });
    res.json({ basilan: sonuc });
  }),
);

module.exports = router;
