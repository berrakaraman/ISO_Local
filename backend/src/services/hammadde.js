// Hammadde lotu ortak islemleri: giris kontrolu karari ve iptal.
// Hem /hammadde uclari hem de onay akisi (F-01 "Onayla / Reddet") ayni kurallari kullanir.
const { bir } = require("../config/db");
const { hatalar } = require("../lib/hata");
const { BIRIM_DURUM: D, OLAY, ONAY_DURUM: O } = require("../lib/sabitler");
const { izYaz, birimDurumu } = require("./iz");
const { onayEsitle, onayOlustur } = require("./onay");
const { yeniNumara, altNumara } = require("./numara");
const { olayYaz } = require("./iz");
const { etiketBas } = require("./etiket");
const { birimOlustur, birimGuncelle, firmaAyarlari } = require("./birim");

// Giris kontrolu karari <-> form onay durumu
const KARAR_ONAY = { [D.KABUL]: O.ONAYLANDI, [D.RET]: O.REDDEDILDI, [D.KARANTINA]: O.ASKIDA };
const ONAY_KARAR = { [O.ONAYLANDI]: D.KABUL, [O.REDDEDILDI]: D.RET, [O.ASKIDA]: D.KARANTINA };

async function lotKilitle(c, firmaId, lotNo) {
  const lot = await bir(c, "SELECT * FROM lot WHERE firma_id = $1 AND no = $2 AND tip = 'RM' FOR UPDATE", [firmaId, String(lotNo).toUpperCase()]);
  if (!lot) throw hatalar.bulunamadi("Hammadde lotu bulunamadi");
  return lot;
}

// Lotun tum ambalajlarina giris kontrolu kararini uygular (KABUL / KARANTINA / RET)
async function hammaddeKarari(c, ctx, lotNo, karar, not, { onayiEsitle = true } = {}) {
  const lot = await lotKilitle(c, ctx.firmaId, lotNo);
  if (lot.durum === D.IPTAL) throw hatalar.engel("Bu lot iptal edilmis, karar verilemez", "IPTAL_EDILMIS");
  // Dort goz kurali: mal kabulu yapan kisi kendi lotunun giris kontrolunu onaylayamaz
  if (lot.olusturan === ctx.kullaniciId) throw hatalar.yasak("Mal kabulunu yaptiginiz lotun giris kontrol kararini veremezsiniz (dort goz kurali).");
  const r = await c.query(
    `SELECT * FROM birim WHERE lot_id = $1 AND durum IN ('KONTROL_BEKLIYOR','KABUL','KARANTINA') FOR UPDATE`,
    [lot.id],
  );
  for (const birim of r.rows) {
    if (birim.durum === karar) continue;
    await birimDurumu(c, ctx, birim, karar, { olayTipi: OLAY.KONTROL_KARARI, aciklama: not, gerekce: not });
  }
  await c.query("UPDATE lot SET durum = $1 WHERE id = $2", [karar, lot.id]);
  await izYaz(c, ctx, {
    tablo: "lot", kayitId: lot.id, islem: "DURUM",
    degisiklikler: [{ alan: "durum", eski: lot.durum, yeni: karar }], gerekce: not,
  });
  if (onayiEsitle) await onayEsitle(c, ctx, "HAMMADDE", lot.no, KARAR_ONAY[karar], not);
  // Kullanilamaz karar verildiyse su an makinede bagli ambalajlar bildirilir; topu bitirme bu ambalajlarla engellenir
  const bagli = karar === D.KABUL ? [] : (await c.query(
    `SELECT b.barkod, ie.no AS is_emri_no FROM is_emri_baglama g JOIN birim b ON b.id = g.birim_id JOIN is_emri ie ON ie.id = g.is_emri_id
      WHERE b.lot_id = $1 AND g.cikarma_zamani IS NULL`, [lot.id])).rows;
  return { lotNo: lot.no, karar, etkilenenAmbalaj: r.rows.length, makinedeBagliAmbalajlar: bagli };
}

// Lotu iptal eder. Yalnizca hic kullanilmamis lot iptal edilebilir;
// kullanilmaya baslanan lot icin duzeltme kaydi gerekir (iz bozulmasin).
async function hammaddeIptal(c, ctx, lotNo, gerekce) {
  const lot = await lotKilitle(c, ctx.firmaId, lotNo);
  if (lot.durum === D.IPTAL) throw hatalar.engel("Bu lot zaten iptal edilmis", "IPTAL_EDILMIS");
  const birimler = (await c.query("SELECT * FROM birim WHERE lot_id = $1 FOR UPDATE", [lot.id])).rows;
  const ids = birimler.map((b) => b.id);
  const kullanildi =
    birimler.some((b) => b.kaynak_birim_id || Number(b.miktar) !== Number(b.ilk_miktar) || !String(b.yer || "").startsWith("DEPO")) ||
    (await bir(c, "SELECT 1 FROM is_emri_baglama WHERE birim_id = ANY($1) LIMIT 1", [ids])) ||
    (await bir(c, "SELECT 1 FROM birim_bagi WHERE kaynak_id = ANY($1) LIMIT 1", [ids]));
  if (kullanildi) {
    throw hatalar.engel(
      "Bu lottan cekis / uretim yapilmis, iptal edilemez. Hatali bilgi icin duzeltme kaydi acilmalidir.",
      "KULLANILMIS",
    );
  }
  for (const b of birimler) {
    await birimDurumu(c, ctx, b, D.IPTAL, { olayTipi: OLAY.IPTAL, aciklama: gerekce, gerekce });
  }
  await c.query(
    "UPDATE lot SET durum = $1, iptal_eden = $2, iptal_zamani = now(), iptal_gerekcesi = $3 WHERE id = $4",
    [D.IPTAL, ctx.kullaniciId, gerekce, lot.id],
  );
  await izYaz(c, ctx, {
    tablo: "lot", kayitId: lot.id, islem: "IPTAL",
    degisiklikler: [{ alan: "durum", eski: lot.durum, yeni: D.IPTAL }], gerekce,
  });
  // Bekleyen giris kontrolu onayi kapanir (iptal edilen kayit kimsenin onay kutusunda kalmasin)
  await onayEsitle(c, ctx, "HAMMADDE", lot.no, O.REDDEDILDI, `Kayit iptal edildi: ${gerekce}`);
  return { lotNo: lot.no, iptalEdilenAmbalaj: birimler.length };
}

// Mal kabul (bir hammadde = bir lot). Eski /hammadde/kabul ucu ve Depo Paket 1'in teslimat (kamyon / irsaliye)
// girisi ayni kodu kullanir.
// a: { malzemeId, tedarikciId, tedarikciLot, coaVar, aciklama, atananId, teslimatId?, ambalajTuru?,
//      paketler: [{ miktar, depoYeri?, palet? }] }   palet: 1, 2, 3... ayni numarali paketler ayni palettedir.
// Her pakete ayri barkod (RM-...-01) ve etiket; her palete ayri barkod (RM-...-P1). Giris kontrolu onayi
// secilen kalite sorumlusuna gider (kalem kalem).
async function hammaddeKabulEt(c, ctx, a) {
  const F = ctx.firmaId;
  const malzeme = await bir(c, "SELECT * FROM malzeme WHERE id = $1 AND firma_id = $2 AND aktif", [a.malzemeId, F]);
  if (!malzeme) throw hatalar.gecersiz("Malzeme bulunamadi veya pasif");
  const ted = await bir(c, "SELECT * FROM tedarikci WHERE id = $1 AND firma_id = $2 AND aktif", [a.tedarikciId, F]);
  if (!ted) throw hatalar.gecersiz("Tedarikci bulunamadi veya pasif");
  if (ted.onay_durumu === "ASKIDA") throw hatalar.engel(`${ted.unvan} askiya alinmis bir tedarikci, mal kabul yapilamaz`, "TEDARIKCI_ASKIDA");
  for (const yer of [...new Set(a.paketler.map((p) => p.depoYeri).filter(Boolean))]) {
    const y = await bir(c, "SELECT 1 FROM depo_yeri WHERE firma_id = $1 AND kod = $2 AND aktif", [F, yer]);
    if (!y) throw hatalar.gecersiz(`Depo yeri bulunamadi: ${yer}`);
  }
  const ayar = await firmaAyarlari(c, F);
  const lotNo = await yeniNumara(c, F, "RM", ayar.saatDilimi);
  const lot = await bir(
    c,
    `INSERT INTO lot (firma_id, no, tip, malzeme_id, tedarikci_id, tedarikci_lot, coa_var, durum, olusturan, teslimat_id)
     VALUES ($1,$2,'RM',$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [F, lotNo, malzeme.id, ted.id, a.tedarikciLot, a.coaVar === undefined || a.coaVar === null ? null : !!a.coaVar, D.KONTROL_BEKLIYOR, ctx.kullaniciId, a.teslimatId || null],
  );
  // Paletler (paketlerin palet numarasina gore)
  const paletler = [];
  const paletId = new Map();
  for (const n of [...new Set(a.paketler.map((p) => p.palet).filter((x) => x))].sort((x, y) => x - y)) {
    const pl = await bir(
      c,
      `INSERT INTO palet (firma_id, barkod, teslimat_id, lot_id, sira, olusturan) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [F, `${lotNo}-P${paletler.length + 1}`, a.teslimatId || null, lot.id, paletler.length + 1, ctx.kullaniciId],
    );
    paletler.push(pl);
    paletId.set(n, pl);
  }
  const birimler = [];
  const etiketler = [];
  for (const p of a.paketler) {
    const { barkod, sira } = await altNumara(c, F, lotNo);
    let birim = await birimOlustur(c, ctx, {
      barkod, sira, tip: "RM", lotId: lot.id, malzemeId: malzeme.id, miktar: p.miktar, olcuBirimi: malzeme.olcu_birimi,
      durum: D.KONTROL_BEKLIYOR, yer: p.depoYeri ? `DEPO:${p.depoYeri}` : "DEPO", ek: a.ambalajTuru ? { ambalajTuru: a.ambalajTuru } : {},
    });
    if (p.palet && paletId.get(p.palet)) birim = await birimGuncelle(c, ctx, birim.id, { palet_id: paletId.get(p.palet).id });
    await olayYaz(c, ctx, {
      tip: OLAY.KABUL, birimId: birim.id, miktar: p.miktar, olcuBirimi: malzeme.olcu_birimi,
      aciklama: `${ted.unvan} - ${a.tedarikciLot}`, veri: { lotNo, coaVar: lot.coa_var, not: a.aciklama },
    });
    birimler.push(birim);
    etiketler.push(await etiketBas(c, ctx, birim.id));
  }
  const toplam = a.paketler.reduce((t, x) => t + x.miktar, 0);
  await izYaz(c, ctx, {
    tablo: "lot", kayitId: lot.id, islem: "EKLEME",
    degisiklikler: [
      { alan: "lot", eski: null, yeni: `${lotNo} - ${malzeme.kod} ${malzeme.ad}` },
      { alan: "miktar", eski: null, yeni: `${a.paketler.length} ambalaj, ${toplam} ${malzeme.olcu_birimi}` },
      { alan: "tedarikci", eski: null, yeni: `${ted.unvan} / ${a.tedarikciLot}` },
      ...(a.teslimatNo ? [{ alan: "teslimat", eski: null, yeni: a.teslimatNo }] : []),
      ...(paletler.length ? [{ alan: "palet", eski: null, yeni: `${paletler.length} palet: ${paletler.map((x) => x.barkod).join(", ")}` }] : []),
    ],
    gerekce: a.aciklama,
  });
  const onay = await onayOlustur(c, ctx, { kayitTuru: "HAMMADDE", kayitNo: lotNo, atananId: a.atananId });
  return { lot, birimler, paletler, etiketler, onay };
}

module.exports = { hammaddeKarari, hammaddeIptal, hammaddeKabulEt, KARAR_ONAY, ONAY_KARAR };
