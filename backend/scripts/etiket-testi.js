// Etiket testi (18 Aralik 2026): sistemdeki her etiketin icerigi (GET /api/etiketler) ve parca etiketinin
// basim kaydi (POST /api/etiketler/baski). Raf, makine, palet, is emri, sevkiyat, olcum aleti ve durum etiketleri
// (BLOKE / RET / KARANTINA). GET hicbir sey yazmaz; parca etiketinin yeniden baskisi nedensiz yapilamaz.
// Once API calisiyor olmali; bos veritabaninda calistirin: npm run db:reset && node scripts/etiket-testi.js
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
}
function esit(ad, gercek, beklenen) {
  if (JSON.stringify(gercek) === JSON.stringify(beklenen)) tamam(`${ad} = ${JSON.stringify(gercek)}`);
  else hata(ad, `beklenen ${JSON.stringify(beklenen)}, gelen ${JSON.stringify(gercek)}`);
}
const trGun = (g) => g.split("-").reverse().join("."); // 2027-12-18 -> 18.12.2027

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
  const sef = await giris("mehmet", "Mehmet.1234");
  const denetci = await giris("denetci", "Denetci.1234");
  const t = await ok("Tanimlar", depo, "GET", "/tanimlar");
  const pet = t.malzemeler.find((x) => x.kod === "PET-025");
  const ted = t.tedarikciler.find((x) => x.onayDurumu !== "ASKIDA");
  const kaliteKisi = (await istek(depo, "GET", "/onaylar/kisiler?rol=KALITE")).veri.find((x) => x.roller.includes("KALITE"));
  const etiket = async (kod, token = depo) => (await istek(token, "GET", `/etiketler?kodlar=${encodeURIComponent(kod)}`)).veri[0];
  const baskiSayisi = async () => Number((await sql("SELECT count(*) AS n FROM etiket_baskisi"))[0].n);

  console.log("\n2) Raf / depo yeri etiketi (barkod = yer kodu: el terminali tanir)");
  const raf = await etiket("YR-D1-R01");
  esit("Tur, ust yazi, buyuk kod", [raf.tur, raf.etiket.ustYazi, raf.etiket.buyukKod], ["RAF", "RAF", "YR-D1-R01"]);
  esit("QR adresi /b/<kod> ile biter (okuyucu QR'dan kodu cikarir)", raf.qrAdresi.endsWith("/YR-D1-R01"), true);
  esit("Karantina alani ve numune dolabi turu", [(await etiket("YR-KAR")).etiket.ustYazi, (await etiket("YR-NUM-01")).etiket.ustYazi], ["KARANTİNA ALANI", "NUMUNE DOLABI"]);
  esit("Kucuk harf / bosluklu okutma da bulunur", (await etiket(" yr-d1-r02 ")).kod, "YR-D1-R02");

  console.log("\n3) Makine etiketi");
  const m = (await sql("SELECT m.kod, m.ad, mc.ad AS cins FROM makine m JOIN makine_cinsi mc ON mc.id = m.cinsi_id WHERE m.kod = 'OR03'"))[0];
  const me = await etiket("OR03");
  esit("Tur, buyuk kod, ad ve cinsi", [me.tur, me.etiket.buyukKod, me.etiket.satirlar], ["MAKINE", "OR03", [m.ad, `Cinsi: ${m.cins}`]]);
  esit("QR acilinca makine karti", me.hedef, { to: "/uretim", search: { sekme: "makineler", ac: "OR03" } });

  console.log("\n4) Mal kabul: palet ve ambalaj etiketleri");
  const ts = await ok("Teslimat: 1 palette 3 x 25 kg PET", depo, "POST", "/depo/teslimatlar", {
    tedarikciId: ted.id, irsaliyeNo: "IRS-ETK", atananId: kaliteKisi.id,
    kalemler: [{ malzemeId: pet.id, tedarikciLot: "TL-ETK", paketler: [1, 1, 1].map((palet) => ({ miktar: 25, palet, depoYeri: "YR-D1-R01" })) }],
  });
  const k = ts.kalemler[0];
  const L = k.lot.no;
  const P = k.paletler[0].barkod;
  const pe = await etiket(P);
  esit("Palet etiketi: tur, baslik", [pe.tur, pe.etiket.baslik], ["PALET", `PALET · PET-025 ${pet.ad}`]);
  esit("Palet icerigi: 3 paket x 25 kg = 75 kg", pe.etiket.satirlar.find((x) => x.startsWith("İçinde")), "İçinde: 3 paket · 75 kg");
  esit("Palet etiketinde lot ve teslimat", pe.etiket.satirlar[0], `Lot: ${L}   Teslimat: ${ts.teslimat.no}`);
  const lotE = await ok("Lotun butun etiketleri", depo, "GET", `/etiketler/lot/${L}`);
  esit("Once palet, sonra 3 ambalaj", lotE.etiketler.map((x) => x.tur), ["PALET", "BIRIM", "BIRIM", "BIRIM"]);
  esit("Ambalajlar mal kabulde 1 kez basildi (kopya 1)", lotE.etiketler.filter((x) => x.tur === "BIRIM").map((x) => x.kopya), [1, 1, 1]);
  esit("Onay bekleyen ambalajin durum etiketi yok", lotE.etiketler.filter((x) => x.durumEtiketi).length, 0);

  console.log("\n5) Parca etiketi basim kaydi (yeniden baski nedenle)");
  const a1 = k.birimler[0].barkod;
  const once = await baskiSayisi();
  await istek(depo, "GET", `/etiketler?kodlar=${a1},${P},YR-D1-R01,OR03`);
  esit("GET hicbir sey yazmaz", await baskiSayisi(), once);
  await engel("Daha once basilmis ambalaj nedensiz basilir", "NEDEN_GEREKLI", depo, "POST", "/etiketler/baski", { barkodlar: [a1] });
  esit("Engellenen baski yazilmadi", await baskiSayisi(), once);
  const b2 = await ok("Nedenle yeniden baski", depo, "POST", "/etiketler/baski", { barkodlar: [a1], neden: "Etiket yirtildi" });
  esit("Kopya 2", b2.basilan, [{ barkod: a1, kopyaNo: 2 }]);
  const iz = await sql("SELECT e.kopya_no, e.neden FROM etiket_baskisi e JOIN birim b ON b.id = e.birim_id WHERE b.barkod = $1 ORDER BY e.kopya_no", [a1]);
  esit("Basim kaydi: 1 ilk baski, 2 neden", iz.map((x) => [x.kopya_no, x.neden]), [[1, "ILK_BASKI"], [2, "Etiket yirtildi"]]);
  esit("Olay yazildi", (await sql("SELECT aciklama FROM olay o JOIN birim b ON b.id = o.birim_id WHERE b.barkod = $1 AND o.tip = 'ETIKET_BASKISI'", [a1])).map((x) => x.aciklama), ["Kopya 2 - Etiket yirtildi"]);
  esit("Etikette kopya sayisi 2", (await etiket(a1)).kopya, 2);
  await engel("Denetci etiket basim kaydi yazamaz", "YETKI_YOK", denetci, "POST", "/etiketler/baski", { barkodlar: [a1], neden: "deneme" });
  esit("Denetci etiketi gorur (yalnizca okur)", (await etiket("OR03", denetci)).tur, "MAKINE");

  console.log("\n6) Durum etiketleri (uygunsuz urunun isaretlenmesi)");
  await ok("Kalite lotu reddeder", kalite, "POST", `/hammadde/lotlar/${L}/kontrol`, { karar: "RET", not: "Cap 0,29 mm, sertifikayla uyumsuz" });
  const ret = await etiket(k.birimler[1].barkod);
  esit("RET etiketi basligi", ret.durumEtiketi?.baslik, "RET - İADE EDİLECEK");
  esit("RET etiketinde neden (kalitenin notu)", ret.durumEtiketi?.satirlar.some((x) => x.includes("0,29 mm")), true);
  esit("RET etiketinde miktar", ret.durumEtiketi?.satirlar[1], `Lot: ${L}   Miktar: 25 kg`);
  const lotR = await ok("Lotun durum etiketleri", depo, "GET", `/etiketler/lot/${L}`);
  esit("3 ambalajin hepsinde RET etiketi, palette yok", lotR.etiketler.map((x) => x.durumEtiketi?.baslik || null), [null, "RET - İADE EDİLECEK", "RET - İADE EDİLECEK", "RET - İADE EDİLECEK"]);

  const ts2 = await ok("Ikinci teslimat: 2 x 10 kg", depo, "POST", "/depo/teslimatlar", {
    tedarikciId: ted.id, atananId: kaliteKisi.id, kalemler: [{ malzemeId: pet.id, tedarikciLot: "TL-ETK-2", paketler: [{ miktar: 10, depoYeri: "YR-D1-R02" }, { miktar: 10, depoYeri: "YR-D1-R02" }] }],
  });
  const L2 = ts2.kalemler[0].lot.no;
  const [c1, c2] = ts2.kalemler[0].birimler.map((x) => x.barkod);
  await ok("Kalite karantinaya alir", kalite, "POST", `/hammadde/lotlar/${L2}/kontrol`, { karar: "KARANTINA", not: "Ikinci olcum yapilacak" });
  esit("KARANTINA etiketi", (await etiket(c1)).durumEtiketi?.baslik, "KARANTİNA - KULLANMAYIN");
  await ok("Kalite kabul eder (karantinadan cikar)", kalite, "POST", `/hammadde/lotlar/${L2}/kontrol`, { karar: "KABUL" });
  esit("Kabul edilince durum etiketi kalmaz", (await etiket(c1)).durumEtiketi, null);
  await ok("Kalite bir ambalaji bloke eder", kalite, "POST", "/kalite/bloke", { barkodlar: [c2], neden: "Tedarikci uyarisi: parti incelenecek" });
  const bl = (await istek(kalite, "GET", "/kalite/blokeler?acik=1")).veri.find((x) => x.neden.startsWith("Tedarikci uyarisi"));
  const blE = await ok("Blokedeki parcalarin etiketleri", kalite, "GET", `/etiketler/bloke/${bl.id}`);
  esit("Blokede 1 parca, BLOKE etiketi, neden", [blE.etiketler.length, blE.etiketler[0].durumEtiketi?.baslik, blE.etiketler[0].durumEtiketi?.satirlar.some((x) => x.includes("Tedarikci uyarisi"))], [1, "BLOKE - KULLANMAYIN", true]);
  await ok("Bloke kaldirilir", kalite, "POST", `/kalite/bloke/${bl.id}/kaldir`, { gerekce: "Inceleme bitti, sorun yok" });
  esit("Kaldirilan blokenin etiket listesi bos", (await istek(kalite, "GET", `/etiketler/bloke/${bl.id}`)).veri.etiketler.length, 0);

  console.log("\n7) Is emri ve sevkiyat etiketi");
  const urun = t.urunler.find((x) => x.kod === "KTS-PET-010");
  const or3 = t.makineler.find((x) => x.kod === "OR03");
  const ie = (await ok("Sef is emri acar (500 m)", sef, "POST", "/is-emirleri", { urunId: urun.id, makineId: or3.id, hedefMiktar: 500, planlananTarih: "2026-12-21", siparisNo: "S-ETK", atananId: kaliteKisi.id })).isEmri;
  const iee = await etiket(ie.no);
  esit("Is emri etiketi: tur, baslik", [iee.tur, iee.etiket.baslik], ["IS_EMRI", "İŞ EMRİ · OR03"]);
  esit("Is emri etiketi: urun, hedef ve plan", iee.etiket.satirlar.slice(0, 2), [`KTS-PET-010 ${urun.ad}`, "Hedef: 500 m   Plan: 21.12.2026"]);
  esit("Stok icin, siparis no", iee.etiket.satirlar[2], "Müşteri: Stok için   Sipariş: S-ETK");
  const musteri = t.musteriler[0];
  const sv = await ok("Depo sevkiyat acar", depo, "POST", "/sevkiyat", { musteriId: musteri.id, siparisNo: "S-SV", atananId: kaliteKisi.id });
  const sve = await etiket(sv.no);
  esit("Sevkiyat etiketi: tur, baslik, bos sevkiyat", [sve.tur, sve.etiket.baslik, sve.etiket.satirlar[1]], ["SEVKIYAT", `SEVKİYAT · ${musteri.unvan}`, "0 parça · 0 "]);

  console.log("\n8) Olcum aleti (kalibrasyon) etiketi");
  const k1 = await etiket("KMP-01");
  const k2 = await etiket("KMP-02");
  esit("Gecerli alet: OLCUM ALETI, gecmis alet: KULLANIM DISI (siyah bant)", [k1.etiket.ustYazi, k1.etiket.vurgulu, k2.etiket.ustYazi, k2.etiket.vurgulu], ["ÖLÇÜM ALETİ", false, "KULLANIM DIŞI", true]);
  await ok("Yeni alet KMP-07 (6 ay)", kalite, "POST", "/kys/aletler", { kod: "KMP-07", ad: "Dijital kumpas", periyotAy: 6 });
  esit("Kalibrasyonu olmayan yeni alet KULLANIM DISI", (await etiket("KMP-07")).etiket.ustYazi, "KULLANIM DIŞI");
  const bugun = (await sql("SELECT to_char((now() AT TIME ZONE 'Europe/Istanbul')::date, 'YYYY-MM-DD') AS g"))[0].g;
  const sonraki = (await sql("SELECT to_char($1::date + interval '6 months', 'YYYY-MM-DD') AS g", [bugun]))[0].g;
  await ok("KMP-07 kalibrasyon uygun (bugun)", kalite, "POST", "/kys/aletler/KMP-07/kalibrasyon", { tarih: bugun, sonuc: "UYGUN" });
  const k7 = await etiket("KMP-07");
  esit("Kalibrasyondan sonra: OLCUM ALETI, tarihler (bugun + 6 ay)", [k7.etiket.ustYazi, k7.etiket.satirlar[1]], ["ÖLÇÜM ALETİ", `Kalibrasyon: ${trGun(bugun)}   Sonraki: ${trGun(sonraki)}`]);

  console.log("\n9) Gecersiz istekler");
  const once9 = await baskiSayisi();
  esit("Olmayan kod: hata, etiket yok", (await etiket("YOK-123"))?.hata, "Bu numaranın etiketi yok: YOK-123");
  await engel("Kodsuz istek", "GECERSIZ_ISTEK", depo, "GET", "/etiketler");
  await engel("500'den fazla kod", "GECERSIZ_ISTEK", depo, "GET", `/etiketler?kodlar=${Array.from({ length: 501 }, (_, i) => `X${i}`).join(",")}`);
  await engel("Olmayan lot", "BULUNAMADI", depo, "GET", "/etiketler/lot/RM-0000-0000");
  await engel("Olmayan barkodun basimi", "BULUNAMADI", depo, "POST", "/etiketler/baski", { barkodlar: ["RM-0000-0000-01"], neden: "deneme" });
  esit("Hatali isteklerden sonra basim kaydi degismedi", await baskiSayisi(), once9);

  console.log(`\nSonuc: ${gecen} basarili, ${kalan} basarisiz\n`);
  await db.end();
  process.exit(kalan ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await db.end();
  process.exit(1);
});
