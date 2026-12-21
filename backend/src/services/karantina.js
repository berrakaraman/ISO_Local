// Karantina kararlari (F-04): karar verme, parcalara ayirarak karar, karari geri alma.
//
// Iki tur karantina vardir:
//  - KR: uretim sirasinda makine basinda ayrilan parca.
//      Olumlu / sartli kabul -> ayni lot altinda yeni FG numarasi (serbest); hurda -> miktar sifir, hurdaya yazilir.
//      Parcalara ayirma: KR "BOLUNDU" olur, her parca alt numara alir (KR-2611-0007-01, -02...) ve kendi kararini alir.
//  - FG_LOT: metraj olcumu tolerans disi cikan top. Olumlu -> tekrar olc ve kes; sartli -> kesim durmaz; hurda.
//
// Geri alma: hicbir kayit silinmez. Karar geri alininca:
//  - Hurda: hurda olayinin yanina ayni miktarda EKSI hurda olayi yazilir (fire hesaplari kendiliginden duzelir).
//  - Olumlu / sartli: yeni FG numarasi IPTAL olur (numara bir daha kullanilmaz), metre KR'ye geri doner.
//    Yalnizca yeni parca henuz kullanilmadiysa (serbest / depoda, bolunmemis, sevkiyata okutulmamis, bloke degil).
//  - Bolme: alt parcalarin hicbirine karar verilmediyse alt numaralar IPTAL olur, metre ana KR'ye doner.
//  - Top (FG_LOT): kesilmediyse tekrar karantinaya doner.
// Ilk karantina etiketi (KR) her durumda gecerli kalir; yeni etiketler "basilmadi" olarak gelir, ekrandan basilir.
const { bir } = require("../config/db");
const { hatalar } = require("../lib/hata");
const { BIRIM_DURUM: D, OLAY } = require("../lib/sabitler");
const { altNumara } = require("./numara");
const { olayYaz, birimDurumu } = require("./iz");
const { birimOlustur, bagla, birimGuncelle, blokeKontrol } = require("./birim");
const { yuvarla, esit, topla } = require("../lib/miktar");

const BEKLEYEN = [D.KARAR_BEKLIYOR, D.YENIDEN_ISLEME];
const KR_KARARLARI = [D.OLUMLU, D.YENIDEN_ISLEME, D.HURDA, D.SARTLI_KABUL];
const NOT_ZORUNLU = [D.SARTLI_KABUL, D.HURDA];

async function lotNo(c, lotId) {
  if (!lotId) return null;
  const l = await bir(c, "SELECT no FROM lot WHERE id = $1", [lotId]);
  return l ? l.no : null;
}

// Bir birimin net hurda miktari (hurda olaylari + geri alma eksileri)
async function netHurda(c, birimId, neden) {
  const r = await bir(
    c,
    `SELECT COALESCE(sum(miktar), 0) AS m FROM olay WHERE birim_id = $1 AND tip = 'HURDA' AND ($2::text IS NULL OR veri->>'neden' = $2)`,
    [birimId, neden || null],
  );
  return yuvarla(r.m);
}

// Karantina parcasina (KR) karar. kr: birimBul satiri (FOR UPDATE ile kilitli)
async function krKarar(c, ctx, kr, karar, not) {
  if (!BEKLEYEN.includes(kr.durum)) throw hatalar.engel(`${kr.barkod} icin zaten karar verilmis (${kr.durum})`, "YANLIS_DURUM");
  if (karar === D.YENIDEN_ISLEME && kr.durum === D.YENIDEN_ISLEME) throw hatalar.engel("Parca zaten yeniden islemede", "YANLIS_DURUM");
  if (NOT_ZORUNLU.includes(karar) && !not) throw hatalar.gecersiz("Sartli kabul ve hurda icin gerekce zorunlu");
  blokeKontrol(kr);

  let yeniBirim = null;
  if (karar === D.OLUMLU || karar === D.SARTLI_KABUL) {
    if (!kr.lot_id) throw hatalar.engel("Bu karantina parcasinin topu henuz bitirilmemis. Olumlu / sartli kabul top bitince verilebilir.", "LOT_YOK");
    // Parca kullanilabilir hale gelir: ayni lot altinda yeni FG numarasi, KR ile baglanir.
    // Etiket burada basilmis sayilmaz: ekrandan (F-04 ya da Uretim Emri) basilinca kaydedilir.
    const { barkod, sira } = await altNumara(c, ctx.firmaId, kr.lot_no || (await lotNo(c, kr.lot_id)));
    yeniBirim = await birimOlustur(c, ctx, {
      barkod, sira, tip: "FG", lotId: kr.lot_id, urunId: kr.urun_id, isEmriId: kr.is_emri_id, makineId: kr.makine_id,
      miktar: kr.miktar, olcuBirimi: kr.olcu_birimi, durum: D.SERBEST, yer: "KARANTINA", kaynakBirimId: kr.id,
      ek: karar === D.SARTLI_KABUL ? { sartliKabul: true, not, karantinadan: kr.barkod } : { karantinadan: kr.barkod },
    });
    await bagla(c, ctx, kr.id, yeniBirim.id, "YENIDEN_ETIKET", kr.miktar);
    await olayYaz(c, ctx, { tip: OLAY.YENIDEN_ETIKET, birimId: kr.id, karsiBirimId: yeniBirim.id, miktar: kr.miktar, olcuBirimi: kr.olcu_birimi });
    await birimGuncelle(c, ctx, kr.id, { miktar: 0 });
  }
  if (karar === D.HURDA) {
    await olayYaz(c, ctx, { tip: OLAY.HURDA, birimId: kr.id, miktar: kr.miktar, olcuBirimi: kr.olcu_birimi, aciklama: not, veri: { neden: "KARANTINA_HURDA" } });
    await birimGuncelle(c, ctx, kr.id, { miktar: 0 });
  }
  await birimDurumu(c, ctx, kr, karar, { olayTipi: OLAY.KARANTINA_KARARI, aciklama: not, gerekce: not, veri: { yeniBarkod: yeniBirim?.barkod, miktar: kr.miktar } });
  return { barkod: kr.barkod, karar, miktar: yuvarla(kr.miktar), yeniBirim };
}

// Metraj karantinasindaki topa (FG_LOT) karar
async function topKarar(c, ctx, top, karar, not) {
  if (top.durum !== D.KARANTINA) throw hatalar.engel(`${top.barkod} karantinada degil (durum: ${top.durum})`, "YANLIS_DURUM");
  if (karar === D.YENIDEN_ISLEME) throw hatalar.engel("Top icin karar: olumlu (tekrar olc), sartli kabul ya da hurda", "GECERSIZ_KARAR");
  if (NOT_ZORUNLU.includes(karar) && !not) throw hatalar.gecersiz("Sartli kabul ve hurda icin gerekce zorunlu");
  if (karar === D.HURDA) {
    const miktar = yuvarla(top.miktar);
    await olayYaz(c, ctx, { tip: OLAY.HURDA, birimId: top.id, miktar, olcuBirimi: top.olcu_birimi, aciklama: not, veri: { neden: "TOP_HURDA" } });
    await birimGuncelle(c, ctx, top.id, { miktar: 0 });
    await birimDurumu(c, ctx, top, D.HURDA, { olayTipi: OLAY.KARANTINA_KARARI, aciklama: not, gerekce: not, veri: { karar } });
    await c.query("UPDATE lot SET durum = $1 WHERE id = $2", [D.HURDA, top.lot_id]);
    return { barkod: top.barkod, karar, hurda: miktar };
  }
  const ek = { ...top.ek, karantinaKarari: { karar, not, zaman: new Date().toISOString() } };
  if (karar === D.SARTLI_KABUL) ek.sartliKabul = true;
  await birimGuncelle(c, ctx, top.id, { ek });
  await birimDurumu(c, ctx, top, D.KESIM_BEKLIYOR, { olayTipi: OLAY.KARANTINA_KARARI, aciklama: not || "Tekrar olcum ve kesime gonderildi", gerekce: not, veri: { karar } });
  await c.query("UPDATE lot SET durum = $1 WHERE id = $2", [D.KESIM_BEKLIYOR, top.lot_id]);
  return { barkod: top.barkod, karar, yeniDurum: D.KESIM_BEKLIYOR };
}

// Parcalara ayirarak karar: parcalar = [{ miktar, karar?, not? }], toplam = KR'nin miktari.
// Karari bos birakilan parca karantinada kalir (yeni KR alt numarasiyla, etiketi basilir).
async function krBol(c, ctx, kr, parcalar, ortakNot) {
  if (kr.tip !== "KR") throw hatalar.engel("Yalnizca makine basinda ayrilan karantina parcasi bolunebilir", "YANLIS_BIRIM");
  if (!BEKLEYEN.includes(kr.durum)) throw hatalar.engel(`${kr.barkod} icin zaten karar verilmis (${kr.durum})`, "YANLIS_DURUM");
  blokeKontrol(kr);
  if (!Array.isArray(parcalar) || parcalar.length < 2) throw hatalar.gecersiz("Bolmek icin en az 2 parca girin");
  if (parcalar.length > 20) throw hatalar.gecersiz("En fazla 20 parcaya bolunebilir");
  const liste = parcalar.map((p, i) => {
    const miktar = yuvarla(Number(String(p?.miktar ?? "").replace(",", ".")));
    if (!(miktar > 0)) throw hatalar.gecersiz(`${i + 1}. parcanin miktari sifirdan buyuk olmali`);
    const karar = p?.karar ? String(p.karar) : null;
    if (karar && !KR_KARARLARI.includes(karar)) throw hatalar.gecersiz(`${i + 1}. parcanin karari gecersiz`);
    const not = (p?.not && String(p.not).trim()) || ortakNot || null;
    if (karar && NOT_ZORUNLU.includes(karar) && !not) throw hatalar.gecersiz(`${i + 1}. parca: sartli kabul ve hurda icin gerekce zorunlu`);
    if (not && not.length > 1000) throw hatalar.gecersiz("Gerekce en fazla 1000 karakter olabilir");
    return { miktar, karar, not };
  });
  const toplam = topla(liste.map((p) => p.miktar));
  if (!esit(toplam, kr.miktar)) {
    throw hatalar.engel(`Parcalarin toplami (${toplam} ${kr.olcu_birimi}) karantina miktarina (${yuvarla(kr.miktar)} ${kr.olcu_birimi}) esit olmali`, "TOPLAM_TUTMUYOR");
  }
  if (!kr.lot_id && liste.some((p) => p.karar === D.OLUMLU || p.karar === D.SARTLI_KABUL)) {
    throw hatalar.engel("Bu karantina parcasinin topu henuz bitirilmemis. Olumlu / sartli kabul top bitince verilebilir.", "LOT_YOK");
  }

  const oncekiDurum = kr.durum;
  const lot = kr.lot_no || (await lotNo(c, kr.lot_id));
  await birimGuncelle(c, ctx, kr.id, { miktar: 0, ek: { ...kr.ek, bolmeOncesiDurum: oncekiDurum } });
  const cocuklar = [];
  for (const p of liste) {
    const { barkod, sira } = await altNumara(c, ctx.firmaId, kr.barkod);
    const alt = await birimOlustur(c, ctx, {
      barkod, sira, tip: "KR", lotId: kr.lot_id, urunId: kr.urun_id, isEmriId: kr.is_emri_id, makineId: kr.makine_id,
      miktar: p.miktar, olcuBirimi: kr.olcu_birimi, durum: D.KARAR_BEKLIYOR, yer: "KARANTINA", kaynakBirimId: kr.id,
      ek: { hataKodu: kr.ek?.hataKodu, hataAciklama: kr.ek?.hataAciklama, not: kr.ek?.not || null, kaynak: kr.barkod },
    });
    await bagla(c, ctx, kr.id, alt.id, "BOLUNDU", p.miktar);
    await olayYaz(c, ctx, { tip: OLAY.BOLME, birimId: kr.id, karsiBirimId: alt.id, miktar: p.miktar, olcuBirimi: kr.olcu_birimi });
    cocuklar.push({ birim: { ...alt, lot_no: lot }, ...p });
  }
  await birimDurumu(c, ctx, kr, D.BOLUNDU, {
    olayTipi: OLAY.KARANTINA_KARARI,
    aciklama: ortakNot || `${liste.length} parçaya ayrıldı`,
    gerekce: ortakNot,
    veri: { parcalar: cocuklar.map((x) => ({ barkod: x.birim.barkod, miktar: x.miktar, karar: x.karar })) },
  });

  const sonuc = [];
  for (const x of cocuklar) {
    if (!x.karar) {
      sonuc.push({ barkod: x.birim.barkod, miktar: x.miktar, karar: null, yeniBirim: null });
      continue;
    }
    const r = await krKarar(c, ctx, x.birim, x.karar, x.not);
    sonuc.push({ barkod: x.birim.barkod, miktar: x.miktar, karar: x.karar, yeniBirim: r.yeniBirim });
  }
  return { barkod: kr.barkod, karar: D.BOLUNDU, parcalar: sonuc };
}

// Geri alma yapilabilir mi? Hicbir sey degistirmez. { mumkun, neden?, eskiKarar, etkilenen: [...], yer? }
// neden: kullaniciya gosterilecek kisa aciklama (ASCII; ekran Turkcelestirir)
async function geriAlmaKontrol(c, b) {
  const sonuc = (mumkun, ek = {}) => ({ mumkun, barkod: b.barkod, tip: b.tip, eskiKarar: b.durum, etkilenen: [], ...ek });
  if (b.tip === "KR") {
    if (b.durum === D.KARAR_BEKLIYOR) return sonuc(false, { neden: "Bu parcada geri alinacak bir karar yok." });
    if (b.durum === D.IPTAL) return sonuc(false, { neden: "Bu alt parca iptal edilmis (bolme geri alinmis)." });
    if (b.bloke) return sonuc(false, { neden: `${b.barkod} bloke. Once kalite blokeyi kaldirmali.` });
    if (b.durum === D.YENIDEN_ISLEME) return sonuc(true);
    if (b.durum === D.HURDA) {
      const net = await netHurda(c, b.id);
      if (!(net > 0)) return sonuc(false, { neden: "Hurda kaydi zaten geri alinmis." });
      return sonuc(true, { miktar: net });
    }
    if (b.durum === D.OLUMLU || b.durum === D.SARTLI_KABUL) {
      const fg = await bir(
        c,
        `SELECT b.*, (SELECT count(*)::int FROM birim x WHERE x.kaynak_birim_id = b.id) AS cocuk,
                (SELECT count(*)::int FROM etiket_baskisi e WHERE e.birim_id = b.id) AS etiket_kopya,
                (SELECT s.no FROM sevkiyat_satiri ss JOIN sevkiyat s ON s.id = ss.sevkiyat_id
                  WHERE ss.birim_id = b.id AND s.durum <> 'IPTAL' ORDER BY ss.zaman DESC LIMIT 1) AS sevkiyat_no
           FROM birim b WHERE b.kaynak_birim_id = $1 AND b.tip = 'FG' AND b.durum <> 'IPTAL'
          ORDER BY b.olusturma_zamani DESC LIMIT 1`,
        [b.id],
      );
      if (!fg) return sonuc(false, { neden: "Bu karardan cikan yeni parca bulunamadi." });
      const bilgi = { yeniBarkod: fg.barkod, yeniDurum: fg.durum, miktar: yuvarla(fg.ilk_miktar) };
      if (fg.durum === D.SEVK_EDILDI) return sonuc(false, { ...bilgi, neden: `${fg.barkod} musteriye gonderildi (${fg.sevkiyat_no || "sevkiyat"}). Karar geri alinamaz; musteri iadesi / geri cagirma kullanin.` });
      if (fg.durum === D.SIPARISE_AYRILDI || fg.sevkiyat_no) return sonuc(false, { ...bilgi, neden: `${fg.barkod} sevkiyata okutulmus (${fg.sevkiyat_no || "-"}). Once sevkiyattan cikarin.` });
      if (fg.cocuk > 0 || fg.durum === D.BOLUNDU) return sonuc(false, { ...bilgi, neden: `${fg.barkod} yeniden kesilmis / bolunmus. Karar geri alinamaz.` });
      if (fg.bloke) return sonuc(false, { ...bilgi, neden: `${fg.barkod} bloke. Once kalite blokeyi kaldirmali.` });
      if ([D.KARANTINA, D.RET, D.HURDA].includes(fg.durum)) return sonuc(false, { ...bilgi, neden: `${fg.barkod} son kontrolde karantinaya alinmis ya da reddedilmis. Karari Kalite > Karantina sayfasinin altindaki mamul parcalar bolumunden verilir.` });
      if (![D.SERBEST, D.DEPODA].includes(fg.durum)) return sonuc(false, { ...bilgi, neden: `${fg.barkod} su an geri alinamaz (durum: ${fg.durum}).` });
      if (!esit(fg.miktar, fg.ilk_miktar)) return sonuc(false, { ...bilgi, neden: `${fg.barkod} parcasindan kullanim olmus. Karar geri alinamaz.` });
      return sonuc(true, {
        ...bilgi,
        yer: fg.yer,
        etkilenen: [{ barkod: fg.barkod, tip: "FG", miktar: yuvarla(fg.ilk_miktar), etiketBasildi: fg.etiket_kopya > 0, yer: fg.yer }],
      });
    }
    if (b.durum === D.BOLUNDU) {
      const r = await c.query(
        `SELECT b.barkod, b.durum, b.bloke, b.ilk_miktar, b.miktar,
                (SELECT count(*)::int FROM etiket_baskisi e WHERE e.birim_id = b.id) AS etiket_kopya
           FROM birim b WHERE b.kaynak_birim_id = $1 AND b.tip = 'KR' AND b.durum <> 'IPTAL' ORDER BY b.sira`,
        [b.id],
      );
      const kararli = r.rows.filter((x) => x.durum !== D.KARAR_BEKLIYOR);
      if (kararli.length) {
        return sonuc(false, {
          neden: `Once alt parcalarin kararlarini geri alin: ${kararli.map((x) => `${x.barkod} (${x.durum})`).join(", ")}.`,
          altParcalar: r.rows.map((x) => ({ barkod: x.barkod, durum: x.durum })),
        });
      }
      if (r.rows.some((x) => x.bloke)) return sonuc(false, { neden: "Alt parcalardan biri bloke. Once kalite blokeyi kaldirmali." });
      return sonuc(true, {
        miktar: topla(r.rows.map((x) => x.miktar)),
        etkilenen: r.rows.map((x) => ({ barkod: x.barkod, tip: "KR", miktar: yuvarla(x.ilk_miktar), etiketBasildi: x.etiket_kopya > 0 })),
      });
    }
    return sonuc(false, { neden: `Bu durumda geri alma yapilamaz (${b.durum}).` });
  }
  if (b.tip === "FG_LOT") {
    if (b.durum === D.KARANTINA) return sonuc(false, { neden: "Bu topta geri alinacak bir karar yok." });
    if (b.bloke) return sonuc(false, { neden: `${b.barkod} bloke. Once kalite blokeyi kaldirmali.` });
    if (b.durum === D.KESIM_BEKLIYOR && b.ek?.karantinaKarari) return sonuc(true, { eskiKarar: b.ek.karantinaKarari.karar });
    if (b.durum === D.HURDA) {
      const net = await netHurda(c, b.id, "TOP_HURDA");
      if (!(net > 0)) return sonuc(false, { neden: "Hurda kaydi zaten geri alinmis." });
      return sonuc(true, { miktar: net });
    }
    if (b.durum === D.KESILDI) return sonuc(false, { neden: "Top kesildi. Karar geri alinamaz; parcalar icin son kontrolu kullanin." });
    return sonuc(false, { neden: `Bu durumda geri alma yapilamaz (${b.durum}).` });
  }
  return sonuc(false, { neden: "Bu kayit karantina kaydi degil." });
}

// Karari geri alir. b: birimBul satiri (kilitli). Sonuc: parca tekrar "karar bekliyor" (top: karantina) olur.
async function kararGeriAl(c, ctx, b, gerekce) {
  const k = await geriAlmaKontrol(c, b);
  // Parca karantina alanina doner (karantina alaninda bir yere konmussa o yer kalir)
  const karantinaYeri = String(b.yer || "").startsWith("KARANTINA") ? b.yer : "KARANTINA";
  if (!k.mumkun) throw hatalar.engel(k.neden, "GERI_ALINAMAZ", k);
  const iptalEdilen = [];
  const veri = { eskiKarar: k.eskiKarar };

  if (b.tip === "KR") {
    if (b.durum === D.HURDA) {
      await olayYaz(c, ctx, {
        tip: OLAY.HURDA, birimId: b.id, miktar: -k.miktar, olcuBirimi: b.olcu_birimi,
        aciklama: `Hurda kararı geri alındı: ${gerekce}`, veri: { neden: "KARANTINA_HURDA", geriAlma: true },
      });
      await birimGuncelle(c, ctx, b.id, { miktar: k.miktar, yer: karantinaYeri });
    } else if (b.durum === D.OLUMLU || b.durum === D.SARTLI_KABUL) {
      const fg = await bir(c, "SELECT * FROM birim WHERE barkod = $1 AND firma_id = $2 FOR UPDATE", [k.yeniBarkod, ctx.firmaId]);
      await birimGuncelle(c, ctx, fg.id, { miktar: 0, yer: null });
      await birimDurumu(c, ctx, fg, D.IPTAL, {
        olayTipi: OLAY.IPTAL, aciklama: `Karantina kararı geri alındı (${b.barkod}): ${gerekce}`, gerekce, veri: { karantina: b.barkod },
      });
      await birimGuncelle(c, ctx, b.id, { miktar: yuvarla(fg.ilk_miktar), yer: karantinaYeri });
      iptalEdilen.push(fg.barkod);
    } else if (b.durum === D.BOLUNDU) {
      const r = await c.query("SELECT * FROM birim WHERE kaynak_birim_id = $1 AND tip = 'KR' AND durum <> 'IPTAL' ORDER BY sira FOR UPDATE", [b.id]);
      let geri = 0;
      for (const x of r.rows) {
        geri += Number(x.miktar);
        await birimGuncelle(c, ctx, x.id, { miktar: 0 });
        await birimDurumu(c, ctx, x, D.IPTAL, { olayTipi: OLAY.IPTAL, aciklama: `Bölme geri alındı (${b.barkod}): ${gerekce}`, gerekce, veri: { karantina: b.barkod } });
        iptalEdilen.push(x.barkod);
      }
      const ek = { ...b.ek };
      const onceki = ek.bolmeOncesiDurum;
      delete ek.bolmeOncesiDurum;
      await birimGuncelle(c, ctx, b.id, { miktar: yuvarla(geri), ek });
      const yeni = onceki === D.YENIDEN_ISLEME ? D.YENIDEN_ISLEME : D.KARAR_BEKLIYOR;
      await birimDurumu(c, ctx, b, yeni, { olayTipi: OLAY.KARAR_GERI_ALMA, aciklama: gerekce, gerekce, veri: { ...veri, iptalEdilen } });
      return { barkod: b.barkod, eskiKarar: k.eskiKarar, yeniDurum: yeni, iptalEdilen, kontrol: k };
    }
    await birimDurumu(c, ctx, b, D.KARAR_BEKLIYOR, { olayTipi: OLAY.KARAR_GERI_ALMA, aciklama: gerekce, gerekce, veri: { ...veri, iptalEdilen } });
    return { barkod: b.barkod, eskiKarar: k.eskiKarar, yeniDurum: D.KARAR_BEKLIYOR, iptalEdilen, kontrol: k };
  }

  // FG_LOT (metraj karantinasindaki top)
  if (b.durum === D.HURDA) {
    await olayYaz(c, ctx, {
      tip: OLAY.HURDA, birimId: b.id, miktar: -k.miktar, olcuBirimi: b.olcu_birimi,
      aciklama: `Hurda kararı geri alındı: ${gerekce}`, veri: { neden: "TOP_HURDA", geriAlma: true },
    });
    await birimGuncelle(c, ctx, b.id, { miktar: k.miktar });
  } else {
    const ek = { ...b.ek };
    delete ek.karantinaKarari;
    delete ek.sartliKabul;
    await birimGuncelle(c, ctx, b.id, { ek });
  }
  await birimDurumu(c, ctx, b, D.KARANTINA, { olayTipi: OLAY.KARAR_GERI_ALMA, aciklama: gerekce, gerekce, veri });
  await c.query("UPDATE lot SET durum = $1 WHERE id = $2", [D.KARANTINA, b.lot_id]);
  return { barkod: b.barkod, eskiKarar: k.eskiKarar, yeniDurum: D.KARANTINA, iptalEdilen, kontrol: k };
}

module.exports = { BEKLEYEN, KR_KARARLARI, krKarar, topKarar, krBol, geriAlmaKontrol, kararGeriAl, netHurda };
