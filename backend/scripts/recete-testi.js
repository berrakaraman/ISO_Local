// Recete testi (17 Aralik 2026, Tanimlar Paket B): surumlu, cok hammaddeli recete, fire payi, is emrinin kendi recetesi.
// Kayit YAZAR: yalnizca BOS bir test veritabaninda calistirin (gercek sunucuda CALISTIRMAYIN).
//   npm run db:reset   (sonra API'yi baslatin)
//   node scripts/recete-testi.js
//
// Senaryo (spiral PS-PA6-012, seed: Rev 1 = PA6 45 + MB 1 g/m):
//   IE-A acilir (Rev 1 kopyalanir). Sonra Rev 2 = PA6 44 + MB 1 + PET 2 g/m (3 hammadde), fire %3.
//   IE-A eski recetesiyle kalir; IE-B Rev 2 ile acilir: ihtiyac 200 m -> PA6 8,8 x 1,03 = 9,06 kg ...
//   IE-B uretilir: PA6 8,8 + MB 0,2 + PET 0,4 kg -> her biri 200 m -> beklenen 200, uretilen 200, fark 0.
//   Rev 3: PET cikarilir (receteden hammadde cikarma). Yuzdeyle giris, ozel recete, onay sifirlama.
const API = process.env.API || "http://localhost:5001/api";
const { pool: db } = require("../src/config/db");
const tv = require("../src/services/terminal-veri");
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
const satirlar = (kalemler) => kalemler.map((k) => [k.malzemeKod || k.kod, Number(k.gramMetre)]);

async function main() {
  console.log(`\nAPI: ${API}\n`);
  if ((await istek(null, "GET", "/saglik")).durum !== 200) {
    console.log("API'ye ulasilamadi. Once API'yi baslatin.");
    process.exit(1);
  }
  const giris = async (k, s) => (await ok(`${k} giris`, null, "POST", "/auth/giris", { kullaniciAdi: k, sifre: s })).token;
  const admin = await giris("berra", "Berra.1234");
  const sef = await giris("mehmet", "Mehmet.1234");
  const depo = await giris("ayse", "Ayse.1234");
  const op = await giris("ahmet", "Ahmet.1234");
  const t = await ok("Tanimlar", admin, "GET", "/tanimlar");
  const m = (kod) => t.malzemeler.find((x) => x.kod === kod);
  const [pet, pa6, mb] = [m("PET-025"), m("PA6-GR"), m("MB-SYH")];
  const kts = t.urunler.find((x) => x.kod === "KTS-PET-010");
  const ps = t.urunler.find((x) => x.kod === "PS-PA6-012");
  const ex1 = t.makineler.find((x) => x.kod === "EX01");
  const or3 = t.makineler.find((x) => x.kod === "OR03");
  const kaliteKisi = (await ok("Kalite kisileri", depo, "GET", "/onaylar/kisiler?rol=KALITE")).find((x) => x.roller.includes("KALITE"));
  const onayla = (ad, id) => ok(ad, admin, "POST", `/onaylar/${id}/karar`, { durum: "ONAYLANDI" });

  console.log("\n1) Tasinan receteler (Rev 1) ve formlardaki liste");
  const liste = await ok("Receteler listesi", sef, "GET", "/tanimlar/receteler");
  const lk = (u) => liste.find((x) => x.urun.id === u.id);
  esit("KTS Rev 1: PET 80", [lk(kts).gecerli.surumNo, satirlar(lk(kts).gecerli.kalemler)], [1, [["PET-025", 80]]]);
  esit("Spiral Rev 1: PA6 45 + MB 1 (iki hammadde)", [lk(ps).gecerli.surumNo, satirlar(lk(ps).gecerli.kalemler)], [1, [["PA6-GR", 45], ["MB-SYH", 1]]]);
  esit("Tanimlar.receteler gecerli satirlar (3)", t.receteler.length, 3);
  await engel("Eski genel recete ucu kalkti", "BULUNAMADI", admin, "POST", "/tanimlar/receteler", { urunId: kts.id, malzemeId: pa6.id, gramMetre: 1 });

  console.log("\n2) Recete kaydi: yetki ve dogrulama");
  const yol = `/tanimlar/receteler/${ps.id}`;
  const rev2 = { kalemler: [{ malzemeId: pa6.id, gramMetre: 44 }, { malzemeId: mb.id, gramMetre: "1" }, { malzemeId: pet.id, gramMetre: "2" }], fireYuzde: 3, gerekce: "Yeni karisim denemesi" };
  await engel("Sef recete degistirir", "YETKI_YOK", sef, "POST", yol, rev2);
  await engel("Bos recete", "GECERSIZ_ISTEK", admin, "POST", yol, { kalemler: [], gerekce: "x x x" });
  await engel("Ayni hammadde iki kez", "GECERSIZ_ISTEK", admin, "POST", yol, { kalemler: [{ malzemeId: pa6.id, gramMetre: 1 }, { malzemeId: pa6.id, gramMetre: 2 }], gerekce: "deneme" });
  await engel("Gram sifir", "GECERSIZ_ISTEK", admin, "POST", yol, { kalemler: [{ malzemeId: pa6.id, gramMetre: 0 }], gerekce: "deneme" });
  await engel("Fire %100", "GECERSIZ_ISTEK", admin, "POST", yol, { ...rev2, fireYuzde: 100 });
  await engel("Degisiklikte gerekce yok", "GECERSIZ_ISTEK", admin, "POST", yol, { ...rev2, gerekce: "" });
  await engel("Ayni recete tekrar (degisiklik yok)", "GECERSIZ_ISTEK", admin, "POST", yol, { kalemler: [{ malzemeId: pa6.id, gramMetre: 45 }, { malzemeId: mb.id, gramMetre: 1 }], gerekce: "ayni" });
  await engel("Yuzdeler toplami 99", "ORAN_TUTMUYOR", admin, "POST", yol, {
    giris: "YUZDE", toplamGram: 46, kalemler: [{ malzemeId: pa6.id, oranYuzde: 98 }, { malzemeId: mb.id, oranYuzde: 1 }], gerekce: "deneme",
  });
  await engel("Yuzdeyle giriste toplam yok", "GECERSIZ_ISTEK", admin, "POST", yol, { giris: "YUZDE", kalemler: [{ malzemeId: pa6.id, oranYuzde: 100 }], gerekce: "deneme" });
  const pasifM = await ok("Deneme hammaddesi", admin, "POST", "/tanimlar/malzemeler", { kod: "TST-PSF", ad: "Pasif deneme" });
  await ok("Deneme hammaddesi pasife", admin, "PATCH", `/tanimlar/malzemeler/${pasifM.id}`, { aktif: false, gerekce: "deneme" });
  await engel("Pasif hammadde receteye", "GECERSIZ_ISTEK", admin, "POST", yol, { kalemler: [{ malzemeId: pasifM.id, gramMetre: 1 }], gerekce: "deneme" });
  esit("Engellenen denemeler surum acmadi", (await sql("SELECT count(*)::int AS n FROM recete_surum WHERE urun_id = $1", [ps.id]))[0].n, 1);

  console.log("\n3) Rev 1 ile acilan is emri (IE-A), sonra Rev 2");
  const ieA = await ok("IE-A spiral 100 m (Rev 1)", sef, "POST", "/is-emirleri", { urunId: ps.id, makineId: ex1.id, hedefMiktar: 100, atananId: kaliteKisi.id });
  esit("IE-A ihtiyac: PA6 4,5 + MB 0,1 kg (fire yok)", ieA.hammaddeIhtiyaci.map((x) => [x.kod, x.ihtiyacKg]), [["PA6-GR", 4.5], ["MB-SYH", 0.1]]);
  esit("IE-A standart recete Rev 1", [ieA.recete.ozel, ieA.recete.surumNo], [false, 1]);
  const r2 = await ok("Rev 2: PA6 44 + MB 1 + PET 2, fire %3", admin, "POST", yol, rev2);
  esit("Rev 2 cevabi: surum 2, acik is emri IE-A", [r2.surum.surumNo, r2.acikIsEmirleri], [2, [ieA.isEmri.no]]);
  const gecmis = await ok("Spiral recete gecmisi", sef, "GET", yol);
  esit("Gecmis: Rev 2 gecerli, Rev 1 duruyor", gecmis.surumler.map((x) => [x.surumNo, x.gecerli, x.kalemler.length]), [[2, true, 3], [1, false, 2]]);
  esit("Rev 1'i kullanan is emri sayisi 1", gecmis.surumler[1].isEmriSayisi, 1);
  const dA = await ok("IE-A detay", sef, "GET", `/is-emirleri/${ieA.isEmri.no}`);
  esit("IE-A recetesi DEGISMEDI (PA6 45 + MB 1)", satirlar(dA.recete), [["PA6-GR", 45], ["MB-SYH", 1]]);

  console.log("\n4) Rev 2 ile is emri (IE-B): uc hammadde, fire payi");
  const ieB = await ok("IE-B spiral 200 m (Rev 2)", sef, "POST", "/is-emirleri", { urunId: ps.id, makineId: ex1.id, hedefMiktar: 200, atananId: kaliteKisi.id });
  // net: 200 x 44 / 1000 = 8,8; 200 x 1 / 1000 = 0,2; 200 x 2 / 1000 = 0,4.  x 1,03 -> 9,064 / 0,206 / 0,412
  esit("IE-B ihtiyac (fire %3): PA6 9,06 / MB 0,21 / PET 0,41", ieB.hammaddeIhtiyaci.map((x) => [x.kod, x.netKg, x.ihtiyacKg]), [
    ["PA6-GR", 8.8, 9.06], ["MB-SYH", 0.2, 0.21], ["PET-025", 0.4, 0.41],
  ]);
  esit("IE-B: Rev 2, fire 3, ozel degil", [ieB.recete.surumNo, ieB.recete.fireYuzde, ieB.recete.ozel], [2, 3, false]);
  const ieBNo = ieB.isEmri.no;
  const F = (await sql("SELECT firma_id FROM is_emri WHERE no = $1", [ieBNo]))[0].firma_id;
  const tm = await tv.malzeme(db, await tv.isEmriBul(db, F, ieBNo), {});
  esit("El terminali gereken kg: (8,8 + 0,2 + 0,4) x 1,03 = 9,7", tm.gereken, 9.7);
  const ak = await tv.akis(db, await tv.isEmriBul(db, F, ieBNo));
  esit("El terminali hammadde adimi 3 malzeme bekler", ak.find((a) => a.kod === "hammadde").beklenen, 3);

  console.log("\n5) Bobin baglama: is emrinin kendi recetesine gore");
  const kabul = async (mal, kg, lot) => {
    const k = await ok(`${mal.kod} kabul ${kg} kg`, depo, "POST", "/hammadde/kabul", { malzemeId: mal.id, tedarikciId: t.tedarikciler[0].id, tedarikciLot: lot, ambalajlar: [kg], atananId: kaliteKisi.id });
    await ok(`${mal.kod} giris kontrolu`, admin, "POST", `/hammadde/lotlar/${k.lot.no}/kontrol`, { karar: "KABUL" });
    return k.birimler[0].barkod;
  };
  const bPa6 = await kabul(pa6, 20, "RC-1");
  const bMb = await kabul(mb, 1, "RC-2");
  const bPet = await kabul(pet, 25, "RC-3");
  await onayla("IE-A onayi", ieA.onay.id);
  await ok("IE-A baslat", op, "POST", `/is-emirleri/${ieA.isEmri.no}/baslat`);
  await engel("IE-A'ya PET (Rev 1'de yok)", "RECETE_DISI", op, "POST", `/is-emirleri/${ieA.isEmri.no}/bagla`, { barkod: bPet });
  await ok("IE-A iptal edilemez (basladi) -> duraklat", op, "POST", `/is-emirleri/${ieA.isEmri.no}/duraklat`, { gerekce: "Test" });
  await onayla("IE-B onayi", ieB.onay.id);
  // EX01 tek is: IE-A durakli oldugu icin IE-B baslamaz; IE-A'yi bitir
  await ok("IE-A bitir (uretim yok)", op, "POST", `/is-emirleri/${ieA.isEmri.no}/bitir`, { iadeler: [] });
  await ok("IE-B baslat", op, "POST", `/is-emirleri/${ieBNo}/baslat`);
  for (const b of [bPa6, bMb, bPet]) await ok(`IE-B'ye ${b}`, op, "POST", `/is-emirleri/${ieBNo}/bagla`, { barkod: b });
  const karPs = t.karakteristikler.filter((x) => x.urunId === ps.id && x.asama === "ILK_PARCA");
  await ok("Ilk parca", admin, "POST", `/is-emirleri/${ieBNo}/ilk-parca`, { olcumler: karPs.map((k) => ({ karakteristikId: k.id, deger: k.nominal })) });
  await engel("Basladiktan sonra recete degisir", "YANLIS_DURUM", sef, "PATCH", `/is-emirleri/${ieBNo}`, {
    recete: { kalemler: [{ malzemeId: pa6.id, gramMetre: 45 }], gerekce: "deneme deneme" },
  });
  const top = await ok("Top 200 m", op, "POST", `/is-emirleri/${ieBNo}/top-bitir`, { metraj: 200, agirlik: 9.4 });
  // agirlik kontrolu: 200 x (44+1+2) / 1000 = 9,4 kg -> uyari yok
  esit("Agirlik 9,4 kg = 200 m x 47 g/m: uyari yok", top.uyari, null);

  console.log("\n6) Miktar dengesi: uc hammadde, fire dengeyi etkilemez");
  // Tuketim: PA6 20 - 11,2 = 8,8 kg; MB 1 - 0,8 = 0,2 kg; PET 25 - 24,6 = 0,4 kg
  const bitir = await ok("IE-B bitir (iadeler)", op, "POST", `/is-emirleri/${ieBNo}/bitir`, {
    iadeler: [{ barkod: bPa6, kalanMiktar: 11.2 }, { barkod: bMb, kalanMiktar: 0.8 }, { barkod: bPet, kalanMiktar: 24.6 }],
  });
  const dk = (kod) => bitir.denge.kalemler.find((x) => x.malzeme === kod);
  esit("PA6 8,8 kg / 44 = 200 m; MB 0,2 / 1 = 200; PET 0,4 / 2 = 200", [dk("PA6-GR").beklenenMetraj, dk("MB-SYH").beklenenMetraj, dk("PET-025").beklenenMetraj], [200, 200, 200]);
  esit("Beklenen 200, uretilen 200, fark 0, tamamlandi", [bitir.denge.beklenenMetraj, bitir.denge.uretilenToplam, bitir.denge.fark, bitir.durum], [200, 200, 0, "TAMAMLANDI"]);
  const bak = (await ok("PET lot bakiyesi", admin, "GET", `/hammadde/lotlar/${bPet.split("-").slice(0, 3).join("-")}/bakiye`)).bakiye;
  esit("PET lotu: giris 25 = tuketilen 0,4 + depoda 24,6, denge tutuyor", [bak.giris, bak.tuketilen, bak.kontrol.tutuyor], [25, 0.4, true]);

  console.log("\n7) Ozel recete (bu ise ozel) ve onay sifirlama");
  await engel("Standarttan farkli, gerekcesiz", "GECERSIZ_ISTEK", sef, "POST", "/is-emirleri", {
    urunId: ps.id, makineId: ex1.id, hedefMiktar: 100, atananId: kaliteKisi.id, recete: { kalemler: [{ malzemeId: pa6.id, gramMetre: 46 }, { malzemeId: mb.id, gramMetre: 1 }] },
  });
  const ieC = await ok("IE-C ozel recete: PA6 46 + MB 1, fire yok", sef, "POST", "/is-emirleri", {
    urunId: ps.id, makineId: ex1.id, hedefMiktar: 100, atananId: kaliteKisi.id,
    recete: { kalemler: [{ malzemeId: pa6.id, gramMetre: 46 }, { malzemeId: mb.id, gramMetre: 1 }], fireYuzde: null, gerekce: "Musteri daha kalin et istedi" },
  });
  esit("IE-C ozel, ihtiyac PA6 4,6 + MB 0,1", [ieC.recete.ozel, ieC.hammaddeIhtiyaci.map((x) => x.ihtiyacKg)], [true, [4.6, 0.1]]);
  const dC = await ok("IE-C detay", sef, "GET", `/is-emirleri/${ieC.isEmri.no}`);
  esit("IE-C detayinda ozel recete ve gerekce", [dC.receteBilgi.ozel, dC.receteBilgi.gerekce, satirlar(dC.recete)], [true, "Musteri daha kalin et istedi", [["PA6-GR", 46], ["MB-SYH", 1]]]);
  const listeC = (await ok("Is emri listesi", sef, "GET", "/is-emirleri")).find((x) => x.no === ieC.isEmri.no);
  esit("Listede ozel recete isareti", listeC.receteOzel, true);
  await onayla("IE-C onayi", ieC.onay.id);
  const pC = await ok("IE-C standarda dondur (Rev 2)", sef, "PATCH", `/is-emirleri/${ieC.isEmri.no}`, {
    recete: { kalemler: [{ malzemeId: pa6.id, gramMetre: 44 }, { malzemeId: mb.id, gramMetre: 1 }, { malzemeId: pet.id, gramMetre: 2 }], fireYuzde: 3 },
  });
  esit("Recete degisti -> onay sifirlandi, artik ozel degil", [pC.onaySifirlandi, pC.receteOzel, pC.fireYuzde], [true, false, 3]);
  const eskiSatir = await sql("SELECT count(*) FILTER (WHERE aktif)::int AS a, count(*) FILTER (WHERE NOT aktif)::int AS p FROM is_emri_recete r JOIN is_emri ie ON ie.id = r.is_emri_id WHERE ie.no = $1", [ieC.isEmri.no]);
  esit("Eski satirlar silinmedi, pasif (3 aktif, 2 pasif)", [eskiSatir[0].a, eskiSatir[0].p], [3, 2]);
  await engel("Ayni recete tekrar gonderilir", "GECERSIZ_ISTEK", sef, "PATCH", `/is-emirleri/${ieC.isEmri.no}`, {
    recete: { kalemler: [{ malzemeId: pa6.id, gramMetre: 44 }, { malzemeId: mb.id, gramMetre: 1 }, { malzemeId: pet.id, gramMetre: 2 }], fireYuzde: 3 },
  });
  const pU = await ok("IE-C urunu KTS'ye cevrilir", sef, "PATCH", `/is-emirleri/${ieC.isEmri.no}`, { urunId: kts.id, makineId: or3.id });
  const dU = await ok("IE-C detay", sef, "GET", `/is-emirleri/${ieC.isEmri.no}`);
  esit("Urun degisince yeni urunun recetesi gelir (PET 80, fire yok)", [satirlar(dU.recete), dU.receteBilgi.fireYuzde, pU.urunId === kts.id], [[["PET-025", 80]], null, true]);

  console.log("\n8) Yuzdeyle giris ve receteden hammadde cikarma");
  const r3 = await ok("Rev 3 yuzdeyle: toplam 46 g/m, PA6 %97,5 + MB %2,5 (PET cikti)", admin, "POST", yol, {
    giris: "YUZDE", toplamGram: 46, kalemler: [{ malzemeId: pa6.id, oranYuzde: 97.5 }, { malzemeId: mb.id, oranYuzde: "2,5" }], gerekce: "PET denemesi bitti",
  });
  // 46 x 97,5 / 100 = 44,85 ; 46 x 2,5 / 100 = 1,15
  esit("Rev 3 gramlar: 44,85 + 1,15, fire yok", [r3.surum.surumNo, r3.kalemler.map((k) => [k.kod, k.gramMetre]), r3.surum.fireYuzde], [3, [["PA6-GR", 44.85], ["MB-SYH", 1.15]], null]);
  const ieD = await ok("IE-D spiral 1000 m (Rev 3)", sef, "POST", "/is-emirleri", { urunId: ps.id, makineId: ex1.id, hedefMiktar: 1000, atananId: kaliteKisi.id });
  esit("IE-D ihtiyac: 44,85 kg + 1,15 kg, PET yok", ieD.hammaddeIhtiyaci.map((x) => [x.kod, x.ihtiyacKg]), [["PA6-GR", 44.85], ["MB-SYH", 1.15]]);
  const tum = await ok("Spiral gecmisi", sef, "GET", yol);
  esit("Uc surum, yalniz Rev 3 gecerli", tum.surumler.map((x) => [x.surumNo, x.gecerli]), [[3, true], [2, false], [1, false]]);

  console.log("\n9) Iz kaydi ve zincir");
  const iz = await sql("SELECT count(*)::int AS n FROM degisiklik_izi WHERE tablo = 'recete_surum'");
  esit("Her recete surumu iz kaydi yazdi (2 + 3. surum = 2)", iz[0].n, 2);
  const dogrula = await ok("Degisiklik izi zinciri", admin, "GET", "/panel/iz-dogrula");
  esit("Zincir saglam", dogrula.saglam, true);

  console.log(`\nSonuc: ${gecen} basarili, ${kalan} basarisiz`);
  await db.end();
  process.exit(kalan ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await db.end().catch(() => {});
  process.exit(1);
});
