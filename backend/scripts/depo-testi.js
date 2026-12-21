// Depo testi (18 Aralik 2026). Bolum 1-8: Depo Gorunumu (GET /api/depo/durum).
// Bolum 9-14 (Depo Paket 1): teslimat (palet / paket / palet butun), belgeler, is emri stok kontrolu,
// depo hazirligi (sef acar -> depo hazirlar -> operator okutur). Bu bolumde firma kurallari ACILIR.
// Kural: kalite onaylamadan hammadde rafta gorunmez ("Mal kabul alani"nda bekler); onaydan sonra depocunun sectigi
// rafta gorunur. Karantina / ret karari verilen malzeme karantina alaninda gorunur (raftaysa "tasinmali").
// Cekis / iade / rafa yerlestirme sonrasi raflar ve F-01 "kalan miktar" birebir tutar. Uc hicbir sey yazmaz.
// Once API calisiyor olmali; bos veritabaninda calistirin: npm run db:reset && node scripts/depo-testi.js
const API = process.env.API || "http://localhost:5001/api";
const { pool: db } = require("../src/config/db");
const sql = async (q, p) => (await db.query(q, p)).rows;
const r3 = (n) => Math.round(Number(n) * 1000) / 1000;

let gecen = 0;
let kalan = 0;
const tamam = (ad) => {
  gecen++;
  console.log(`  ✔ ${ad}`);
};
const hata = (ad, detay) => {
  kalan++;
  console.log(`  ✘ ${ad}\n      ${detay}`);
};
async function istek(token, yontem, yol, govde) {
  const r = await fetch(`${API}${yol}`, {
    method: yontem,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: govde ? JSON.stringify(govde) : undefined,
  });
  return { durum: r.status, veri: await r.json().catch(() => ({})) };
}
async function ok(ad, token, yontem, yol, govde) {
  const r = await istek(token, yontem, yol, govde);
  if (r.durum >= 200 && r.durum < 300) tamam(ad);
  else hata(ad, `${r.durum} ${JSON.stringify(r.veri)}`);
  return r.veri;
}
async function engel(ad, beklenenKod, token, yontem, yol, govde) {
  const r = await istek(token, yontem, yol, govde);
  if (r.durum >= 400 && r.veri?.hata?.kod === beklenenKod) tamam(`${ad} -> engellendi (${beklenenKod})`);
  else hata(ad, `Beklenen ${beklenenKod}, gelen ${r.durum} ${JSON.stringify(r.veri)}`);
}
function esit(ad, gercek, beklenen) {
  if (JSON.stringify(gercek) === JSON.stringify(beklenen)) tamam(`${ad} = ${JSON.stringify(gercek)}`);
  else hata(ad, `beklenen ${JSON.stringify(beklenen)}, gelen ${JSON.stringify(gercek)}`);
}

async function main() {
  console.log(`\nAPI: ${API}\n`);
  if ((await istek(null, "GET", "/saglik")).durum !== 200) {
    console.log("API'ye ulasilamadi. Once API'yi baslatin.");
    process.exit(1);
  }
  console.log("1) Giris ve tanimlar");
  const giris = async (kullaniciAdi, sifre) => (await ok(`${kullaniciAdi} giris`, null, "POST", "/auth/giris", { kullaniciAdi, sifre })).token;
  const depo = await giris("ayse", "Ayse.1234");
  const kalite = await giris("berra", "Berra.1234");
  const op = await giris("ahmet", "Ahmet.1234");
  const denetci = await giris("denetci", "Denetci.1234");
  const t = await ok("Tanimlar", depo, "GET", "/tanimlar");
  const pet = t.malzemeler.find((x) => x.kod === "PET-025");
  const pa6 = t.malzemeler.find((x) => x.kod === "PA6-GR");
  const ted = t.tedarikciler.find((x) => x.onayDurumu !== "ASKIDA");
  const kaliteKisi = (await istek(depo, "GET", "/onaylar/kisiler?rol=KALITE")).veri.find((x) => x.roller.includes("KALITE"));

  const durum = async (token = depo) => (await istek(token, "GET", "/depo/durum")).veri;
  const raftakiler = (d, raf) => d.birimler.filter((b) => b.bolge === "RAF" && b.rafKod === raf).map((b) => b.barkod).sort();
  const bolgedekiler = (d, bolge) => d.birimler.filter((b) => b.bolge === bolge).map((b) => b.barkod).sort();
  const kabul = (ad, malzeme, ambalajlar, depoYeri) =>
    ok(ad, depo, "POST", "/hammadde/kabul", {
      malzemeId: malzeme.id, tedarikciId: ted.id, tedarikciLot: `DT-${Date.now()}`, coaVar: true, ambalajlar, depoYeri, atananId: kaliteKisi.id,
    });
  const karar = (ad, lotNo, k, not) => ok(ad, kalite, "POST", `/hammadde/lotlar/${lotNo}/kontrol`, { karar: k, not });

  console.log("\n2) Bos depo");
  let d = await ok("Depo durumu okunur", depo, "GET", "/depo/durum");
  esit("Tanimli raf sayisi, dolu raf, bekleyen, karantina", [d.ozet.rafSayisi, d.ozet.doluRaf, d.ozet.bekleyenLot, d.ozet.karantinaAdet], [2, 0, 0, 0]);
  esit("Yerler listesinde 4 tanim (2 raf, karantina, numune)", d.yerler.map((y) => `${y.kod}:${y.tip}`), ["YR-D1-R01:RAF", "YR-D1-R02:RAF", "YR-KAR:KARANTINA", "YR-NUM-01:NUMUNE"]);

  console.log("\n3) Mal kabul: kalite onaylamadan rafta gorunmez");
  const k1 = await kabul("3 x 25 kg PET, hedef raf YR-D1-R01", pet, [25, 25, 25], "YR-D1-R01");
  const L1 = k1.lot.no;
  const [a1, a2, a3] = k1.birimler.map((b) => b.barkod);
  d = await durum();
  esit("R01 bos (onay yok)", raftakiler(d, "YR-D1-R01"), []);
  esit("Mal kabul alaninda 3 ambalaj", bolgedekiler(d, "KABUL_ALANI"), [a1, a2, a3].sort());
  esit("Hedef raf yazili", [...new Set(d.birimler.filter((b) => b.bolge === "KABUL_ALANI").map((b) => b.hedefRaf))], ["YR-D1-R01"]);
  const bek = d.bekleyenler.find((x) => x.lotNo === L1);
  esit("Bekleyen lot: ambalaj, miktar, hedef raf, kontrolcu", [bek?.ambalaj, bek?.miktar, bek?.hedefRaf, bek?.atananAd], [3, 75, "YR-D1-R01", kaliteKisi.adSoyad]);
  esit("Ozet: bekleyen lot / ambalaj, rafta hammadde yok", [d.ozet.bekleyenLot, d.ozet.bekleyenAmbalaj, d.ozet.raftaHammaddeAmbalaj], [1, 3, 0]);
  esit("PET stogu: kullanilabilir 0, bekleyen 75", (({ kullanilabilir, bekleyen }) => [kullanilabilir, bekleyen])(d.malzemeStogu.find((x) => x.malzemeKod === "PET-025")), [0, 75]);
  await engel("Onaysiz malzeme cekilir (kural aynen)", "ONAYSIZ_MALZEME", depo, "POST", "/hammadde/cekis", { barkod: a1, makineKodu: "OR03" });
  await engel("Depocu giris kontrolu karari veremez (kural aynen)", "YETKI_YOK", depo, "POST", `/hammadde/lotlar/${L1}/kontrol`, { karar: "KABUL" });

  console.log("\n4) Kalite kabul eder: secilen rafta gorunur");
  await karar("Kalite KABUL", L1, "KABUL");
  d = await durum();
  esit("R01'de 3 ambalaj", raftakiler(d, "YR-D1-R01"), [a1, a2, a3].sort());
  esit("Mal kabul alani bos, bekleyen lot yok", [bolgedekiler(d, "KABUL_ALANI").length, d.bekleyenler.length], [0, 0]);
  esit("Ozet: dolu raf 1, rafta 75 kg", [d.ozet.doluRaf, d.ozet.raftaHammadde], [1, [{ birim: "kg", miktar: 75 }]]);

  console.log("\n5) Raf secilmeden kabul: yeri belirsiz");
  const k2 = await kabul("2 x 10 kg PA6, raf secilmedi", pa6, [10, 10], undefined);
  const [b1, b2] = k2.birimler.map((b) => b.barkod);
  d = await durum();
  esit("Onaysizken mal kabul alaninda, hedef raf yok", d.birimler.filter((b) => b.lotNo === k2.lot.no).map((b) => [b.bolge, b.hedefRaf]), [["KABUL_ALANI", null], ["KABUL_ALANI", null]]);
  await karar("Kalite KABUL (PA6)", k2.lot.no, "KABUL");
  d = await durum();
  esit("Kabulden sonra yeri belirsiz", bolgedekiler(d, "YERSIZ"), [b1, b2].sort());
  await ok("Rafa yerlestir: PA6 -01 -> YR-D1-R02", depo, "POST", `/birimler/${b1}/yerlestir`, { yerKodu: "YR-D1-R02" });
  d = await durum();
  esit("R02'de PA6 -01, yeri belirsiz yalnizca -02", [raftakiler(d, "YR-D1-R02"), bolgedekiler(d, "YERSIZ")], [[b1], [b2]]);

  console.log("\n6) Cekis ve iade");
  const c1 = await ok("Kismi cekis: 10 kg -> OR03", depo, "POST", "/hammadde/cekis", { barkod: a1, miktar: 10, makineKodu: "OR03" });
  const parca = c1.birim.barkod;
  d = await durum();
  esit("Ana ambalaj rafta 15 kg kaldi", d.birimler.find((b) => b.barkod === a1)?.miktar, 15);
  esit("Cekilen parca depoda degil", d.birimler.some((b) => b.barkod === parca), false);
  esit("Hatta: 1 ambalaj 10 kg", d.hatta, [{ olcuBirimi: "kg", ambalaj: 1, miktar: 10 }]);
  esit("Rafta PET: 65 kg", r3(d.birimler.filter((b) => b.bolge === "RAF" && b.malzemeKod === "PET-025").reduce((s, b) => s + b.miktar, 0)), 65);
  await ok("Hattan iade: 8 kg kaldi, R02'ye", depo, "POST", "/hammadde/iade", { barkod: parca, kalanMiktar: 8, depoYeri: "YR-D1-R02" });
  d = await durum();
  esit("Iade edilen parca R02'de 8 kg", d.birimler.filter((b) => b.barkod === parca).map((b) => [b.rafKod, b.miktar]), [["YR-D1-R02", 8]]);
  esit("Hatta bir sey kalmadi", d.hatta, []);
  // F-01 ile birebir: lotun kalan miktari = depodaki parcalari + hattakiler
  const f01 = (await istek(depo, "GET", `/hammadde/lotlar?ara=${L1}`)).veri.find((x) => x.no === L1);
  const lotDepo = r3(d.birimler.filter((b) => b.lotNo === L1).reduce((s, b) => s + b.miktar, 0));
  esit("F-01 kalan miktar = depodaki toplam (75 - 2 kg iade eksigi = 73)", [r3(f01.kalanMiktar), lotDepo], [73, 73]);
  await ok("Operator de depo durumunu okur", op, "GET", "/depo/durum");

  console.log("\n7) Karantina ve ret: karantina alaninda gorunur");
  await karar("Kalite PA6 lotunu karantinaya alir", k2.lot.no, "KARANTINA", "Tedarikci uyarisi");
  d = await durum();
  esit("PA6 iki ambalaj karantina bolgesinde, ikisi de tasinmali", d.birimler.filter((b) => b.lotNo === k2.lot.no).map((b) => [b.bolge, b.tasinmali]), [["KARANTINA", true], ["KARANTINA", true]]);
  esit("R02'de artik PA6 yok", raftakiler(d, "YR-D1-R02"), [parca]);
  await engel("Karantinadaki malzeme rafa konur (kural aynen)", "RAFA_UYGUN_DEGIL", depo, "POST", `/birimler/${b2}/yerlestir`, { yerKodu: "YR-D1-R01" });
  await ok("Karantina alanina tasinir (YR-KAR)", depo, "POST", `/birimler/${b1}/yerlestir`, { yerKodu: "YR-KAR" });
  d = await durum();
  esit("Tasinan artik 'tasinmali' degil", d.birimler.filter((b) => b.lotNo === k2.lot.no).map((b) => [b.barkod, b.tasinmali]), [[b1, false], [b2, true]]);
  esit("Ozet: karantina 2, tasinmali 1", [d.ozet.karantinaAdet, d.ozet.tasinmali], [2, 1]);
  const k3 = await kabul("1 x 20 kg PET, R01'e", pet, [20], "YR-D1-R01");
  await karar("Kalite RET", k3.lot.no, "RET", "Cap uygun degil");
  d = await durum();
  esit("Reddedilen ambalaj R01'de degil, karantina bolgesinde", [raftakiler(d, "YR-D1-R01").includes(k3.birimler[0].barkod), d.birimler.find((b) => b.lotNo === k3.lot.no)?.bolge], [false, "KARANTINA"]);
  const ps = d.malzemeStogu.find((x) => x.malzemeKod === "PET-025");
  esit("PET stogu: kullanilabilir 73, bekleyen 0, kullanilamaz 20", [ps.kullanilabilir, ps.bekleyen, ps.kullanilamaz], [73, 0, 20]);

  // ============================ Depo Paket 1 ============================
  const sef = await giris("mehmet", "Mehmet.1234");
  const or3 = t.makineler.find((x) => x.kod === "OR03");
  const or1 = t.makineler.find((x) => x.kod === "OR01");
  const kts = t.urunler.find((x) => x.kod === "KTS-PET-010");

  console.log("\n9) Kurallar acilir (Tanimlar -> Firma ayarlari)");
  await engel("Depocu firma ayarini degistirir", "YETKI_YOK", depo, "PATCH", "/tanimlar/firma/ayarlar", { isEmriStokKontrolu: true });
  const ayr = await ok("Yonetici: stok kontrolu ve depo hazirligi acik", kalite, "PATCH", "/tanimlar/firma/ayarlar", { isEmriStokKontrolu: true, depoHazirlikZorunlu: true });
  esit("Ayarlar kaydedildi", [ayr.isEmriStokKontrolu, ayr.depoHazirlikZorunlu], [true, true]);

  console.log("\n10) Teslimat: bir irsaliye, iki kalem; paletli paketler ve butun palet");
  await engel("Teslimatta kalem yok", "GECERSIZ_ISTEK", depo, "POST", "/depo/teslimatlar", { tedarikciId: ted.id, atananId: kaliteKisi.id, kalemler: [] });
  await engel("Operator mal kabul yapar", "YETKI_YOK", op, "POST", "/depo/teslimatlar", { tedarikciId: ted.id, atananId: kaliteKisi.id, kalemler: [] });
  const ts = await ok("Teslimat: PET 2 palet (3 + 2 paket x 10 kg), PA6 1 palet butun 500 kg", depo, "POST", "/depo/teslimatlar", {
    tedarikciId: ted.id, irsaliyeNo: "IRS-77", faturaNo: "FT-501", gelisTarihi: "2026-12-18", atananId: kaliteKisi.id,
    kalemler: [
      {
        malzemeId: pet.id, tedarikciLot: "TL-PET-9", coaVar: false, ambalajTuru: "Bobin",
        paketler: [1, 1, 1, 2, 2].map((palet) => ({ miktar: 10, palet, depoYeri: palet === 1 ? "YR-D1-R01" : "YR-D1-R02" })),
      },
      { malzemeId: pa6.id, tedarikciLot: "TL-PA6-3", ambalajTuru: "Palet", paketler: [{ miktar: 500, depoYeri: "YR-D1-R02" }] },
    ],
  });
  const TS = ts.teslimat.no;
  const [kP, kA] = ts.kalemler;
  esit("Teslimat numarasi MK-, iki lot", [/^MK-\d{4}-\d{4}$/.test(TS), ts.kalemler.length], [true, 2]);
  esit("PET: 5 paket, 2 palet (-P1, -P2)", [kP.birimler.length, kP.paletler.map((x) => x.barkod)], [5, [`${kP.lot.no}-P1`, `${kP.lot.no}-P2`]]);
  esit("PET paketleri: 1. palette 3, 2. palette 2", [kP.birimler.filter((x) => x.paletId === kP.paletler[0].id).length, kP.birimler.filter((x) => x.paletId === kP.paletler[1].id).length], [3, 2]);
  esit("PA6: butun palet tek paket, palet kaydi yok", [kA.birimler.length, kA.paletler.length, kA.birimler[0].ilkMiktar], [1, 0, 500]);
  esit("Her kalem ayri onaya gitti (kalem kalem)", [kP.onay.durum, kA.onay.durum, kP.onay.id !== kA.onay.id], ["BEKLIYOR", "BEKLIYOR", true]);
  const etk = (await istek(depo, "GET", `/birimler/${kP.birimler[3].barkod}/etiket`)).veri;
  esit("Paket etiketinde palet ve ambalaj turu", [etk.veri.paletBarkod, /Palet: .*-P2/.test(etk.zpl), /\(Bobin\)/.test(etk.zpl)], [`${kP.lot.no}-P2`, true, true]);
  d = await durum();
  esit("Onaysiz: 6 paket mal kabul alaninda, raflara girmedi", [d.birimler.filter((b) => [kP.lot.no, kA.lot.no].includes(b.lotNo)).every((b) => b.bolge === "KABUL_ALANI"), d.bekleyenler.length], [true, 2]);
  const tsA = await ok("Teslimat ayrintisi", depo, "GET", `/depo/teslimatlar/${TS}`);
  esit("Ayrinti: irsaliye, fatura, 2 kalem, 2 palet", [tsA.teslimat.irsaliyeNo, tsA.teslimat.faturaNo, tsA.lotlar.length, tsA.paletler.length], ["IRS-77", "FT-501", 2, 2]);
  esit("Palet 1: 3 paket 30 kg R01; Palet 2: 2 paket 20 kg R02", tsA.paletler.map((x) => [x.paketSayisi, Number(x.miktar), x.raf]), [[3, 30, "YR-D1-R01"], [2, 20, "YR-D1-R02"]]);
  await ok("Kalite PET kalemini kabul eder", kalite, "POST", `/hammadde/lotlar/${kP.lot.no}/kontrol`, { karar: "KABUL" });
  d = await durum();
  esit("PET kabul: R01'de 3, R02'de 2 yeni paket; PA6 hala mal kabul alaninda", [
    d.birimler.filter((b) => b.lotNo === kP.lot.no && b.rafKod === "YR-D1-R01").length,
    d.birimler.filter((b) => b.lotNo === kP.lot.no && b.rafKod === "YR-D1-R02").length,
    d.birimler.find((b) => b.lotNo === kA.lot.no)?.bolge,
  ], [3, 2, "KABUL_ALANI"]);
  esit("Depo durumunda palet barkodu ve teslimat no", [d.birimler.find((b) => b.barkod === kP.birimler[0].barkod)?.paletBarkod, d.birimler.find((b) => b.barkod === kP.birimler[0].barkod)?.teslimatNo], [`${kP.lot.no}-P1`, TS]);
  const ty = await ok("Palet okutulur: P2 butun paketleriyle R01'e", depo, "POST", `/birimler/${kP.paletler[1].barkod}/yerlestir`, { yerKodu: "YR-D1-R01" });
  esit("Palet 2'nin 2 paketi tasindi", ty.tasinan.length, 2);
  d = await durum();
  esit("R01'de yeni PET 5 paket", d.birimler.filter((b) => b.lotNo === kP.lot.no && b.rafKod === "YR-D1-R01").length, 5);
  await ok("Kalite PA6 kalemini kabul eder", kalite, "POST", `/hammadde/lotlar/${kA.lot.no}/kontrol`, { karar: "KABUL" });

  console.log("\n11) Belgeler (fatura, analiz sertifikasi)");
  const yukle = async (ad, token, sorgu, icerik, dosyaAdi, beklenen = 201) => {
    const r = await fetch(`${API}/depo/belgeler?${sorgu}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "X-Dosya-Adi": encodeURIComponent(dosyaAdi), "X-Dosya-Turu": "application/pdf" },
      body: icerik,
    });
    const v = await r.json().catch(() => ({}));
    if (r.status === beklenen) tamam(`${ad} (${r.status})`);
    else hata(ad, `${r.status} ${JSON.stringify(v)}`);
    return v;
  };
  const pdf = Buffer.from("%PDF-1.4 ornek fatura icerigi 12345\n%%EOF");
  const bF = await yukle("Faturayi teslimata yukle", depo, `teslimatNo=${TS}&tur=FATURA`, pdf, "Fatura FT-501 Türkçe.pdf");
  const bC = await yukle("Analiz sertifikasini PET lotuna yukle", kalite, `lotNo=${kP.lot.no}&tur=COA`, Buffer.from("COA icerik"), "coa.jpg");
  await yukle("Operator belge yukler", op, `teslimatNo=${TS}&tur=FATURA`, pdf, "x.pdf", 403);
  await yukle("Bagsiz belge", depo, "tur=FATURA", pdf, "x.pdf", 400);
  esit("Dosya adi Turkce karakterleriyle, boyut ve ozet", [bF.dosyaAdi, bF.boyut, bF.sha256.length], ["Fatura FT-501 Türkçe.pdf", pdf.length, 64]);
  esit("CoA yuklenince lotta 'CoA geldi'", (await sql("SELECT coa_var FROM lot WHERE no = $1", [kP.lot.no]))[0].coa_var, true);
  const indir = await fetch(`${API}/depo/belgeler/${bF.id}/dosya`, { headers: { Authorization: `Bearer ${op}` } });
  const indirilen = Buffer.from(await indir.arrayBuffer());
  esit("Indirilen dosya yuklenenle ayni (operator de gorebilir)", [indir.status, indirilen.equals(pdf), indir.headers.get("content-type")], [200, true, "application/pdf"]);
  const lb = await ok("Lot belgeleri: teslimatin faturasi + lotun CoA'si", depo, "GET", `/depo/lot/${kP.lot.no}`);
  esit("Lotta 2 belge, teslimat bilgisi, 2 palet", [lb.belgeler.length, lb.teslimat?.no, lb.paletler.length], [2, TS, 2]);
  esit("PA6 lotunda yalnizca teslimat faturasi", (await istek(depo, "GET", `/depo/lot/${kA.lot.no}`)).veri.belgeler.map((x) => x.tur), ["FATURA"]);
  esit("Belge aramasi irsaliye no ile", (await istek(depo, "GET", "/depo/belgeler?ara=irs-77")).veri.map((x) => x.id).sort(), [bF.id]);
  esit("Depo durumunda belge sayisi", (await durum()).birimler.find((b) => b.lotNo === kP.lot.no)?.belgeSayisi, 2);
  await engel("Kisa gerekceyle belge iptali", "GECERSIZ_ISTEK", depo, "POST", `/depo/belgeler/${bC.id}/iptal`, { gerekce: "x" });
  await ok("Yanlis belge iptal edilir (silinmez)", kalite, "POST", `/depo/belgeler/${bC.id}/iptal`, { gerekce: "Yanlis lota yuklendi" });
  esit("Iptal edilen listede yok, kayitta duruyor", [(await istek(depo, "GET", `/depo/lot/${kP.lot.no}`)).veri.belgeler.length, Number((await sql("SELECT count(*) AS n FROM belge_dosya WHERE belge_id = $1", [bC.id]))[0].n)], [1, 1]);
  let silindi = false;
  try {
    await sql("DELETE FROM belge WHERE id = $1", [bF.id]);
    silindi = true;
  } catch {
    /* beklenen */
  }
  esit("Veritabaninda bile belge silinemez", silindi, false);

  console.log("\n12) Is emri: depoda yeterli onayli hammadde yoksa acilmaz");
  const sk = await ok("Stok kontrolu (1000 m KTS = 80 kg PET)", sef, "POST", "/depo/stok-kontrol", { urunId: kts.id, hedefMiktar: 1000 });
  esit("Kullanilabilir PET 123 kg (eski lot 73 + yeni 50), yeterli", [sk.ayarAcik, sk.satirlar[0].kod, sk.satirlar[0].ihtiyacKg, sk.satirlar[0].kullanilabilir, sk.yeterli], [true, "PET-025", 80, 123, true]);
  const ieSay = async () => Number((await sql("SELECT count(*) AS n FROM is_emri"))[0].n);
  const ie0 = await ieSay();
  await engel("1600 m (128 kg PET) acilmaz", "STOK_YETERSIZ", sef, "POST", "/is-emirleri", { urunId: kts.id, makineId: or3.id, hedefMiktar: 1600, atananId: kaliteKisi.id });
  esit("Reddedilen is emri hic kaydedilmedi", await ieSay(), ie0);
  const ie1 = await ok("1000 m (80 kg) acilir", sef, "POST", "/is-emirleri", { urunId: kts.id, makineId: or3.id, hedefMiktar: 1000, atananId: kaliteKisi.id });
  const IE1 = ie1.isEmri.no;
  esit("Acilan iste stok satiri", [ie1.stok[0].gerekenKg, ie1.stok[0].kullanilabilir], [80, 123]);
  const sk2 = await ok("Ikinci is icin stok (600 m = 48 kg)", sef, "POST", "/depo/stok-kontrol", { urunId: kts.id, hedefMiktar: 600 });
  esit("Ilk ise ayrilan 80 kg dusuldu: kullanilabilir 43, yetersiz", [sk2.satirlar[0].ayrilan, sk2.satirlar[0].kullanilabilir, sk2.satirlar[0].eksik, sk2.yeterli], [80, 43, 5, false]);
  await engel("600 m acilmaz (ayni stok iki ise verilmez)", "STOK_YETERSIZ", sef, "POST", "/is-emirleri", { urunId: kts.id, makineId: or1.id, hedefMiktar: 600, atananId: kaliteKisi.id });
  const ie2 = await ok("500 m (40 kg) acilir", sef, "POST", "/is-emirleri", { urunId: kts.id, makineId: or1.id, hedefMiktar: 500, atananId: kaliteKisi.id });
  const IE2 = ie2.isEmri.no;
  await engel("Baslamamis isin miktari stogu asacak sekilde buyutulur", "STOK_YETERSIZ", sef, "PATCH", `/is-emirleri/${IE2}`, { hedefMiktar: 600 });

  console.log("\n13) Depo hazirligi: depo hazirlar, operator okutur");
  let hz = await ok("Hazirlik listesi", depo, "GET", "/depo/hazirlik");
  let h1 = hz.isler.find((x) => x.no === IE1);
  esit("IE1: 80 kg gerekli, hazirlanan 0, hazir degil", [h1.kalemler[0].ihtiyac, h1.kalemler[0].teslim, h1.kalemler[0].kalan, h1.hazir], [80, 0, 80, false]);
  esit("Oneri: en eski lot once, raf yazili", [h1.kalemler[0].oneriler[0].lotNo, !!h1.kalemler[0].oneriler[0].yer], [L1, true]);
  await ok("Kalite IE1 ve IE2'yi onaylar", kalite, "POST", `/onaylar/${ie1.onay.id}/karar`, { durum: "ONAYLANDI" });
  await ok("IE2 onay", kalite, "POST", `/onaylar/${ie2.onay.id}/karar`, { durum: "ONAYLANDI" });
  await ok("Operator IE1'i baslatir", op, "POST", `/is-emirleri/${IE1}/baslat`);
  await ok("Operator IE2'yi baslatir", op, "POST", `/is-emirleri/${IE2}/baslat`);
  await engel("Operator depodaki bobini dogrudan okutur", "DEPO_HAZIRLAMADI", op, "POST", `/is-emirleri/${IE1}/bagla`, { barkod: a3 });
  await engel("Depo recetede olmayan malzemeyi hazirlar", "RECETE_DISI", depo, "POST", "/hammadde/cekis", { barkod: kA.birimler[0].barkod, isEmriNo: IE1 });
  await ok(`Depo ${a2} (25 kg) bobinini IE1 icin hazirlar`, depo, "POST", "/hammadde/cekis", { barkod: a2, isEmriNo: IE1 });
  const kc = await ok(`Depo ${a1} bobininden 5 kg ayirip IE1 icin hazirlar (yeni etiket)`, depo, "POST", "/hammadde/cekis", { barkod: a1, miktar: 5, isEmriNo: IE1 });
  const parca5 = kc.birim.barkod;
  hz = (await istek(depo, "GET", "/depo/hazirlik")).veri;
  h1 = hz.isler.find((x) => x.no === IE1);
  esit("IE1: hazirlanan 30, kalan 50; kenarda 2 ambalaj", [h1.kalemler[0].teslim, h1.kalemler[0].kalan, h1.hazirlananlar.length], [30, 50, 2]);
  esit("Hazirlanan depodan dustu: kullanilabilir PET 93 kg", (await istek(sef, "POST", "/depo/stok-kontrol", { urunId: kts.id, hedefMiktar: 1 })).veri.satirlar[0].depoda, 93);
  await engel("Baska is icin hazirlanan bobin IE2'ye okutulur", "BASKA_ISE_HAZIRLANDI", op, "POST", `/is-emirleri/${IE2}/bagla`, { barkod: parca5 });
  await ok(`Operator ${a2} bobinini IE1'e okutur`, op, "POST", `/is-emirleri/${IE1}/bagla`, { barkod: a2 });
  const hk = (await sql("SELECT h.durum FROM is_emri_hazirlik h JOIN birim b ON b.id = h.birim_id WHERE b.barkod = $1", [a2]))[0];
  esit("Okutulan hazirlik 'kullanildi'", hk.durum, "KULLANILDI");
  await engel("Ayni bobin tekrar hazirlanir (makinede)", "ZATEN_BAGLI", depo, "POST", "/hammadde/cekis", { barkod: a2, isEmriNo: IE2 });
  await ok(`Kullanilmayan ${parca5} depoya geri alinir`, depo, "POST", "/hammadde/iade", { barkod: parca5, depoYeri: "YR-D1-R01" });
  hz = (await istek(depo, "GET", "/depo/hazirlik")).veri;
  esit("Iade edilen hazirliktan dustu: IE1 kalan 55", hz.isler.find((x) => x.no === IE1).kalemler[0].kalan, 55);

  console.log("\n14) Kural kapatilinca eski akis");
  await ok("Yonetici depo hazirligi kuralini kapatir", kalite, "PATCH", "/tanimlar/firma/ayarlar", { depoHazirlikZorunlu: false });
  await ok("Operator depodaki bobini dogrudan okutabilir", op, "POST", `/is-emirleri/${IE1}/bagla`, { barkod: a3 });

  console.log("\n8) Uc yalnizca okur");
  const iz = async () => Number((await sql("SELECT count(*) AS n FROM degisiklik_izi"))[0].n) + Number((await sql("SELECT count(*) AS n FROM olay"))[0].n);
  const once = await iz();
  for (let i = 0; i < 3; i++) await durum(denetci);
  esit("Denetci okudu, kayit sayisi degismedi", await iz(), once);
  await engel("Oturumsuz okuma", "OTURUM_YOK", null, "GET", "/depo/durum");
  const dogrula = await ok("Degisiklik izi zinciri", kalite, "GET", "/panel/iz-dogrula");
  esit("Zincir saglam", dogrula.saglam, true);

  console.log(`\nSonuc: ${gecen} basarili, ${kalan} basarisiz\n`);
  await db.end();
  process.exit(kalan ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await db.end().catch(() => {});
  process.exit(1);
});
