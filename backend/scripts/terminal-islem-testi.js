// El terminali 3a + 3b uctan uca testi: makine dogrulama, hammadde baglama, baslat / duraklat / devam,
// makara bitti, karantina, isi bitir, kabul, onay bildirimleri.
// Kayit YAZAR: yalnizca BOS bir test veritabaninda calistirin (gercek sunucuda CALISTIRMAYIN).
//   npm run db:reset   (sonra API'yi baslatin)
//   node scripts/terminal-islem-testi.js
// Sunucudaki sozlesme testi (terminal-sozlesme-testi.js) kayit yazmayan kontrolleri yapar.
const { pool: db } = require("../src/config/db");

const API = process.env.API || `http://127.0.0.1:${process.env.PORT || 5001}/api`;
const T = `${API}/terminal/v1`;
let gecen = 0;
let kalan = 0;
const sonuc = (ad, kosul, detay) => {
  if (kosul) {
    gecen++;
    console.log(`  ✔ ${ad}`);
  } else {
    kalan++;
    console.log(`  ✘ ${ad}${detay ? `\n      ${detay}` : ""}`);
  }
};
const sql = async (q, p) => (await db.query(q, p)).rows;

async function web(token, yontem, yol, govde) {
  const r = await fetch(`${API}${yol}`, {
    method: yontem,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: govde ? JSON.stringify(govde) : undefined,
  });
  const veri = await r.json().catch(() => ({}));
  if (r.status >= 300) throw new Error(`${yontem} ${yol} -> ${r.status} ${JSON.stringify(veri)}`);
  return veri;
}

let anahtar;
async function term(yol, { yontem = "GET", govde, basliklar = {} } = {}) {
  const r = await fetch(`${T}${yol}`, {
    method: yontem,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${anahtar}`, "X-Cihaz-Id": "UT-ISLEMTEST", ...basliklar },
    body: govde ? JSON.stringify(govde) : undefined,
  });
  const metin = await r.text();
  let veri = null;
  try {
    veri = JSON.parse(metin);
  } catch {
    /* */
  }
  return { durum: r.status, veri, metin };
}
const okut = (ieNo, barkod, ek = {}) =>
  term("/okutma", { yontem: "POST", govde: { barkod, baglam: { tur: "is_emri", is_emri_id: ieNo }, operator_id: ek.operator_id, cevrimdisi: !!ek.cevrimdisi, olay_id: ek.olay_id, zaman: ek.zaman } });
const durumDegistir = (ieNo, govde, basliklar) => term(`/is-emirleri/${ieNo}/durum`, { yontem: "POST", govde, basliklar });
const beklenen = (ad, r, tur, baslik) =>
  sonuc(`${ad} -> ${tur} ${baslik}`, r.durum === 200 && r.veri?.sonuc === tur && r.veri?.baslik === baslik, `${r.durum} ${r.metin.slice(0, 250)}`);
const hataKodu = (ad, r, durum, kod) =>
  sonuc(`${ad} -> ${durum} ${kod}`, r.durum === durum && r.veri?.hata?.kod === kod && r.veri.hata.mesaj.length <= 60, `${r.durum} ${r.metin.slice(0, 250)}`);

async function main() {
  const s = await fetch(`${API}/saglik`).catch(() => null);
  if (!s || s.status !== 200) throw new Error("API calismiyor");
  const isSayisi = (await sql("SELECT count(*)::int AS n FROM is_emri"))[0].n;
  if (isSayisi > 0) throw new Error("Bu test BOS veritabani ister (npm run db:reset)");

  console.log("\nHazirlik (web uzerinden)");
  const giris = async (kullaniciAdi, sifre) => (await web(null, "POST", "/auth/giris", { kullaniciAdi, sifre })).token;
  const kalite = await giris("berra", "Berra.1234");
  const sef = await giris("mehmet", "Mehmet.1234");
  const depo = await giris("ayse", "Ayse.1234");
  const t = await web(kalite, "GET", "/tanimlar");
  const pet = t.malzemeler.find((x) => x.kod === "PET-025");
  const pa6 = t.malzemeler.find((x) => x.kod === "PA6-GR");
  const mk = (kod) => t.makineler.find((x) => x.kod === kod);
  const kaliteKisi = (await web(depo, "GET", "/onaylar/kisiler?rol=KALITE")).find((x) => x.roller.includes("KALITE"));
  const kabul = async (malzeme, adet, kontrol) => {
    const k = await web(depo, "POST", "/hammadde/kabul", {
      malzemeId: malzeme.id, tedarikciId: t.tedarikciler[0].id, tedarikciLot: `T-${Date.now()}`, coaVar: true,
      ambalajlar: Array(adet).fill(25), depoYeri: "YR-D1-R01", atananId: kaliteKisi.id,
    });
    if (kontrol) await web(kalite, "POST", `/hammadde/lotlar/${k.lot.no}/kontrol`, { karar: "KABUL" });
    return k.birimler.map((b) => b.barkod);
  };
  const [p1, p2, p3] = await kabul(pet, 3, true);
  const [bekleyen] = await kabul(pet, 1, false);
  const [pa] = await kabul(pa6, 1, true);
  // Urun is emrinde secilir (17 Aralik 2026): orgu makinelerinde kablo toplama corabi
  const kts = t.urunler.find((x) => x.kod === "KTS-PET-010");
  const isEmri = async (kod) => (await web(sef, "POST", "/is-emirleri", { makineId: mk(kod).id, urunId: kts.id, hedefMiktar: 500, atananId: kaliteKisi.id }));
  const onayla = (ie) => web(kalite, "POST", `/onaylar/${ie.onay.id}/karar`, { durum: "ONAYLANDI" });
  const ie1 = await isEmri("OR03");
  const IE = ie1.isEmri.no;
  const ie2 = await isEmri("OR04");
  await onayla(ie2);
  const op = await giris("ahmet", "Ahmet.1234");
  await web(op, "POST", `/is-emirleri/${ie2.isEmri.no}/baslat`);
  await web(op, "POST", `/is-emirleri/${ie2.isEmri.no}/bagla`, { barkod: p3 });
  const cihaz = await web(kalite, "POST", "/tanimlar/terminal/cihazlar", { ad: "ET-T1" });
  anahtar = cihaz.anahtar;
  sonuc(`Hazirlik: ${IE} (OR03, onay bekliyor), ${ie2.isEmri.no} (OR04, calisiyor, ${p3} bagli), terminal ET-T1`, !!anahtar);

  console.log("\n1) Oturum ve onay gorunurlugu");
  hataKodu("Oturum yokken okutma", await okut(IE, "OR03"), 401, "OTURUM_YOK");
  const oturum = await term("/oturum", { yontem: "POST", govde: { kart: "1215" } });
  sonuc("Ahmet (operator) kartla girer", oturum.durum === 200 && oturum.veri.operator.id === "1215", oturum.metin);
  const ayr = await term(`/is-emirleri/${IE}`);
  sonuc("Onaysiz is: durum ONAY BEKLİYOR, durum_kod planlandi", ayr.veri?.is_emri?.durum === "ONAY BEKLİYOR" && ayr.veri.is_emri.durum_kod === "planlandi", ayr.metin);
  const liste = await term("/is-emirleri?makine=OR03");
  sonuc("Listede de ONAY BEKLİYOR gorunur", liste.veri?.kayitlar?.[0]?.durum === "ONAY BEKLİYOR", liste.metin.slice(0, 200));

  console.log("\n2) Makine dogrulama");
  hataKodu("Makine okutulmadan BASLAT", await durumDegistir(IE, { islem: "baslat" }), 409, "MAKINE");
  beklenen("Makine adiminda bobin okutulur", await okut(IE, p1), "HATA", "YANLIŞ BARKOD");
  const yanlis = await okut(IE, "OR01");
  beklenen("Yanlis makine (OR01)", yanlis, "HATA", "YANLIŞ MAKİNE");
  sonuc("Yanlis makinede kayit yazilmaz", (await sql("SELECT count(*)::int AS n FROM terminal_makine_dogrulama"))[0].n === 0);
  const dogru = await okut(IE, "OR03");
  beklenen("Dogru makine (OR03)", dogru, "OK", "MAKİNE ONAYLANDI");
  sonuc("Makine: adim tamam, sonraki talimat BAŞLAT", dogru.veri?.adim_tamam === true && dogru.veri.sonraki_talimat === "BAŞLAT'a basın" && dogru.veri.is_emri?.no === IE, dogru.metin);
  beklenen("Ayni makine tekrar", await okut(IE, "or03"), "UYARI", "ZATEN OKUTULDU");
  const dk = await sql("SELECT k.sicil_no, c.ad FROM terminal_makine_dogrulama d JOIN kullanici k ON k.id = d.kullanici_id JOIN terminal_cihaz c ON c.id = d.cihaz_id");
  sonuc("Tek kayit: kim (1215) ve hangi cihaz (ET-T1)", dk.length === 1 && dk[0].sicil_no === "1215" && dk[0].ad === "ET-T1", JSON.stringify(dk));
  const akis = await term(`/is-emirleri/${IE}/akis`);
  const [aMk, aHm] = akis.veri.adimlar;
  sonuc("Akis: makine tamam, hammadde aktif ve 'Önce BAŞLAT'a basın'", aMk.durum === "tamam" && aHm.durum === "aktif" && aHm.talimat === "Önce BAŞLAT'a basın", akis.metin);
  beklenen("Baslamadan bobin okutulur", await okut(IE, p1), "HATA", "ÖNCE BAŞLATIN");

  console.log("\n3) Baslat");
  hataKodu("Onay bekleyen is baslatilir", await durumDegistir(IE, { islem: "baslat" }), 409, "ONAY_BEKLIYOR");
  await onayla(ie1);
  sonuc("Onaydan sonra durum PLANLANDI", (await term(`/is-emirleri/${IE}`)).veri.is_emri.durum === "PLANLANDI");
  const anahtar1 = `test-${Date.now()}`;
  const bas = await durumDegistir(IE, { islem: "baslat", operator_id: "1215" }, { "Idempotency-Key": anahtar1 });
  sonuc("BASLAT -> 200 {is_emri}: İLK PARÇA BEKLİYOR / uretimde", bas.durum === 200 && bas.veri?.is_emri?.durum === "İLK PARÇA BEKLİYOR" && bas.veri.is_emri.durum_kod === "uretimde", bas.metin);
  const tekrar = await durumDegistir(IE, { islem: "baslat" }, { "Idempotency-Key": anahtar1 });
  sonuc("Ayni BASLAT tekrar gelir: 409 ve ilk cevap", tekrar.durum === 409 && JSON.stringify(tekrar.veri) === JSON.stringify(bas.veri), tekrar.metin);
  hataKodu("Calisan is tekrar baslatilir", await durumDegistir(IE, { islem: "baslat" }), 409, "YANLIS_DURUM");
  const iz = await sql(
    `SELECT z.cihaz, k.sicil_no FROM degisiklik_izi z JOIN kullanici k ON k.id = z.kullanici_id
      WHERE z.tablo = 'is_emri' AND z.alan = 'durum' AND z.yeni_deger = 'ILK_PARCA_BEKLIYOR' ORDER BY z.id DESC LIMIT 1`,
  );
  sonuc("Degisiklik izinde: Ahmet (1215) · ET-T1", iz[0]?.sicil_no === "1215" && iz[0]?.cihaz === "ET-T1", JSON.stringify(iz));
  const ie2Mak = await sql("SELECT durum FROM is_emri WHERE no = $1", [ie2.isEmri.no]);
  sonuc("Diger makinedeki is etkilenmedi", ie2Mak[0].durum === "ILK_PARCA_BEKLIYOR");

  console.log("\n4) Hammadde bobini");
  beklenen("Kalite kontrolu yapilmamis bobin", await okut(IE, bekleyen), "HATA", "KALİTE ONAYI YOK");
  const ym = await okut(IE, pa);
  beklenen("Receteye uymayan malzeme (PA6)", ym, "HATA", "YANLIŞ MALZEME");
  sonuc("YANLIŞ MALZEME beklenen malzemeyi soyler", ym.veri?.satirlar?.includes("Beklenen: PET monofilament 0,25 mm"), JSON.stringify(ym.veri?.satirlar));
  const ieB = await okut(IE, IE);
  beklenen("Bobin yerine is emri barkodu", ieB, "HATA", "YANLIŞ BARKOD");
  sonuc("Ekranda 'Bu bir iş emri barkodu'", ieB.veri?.satirlar?.[0] === "Bu bir iş emri barkodu", JSON.stringify(ieB.veri?.satirlar));
  const krtB = await okut(IE, "1002");
  sonuc("Bobin yerine personel karti -> 'Bu bir personel kartı'", krtB.veri?.baslik === "YANLIŞ BARKOD" && krtB.veri.satirlar[0] === "Bu bir personel kartı", krtB.metin.slice(0, 200));
  beklenen("Sistemde olmayan lot", await okut(IE, "RM-YOK-0001"), "HATA", "LOT BULUNAMADI");
  beklenen("Baska ise bagli bobin", await okut(IE, p3), "HATA", "BAŞKA İŞE BAĞLI");
  sonuc("Reddedilen okutmalarda baglama yok", (await sql("SELECT count(*)::int AS n FROM is_emri_baglama g JOIN is_emri ie ON ie.id = g.is_emri_id WHERE ie.no = $1", [IE]))[0].n === 0);
  const olay = `olay-${Date.now()}`;
  const ok1 = await okut(IE, p1, { olay_id: olay });
  beklenen(`Uygun bobin ${p1}`, ok1, "OK", "KABUL EDİLDİ");
  sonuc("Ilerleme 1/1, adim tamam, sonraki: kalite onayi", ok1.veri?.ilerleme?.okutulan === 1 && ok1.veri.ilerleme.beklenen === 1 && ok1.veri.adim_tamam && ok1.veri.sonraki_talimat === "Kalite onayını bekleyin", ok1.metin);
  const ok1t = await okut(IE, p1, { olay_id: olay });
  sonuc("Ayni olay tekrar gelir: 409 ve ilk cevap, ikinci kayit yok", ok1t.durum === 409 && JSON.stringify(ok1t.veri) === JSON.stringify(ok1.veri), ok1t.metin);
  beklenen("Ayni bobin yeni olayla", await okut(IE, p1), "UYARI", "ZATEN OKUTULDU");
  const bg = await sql(
    `SELECT b.yer, k.sicil_no FROM is_emri_baglama g JOIN is_emri ie ON ie.id = g.is_emri_id JOIN birim b ON b.id = g.birim_id
       JOIN kullanici k ON k.id = g.kullanici_id WHERE ie.no = $1`,
    [IE],
  );
  sonuc("Tek baglama: bobin hatta (HAT:OR03), baglayan 1215", bg.length === 1 && bg[0].yer === "HAT:OR03" && bg[0].sicil_no === "1215", JSON.stringify(bg));
  const olaylar = await sql("SELECT tip, cihaz FROM olay WHERE birim_id = (SELECT id FROM birim WHERE barkod = $1) AND tip IN ('CEKIS','YUKLEME') ORDER BY zaman", [p1]);
  sonuc("Olay gunlugu: depodan cekis + yukleme, cihaz ET-T1", olaylar.map((x) => x.tip).join() === "CEKIS,YUKLEME" && olaylar.every((x) => x.cihaz === "ET-T1"), JSON.stringify(olaylar));
  const mz = await term(`/is-emirleri/${IE}/malzeme`);
  sonuc("Malzeme ekraninda bobin 'baglandi'", mz.veri?.kayitlar?.some((k) => k.lot === p1 && k.durum === "baglandi"), mz.metin.slice(0, 200));
  const mzT = (await term(`/is-emirleri/${IE}/malzeme?adet=20`)).veri;
  const depoSatiri = mzT.kayitlar.find((k) => k.lot === p2);
  sonuc("Malzeme ekraninda depodaki uygun bobin 'depoda' ve raf yeriyle", depoSatiri?.durum === "depoda" && depoSatiri.raf === "YR-D1-R01", JSON.stringify(mzT.kayitlar));
  sonuc("Siralama: once bagli, sonra depodaki", mzT.kayitlar[0].lot === p1 && mzT.kayitlar.findIndex((k) => k.lot === p2) > 0);
  sonuc("Kontrolsuz (K) ve receteye uymayan (PA6) bobin listede yok", !mzT.kayitlar.some((k) => [bekleyen, pa].includes(k.lot)));
  sonuc("Baska ise bagli bobin (p3) listede yok", !mzT.kayitlar.some((k) => k.lot === p3));
  beklenen("Ikinci bobin (ayni malzeme) de baglanir", await okut(IE, p2), "OK", "KABUL EDİLDİ");

  console.log("\n5) Duraklat / devam");
  const dur = await durumDegistir(IE, { islem: "duraklat", neden: "MALZEME" });
  sonuc("DURAKLAT (MALZEME) -> DURAKLATILDI", dur.durum === 200 && dur.veri?.is_emri?.durum_kod === "duraklatildi", dur.metin);
  const gerekce = await sql("SELECT gerekce FROM degisiklik_izi WHERE tablo = 'is_emri' AND yeni_deger = 'DURAKLATILDI' ORDER BY id DESC LIMIT 1");
  sonuc("Terminal kodu MALZEME -> 'Malzeme bekleniyor' olarak kaydedildi", gerekce[0]?.gerekce === "Duruş nedeni: Malzeme bekleniyor", JSON.stringify(gerekce));
  hataKodu("Duraklamis is tekrar duraklatilir", await durumDegistir(IE, { islem: "duraklat", neden: "MOLA" }), 409, "YANLIS_DURUM");
  const devam = await durumDegistir(IE, { islem: "devam" });
  sonuc("DEVAM -> ilk parca onayi olmadigi icin İLK PARÇA BEKLİYOR", devam.durum === 200 && devam.veri?.is_emri?.durum === "İLK PARÇA BEKLİYOR", devam.metin);
  hataKodu("Bilinmeyen islem", await durumDegistir(IE, { islem: "patlat" }), 400, "ISLEM");
  hataKodu("Olmayan is emri", await durumDegistir("IE-YOK-0000", { islem: "baslat" }), 404, "YOK");

  console.log("\n6) Cevrimdisi gelen okutma ve kim yapti");
  hataKodu("Cevrimici ama operator_id oturumdakinden farkli", await okut(IE, p2, { operator_id: "1002" }), 401, "OTURUM_DEGISTI");
  hataKodu("Cevrimdisi, bu cihazda hic oturum acmamis kisi", await okut(IE, bekleyen, { operator_id: "1002", cevrimdisi: true }), 401, "OTURUM_YOK");
  const cd = await okut(IE, bekleyen, { operator_id: "1215", cevrimdisi: true, zaman: "2026-12-16T09:15:00+03:00" });
  beklenen("Cevrimdisi gelen kontrolsuz bobin yine reddedilir", cd, "HATA", "KALİTE ONAYI YOK");
  const sorun = await web(kalite, "GET", "/tanimlar/terminal/sorunlar");
  sonuc("Sorunlu okutmalar listesinde (gorulmemis 1, barkod, personel, cihaz)", sorun.gorulmemis === 1 && sorun.kayitlar[0].barkod === bekleyen && sorun.kayitlar[0].personel === "Ahmet Yılmaz" && sorun.kayitlar[0].cihaz === "ET-T1", JSON.stringify(sorun).slice(0, 300));
  await web(sef, "POST", `/tanimlar/terminal/sorunlar/${sorun.kayitlar[0].id}/goruldu`);
  sonuc("Sef 'goruldu' der: liste bosalir, kayit silinmez", (await web(kalite, "GET", "/tanimlar/terminal/sorunlar")).gorulmemis === 0 && (await web(kalite, "GET", "/tanimlar/terminal/sorunlar?tumu=1")).kayitlar.length === 1);
  beklenen("Cevrimdisi gelen ve kurala uyan okutma normal islenir", await okut(IE, "OR03", { operator_id: "1215", cevrimdisi: true }), "UYARI", "ZATEN OKUTULDU");

  console.log("\n7) Yetki");
  await term("/oturum", { yontem: "POST", govde: { kart: "1004" } }); // Said: yalnizca KALITE (terminalde OPERATOR menusu)
  hataKodu("Yalnizca Kalite rolu olan kisi duraklatir", await durumDegistir(IE, { islem: "duraklat" }), 403, "YETKI_YOK");
  hataKodu("Yalnizca Kalite rolu olan kisi bobin okutur", await okut(IE, p2), 403, "YETKI_YOK");
  await term("/oturum", { yontem: "POST", govde: { kart: "1215" } });

  console.log("\n8) Makine degisince yeniden okutma; ayar kapatilinca kural kalkar");
  const ie3 = await isEmri("OR05");
  const IE3 = ie3.isEmri.no;
  await onayla(ie3);
  beklenen("OR05 okutulur", await okut(IE3, "OR05"), "OK", "MAKİNE ONAYLANDI");
  await web(sef, "PATCH", `/is-emirleri/${IE3}`, { makineId: mk("OR06").id, gerekce: "OR05 arizali" });
  const yeniOnay = (await web(kalite, "GET", "/onaylar?tur=IS_EMRI")).find((o) => o.kayitNo === IE3);
  if (yeniOnay && yeniOnay.durum !== "ONAYLANDI") await web(kalite, "POST", `/onaylar/${yeniOnay.id}/karar`, { durum: "ONAYLANDI" });
  const ak3 = await term(`/is-emirleri/${IE3}/akis`);
  sonuc("Sef makineyi OR06 yapti: makine adimi yeniden aktif", ak3.veri.adimlar[0].durum === "aktif", ak3.metin);
  hataKodu("Eski makine okutmasiyla BASLAT", await durumDegistir(IE3, { islem: "baslat" }), 409, "MAKINE");
  const ayar = await web(kalite, "GET", "/tanimlar/terminal");
  sonuc("Varsayilan: makine dogrulama zorunlu", ayar.makineZorunlu === true);
  await web(kalite, "PATCH", "/tanimlar/terminal/ayar", { eslesme: ayar.eslesme, pinZorunlu: ayar.pinZorunlu, makineZorunlu: false, gerekce: "test" });
  const bas3 = await durumDegistir(IE3, { islem: "baslat" });
  sonuc("Ayar kapali: makine okutmadan baslar", bas3.durum === 200 && bas3.veri?.is_emri?.durum_kod === "uretimde", bas3.metin);
  await web(kalite, "PATCH", "/tanimlar/terminal/ayar", { eslesme: ayar.eslesme, pinZorunlu: ayar.pinZorunlu, gerekce: "test" });
  sonuc("makineZorunlu gonderilmeyen kayitta eski deger korunur", (await web(kalite, "GET", "/tanimlar/terminal")).makineZorunlu === false);
  await web(kalite, "PATCH", "/tanimlar/terminal/ayar", { eslesme: ayar.eslesme, pinZorunlu: ayar.pinZorunlu, makineZorunlu: true, gerekce: "test bitti" });

  console.log("\n9) Depo (5. asama) ve web");
  const depoOk = await term("/okutma", { yontem: "POST", govde: { barkod: p2, baglam: { tur: "depo", islem: "cekis" } } });
  sonuc("Depo okutmasi (5. asama) -> UYARI, kayit yok", depoOk.veri?.sonuc === "UYARI");
  const webDur = await web(op, "POST", `/is-emirleri/${IE}/duraklat`, { gerekce: "webden" });
  sonuc("Webden duraklatma ayni kuralla calisir", webDur.durum === "DURAKLATILDI");

  // =========================== 3b ===========================
  const islemYap = (ieNo, govde) => term(`/is-emirleri/${ieNo}/islem`, { yontem: "POST", govde });
  const islemSonuc = (ad, r, tur, baslik) =>
    sonuc(`${ad} -> ${tur} ${baslik}`, r.durum === 200 && r.veri?.sonuc === tur && r.veri?.baslik === baslik && !!r.veri?.is_emri, `${r.durum} ${r.metin.slice(0, 300)}`);

  console.log("\n10) Onay bildirimleri");
  const bild = await term("/bildirimler?adet=20");
  const onayB = bild.veri?.kayitlar?.find((k) => k.baslik === `İŞ EMRİ ONAYLANDI · ${IE}`);
  sonuc("Onaylanan is emri bildirimlerde: İŞ EMRİ ONAYLANDI", !!onayB && onayB.id.startsWith(`onay:${IE}:`) && onayB.is_emri_id === IE, bild.metin.slice(0, 400));
  const ie4 = await isEmri("OR07");
  await web(kalite, "POST", `/onaylar/${ie4.onay.id}/karar`, { durum: "REDDEDILDI", not: "Hedef miktar yanlis" });
  const bild2 = await term("/bildirimler?adet=20");
  const redB = bild2.veri?.kayitlar?.find((k) => k.baslik === `İŞ EMRİ REDDEDİLDİ · ${ie4.isEmri.no}`);
  sonuc("Reddedilen is emri: İŞ EMRİ REDDEDİLDİ ve neden", !!redB && redB.alt === "Neden: Hedef miktar yanlis" && redB.okundu === false, JSON.stringify(redB));
  sonuc("Reddedilen is terminalde ONAY REDDEDİLDİ", (await term(`/is-emirleri/${ie4.isEmri.no}`)).veri.is_emri.durum === "ONAY REDDEDİLDİ");
  hataKodu("Reddedilen isi baslat", await durumDegistir(ie4.isEmri.no, { islem: "baslat" }), 409, "MAKINE");

  console.log("\n11) Kabul, bicim hatalari, durum kurallari");
  islemSonuc("Kabul (bizde havuz yok)", await islemYap(IE, { islem: "kabul" }), "UYARI", "ZATEN ATANMIŞ");
  hataKodu("Bilinmeyen islem", await islemYap(IE, { islem: "patlat" }), 400, "ISLEM");
  hataKodu("Olmayan is emri", await islemYap("IE-YOK-0000", { islem: "bitir", artan_kg: 0 }), 404, "YOK");
  islemSonuc("Duraklamis iste makara bitti", await islemYap(IE, { islem: "top-bitir", metraj: 100 }), "HATA", "İŞ DURAKLATILDI");
  await durumDegistir(IE, { islem: "devam" });
  islemSonuc("Ilk parca onayi yokken makara bitti", await islemYap(IE, { islem: "top-bitir", metraj: 100 }), "HATA", "İLK PARÇA ONAYI YOK");
  islemSonuc("Ilk parca onayi yokken isi bitir", await islemYap(IE, { islem: "bitir", artan_kg: 0 }), "HATA", "İLK PARÇA ONAYI YOK");
  sonuc("Reddedilen islemlerde makara (FG) olusmadi", (await sql("SELECT count(*)::int AS n FROM birim b JOIN is_emri ie ON ie.id = b.is_emri_id WHERE ie.no = $1 AND b.tip = 'FG_LOT'", [IE]))[0].n === 0);

  console.log("\n12) Karantinaya ayir");
  islemSonuc("Miktar 0", await islemYap(IE, { islem: "karantina", hata_kodu: "H-06", miktar: 0 }), "HATA", "MİKTAR GİRİN");
  islemSonuc("Tanimsiz hata kodu", await islemYap(IE, { islem: "karantina", hata_kodu: "XYZ", miktar: 5 }), "HATA", "HATA KODU YOK");
  islemSonuc("Terminalin yerlesik kodu (YUZEY), 'Diger' kodu yokken", await islemYap(IE, { islem: "karantina", hata_kodu: "YUZEY", miktar: 5 }), "HATA", "HATA KODU YOK");
  const kr = await islemYap(IE, { islem: "karantina", hata_kodu: "h-06", miktar: 5 });
  islemSonuc("H-06, 5 m", kr, "OK", "KARANTİNAYA ALINDI");
  const krNo = kr.veri?.satirlar?.[0];
  const krDb = await sql(
    `SELECT b.durum, b.yer, b.miktar, b.ek->>'hataKodu' AS kod, (SELECT o.cihaz FROM olay o WHERE o.birim_id = b.id AND o.tip = 'KARANTINAYA_AYIRMA') AS cihaz
       FROM birim b WHERE b.barkod = $1`,
    [krNo],
  );
  sonuc(`KR birimi (${krNo}): karar bekliyor, karantinada, 5 m, H-06, cihaz ET-T1`, krDb[0]?.durum === "KARAR_BEKLIYOR" && krDb[0].yer === "KARANTINA" && Number(krDb[0].miktar) === 5 && krDb[0].kod === "H-06" && krDb[0].cihaz === "ET-T1", JSON.stringify(krDb));
  await web(kalite, "POST", "/tanimlar/hata-kodlari", { kod: "H-99", aciklama: "Diğer" });
  const kr2 = await islemYap(IE, { islem: "karantina", hata_kodu: "KOPMA", miktar: 3 });
  islemSonuc("Yerlesik kod (KOPMA) 'Diğer' koduna yazilir", kr2, "OK", "KARANTİNAYA ALINDI");
  const not2 = await sql("SELECT ek->>'hataKodu' AS kod, ek->>'not' AS not FROM birim WHERE barkod = $1", [kr2.veri?.satirlar?.[0]]);
  sonuc("Kayit: H-99, not 'Terminal kodu: KOPMA'", not2[0]?.kod === "H-99" && not2[0].not === "Terminal kodu: KOPMA", JSON.stringify(not2));
  await term("/oturum", { yontem: "POST", govde: { kart: "1004" } });
  islemSonuc("Kalite (Said) karantinaya ayirabilir (webdeki gibi)", await islemYap(IE, { islem: "karantina", hata_kodu: "H-01", miktar: 2 }), "OK", "KARANTİNAYA ALINDI");
  sonuc("Kalite (Said) isi bitiremez", (await islemYap(IE, { islem: "bitir", artan_kg: 0 })).durum === 403);
  await term("/oturum", { yontem: "POST", govde: { kart: "1215" } });

  console.log("\n13) Ilk parca (web), makara bitti");
  // Urun makineden gelmez (17 Aralik 2026): is emrinin urunu
  const urunId = (await web(kalite, "GET", `/is-emirleri/${IE}`)).isEmri.urunId;
  const karIlk = t.karakteristikler.filter((x) => x.urunId === urunId && x.asama === "ILK_PARCA");
  await web(kalite, "POST", `/is-emirleri/${IE}/ilk-parca`, { olcumler: karIlk.map((k) => ({ karakteristikId: k.id, deger: k.nominal })) });
  islemSonuc("Kapatilmamis karantina varken isi bitir", await islemYap(IE, { islem: "bitir", artan_kg: 0 }), "HATA", "MAKARA KAPATILMADI");
  islemSonuc("Metraj 0", await islemYap(IE, { islem: "top-bitir", metraj: 0 }), "HATA", "METRAJ GİRİN");
  const mak = await islemYap(IE, { islem: "top-bitir", metraj: "150,5" });
  islemSonuc("Makara bitti: 150,5 m", mak, "OK", "MAKARA KAPATILDI");
  const fg = await sql(
    `SELECT l.no, b.miktar, (SELECT count(*)::int FROM birim k WHERE k.lot_id = l.id AND k.tip = 'KR') AS kr,
            (SELECT o.cihaz FROM olay o WHERE o.birim_id = b.id AND o.tip = 'URETIM') AS cihaz
       FROM lot l JOIN birim b ON b.lot_id = l.id AND b.tip = 'FG_LOT' JOIN is_emri ie ON ie.id = l.is_emri_id WHERE ie.no = $1`,
    [IE],
  );
  sonuc(`Makara lotu (${fg[0]?.no}): 150,5 m, 3 karantina parcasi baglandi, cihaz ET-T1`, fg.length === 1 && Number(fg[0].miktar) === 150.5 && fg[0].kr === 3 && fg[0].cihaz === "ET-T1" && mak.veri.satirlar[0].startsWith(fg[0].no), JSON.stringify(fg));
  const soy = await sql(
    `SELECT k.barkod FROM birim_bagi s JOIN birim b ON b.id = s.hedef_id JOIN birim k ON k.id = s.kaynak_id
      WHERE b.barkod = $1 AND s.tip = 'TUKETILDI' ORDER BY k.barkod`,
    [fg[0]?.no],
  );
  sonuc("Soy agaci: A1 ve A2 makaraya baglandi", soy.map((x) => x.barkod).join() === [p1, p2].sort().join(), JSON.stringify(soy));
  const ieDurum = (await sql("SELECT durum FROM is_emri WHERE no = $1", [IE]))[0].durum;
  sonuc(`Makaradan sonra is durumu ${ieDurum} ve talimat uyumlu`, (ieDurum === "OLCUM_BEKLIYOR") === (mak.veri.sonraki_talimat === "Kalite ölçümünü bekleyin"), mak.veri.sonraki_talimat);

  console.log("\n14) Isi bitir: iki bobin bagli");
  islemSonuc("Artan girilmedi", await islemYap(IE, { islem: "bitir" }), "HATA", "ARTAN MİKTAR GİRİN");
  islemSonuc("Iki bobin bagliyken artan 3 kg", await islemYap(IE, { islem: "bitir", artan_kg: 3 }), "HATA", "BİRDEN FAZLA BOBİN");
  sonuc("Reddedilince is acik kaldi", !["TAMAMLANDI", "TAMAMLANDI_FARK"].includes((await sql("SELECT durum FROM is_emri WHERE no = $1", [IE]))[0].durum));
  const bit = await islemYap(IE, { islem: "bitir", artan_kg: 0 });
  const bitDb = await sql("SELECT durum, denge FROM is_emri WHERE no = $1", [IE]);
  const fark = bitDb[0].durum === "TAMAMLANDI_FARK";
  islemSonuc(`Artan 0: is kapanir (${bitDb[0].durum})`, bit, fark ? "UYARI" : "OK", fark ? "İŞ BİTTİ · FARK VAR" : "İŞ BİTTİ");
  if (fark) sonuc("Fark varsa ekranda 'Şef web'den açıklayacak'", bit.veri.satirlar.includes("Şef web'den açıklayacak"), JSON.stringify(bit.veri.satirlar));
  const bobinler = await sql("SELECT barkod, durum, miktar FROM birim WHERE barkod = ANY($1) ORDER BY barkod", [[p1, p2]]);
  sonuc("Iki bobin TUKENDI, baglamalar kapandi", bobinler.every((b) => b.durum === "TUKENDI" && Number(b.miktar) === 0) && (await sql("SELECT count(*)::int AS n FROM is_emri_baglama g JOIN is_emri ie ON ie.id = g.is_emri_id WHERE ie.no = $1 AND g.cikarma_zamani IS NULL", [IE]))[0].n === 0, JSON.stringify(bobinler));
  sonuc("Is emri terminalde tamamlandi", bit.veri.is_emri.durum_kod === "tamamlandi", JSON.stringify(bit.veri.is_emri));
  islemSonuc("Kapanmis iste makara bitti", await islemYap(IE, { islem: "top-bitir", metraj: 10 }), "HATA", "İŞ KAPALI");
  const bitIz = await sql("SELECT z.cihaz, z.gerekce FROM degisiklik_izi z WHERE z.tablo = 'is_emri' AND z.alan = 'durum' AND z.yeni_deger LIKE 'TAMAMLANDI%' ORDER BY z.id DESC LIMIT 1");
  sonuc("Degisiklik izi: ET-T1, 'Terminalden bitirildi'", bitIz[0]?.cihaz === "ET-T1" && bitIz[0].gerekce === "Terminalden bitirildi", JSON.stringify(bitIz));

  console.log("\n15) Isi bitir: tek bobin, artan depoya iade");
  const [p4] = await kabul(pet, 1, true);
  beklenen("IE3'e yeni bobin", await okut(IE3, p4), "OK", "KABUL EDİLDİ");
  await web(kalite, "POST", `/is-emirleri/${IE3}/ilk-parca`, { olcumler: karIlk.map((k) => ({ karakteristikId: k.id, deger: k.nominal })) });
  islemSonuc("IE3 makara bitti 60 m", await islemYap(IE3, { islem: "top-bitir", metraj: 60 }), "OK", "MAKARA KAPATILDI");
  islemSonuc("Artan bagli miktardan fazla", await islemYap(IE3, { islem: "bitir", artan_kg: 999 }), "HATA", "ARTAN FAZLA");
  const bit3 = await islemYap(IE3, { islem: "bitir", artan_kg: "4,5" });
  sonuc("Tek bobin, artan 4,5 kg -> is kapanir", bit3.durum === 200 && ["İŞ BİTTİ", "İŞ BİTTİ · FARK VAR"].includes(bit3.veri?.baslik), bit3.metin.slice(0, 300));
  const p4Db = await sql("SELECT durum, miktar, yer FROM birim WHERE barkod = $1", [p4]);
  sonuc("Bobin: 4,5 kg, depoda, kullanilabilir (KABUL)", Number(p4Db[0].miktar) === 4.5 && p4Db[0].yer === "DEPO" && p4Db[0].durum === "KABUL", JSON.stringify(p4Db));
  const iadeOlay = await sql("SELECT miktar, cihaz FROM olay WHERE tip = 'IADE' AND birim_id = (SELECT id FROM birim WHERE barkod = $1)", [p4]);
  sonuc("Olay gunlugu: 4,5 kg iade, cihaz ET-T1", iadeOlay.length === 1 && Number(iadeOlay[0].miktar) === 4.5 && iadeOlay[0].cihaz === "ET-T1", JSON.stringify(iadeOlay));

  console.log("\n16) Etiket: terminalden gelen makara / karantina kiosk'tan basilir");
  sonuc("Terminal mesaji: 'Etiketi kiosk'tan basın'", mak.veri.satirlar.includes("Etiketi kiosk'tan basın") && kr.veri.sonraki_talimat === "Etiketi kiosk'tan basın", JSON.stringify([mak.veri.satirlar, kr.veri.sonraki_talimat]));
  const fgNo = fg[0].no;
  const basilmamis = await sql("SELECT count(*)::int AS n FROM etiket_baskisi e JOIN birim b ON b.id = e.birim_id JOIN is_emri ie ON ie.id = b.is_emri_id WHERE ie.no = $1", [IE]);
  sonuc("Terminalden gelenlerde etiket 'basildi' yazilmadi", basilmamis[0].n === 0, JSON.stringify(basilmamis));
  const satir = (await web(op, "GET", "/is-emirleri")).find((x) => x.no === IE);
  sonuc("Uretim Emri listesi: 1 makara, 3 karantina, 4 etiket bekliyor", satir.topSayisi === 1 && satir.krSayisi === 3 && satir.bekleyenEtiket === 4, JSON.stringify(satir && { t: satir.topSayisi, k: satir.krSayisi, b: satir.bekleyenEtiket }));
  const cikti = await web(op, "GET", `/is-emirleri/${IE}/ciktilar`);
  sonuc("Satirin altindaki liste: 4 kayit, hepsi basilmadi, hata kodu acikmasiyla", cikti.length === 4 && cikti.every((x) => x.etiketKopya === 0) && cikti.some((x) => x.hataKodu === "H-06" && x.hataAciklama), JSON.stringify(cikti).slice(0, 300));
  const ilk = await web(op, "POST", `/birimler/${fgNo}/ilk-etiket`, {});
  sonuc("Ilk baski: kopya 1", ilk.kopyaNo === 1 && ilk.barkod === fgNo, JSON.stringify(ilk).slice(0, 200));
  const ikinci = await fetch(`${API}/birimler/${fgNo}/ilk-etiket`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${op}` }, body: "{}" });
  const ikinciV = await ikinci.json();
  sonuc("Ayni etiket ikinci kez 'ilk baski' olamaz: 409 ZATEN_BASILDI", ikinci.status === 409 && ikinciV?.hata?.kod === "ZATEN_BASILDI", JSON.stringify(ikinciV));
  const yeniden = await web(op, "POST", `/birimler/${fgNo}/etiket`, { neden: "Etiket yirtildi" });
  sonuc("Yeniden baski gerekceyle: kopya 2", yeniden.kopyaNo === 2);
  const cikti2 = (await web(op, "GET", `/is-emirleri/${IE}/ciktilar`)).find((x) => x.barkod === fgNo);
  sonuc("Makara: 2 kopya, ilk baski Ahmet Yilmaz", cikti2.etiketKopya === 2 && cikti2.etiketKisi === "Ahmet Yılmaz" && !!cikti2.etiketZamani, JSON.stringify(cikti2));
  sonuc("Liste: 3 etiket bekliyor", (await web(op, "GET", "/is-emirleri")).find((x) => x.no === IE).bekleyenEtiket === 3);
  const lotSatir = (await web(op, "GET", "/lotlar")).find((x) => x.no === fgNo);
  sonuc("F-03 Uretim Lot satirinda ayni durum (2 kopya)", lotSatir?.etiketKopya === 2, JSON.stringify(lotSatir && { k: lotSatir.etiketKopya }));
  const krSatir = (await web(op, "GET", "/kalite/karantinalar")).find((x) => x.barkod === krNo);
  sonuc("F-04 Karantina satirinda ayni durum (basilmadi)", krSatir?.etiketKopya === 0, JSON.stringify(krSatir && { k: krSatir.etiketKopya }));
  const olayE = await sql("SELECT aciklama FROM olay WHERE tip = 'ETIKET_BASKISI' AND birim_id = (SELECT id FROM birim WHERE barkod = $1) ORDER BY zaman", [fgNo]);
  sonuc("Olay gunlugu: ilk baski + yeniden baski (nedeniyle)", olayE.length === 2 && olayE[1].aciklama.includes("Etiket yirtildi"), JSON.stringify(olayE));
}

main()
  .catch((err) => {
    kalan++;
    console.error("\n[TEST CALISAMADI]", err.message);
  })
  .finally(async () => {
    console.log(`\nSONUC: ${gecen} gecti, ${kalan} kaldi`);
    await db.end();
    process.exit(kalan ? 1 : 0);
  });
