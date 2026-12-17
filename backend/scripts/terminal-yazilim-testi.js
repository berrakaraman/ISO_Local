// El terminali uzaktan yazilim guncelleme (OTA) uctan uca testi.
// Kayit YAZAR (test paketi, test cihazlari): yalnizca BOS bir test veritabaninda calistirin (gercek sunucuda CALISTIRMAYIN).
//   npm run db:reset   (sonra API'yi baslatin)
//   node scripts/terminal-yazilim-testi.js
// Sunucuda guvenli kontrol: scripts/terminal-sozlesme-testi.js (ping'deki "guncelleme" alanini da denetler).
const crypto = require("crypto");
const { pool: db } = require("../src/config/db");
const tY = require("../src/services/terminal-yazilim");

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

async function web(token, yontem, yol, govde, { ham, tip } = {}) {
  const r = await fetch(`${API}${yol}`, {
    method: yontem,
    headers: { "Content-Type": tip || "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: ham !== undefined ? ham : govde ? JSON.stringify(govde) : undefined,
  });
  const veri = await r.json().catch(() => ({}));
  return { durum: r.status, veri };
}

async function term(anahtar, yol, { yontem = "GET", govde, basliklar = {}, yazilim } = {}) {
  const r = await fetch(`${T}${yol}`, {
    method: yontem,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${anahtar}`,
      "X-Cihaz-Id": "UT-OTATEST",
      ...(yazilim ? { "X-Yazilim": yazilim } : {}),
      ...basliklar,
    },
    body: govde ? JSON.stringify(govde) : undefined,
  });
  const tampon = Buffer.from(await r.arrayBuffer());
  let veri = null;
  try {
    veri = JSON.parse(tampon.toString("utf8"));
  } catch {
    /* ikili veri */
  }
  return { durum: r.status, veri, tampon, basliklar: r.headers };
}

async function main() {
  const s = await fetch(`${API}/saglik`).catch(() => null);
  if (!s || s.status !== 200) throw new Error("API calismiyor");
  const n = (await db.query("SELECT count(*)::int AS n FROM terminal_yazilim")).rows[0].n;
  if (n > 0) throw new Error("Bu test BOS veritabani ister (npm run db:reset)");

  console.log("\nKarar kurallari (veritabanisiz)");
  const yayin = { yazilim_id: "p1", surum: "2.0.0", hedef_tumu: false, hedef_cihazlar: ["c1"] };
  const k = (c, y, o, simdi) => tY.karar(c, y, o, simdi);
  sonuc("Yayin yoksa teklif yok", k({ id: "c1", yazilim: "1.0" }, null, null).durum === "YAYIN_YOK");
  sonuc("Hedef disindaki cihaza teklif yok", k({ id: "c2", yazilim: "1.0" }, yayin, null).durum === "HEDEF_DISI");
  sonuc("Hedefteki cihaza teklif var", k({ id: "c1", yazilim: "1.0" }, yayin, null).teklif === true);
  sonuc("Ayni surumdeyse GUNCEL, teklif yok", k({ id: "c1", yazilim: "2.0.0" }, yayin, null).durum === "GUNCEL");
  sonuc("GERI_DONULDU sonrasi teklif kesilir", k({ id: "c1", yazilim: "1.0" }, yayin, { sonuc: "GERI_DONULDU" }).teklif === false);
  sonuc("YENIDEN_DENE sonrasi teklif yeniden var", k({ id: "c1", yazilim: "1.0" }, yayin, { sonuc: "YENIDEN_DENE" }).teklif === true);
  sonuc("ERTELENDI sonrasi teklif surer", k({ id: "c1", yazilim: "1.0" }, yayin, { sonuc: "ERTELENDI" }).teklif === true);
  const simdi = Date.now();
  sonuc("TAMAM'dan hemen sonra KURULUYOR, teklif yok",
    k({ id: "c1", yazilim: "1.0" }, yayin, { sonuc: "TAMAM", zaman: new Date(simdi - 60_000) }, simdi).durum === "KURULUYOR");
  const gec = k({ id: "c1", yazilim: "1.0" }, yayin, { sonuc: "TAMAM", zaman: new Date(simdi - 11 * 60_000) }, simdi);
  sonuc("TAMAM'dan 10 dk sonra surum hala eskiyse BASARISIZ (surum uyusmadi)", gec.durum === "BASARISIZ" && gec.surumUyusmadi && !gec.teklif);
  sonuc("Hepsine yayinda herkes hedefte", k({ id: "c9", yazilim: "1.0" }, { ...yayin, hedef_tumu: true }, null).teklif === true);

  console.log("\nHazirlik");
  const berra = (await web(null, "POST", "/auth/giris", { kullaniciAdi: "berra", sifre: "Berra.1234" })).veri.token;
  const mehmet = (await web(null, "POST", "/auth/giris", { kullaniciAdi: "mehmet", sifre: "Mehmet.1234" })).veri.token;
  const c1 = (await web(berra, "POST", "/tanimlar/terminal/cihazlar", { ad: "OTA-1" })).veri;
  const c2 = (await web(berra, "POST", "/tanimlar/terminal/cihazlar", { ad: "OTA-2" })).veri;
  sonuc("Iki test terminali acildi", !!c1.anahtar && !!c2.anahtar);

  console.log("\nPing (yayin yokken)");
  let r = await term(c1.anahtar, "/ping", { yazilim: "1.4.4", basliklar: { "X-Ekran": "E-1.0" } });
  sonuc("ping -> guncelleme: false", r.durum === 200 && r.veri.guncelleme === false && r.veri.durum === "ok", JSON.stringify(r.veri));
  r = await term(c1.anahtar, "/guncelleme", { yazilim: "1.4.4" });
  sonuc("GET /guncelleme -> guncelleme: false, mevcut 1.4.4", r.veri?.guncelleme === false && r.veri.surum_mevcut === "1.4.4", JSON.stringify(r.veri));
  const ekranKolon = (await db.query("SELECT ekran_yazilim FROM terminal_cihaz WHERE id = $1", [c1.id])).rows[0].ekran_yazilim;
  sonuc("X-Ekran basligi kaydedildi", ekranKolon === "E-1.0");

  console.log("\nYukleme (raf)");
  const paket = crypto.randomBytes(300 * 1024 + 7); // 300 KB'lik sahte paket
  const ozet = crypto.createHash("sha256").update(paket).digest("hex");
  const yukle = (surum, govde, tip = "application/octet-stream", token = berra) =>
    web(token, "POST", `/tanimlar/terminal/yazilim?surum=${encodeURIComponent(surum)}&dosyaAdi=et-terminal.bin&notlar=${encodeURIComponent("Deneme paketi")}`, null, { ham: govde, tip });
  r = await yukle("1.5.0", paket, "application/octet-stream", mehmet);
  sonuc("Yonetici olmayan yukleyemez -> 403", r.durum === 403, JSON.stringify(r));
  r = await yukle("1 5 0", paket);
  sonuc("Gecersiz surum -> 400", r.durum === 400);
  r = await yukle("1.5.0", JSON.stringify({ a: 1 }), "application/json");
  sonuc("octet-stream olmayan -> 400", r.durum === 400);
  r = await yukle("1.5.0", paket);
  sonuc("Paket yuklendi -> 201, sha256 dogru", r.durum === 201 && r.veri.sha256 === ozet && r.veri.boyut === paket.length, JSON.stringify(r.veri));
  const p1 = r.veri.id;
  r = await yukle("1.5.0", paket);
  sonuc("Ayni surum ikinci kez -> 409 ZATEN_VAR", r.durum === 409 && r.veri.hata?.kod === "ZATEN_VAR");
  r = await yukle("1.6.0", Buffer.alloc(0));
  sonuc("Bos dosya -> 400", r.durum === 400);
  r = await yukle("9.9.9", Buffer.alloc(tY.EN_BUYUK + 1));
  sonuc("16 MB'tan buyuk -> 413 COK_BUYUK", r.durum === 413 && r.veri.hata?.kod === "COK_BUYUK", JSON.stringify(r));
  const artik = require("fs").readdirSync(tY.DIZIN).filter((f) => f.startsWith(".yukleniyor"));
  sonuc("Yarim kalan gecici dosya kalmadi", artik.length === 0, artik.join(","));
  r = await term(c1.anahtar, "/ping", { yazilim: "1.4.4" });
  sonuc("Rafta bekleyen paket cihaza gorunmez", r.veri.guncelleme === false);

  console.log("\nYayin: once yalnizca OTA-1");
  r = await web(berra, "POST", `/tanimlar/terminal/yazilim/${p1}/yayinla`, { hedefTumu: false, hedefCihazlar: [] });
  sonuc("Hedefsiz secili yayin -> 400", r.durum === 400);
  r = await web(berra, "POST", `/tanimlar/terminal/yazilim/${p1}/yayinla`, { hedefTumu: false, hedefCihazlar: [c1.id] });
  sonuc("Yayina alindi (OTA-1)", r.durum === 200 && r.veri.yayin?.surum === "1.5.0", JSON.stringify(r.veri).slice(0, 200));
  r = await term(c1.anahtar, "/ping", { yazilim: "1.4.4" });
  sonuc("OTA-1 ping -> guncelleme: true", r.veri.guncelleme === true);
  r = await term(c2.anahtar, "/ping", { yazilim: "1.4.4" });
  sonuc("OTA-2 ping -> guncelleme: false (hedef disi)", r.veri.guncelleme === false);
  r = await term(c1.anahtar, "/guncelleme", { yazilim: "1.4.4" });
  const g = r.veri;
  sonuc(
    "GET /guncelleme -> surum, boyut, sha256, yol, kosullar",
    g?.guncelleme === true && g.surum === "1.5.0" && g.boyut === paket.length && g.sha256 === ozet &&
      g.yol === `/api/terminal/v1/guncelleme/paket/${p1}` && g.kosullar?.oturum_kapali === true && typeof g.kosullar.pil_en_az === "number",
    JSON.stringify(g),
  );
  sonuc("Cevap 64 KB'tan kucuk", Buffer.byteLength(JSON.stringify(g)) < 64 * 1024);

  console.log("\nIndirme");
  r = await term(c1.anahtar, `/guncelleme/paket/${p1}`, { yazilim: "1.4.4" });
  sonuc(
    "Paket indi: 200, octet-stream, Content-Length, X-Sha256, icerik ayni",
    r.durum === 200 && r.basliklar.get("content-type") === "application/octet-stream" &&
      Number(r.basliklar.get("content-length")) === paket.length && r.basliklar.get("x-sha256") === ozet && r.tampon.equals(paket),
    `${r.durum} ${r.basliklar.get("content-type")} ${r.basliklar.get("content-length")}`,
  );
  r = await term(c1.anahtar, `/guncelleme/paket/${p1}`, { yazilim: "1.4.4", basliklar: { Range: "bytes=1000-" } });
  sonuc("Kaldigi yerden devam (Range) -> 206 ve dogru parca",
    r.durum === 206 && r.tampon.equals(paket.subarray(1000)) && /^bytes 1000-/.test(r.basliklar.get("content-range") || ""), `${r.durum}`);
  r = await term(c2.anahtar, `/guncelleme/paket/${p1}`, { yazilim: "1.4.4" });
  sonuc("Hedef disi cihaz indiremez -> 404 PAKET_YOK", r.durum === 404 && r.veri?.hata?.kod === "PAKET_YOK");
  r = await term("utk_yanlis", `/guncelleme/paket/${p1}`);
  sonuc("Anahtarsiz/yanlis anahtar -> 401", r.durum === 401);

  console.log("\nSonuc bildirimi");
  const bildir = (anahtar, govde, yazilim = "1.4.4") => term(anahtar, "/guncelleme/sonuc", { yontem: "POST", govde, yazilim });
  r = await bildir(c1.anahtar, { olay_id: "e1", surum: "1.5.0", sonuc: "UYDURMA" });
  sonuc("Gecersiz sonuc -> 400 SONUC_GECERSIZ", r.durum === 400 && r.veri.hata?.kod === "SONUC_GECERSIZ");
  r = await bildir(c1.anahtar, { olay_id: "e2", surum: "1.5.0", sonuc: "ERTELENDI", neden: "Oturum açık" });
  sonuc("ERTELENDI kaydedildi", r.durum === 200);
  r = await term(c1.anahtar, "/ping", { yazilim: "1.4.4" });
  sonuc("ERTELENDI sonrasi teklif surer", r.veri.guncelleme === true);
  r = await bildir(c1.anahtar, { olay_id: "e3", surum: "1.5.0", sonuc: "BASLADI" });
  r = await bildir(c1.anahtar, { olay_id: "e3", surum: "1.5.0", sonuc: "BASLADI" });
  sonuc("Ayni olay_id ikinci kez -> 409 (cift kayit yok)", r.durum === 409);
  r = await bildir(c1.anahtar, { olay_id: "e4", surum: "1.5.0", sonuc: "GERI_DONULDU", neden: "Ekran cevap vermedi", parcalar: { esp: "GERI_DONULDU", ekran: "HATA" }, sure_ms: 61234 });
  sonuc("GERI_DONULDU kaydedildi", r.durum === 200);
  r = await term(c1.anahtar, "/ping", { yazilim: "1.4.4" });
  sonuc("Basarisiz olunca teklif kesilir (sonsuz dongu yok)", r.veri.guncelleme === false);
  let panel = (await web(berra, "GET", "/tanimlar/terminal/yazilim")).veri;
  let c1d = panel.cihazlar.find((c) => c.id === c1.id);
  sonuc("Panelde OTA-1 BASARISIZ, parcalar gorunur", c1d.durum === "BASARISIZ" && c1d.sonOlay?.parcalar?.ekran === "HATA", JSON.stringify(c1d));
  r = await web(berra, "POST", `/tanimlar/terminal/yazilim/cihaz/${c1.id}/yeniden-dene`, {});
  sonuc("Yeniden dene", r.durum === 200);
  r = await term(c1.anahtar, "/ping", { yazilim: "1.4.4" });
  sonuc("Yeniden dene sonrasi teklif geri geldi", r.veri.guncelleme === true);
  r = await bildir(c1.anahtar, { olay_id: "e5", surum: "1.5.0", sonuc: "TAMAM", parcalar: { esp: "TAMAM", ekran: "ATLANDI" }, sure_ms: 45000 });
  r = await term(c1.anahtar, "/ping", { yazilim: "1.4.4" });
  sonuc("TAMAM dedi, yeniden basliyor: teklif yok", r.veri.guncelleme === false);
  r = await term(c1.anahtar, "/ping", { yazilim: "1.5.0" });
  sonuc("Yeni surumle geldi: guncelleme: false", r.veri.guncelleme === false);
  panel = (await web(berra, "GET", "/tanimlar/terminal/yazilim")).veri;
  c1d = panel.cihazlar.find((c) => c.id === c1.id);
  sonuc("Panelde OTA-1 GUNCEL (1.5.0)", c1d.durum === "GUNCEL" && c1d.yazilim === "1.5.0");
  sonuc("Panelde OTA-2 HEDEF_DISI", panel.cihazlar.find((c) => c.id === c2.id).durum === "HEDEF_DISI");
  sonuc("Olay gecmisi panelde", panel.olaylar.length >= 5);

  console.log("\nHepsine yay, sonra yayindan kaldir");
  r = await web(berra, "POST", `/tanimlar/terminal/yazilim/${p1}/yayinla`, { hedefTumu: true });
  r = await term(c2.anahtar, "/ping", { yazilim: "1.4.4" });
  sonuc("Hepsine acilinca OTA-2 de goruyor", r.veri.guncelleme === true);
  r = await web(berra, "POST", "/tanimlar/terminal/yazilim/yayindan-kaldir", { gerekce: "test" });
  sonuc("Yayindan kaldirildi", r.durum === 200 && r.veri.yayin === null);
  r = await term(c2.anahtar, "/ping", { yazilim: "1.4.4" });
  sonuc("Kaldirilinca kimse gormuyor", r.veri.guncelleme === false);
  r = await term(c2.anahtar, `/guncelleme/paket/${p1}`, { yazilim: "1.4.4" });
  sonuc("Kaldirilinca indirilemiyor -> 404", r.durum === 404);

  console.log("\nRaftan kaldir");
  await web(berra, "POST", `/tanimlar/terminal/yazilim/${p1}/yayinla`, { hedefTumu: false, hedefCihazlar: [c1.id] });
  r = await web(berra, "POST", `/tanimlar/terminal/yazilim/${p1}/raftan-kaldir`, {});
  sonuc("Yayindaki paket raftan kaldirilamaz -> 409 YAYINDA", r.durum === 409 && r.veri.hata?.kod === "YAYINDA", JSON.stringify(r.veri));
  await web(berra, "POST", "/tanimlar/terminal/yazilim/yayindan-kaldir", {});
  r = await web(mehmet, "POST", `/tanimlar/terminal/yazilim/${p1}/raftan-kaldir`, {});
  sonuc("Yonetici olmayan kaldiramaz -> 403", r.durum === 403);
  r = await web(berra, "POST", `/tanimlar/terminal/yazilim/${p1}/raftan-kaldir`, { gerekce: "Yanlis dosya" });
  sonuc("Raftan kaldirildi, listede yok", r.durum === 200 && !r.veri.paketler.some((p) => p.id === p1), JSON.stringify(r.veri).slice(0, 200));
  sonuc("Dosyasi diskten silindi", !require("fs").existsSync(tY.dosyaYolu(p1)));
  r = await web(berra, "POST", `/tanimlar/terminal/yazilim/${p1}/raftan-kaldir`, {});
  sonuc("Ikinci kez kaldirma -> 404", r.durum === 404);
  r = await web(berra, "POST", `/tanimlar/terminal/yazilim/${p1}/yayinla`, { hedefTumu: true });
  sonuc("Kaldirilan paket yayina alinamaz -> 404", r.durum === 404);
  const paket2 = crypto.randomBytes(50 * 1024);
  r = await yukle("1.5.0", paket2);
  sonuc("Ayni surum numarasi dogru dosyayla yeniden yuklendi -> 201", r.durum === 201 && r.veri.id !== p1, JSON.stringify(r.veri));
  const p2 = r.veri.id;
  r = await yukle("1.5.0", paket2);
  sonuc("Ama rafta varken yine ikinci kez yuklenemez -> 409", r.durum === 409 && r.veri.hata?.kod === "ZATEN_VAR");
  const gecmis = (await db.query("SELECT count(*)::int AS n FROM terminal_guncelleme_olay WHERE yazilim_id = $1", [p1])).rows[0].n;
  sonuc("Kaldirilan paketin gecmisi duruyor", gecmis >= 5, String(gecmis));
  await web(berra, "POST", `/tanimlar/terminal/yazilim/${p2}/yayinla`, { hedefTumu: false, hedefCihazlar: [c2.id] });
  r = await term(c2.anahtar, "/guncelleme", { yazilim: "1.4.4" });
  sonuc("Yeni 1.5.0 teklif ediliyor (eski basarisizliklar ona baglanmiyor)", r.veri?.guncelleme === true && r.veri.yol.endsWith(p2));
  await bildir(c2.anahtar, { olay_id: "k1", surum: "1.5.0", sonuc: "BASLADI" });
  const bag = (await db.query("SELECT yazilim_id FROM terminal_guncelleme_olay WHERE olay_id = 'k1'")).rows[0]?.yazilim_id;
  sonuc("Sonuc bildirimi yeni pakete baglandi", bag === p2, String(bag));
  await web(berra, "POST", "/tanimlar/terminal/yazilim/yayindan-kaldir", {});

  const iz = (await db.query("SELECT count(*)::int AS n FROM degisiklik_izi WHERE tablo IN ('terminal_yazilim','terminal_yazilim_yayin')")).rows[0].n;
  sonuc("Degisiklik izine yazildi (yukleme, yayin, kaldirma, raftan kaldirma)", iz >= 8, String(iz));
  const zincir = (await web(berra, "GET", "/panel/iz-dogrula")).veri;
  sonuc("Iz zinciri saglam", zincir && (zincir.saglam === true || zincir.gecerli === true || zincir.durum === "ok"), JSON.stringify(zincir).slice(0, 200));

  console.log(`\n${gecen} gecti, ${kalan} kaldi\n`);
  await db.end();
  process.exit(kalan ? 1 : 0);
}

main().catch(async (e) => {
  console.error("\nTEST DURDU:", e.message);
  await db.end().catch(() => {});
  process.exit(1);
});
