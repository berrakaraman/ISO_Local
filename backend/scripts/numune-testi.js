// Sahit numune boyu testi (21 Aralik 2026): numunenin boyunu kesen kisi yazar.
// Kayit YAZAR: yalnizca BOS bir test veritabaninda calistirin (gercek sunucuda CALISTIRMAYIN).
//   npm run db:reset   (sonra API'yi baslatin)
//   node scripts/numune-testi.js
//
// Senaryo (ekrandaki FG-2612-0002'ye benzer): OR03'te makine basinda 5 m karantina + 5 m top = 10 m.
//   Top 5 m: 5 / 6 / 0 / -1 / "abc" / 0,0001 m numune reddedilir; "0,8" kabul edilir -> top 4,2 m.
//   Kesim 4,2 m -> son kontrol serbest. Denge: giris 5 + 5 = 10 = numune 0,8 + uygun 4,2 + karar bekleyen 5.
//   Ikinci top 20 m: boy gonderilmez -> eski davranis 1 m (demo ve eski testler icin).
//   Ucuncu top 12 m: operator 1,2345 m yazar -> 1,235 m (1 mm hassasiyet).
//   Urun tanimi: numune_boyu kolonu yok; Tanimlar listesinde numuneBoyu yok; gonderilirse yok sayilir.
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
const numuneOlayi = async (nm) =>
  (await sql("SELECT o.miktar, o.veri FROM olay o JOIN birim b ON b.id = o.birim_id WHERE b.barkod = $1 AND o.tip = 'NUMUNE'", [nm]))[0];

async function main() {
  console.log(`\nAPI: ${API}\n`);
  if ((await istek(null, "GET", "/saglik")).durum !== 200) {
    console.log("API'ye ulasilamadi. Once API'yi baslatin.");
    process.exit(1);
  }

  console.log("1) Urun tanimi: numune boyu alani kalkti");
  const giris = async (k, s) => (await ok(`${k} giris`, null, "POST", "/auth/giris", { kullaniciAdi: k, sifre: s })).token;
  const depo = await giris("ayse", "Ayse.1234");
  const kalite = await giris("berra", "Berra.1234");
  const sef = await giris("mehmet", "Mehmet.1234");
  const op = await giris("ahmet", "Ahmet.1234");
  const kolon = await sql("SELECT 1 FROM information_schema.columns WHERE table_name = 'urun' AND column_name = 'numune_boyu'");
  esit("Veritabaninda urun.numune_boyu kolonu yok", kolon.length, 0);
  const goc = await sql("SELECT 1 FROM _migration WHERE ad = '015_numune_boyu_kaldir.sql'");
  esit("Migrasyon 015 kayitli", goc.length, 1);
  const t = await ok("Tanimlar", depo, "GET", "/tanimlar");
  const urun = t.urunler.find((x) => x.kod === "KTS-PET-010");
  esit("Tanimlar listesinde numuneBoyu yok", Object.keys(urun).includes("numuneBoyu"), false);
  esit("Kesim boyu yerinde (100)", Number(urun.kesimBoyu), 100);
  // Eski bir sekme numuneBoyu gonderse bile urun kaydi bozulmaz (alan yok sayilir). berra yonetici.
  const yeni = await istek(kalite, "POST", "/tanimlar/urunler", { kod: "TST-NM-01", ad: "Numune test urunu", olcuBirimi: "m", kesimBoyu: 10, numuneBoyu: 2 });
  esit("numuneBoyu gonderilen urun yine de kaydedildi", yeni.durum, 201);
  const kayit = (await sql("SELECT kod, kesim_boyu FROM urun WHERE kod = 'TST-NM-01'"))[0];
  esit("Kayit: kod / kesim boyu", kayit ? [kayit.kod, Number(kayit.kesim_boyu)] : null, ["TST-NM-01", 10]);

  console.log("\n2) Hazirlik: mal kabul, is emri, ilk parca, 5 m karantina, 5 m top");
  const pet = t.malzemeler.find((x) => x.kod === "PET-025");
  const or3 = t.makineler.find((x) => x.kod === "OR03");
  const kar = (asama) => t.karakteristikler.filter((x) => x.urunId === urun.id && x.asama === asama);
  const olc = (asama, f = (k) => k.nominal) => ({ olcumler: kar(asama).map((k) => ({ karakteristikId: k.id, deger: f(k) })) });
  const kaliteKisi = (await ok("Kalite kisileri", depo, "GET", "/onaylar/kisiler?rol=KALITE")).find((x) => x.roller.includes("KALITE"));
  const kabul = await ok("Mal kabul 2 x 25 kg", depo, "POST", "/hammadde/kabul", {
    malzemeId: pet.id, tedarikciId: t.tedarikciler[0].id, tedarikciLot: "TF-NM-01", ambalajlar: [25, 25], atananId: kaliteKisi.id,
  });
  await ok("Giris kontrolu kabul", kalite, "POST", `/hammadde/lotlar/${kabul.lot.no}/kontrol`, { karar: "KABUL" });
  const ie1 = await ok("Is emri OR03 100 m", sef, "POST", "/is-emirleri", { urunId: urun.id, makineId: or3.id, hedefMiktar: 100, atananId: kaliteKisi.id });
  const ie = ie1.isEmri.no;
  await ok("Is emri onayi", kalite, "POST", `/onaylar/${ie1.onay.id}/karar`, { durum: "ONAYLANDI" });
  await ok("Baslat", op, "POST", `/is-emirleri/${ie}/baslat`);
  for (const b of kabul.birimler) await ok(`${b.barkod} makineye`, op, "POST", `/is-emirleri/${ie}/bagla`, { barkod: b.barkod });
  await ok("Ilk parca uygun", kalite, "POST", `/is-emirleri/${ie}/ilk-parca`, olc("ILK_PARCA"));
  const KR = (await ok("Makine basinda karantina 5 m", op, "POST", `/is-emirleri/${ie}/karantina`, { hataKodu: "H-03", miktar: 5 })).karantina.barkod;
  const top1 = await ok("Topu bitir 5 m", op, "POST", `/is-emirleri/${ie}/top-bitir`, { metraj: 5 });
  const L1 = top1.lot.no;

  console.log("\n3) Yanlis boylar reddedilir, top degismez");
  const yol = `/lotlar/${L1}/numune`;
  await engel("Topun tamami (5 m)", "YETERSIZ_MIKTAR", op, "POST", yol, { boy: 5 });
  await engel("Toptan uzun (6 m)", "YETERSIZ_MIKTAR", op, "POST", yol, { boy: 6 });
  await engel("Sifir", "GECERSIZ_ISTEK", op, "POST", yol, { boy: 0 });
  await engel("Eksi (-1)", "GECERSIZ_ISTEK", op, "POST", yol, { boy: -1 });
  await engel("Yazi (abc)", "GECERSIZ_ISTEK", op, "POST", yol, { boy: "abc" });
  await engel("1 mm'den kisa (0,0001)", "GECERSIZ_ISTEK", op, "POST", yol, { boy: "0,0001" });
  esit("Top hala 5 m, kesim bekliyor", await durumMiktar(L1), ["KESIM_BEKLIYOR", 5]);
  esit("Numune kaydi olusmadi", await birim(`NM-${L1}`), undefined);
  await engel("Numunesiz kesim", "NUMUNE_YOK", op, "POST", `/lotlar/${L1}/kesim`, { parcalar: [4], ...olc("METRAJ") });
  const depoYetki = await istek(depo, "POST", yol, { boy: 1 });
  esit("Depo numune alamaz (yetki)", depoYetki.durum, 403);

  console.log("\n4) Operator 0,8 m yazar");
  const nm = await ok("Numune 0,8 m (virgullu yazi)", op, "POST", yol, { boy: "0,8", arsivYeri: "YR-NUM-01" });
  const NM = nm.numune?.barkod;
  esit("Numune barkodu", NM, `NM-${L1}`);
  esit("Cevap: numune miktari / topta kalan", [Number(nm.numune?.miktar), Number(nm.topKalan)], [0.8, 4.2]);
  esit("Numune kaydi: arsivde 0,8 m", await durumMiktar(NM), ["ARSIVDE", 0.8]);
  esit("Numune ilk miktari 0,8", Number((await birim(NM)).ilk_miktar), 0.8);
  esit("Top: 5 - 0,8 = 4,2 m", await durumMiktar(L1), ["KESIM_BEKLIYOR", 4.2]);
  const ol1 = await numuneOlayi(NM);
  esit("Olay gunlugu: miktar / topKalan / boyu kisi yazdi", [Number(ol1.miktar), ol1.veri.topKalan, ol1.veri.boyGirildi], [0.8, 4.2, true]);
  const bag = await sql("SELECT bb.miktar FROM birim_bagi bb JOIN birim n ON n.id = bb.hedef_id WHERE n.barkod = $1 AND bb.tip = 'NUMUNE'", [NM]);
  esit("Soy agaci bagi: top -> numune 0,8", bag.map((x) => Number(x.miktar)), [0.8]);
  await engel("Ayni toptan ikinci numune", "ZATEN_VAR", kalite, "POST", yol, { boy: 0.5 });

  console.log("\n5) Bagli ekranlar ayni sayiyi gosterir");
  const lot1 = (await ok("Lot ayrintisi", sef, "GET", `/lotlar/${L1}`)).lot;
  esit("Lot: numune / kesilmemis / top metraji", [Number(lot1.numune), Number(lot1.kesilmemis), Number(lot1.topMetraji)], [0.8, 4.2, 5]);
  esit("Denge: giris 10 = dagilim 10, tutuyor", [lot1.denge.toplam, lot1.denge.dagilimToplam, lot1.denge.tutuyor], [10, 10, true]);
  const liste = (await ok("Lot listesi", sef, "GET", "/lotlar")).find((x) => x.no === L1);
  esit("Listede numune 0,8", Number(liste.numune), 0.8);
  const arsiv = (await ok("Numune arsivi", kalite, "GET", "/kalite/numuneler")).find((x) => x.barkod === NM);
  esit("Numune arsivinde 0,8 m", arsiv ? Number(arsiv.miktar ?? arsiv.ilkMiktar) : null, 0.8);
  const oz = await ok("Urun hikayesi (top)", kalite, "GET", `/izlenebilirlik/${L1}/ozet`);
  esit("Hikayede 'Sahit numune alindi: 0,8 m'", /Şahit numune alındı: 0,8 m/.test(JSON.stringify(oz)), true);
  const ozNm = await ok("Urun hikayesi (numune)", kalite, "GET", `/izlenebilirlik/${NM}/ozet`);
  esit("Numunenin hikayesinde 0,8", /0,8/.test(JSON.stringify(ozNm)), true);
  const agac = await ok("Soy agaci (numune)", kalite, "GET", `/izlenebilirlik/${NM}`);
  esit("Soy agacinda top ve numune", [agac.dugumler.some((x) => x.barkod === L1), agac.dugumler.some((x) => x.barkod === NM)], [true, true]);
  const et = await ok("Numune etiketi", op, "GET", `/birimler/${NM}/etiket`);
  esit("Etiket barkodu numune", et.barkod, NM);

  console.log("\n6) Kesim ve son kontrol: hesap 4,2 m uzerinden");
  const kes = await ok("Kesim 4,2 m", op, "POST", `/lotlar/${L1}/kesim`, { parcalar: [4.2], ...olc("METRAJ") });
  esit("Kesim hesabi: top / parca / fire", [kes.hesap?.topMetre, kes.hesap?.parcaToplam, kes.hesap?.fire], [4.2, 4.2, 0]);
  await ok("Son kontrol serbest", kalite, "POST", "/kalite/son-kontrol", { lotNo: L1, karar: "SERBEST" });
  const lot1b = (await ok("Lot ayrintisi (kesimden sonra)", sef, "GET", `/lotlar/${L1}`)).lot;
  const dg = lot1b.denge.dagilim;
  esit("Dagilim: numune / uygun / karar bekleyen / kesilmemis", [dg.numune, dg.uygun, dg.karantinaBekleyen, dg.kesilmemis], [0.8, 4.2, 5, 0]);
  esit("0,8 + 4,2 + 5 = 10 = giris, tutuyor", [lot1b.denge.dagilimToplam, lot1b.denge.toplam, lot1b.denge.tutuyor], [10, 10, true]);
  esit("Karantina parcasina dokunulmadi", await durumMiktar(KR), ["KARAR_BEKLIYOR", 5]);

  console.log("\n7) Boy gonderilmezse eski davranis: 1 m");
  await ok("Yeni topun olcumu (kalite)", kalite, "POST", `/is-emirleri/${ie}/proses-olcum`, olc("PROSES"));
  const top2 = await ok("Ikinci top 20 m", op, "POST", `/is-emirleri/${ie}/top-bitir`, { metraj: 20 });
  const L2 = top2.lot.no;
  const nm2 = await ok("Numune, boy yok", kalite, "POST", `/lotlar/${L2}/numune`, {});
  esit("1 m alindi, top 19 m", [Number(nm2.numune?.miktar), Number(nm2.topKalan)], [1, 19]);
  const ol2 = await numuneOlayi(`NM-${L2}`);
  esit("Olay gunlugu: boyu kisi yazmadi", ol2.veri.boyGirildi, false);

  console.log("\n8) Hassasiyet: 1 mm");
  await ok("Yeni topun olcumu (kalite)", kalite, "POST", `/is-emirleri/${ie}/proses-olcum`, olc("PROSES"));
  const top3 = await ok("Ucuncu top 12 m", op, "POST", `/is-emirleri/${ie}/top-bitir`, { metraj: 12 });
  const L3 = top3.lot.no;
  const nm3 = await ok("Numune 1,2345 m", op, "POST", `/lotlar/${L3}/numune`, { boy: "1,2345" });
  esit("1,235 m alindi, top 10,765 m", [Number(nm3.numune?.miktar), Number(nm3.topKalan)], [1.235, 10.765]);
  const lot3 = (await ok("Lot 3", sef, "GET", `/lotlar/${L3}`)).lot;
  esit("Lot 3 dengesi: 12 = 1,235 + 10,765", [lot3.denge.toplam, lot3.denge.dagilimToplam, lot3.denge.tutuyor], [12, 12, true]);

  console.log("\n9) Hammadde bakiye karti ve Bugun");
  const bk = await ok("Hammadde bakiye karti", kalite, "GET", `/hammadde/lotlar/${kabul.lot.no}/bakiye`);
  const ur = JSON.stringify(bk);
  const satirlar = [L1, L2, L3].map((no) => {
    const m = ur.match(new RegExp(`"lotNo":"${no}"[^}]*?"numuneMetre":([0-9.]+)`));
    return m ? Number(m[1]) : null;
  });
  esit("Bakiye kartinda toplarin numune metresi", satirlar, [0.8, 1, 1.235]);
  esit("Bakiye kartinda butun toplarin dengesi tutuyor", (ur.match(/"dengeTutuyor":false/g) || []).length, 0);
  await ok("Bugun sayfasi ozeti aciliyor", sef, "GET", "/panel/ozet");
  await ok("Is emri ayrintisi aciliyor", sef, "GET", `/is-emirleri/${ie}`);

  console.log(`\nSonuc: ${gecen} basarili, ${kalan} basarisiz`);
  await db.end();
  process.exit(kalan ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await db.end().catch(() => {});
  process.exit(1);
});
