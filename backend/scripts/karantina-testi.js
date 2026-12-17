// Karantina kararlari testi (17 Aralik 2026): parcalara ayirarak karar, karari geri alma, etiketler, sayilar.
// Kayit YAZAR: yalnizca BOS bir test veritabaninda calistirin (gercek sunucuda CALISTIRMAYIN).
//   npm run db:reset   (sonra API'yi baslatin)
//   node scripts/karantina-testi.js
//
// Senaryo: OR03'te 300 m top + makine basinda 4 karantina (5 + 6 + 4 + 3 = 18 m).
//   KR-A 5 m: 2 m olumlu + 3 m hurda (parcalara ayrilir)
//   KR-B 6 m: olumlu -> geri alinir (yeni FG iptal) -> sartli kabul (yeni numara)
//   KR-C 4 m: hurda -> geri al -> yeniden isleme -> geri al -> karar bekliyor
//   KR-D 3 m: top bitmeden 1 m hurda + 2 m bekliyor -> 2 m olumlu -> hepsi geri -> bolme geri -> 3 m hurda
//   Ikinci top 50 m: metraj karantinasi -> olumlu / hurda kararlari geri alinir -> sartli kabul -> kesim
// Sonda lot dengesi: giris 300 + 18 = 318 = numune 1 + uygun 305 + hurda 8 + karar bekleyen 4.
const API = process.env.API || "http://localhost:5001/api";
const { pool: db } = require("../src/config/db");
const sql = async (q, p) => (await db.query(q, p)).rows;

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
  return r.veri;
}
function esit(ad, gercek, beklenen) {
  if (JSON.stringify(gercek) === JSON.stringify(beklenen)) tamam(`${ad} = ${JSON.stringify(gercek)}`);
  else hata(ad, `beklenen ${JSON.stringify(beklenen)}, gelen ${JSON.stringify(gercek)}`);
}
const birim = async (barkod) => (await sql("SELECT * FROM birim WHERE barkod = $1", [barkod]))[0];
const durumMiktar = async (barkod) => {
  const b = await birim(barkod);
  return b ? [b.durum, Number(b.miktar)] : null;
};

async function main() {
  console.log(`\nAPI: ${API}\n`);
  if ((await istek(null, "GET", "/saglik")).durum !== 200) {
    console.log("API'ye ulasilamadi. Once API'yi baslatin.");
    process.exit(1);
  }

  console.log("1) Hazirlik: mal kabul, is emri, ilk parca");
  const giris = async (k, s) => (await ok(`${k} giris`, null, "POST", "/auth/giris", { kullaniciAdi: k, sifre: s })).token;
  const depo = await giris("ayse", "Ayse.1234");
  const kalite = await giris("berra", "Berra.1234");
  const sef = await giris("mehmet", "Mehmet.1234");
  const op = await giris("ahmet", "Ahmet.1234");
  const t = await ok("Tanimlar", depo, "GET", "/tanimlar");
  const pet = t.malzemeler.find((x) => x.kod === "PET-025");
  const urun = t.urunler.find((x) => x.kod === "KTS-PET-010");
  const or3 = t.makineler.find((x) => x.kod === "OR03");
  const musteri = t.musteriler[0];
  const kar = (asama) => t.karakteristikler.filter((x) => x.urunId === urun.id && x.asama === asama);
  const olc = (asama, f = (k) => k.nominal) => ({ olcumler: kar(asama).map((k) => ({ karakteristikId: k.id, deger: f(k) })) });
  const kaliteKisi = (await ok("Kalite kisileri", depo, "GET", "/onaylar/kisiler?rol=KALITE")).find((x) => x.roller.includes("KALITE"));
  const kabul = await ok("Mal kabul 2 x 25 kg", depo, "POST", "/hammadde/kabul", {
    malzemeId: pet.id, tedarikciId: t.tedarikciler[0].id, tedarikciLot: "TF-KR-01", ambalajlar: [25, 25], atananId: kaliteKisi.id,
  });
  await ok("Giris kontrolu kabul", kalite, "POST", `/hammadde/lotlar/${kabul.lot.no}/kontrol`, { karar: "KABUL" });
  const ie1 = await ok("Is emri OR03 500 m", sef, "POST", "/is-emirleri", { urunId: urun.id, makineId: or3.id, hedefMiktar: 500, atananId: kaliteKisi.id });
  const ie = ie1.isEmri.no;
  await ok("Is emri onayi", kalite, "POST", `/onaylar/${ie1.onay.id}/karar`, { durum: "ONAYLANDI" });
  await ok("Baslat", op, "POST", `/is-emirleri/${ie}/baslat`);
  for (const b of kabul.birimler) await ok(`${b.barkod} makineye`, op, "POST", `/is-emirleri/${ie}/bagla`, { barkod: b.barkod });
  await ok("Ilk parca uygun", kalite, "POST", `/is-emirleri/${ie}/ilk-parca`, olc("ILK_PARCA"));

  console.log("\n2) Makine basinda karantina, top bitmeden");
  const KA = (await ok("KR-A 5 m renk", op, "POST", `/is-emirleri/${ie}/karantina`, { hataKodu: "H-03", miktar: 5 })).karantina.barkod;
  const KB = (await ok("KR-B 6 m cap", op, "POST", `/is-emirleri/${ie}/karantina`, { hataKodu: "H-02", miktar: 6 })).karantina.barkod;
  const KC = (await ok("KR-C 4 m tel", op, "POST", `/is-emirleri/${ie}/karantina`, { hataKodu: "H-05", miktar: 4 })).karantina.barkod;
  const KD = (await ok("KR-D 3 m", op, "POST", `/is-emirleri/${ie}/karantina`, { hataKodu: "H-04", miktar: 3 })).karantina.barkod;
  await engel("Top bitmeden olumlu", "LOT_YOK", kalite, "POST", `/kalite/karantina/${KA}/karar`, { karar: "OLUMLU" });
  await engel("Top bitmeden bolme + olumlu", "LOT_YOK", kalite, "POST", `/kalite/karantina/${KD}/bol`, { parcalar: [{ miktar: 1, karar: "OLUMLU" }, { miktar: 2 }] });
  esit("Engellenen bolmeden sonra KR-D degismedi", await durumMiktar(KD), ["KARAR_BEKLIYOR", 3]);
  await engel("Operator bolme yapar", "YETKI_YOK", op, "POST", `/kalite/karantina/${KD}/bol`, { parcalar: [{ miktar: 1 }, { miktar: 2 }] });
  await engel("Hurda parcasi gerekcesiz", "GECERSIZ_ISTEK", kalite, "POST", `/kalite/karantina/${KD}/bol`, { parcalar: [{ miktar: 1, karar: "HURDA" }, { miktar: 2 }] });
  const bolD = await ok("KR-D top bitmeden: 1 m hurda + 2 m bekliyor", kalite, "POST", `/kalite/karantina/${KD}/bol`, {
    parcalar: [{ miktar: 1, karar: "HURDA", not: "Kopuk" }, { miktar: 2 }],
  });
  const [KD1, KD2] = bolD.parcalar.map((x) => x.barkod);
  esit("Alt numaralar ana kaydin altinda", [KD1, KD2], [`${KD}-01`, `${KD}-02`]);
  esit("KR-D bolundu, miktar 0", await durumMiktar(KD), ["BOLUNDU", 0]);
  esit("Alt parcalar: hurda 0 / bekliyor 2", [await durumMiktar(KD1), await durumMiktar(KD2)], [["HURDA", 0], ["KARAR_BEKLIYOR", 2]]);
  const say0 = (await ok("Is emri sayaclari", sef, "GET", `/is-emirleri/${ie}`)).sayaclar;
  esit("Karantina toplami alt parcalari iki kez saymaz (5+6+4+3)", [Number(say0.karantina), Number(say0.karantinaSayisi)], [18, 4]);
  const krEtD2 = await istek(op, "GET", `/birimler/${KD2}/etiket`);
  esit("Bekleyen alt parcanin etiketinde ana kayit", /Bolundugu kayit: KR-/.test(krEtD2.veri.zpl) && /Miktar: 2 m/.test(krEtD2.veri.zpl), true);

  console.log("\n3) Top bitir, numune, kesim");
  const top = await ok("Topu bitir 300 m", op, "POST", `/is-emirleri/${ie}/top-bitir`, { metraj: 300 });
  const fgLot = top.lot.no;
  esit("Lota baglanan karantina (ana kayitlar)", top.karantinaBaglanan, 4);
  esit("Alt parcalar da lota girdi", (await birim(KD2)).lot_id === top.lot.id, true);
  const bagSay = await sql("SELECT count(*)::int AS n FROM birim_bagi bb JOIN birim h ON h.id = bb.hedef_id WHERE bb.tip = 'AYRILDI' AND bb.kaynak_id = $1", [top.top.id]);
  esit("Soy agaci: top -> 4 ana karantina", bagSay[0].n, 4);
  await ok("Numune 1 m", kalite, "POST", `/lotlar/${fgLot}/numune`, {});
  const kesim = await ok("Kesim 3 x 99 m (fire 2)", op, "POST", `/lotlar/${fgLot}/kesim`, { parcalar: [99, 99, 99], kesimFiresi: 2, ...olc("METRAJ") });
  await ok("Son kontrol serbest", kalite, "POST", "/kalite/son-kontrol", { lotNo: fgLot, karar: "SERBEST" });
  const lotParcaOnce = Number((await ok("Lot", sef, "GET", `/lotlar/${fgLot}`)).lot.parcaSayisi);

  console.log("\n4) KR-A: parcalara ayir (2 m olumlu + 3 m hurda)");
  await engel("Toplam tutmuyor (2 + 2 != 5)", "TOPLAM_TUTMUYOR", kalite, "POST", `/kalite/karantina/${KA}/bol`, { parcalar: [{ miktar: 2 }, { miktar: 2 }] });
  await engel("Tek parca", "GECERSIZ_ISTEK", kalite, "POST", `/kalite/karantina/${KA}/bol`, { parcalar: [{ miktar: 5 }] });
  const bolA = await ok("KR-A bol", kalite, "POST", `/kalite/karantina/${KA}/bol`, {
    parcalar: [{ miktar: 2, karar: "OLUMLU" }, { miktar: "3", karar: "HURDA", not: "Renk farki belirgin" }],
  });
  const [KA1, KA2] = bolA.parcalar.map((x) => x.barkod);
  const FA = bolA.parcalar[0].yeniBirim?.barkod;
  esit("Olumlu parca yeni FG numarasi aldi", typeof FA === "string" && FA.startsWith(`${fgLot}-`), true);
  esit("KR-A-01 olumlu 0 / KR-A-02 hurda 0 / FG 2 m serbest", [await durumMiktar(KA1), await durumMiktar(KA2), await durumMiktar(FA)], [["OLUMLU", 0], ["HURDA", 0], ["SERBEST", 2]]);
  await engel("Bolunen kayda ikinci karar", "YANLIS_DURUM", kalite, "POST", `/kalite/karantina/${KA}/karar`, { karar: "HURDA", not: "x" });
  const etA = await sql("SELECT count(*)::int AS n FROM etiket_baskisi e JOIN birim b ON b.id = e.birim_id WHERE b.barkod = $1", [FA]);
  esit("Yeni etiket karar aninda basilmis sayilmaz", etA[0].n, 0);
  await engel("Karari verilmis KR'nin karantina etiketi basilir", "ETIKET_GECERSIZ", kalite, "POST", `/birimler/${KA}/etiket`, { neden: "deneme" });

  console.log("\n5) KR-B: olumlu -> geri al -> sartli kabul");
  const kB = await ok("KR-B olumlu", kalite, "POST", `/kalite/karantina/${KB}/karar`, { karar: "OLUMLU" });
  const FB1 = kB.yeniBirim.barkod;
  esit("Cevapta etiket yok (sonra basilir)", kB.etiket, null);
  await ok("Yeni etiketi bas (ilk baski)", kalite, "POST", `/birimler/${FB1}/ilk-etiket`, {});
  const gk = await ok("Geri alinabilir mi?", kalite, "GET", `/kalite/karantina/${KB}/geri-alma`);
  esit("Geri alinabilir; etkilenen FG ve etiketi basildi", [gk.mumkun, gk.etkilenen[0].barkod, gk.etkilenen[0].etiketBasildi], [true, FB1, true]);
  await engel("Gerekcesiz geri alma", "GECERSIZ_ISTEK", kalite, "POST", `/kalite/karantina/${KB}/geri-al`, {});
  await engel("Operator geri alir", "YETKI_YOK", op, "POST", `/kalite/karantina/${KB}/geri-al`, { gerekce: "Yanlis karar" });
  const gB = await ok("KR-B karar geri al", kalite, "POST", `/kalite/karantina/${KB}/geri-al`, { gerekce: "Yanlis parca olculmus" });
  esit("Geri alma sonucu", [gB.eskiKarar, gB.yeniDurum, gB.iptalEdilen], ["OLUMLU", "KARAR_BEKLIYOR", [FB1]]);
  esit("KR-B tekrar 6 m karar bekliyor, FG iptal 0", [await durumMiktar(KB), await durumMiktar(FB1)], [["KARAR_BEKLIYOR", 6], ["IPTAL", 0]]);
  await engel("Iptal FG etiketi yeniden basilir", "ETIKET_GECERSIZ", kalite, "POST", `/birimler/${FB1}/etiket`, { neden: "deneme" });
  const sv = await ok("Sevkiyat ac", depo, "POST", "/sevkiyat", { musteriId: musteri.id, urunId: urun.id, atananId: kaliteKisi.id });
  await engel("Iptal FG sevkiyata okutulur", "SERBEST_DEGIL", depo, "POST", `/sevkiyat/${sv.no}/okut`, { barkod: FB1 });
  await engel("Karari olmayan parcada geri alma", "GERI_ALINAMAZ", kalite, "POST", `/kalite/karantina/${KB}/geri-al`, { gerekce: "deneme" });
  await ok("KR-B karantina etiketi yeniden basilabilir (karar bekliyor)", kalite, "POST", `/birimler/${KB}/etiket`, { neden: "Karar geri alindi" });
  const kB2 = await ok("KR-B sartli kabul", kalite, "POST", `/kalite/karantina/${KB}/karar`, { karar: "SARTLI_KABUL", not: "Musteri yazili onayi" });
  const FB2 = kB2.yeniBirim.barkod;
  esit("Yeni karar yeni numara alir (iptal numara tekrar kullanilmaz)", FB2 !== FB1 && FB2.startsWith(`${fgLot}-`), true);
  const etB = await ok("Sartli parca etiketi", kalite, "GET", `/birimler/${FB2}/etiket`);
  esit("Etikette SARTLI KABUL ve kaynak karantina", etB.zpl.includes(`SARTLI KABUL (${KB})`), true);
  esit("Lot parca sayisi iptali saymaz (etiket)", Number(etB.veri.lotParcaSayisi), lotParcaOnce + 2);

  console.log("\n6) KR-C: hurda -> geri al -> yeniden isleme -> geri al");
  await ok("KR-C hurda", kalite, "POST", `/kalite/karantina/${KC}/karar`, { karar: "HURDA", not: "Tel kopuk" });
  const gC = await ok("KR-C hurda geri al", kalite, "POST", `/kalite/karantina/${KC}/geri-al`, { gerekce: "Tel ek yeri, parca saglam" });
  esit("KR-C 4 m geri geldi", [gC.yeniDurum, await durumMiktar(KC)], ["KARAR_BEKLIYOR", ["KARAR_BEKLIYOR", 4]]);
  const hC = await sql("SELECT array_agg(o.miktar::float ORDER BY o.id) AS m FROM olay o JOIN birim b ON b.id = o.birim_id WHERE b.barkod = $1 AND o.tip = 'HURDA'", [KC]);
  esit("Hurda kaydi silinmedi, eksi kayit eklendi", hC[0].m, [4, -4]);
  await engel("Geri alinmis hurda tekrar geri alinir", "GERI_ALINAMAZ", kalite, "POST", `/kalite/karantina/${KC}/geri-al`, { gerekce: "deneme" });
  await ok("KR-C yeniden isleme", kalite, "POST", `/kalite/karantina/${KC}/karar`, { karar: "YENIDEN_ISLEME" });
  await ok("KR-C yeniden isleme geri al", kalite, "POST", `/kalite/karantina/${KC}/geri-al`, { gerekce: "Isleme gerek yok" });
  esit("KR-C karar bekliyor 4 m", await durumMiktar(KC), ["KARAR_BEKLIYOR", 4]);

  console.log("\n7) KR-D: alt parcalar ve bolmeyi geri alma");
  const kD2 = await ok("KR-D-02 olumlu (top artik bitti)", kalite, "POST", `/kalite/karantina/${KD2}/karar`, { karar: "OLUMLU" });
  const FD = kD2.yeniBirim.barkod;
  const gD = await engel("Alt parcalarin karari dururken bolme geri alinir", "GERI_ALINAMAZ", kalite, "POST", `/kalite/karantina/${KD}/geri-al`, { gerekce: "deneme" });
  esit("Engel nedeni alt parcalari sayar", /KR-.*-01 \(HURDA\).*-02 \(OLUMLU\)/.test(gD.hata?.mesaj || ""), true);
  await ok("KR-D-01 hurda geri al", kalite, "POST", `/kalite/karantina/${KD1}/geri-al`, { gerekce: "Bolme yanlis" });
  await ok("KR-D-02 olumlu geri al", kalite, "POST", `/kalite/karantina/${KD2}/geri-al`, { gerekce: "Bolme yanlis" });
  const gDb = await ok("KR-D bolme geri al", kalite, "POST", `/kalite/karantina/${KD}/geri-al`, { gerekce: "Bolme yanlis" });
  esit("Alt parcalar iptal, KR-D 3 m karar bekliyor", [gDb.iptalEdilen, await durumMiktar(KD), await durumMiktar(KD1), await durumMiktar(KD2), await durumMiktar(FD)], [
    [KD1, KD2], ["KARAR_BEKLIYOR", 3], ["IPTAL", 0], ["IPTAL", 0], ["IPTAL", 0],
  ]);
  await engel("Iptal alt parcanin etiketi basilir", "ETIKET_GECERSIZ", kalite, "POST", `/birimler/${KD2}/ilk-etiket`, {});
  await ok("KR-D tamami hurda", kalite, "POST", `/kalite/karantina/${KD}/karar`, { karar: "HURDA", not: "Dogrudan hurda" });

  console.log("\n8) Kullanilmis parcanin karari geri alinamaz");
  await ok("FG (KR-A'dan) sevkiyata okutuldu", depo, "POST", `/sevkiyat/${sv.no}/okut`, { barkod: FA });
  const gA = await ok("Geri alinabilir mi?", kalite, "GET", `/kalite/karantina/${KA1}/geri-alma`);
  esit("Sevkiyattaki parca: geri alinamaz, neden sevkiyat no", [gA.mumkun, (gA.neden || "").includes(sv.no)], [false, true]);
  await engel("Sevkiyattaki parcanin karari geri alinir", "GERI_ALINAMAZ", kalite, "POST", `/kalite/karantina/${KA1}/geri-al`, { gerekce: "deneme" });
  await ok("Sevkiyattan cikar", depo, "POST", `/sevkiyat/${sv.no}/cikar`, { barkod: FA });
  esit("Cikarilinca geri alinabilir", (await istek(kalite, "GET", `/kalite/karantina/${KA1}/geri-alma`)).veri.mumkun, true);
  await ok("Rafa koy", depo, "POST", `/birimler/${FA}/yerlestir`, { yerKodu: "YR-D1-R01" });
  const gA2 = (await istek(kalite, "GET", `/kalite/karantina/${KA1}/geri-alma`)).veri;
  esit("Raftaki parca: geri alinabilir, yeri bildirilir", [gA2.mumkun, gA2.etkilenen[0].yer], [true, "DEPO:YR-D1-R01"]);
  await ok("Kalite blokeler", kalite, "POST", "/kalite/bloke", { barkodlar: [FA], neden: "Inceleme" });
  esit("Bloke parca: geri alinamaz", (await istek(kalite, "GET", `/kalite/karantina/${KA1}/geri-alma`)).veri.mumkun, false);

  console.log("\n9) Etiket listesi (Uretim Emri) ve F-04 listesi");
  const cik = await ok("Is emri ciktilari", sef, "GET", `/is-emirleri/${ie}/ciktilar`);
  const tipSay = (tp) => cik.filter((x) => x.tip === tp).length;
  // KR: 4 ana + KR-A-01/-02 (KR-D'nin iptal alt parcalari gelmez); FG: FA, FB1 (iptal), FB2, FD (iptal)
  esit("Ciktilar: 1 top + 6 karantina + 4 yeni parca", [tipSay("FG_LOT"), tipSay("KR"), tipSay("FG")], [1, 6, 4]);
  esit("Yeni parcalar kaynak karantinayla gelir", cik.filter((x) => x.tip === "FG").map((x) => x.kaynakBarkod).sort(), [KA1, KB, KB, KD2].sort());
  esit("Iptal parca listede iptal olarak", cik.find((x) => x.barkod === FB1).durum, "IPTAL");
  let ieSatir = (await ok("Is emri listesi", sef, "GET", "/is-emirleri")).find((x) => x.no === ie);
  // Basilmamis etiket: FA (KR-A'dan) ve FB2 (sartli). Iptaller ve karari verilmis KR sayilmaz.
  esit("Bekleyen etiket 2, karantina 18 / 4 kayit", [ieSatir.bekleyenEtiket, Number(ieSatir.karantina), ieSatir.krSayisi], [2, 18, 4]);
  await ok("FA etiketi basildi", kalite, "POST", `/birimler/${FA}/ilk-etiket`, {});
  await ok("FB2 etiketi basildi", kalite, "POST", `/birimler/${FB2}/ilk-etiket`, {});
  ieSatir = (await istek(sef, "GET", "/is-emirleri")).veri.find((x) => x.no === ie);
  esit("Bekleyen etiket 0", ieSatir.bekleyenEtiket, 0);
  const f04 = await ok("F-04 listesi", kalite, "GET", "/kalite/karantinalar");
  const satir = (b) => f04.find((x) => x.barkod === b);
  esit("KR-A bolundu, alt parcalar listede", [satir(KA).durum, satir(KA).altParcalar, satir(KA1).kaynakBarkod], ["BOLUNDU", `${KA1}, ${KA2}`, KA]);
  esit("KR-B yeni etiket = sartli parca, basildi", [satir(KB).yeniBarkod, satir(KB).yeniEtiketKopya], [FB2, 1]);
  esit("KR-C son islem geri alma: karar bos, geri alan dolu", [satir(KC).kararZamani, satir(KC).geriAlanAd, satir(KC).geriAlmaGerekcesi], [null, "Berra Karaman", "Isleme gerek yok"]);
  const kokToplam = f04.filter((x) => x.tip === "KR" && !x.kaynakBarkod && [KA, KB, KC, KD].includes(x.barkod)).reduce((a, x) => a + Number(x.ilkMiktar), 0);
  esit("F-04 ana kayit toplami 18", kokToplam, 18);

  console.log("\n10) Lot dengesi, hikaye, KPI, iz zinciri");
  const L = (await ok("Lot dengesi", sef, "GET", `/lotlar/${fgLot}`)).lot;
  // Giris 300 + 18 = 318; uygun 297 + 2 + 6 = 305; hurda 2 fire + 3 (A-02) + 3 (D) = 8; bekleyen 4 (C); numune 1
  esit("Lot: toplam / uygun / hurda / bekleyen / numune", [L.toplam, L.uygun, L.hurdaToplam, L.karantinaBekleyen, L.numune], [318, 305, 8, 4, 1]);
  esit("Lot: karantina / karantina hurdasi / kesim firesi", [L.karantina, L.karantinaHurda, L.kesimFiresi], [18, 6, 2]);
  esit("Lot dengesi tutuyor", [L.denge.tutuyor, L.denge.fark], [true, 0]);
  const oz = await ok("Urun hikayesi", sef, "GET", `/izlenebilirlik/${fgLot}/ozet`);
  const u = oz.uretimLotlari[0];
  esit("Hikaye dengesi tutuyor", u.denge.tutuyor, true);
  const krCumle = u.cumleler.find((c) => c.includes("karantinaya ayrıldı")) || "";
  esit("Hikaye: KR-A parcalara ayrildi cumlesi", krCumle.includes(`5 m parçalara ayrıldı (${KA1}: 2 m olumlu → ${FA}, ${KA2}: 3 m hurda)`), true);
  esit("Hikaye: KR-B sartli kabul → yeni numara, KR-C bekliyor, KR-D hurda", [krCumle.includes(`6 m şartlı kabul → ${FB2}`), krCumle.includes("4 m kalite kararı bekliyor"), krCumle.includes("3 m hurda")], [true, true, true]);
  esit("Hikaye karantina listesi: ana kayit + gecerli alt parcalar", u.karantina.map((x) => x.barkod).sort(), [KA, KA1, KA2, KB, KC, KD].sort());
  const ozFB1 = await ok("Iptal edilen parcanin hikayesi", sef, "GET", `/izlenebilirlik/${FB1}/ozet`);
  esit("Iptal parca: simdi + adimlar", [ozFB1.odak.simdi, ozFB1.odak.adimlar.some((a) => a.metin.includes(`${KB} için verilen karar geri alındı`))], ["İptal edildi: karantina kararı geri alındı, etiketi geçersiz", true]);
  const ozKC = await ok("KR-C hikayesi", sef, "GET", `/izlenebilirlik/${KC}/ozet`);
  esit("KR-C adimlari: hurda, geri alma, eksi hurda", ["Kalite kararı: hurda", "Hurda kaydı geri alındı: 4 m", "Kalite kararı geri alındı (hurda)", "Kalite kararı geri alındı (yeniden işleme)"].every((m) => ozKC.odak.adimlar.some((a) => a.metin === m)), true);
  const gecmis = await ok("F-04 kim ne yapti (KR-B)", kalite, "GET", `/gecmis/KARANTINA/${KB}`);
  esit("Gecmiste geri alma ve iptal edilen FG", [gecmis.some((x) => x.tip === "KARAR_GERI_ALMA"), gecmis.some((x) => x.tip === "IPTAL" && x.barkod === FB1)], [true, true]);
  const kpi = await ok("KPI", sef, "GET", "/panel/kpi");
  const G = Object.fromEntries(kpi.gostergeler.map((x) => [x.ad, x]));
  esit("KPI: karantina 18 m, fire 8 m / uretilen 318 m", [G.karantinaOrani.pay, G.fireOrani.pay, G.fireOrani.payda], [18, 8, 318]);

  console.log("\n11) Ikinci top: metraj karantinasi kararini geri alma");
  await ok("Yeni topun olcumu (kalite)", kalite, "POST", `/is-emirleri/${ie}/proses-olcum`, olc("PROSES"));
  const t2 = (await ok("Top 2: 50 m", op, "POST", `/is-emirleri/${ie}/top-bitir`, { metraj: 50 })).lot.no;
  await ok("Top 2 numune", kalite, "POST", `/lotlar/${t2}/numune`, {});
  const kotu = olc("METRAJ", (k) => Number(k.ustSinir) + 1);
  const k1 = await istek(op, "POST", `/lotlar/${t2}/kesim`, { parcalar: [49], ...kotu });
  esit("Tolerans disi: top karantinada", [k1.durum, (await birim(t2)).durum], [409, "KARANTINA"]);
  await engel("Karari olmayan topta geri alma", "GERI_ALINAMAZ", kalite, "POST", `/kalite/karantina/${t2}/geri-al`, { gerekce: "deneme" });
  await ok("Top 2: tekrar olc ve kes", kalite, "POST", `/kalite/karantina/${t2}/karar`, { karar: "OLUMLU" });
  await ok("Top 2: karari geri al", kalite, "POST", `/kalite/karantina/${t2}/geri-al`, { gerekce: "Olcum aleti arizaliymis" });
  esit("Top 2 tekrar karantinada, lot karantinada", [(await birim(t2)).durum, (await sql("SELECT durum FROM lot WHERE no = $1", [t2]))[0].durum], ["KARANTINA", "KARANTINA"]);
  await ok("Top 2 hurda", kalite, "POST", `/kalite/karantina/${t2}/karar`, { karar: "HURDA", not: "Cap tutmuyor" });
  await ok("Top 2 hurda geri al", kalite, "POST", `/kalite/karantina/${t2}/geri-al`, { gerekce: "Musteri sartli kabul edecek" });
  esit("Top 2: 49 m geri geldi", await durumMiktar(t2), ["KARANTINA", 49]);
  await ok("Top 2 sartli kabul", kalite, "POST", `/kalite/karantina/${t2}/karar`, { karar: "SARTLI_KABUL", not: "Musteri onayi" });
  await ok("Top 2 kesim (sartli: olcum disi kesim durmaz)", op, "POST", `/lotlar/${t2}/kesim`, { parcalar: [49], ...kotu });
  await engel("Kesilen topun karari geri alinir", "GERI_ALINAMAZ", kalite, "POST", `/kalite/karantina/${t2}/geri-al`, { gerekce: "deneme" });
  const L2 = (await ok("Top 2 dengesi", sef, "GET", `/lotlar/${t2}`)).lot;
  esit("Top 2: 50 = numune 1 + kalite bekleyen 49, hurda 0", [L2.toplam, L2.numune, L2.kaliteBekleyen, L2.hurdaToplam, L2.topHurda, L2.denge.tutuyor], [50, 1, 49, 0, 0, true]);

  const dogrula = await ok("Degisiklik izi zinciri", kalite, "GET", "/panel/iz-dogrula");
  esit("Zincir saglam", dogrula.saglam, true);

  console.log(`\nSonuc: ${gecen} basarili, ${kalan} basarisiz`);
  await db.end();
  process.exit(kalan ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
