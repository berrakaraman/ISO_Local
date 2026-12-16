// El terminali sozlesme testi: /api/terminal/v1 uclarini cagirir ve yanitlarin Akin'in
// "Sunucu Entegrasyon Sablonu"ndaki bicimde olup olmadigini kontrol eder.
// Bir degisiklik terminali bozacaksa bu test kirmizi verir; terminal ekraninda gormeden yakalanir.
//
// Calistirma (API calisirken):
//   yerelde:   npm run test:terminal
//   sunucuda:  docker compose exec -T api node scripts/terminal-sozlesme-testi.js
//
// Test kendine gecici bir "TEST-..." cihazi acar ve sonunda o cihazi, oturumlarini, tekrar korumasi
// kayitlarini ve test sirasinda "okundu" isaretlenen bildirimleri siler. Baska hicbir kayda dokunmaz.
// Okuma uclari (2. asama) yalnizca okur. 3a (yazan islemler) burada YALNIZCA kayit yazmayan yollarla denenir:
// yanlis makine, oturumsuz istek, uygunsuz durum... Basarili yazma akisi bos test veritabaninda
// scripts/terminal-islem-testi.js ile denenir (gercek veriye dokunmamak icin).
const crypto = require("crypto");
const { pool: db } = require("../src/config/db");
const t = require("../src/services/terminal");
const pk = require("../src/services/personelKarti");

const API = process.env.API || `http://127.0.0.1:${process.env.PORT || 5001}/api`;
const T = `${API}/terminal/v1`;

let gecen = 0;
let kalan = 0;
let uyari = 0;
const uyar = (m) => {
  uyari++;
  console.log(`  ⚠ ${m}`);
};
const sonuc = (ad, kosul, detay) => {
  if (kosul) {
    gecen++;
    console.log(`  ✔ ${ad}`);
  } else {
    kalan++;
    console.log(`  ✘ ${ad}${detay ? `\n      ${detay}` : ""}`);
  }
};

async function istek(yol, { yontem = "GET", anahtar, govde, basliklar = {}, ham } = {}) {
  const r = await fetch(yol.startsWith("http") ? yol : `${T}${yol}`, {
    method: yontem,
    headers: {
      "Content-Type": "application/json",
      ...(anahtar ? { Authorization: `Bearer ${anahtar}` } : {}),
      "X-Cihaz-Id": "UT-TEST000000",
      "X-Yazilim": "sozlesme-testi",
      ...basliklar,
    },
    body: ham !== undefined ? ham : govde !== undefined ? JSON.stringify(govde) : undefined,
  });
  const metin = await r.text();
  let veri = null;
  try {
    veri = JSON.parse(metin);
  } catch {
    /* JSON degil */
  }
  return { durum: r.status, veri, metin, basliklar: r.headers };
}

// Sozlesmedeki hata govdesi: {"hata": {"kod": "...", "mesaj": "..."}}, mesaj en cok 60 karakter
function hataBicimi(ad, r, beklenenDurum, beklenenKod) {
  const h = r.veri?.hata;
  sonuc(
    `${ad}: ${beklenenDurum}${beklenenKod ? ` ${beklenenKod}` : ""}`,
    r.durum === beklenenDurum && (!beklenenKod || h?.kod === beklenenKod),
    `gelen: ${r.durum} ${r.metin.slice(0, 200)}`,
  );
  sonuc(
    `${ad}: hata govdesi {hata:{kod,mesaj}} ve mesaj <= 60 karakter`,
    h && typeof h.kod === "string" && typeof h.mesaj === "string" && h.mesaj.length > 0 && h.mesaj.length <= 60,
    JSON.stringify(r.veri),
  );
}

async function birimTestleri() {
  console.log("\nYardimci kurallar");
  sonuc("Uzun mesaj 60 karaktere kisalir", t.mesajKisalt("x".repeat(200)).length === 60);
  sonuc("Kisa mesaj degismez", t.mesajKisalt("Kart tanınmadı") === "Kart tanınmadı");
  sonuc("Kart oneki onemsiz: PR-1215 / S-1215 / 1215 / pr-1215", ["PR-1215", "S-1215", "1215", "pr-1215", " PR-1215\r\n"].every((k) => t.kartSicil(k) === "1215"));
  sonuc("Bilinmeyen rol terminalde menu acmaz", t.terminalRolleri(["YENI_ROL"], { YENI_ROL: [] }).length === 0);
  sonuc("Eslesme: KALITE -> OPERATOR", JSON.stringify(t.terminalRolleri(["KALITE"], { KALITE: ["OPERATOR"] })) === '["OPERATOR"]');
  sonuc("Terminalin tanimadigi rol adi asla gonderilmez", t.terminalRolleri(["ADMIN"], { ADMIN: ["ADMIN", "PATRON"] }).join() === "ADMIN");
  const vardiya = [{ ad: "Gece", bas: "22:00", bit: "06:00" }, { ad: "Gunduz", bas: "08:00", bit: "16:00" }];
  sonuc("Gece vardiyasi (23:30) bulunur", t.suAnkiVardiya(vardiya, new Date("2026-12-15T20:30:00Z")).startsWith("Gece"));
  sonuc("Gunduz vardiyasi (10:00) bulunur", t.suAnkiVardiya(vardiya, new Date("2026-12-15T07:00:00Z")).startsWith("Gunduz"));
  sonuc("Vardiya disinda bos metin", t.suAnkiVardiya(vardiya, new Date("2026-12-15T04:00:00Z")) === "");
}

// Personel karti kurallari: gercek kisinin kartina dokunmadan, geri alinan bir islem (ROLLBACK) icinde denenir
async function kartTestleri(firmaId) {
  console.log("\nPersonel karti (guvenli kural)");
  const kod = pk.kartKoduUret("1215");
  sonuc("Kart kodu bicimi PR-<sicil>-<4 karakter>, karistirilan harf yok (0,O,1,I,L,2,Z,5,S,6,G,8,B)", /^PR-1215-[ACDEFHJKMNPQRTUVWXY3479]{4}$/.test(kod), kod);
  sonuc("Kart kodu loglarda maskelenir", pk.kartMaskele("PR-1215-7K3Q") === "PR-1215-••••");
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const k = (await c.query("SELECT id, sicil_no FROM kullanici WHERE firma_id = $1 AND aktif AND sicil_no IS NOT NULL ORDER BY sicil_no LIMIT 1", [firmaId])).rows[0];
    if (!k) return uyar("Sicil numarali aktif kullanici yok; kart kurali denenemedi");
    const once = await pk.kartlaKullaniciBul(c, `PR-${k.sicil_no}`, { firmaId });
    const yeni = pk.kartKoduUret(k.sicil_no);
    await c.query("UPDATE kullanici SET kart_kodu = $2 WHERE id = $1", [k.id, yeni]);
    const kartla = await pk.kartlaKullaniciBul(c, yeni, { firmaId });
    const kucuk = await pk.kartlaKullaniciBul(c, yeni.toLowerCase(), { firmaId });
    const sicille = await pk.kartlaKullaniciBul(c, `PR-${k.sicil_no}`, { firmaId });
    const yanlisEk = await pk.kartlaKullaniciBul(c, `PR-${k.sicil_no}-XXXX`, { firmaId });
    sonuc(`Kart basilmamis kisi sicil ile taninir (PR-${k.sicil_no})`, once?.id === k.id || once === null);
    sonuc("Kart basilinca tam kart koduyla taninir (kucuk harf de olur)", kartla?.id === k.id && kucuk?.id === k.id);
    sonuc("Kart basilinca yalnizca sicil numarasi ARTIK tanimaz", sicille === null);
    sonuc("Eski / sahte kart kodu tanimaz (yenilenen kart gecersiz)", yanlisEk === null);
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
}

async function main() {
  await birimTestleri();

  // Hazirlik: gecici test cihazi
  const firma = (await db.query("SELECT id, kod FROM firma ORDER BY olusturma_zamani LIMIT 1")).rows[0];
  if (!firma) throw new Error("Veritabaninda firma yok");
  await kartTestleri(firma.id);
  const testBaslangic = (await db.query("SELECT now() AS n")).rows[0].n;
  let testKullanici = null; // bildirim "okundu" temizligi yalnizca testin kullandigi kisi icin
  const anahtar = t.anahtarUret();
  const cihazAdi = `TEST-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const cihaz = (
    await db.query(
      "INSERT INTO terminal_cihaz (firma_id, ad, anahtar_ozeti, anahtar_onek) VALUES ($1, $2, $3, $4) RETURNING id",
      [firma.id, cihazAdi, t.anahtarOzeti(anahtar), anahtar.slice(0, 10)],
    )
  ).rows[0];

  try {
    const ayar = await t.ayarOku(db, firma.id);
    const kullanicilar = (
      await db.query("SELECT id, sicil_no, roller, kart_kodu, pin_ozeti IS NOT NULL AS pin_var FROM kullanici WHERE firma_id = $1 AND aktif AND sicil_no IS NOT NULL ORDER BY sicil_no", [firma.id])
    ).rows;
    const yetkili = kullanicilar.find((k) => t.terminalRolleri(k.roller, ayar.eslesme).length);
    const yetkisiz = kullanicilar.find((k) => !t.terminalRolleri(k.roller, ayar.eslesme).length);
    const yetkiliKart = yetkili ? yetkili.kart_kodu || yetkili.sicil_no : null;

    console.log(`\nKimlik (cihaz anahtari) - firma ${firma.kod}, gecici cihaz ${cihazAdi}`);
    hataBicimi("Anahtarsiz istek", await istek("/ping"), 401, "ANAHTAR_YOK");
    hataBicimi("Yanlis anahtar", await istek("/ping", { anahtar: "utk_yanlis" }), 401, "ANAHTAR_GECERSIZ");

    console.log("\n1. GET /ping");
    const ping = await istek("/ping", { anahtar });
    sonuc("200 doner", ping.durum === 200, `${ping.durum} ${ping.metin}`);
    sonuc("Govde JSON ve durum = ok", ping.veri?.durum === "ok", ping.metin);
    sonuc("Date basligi var (cihaz saati buradan ayarlanir)", !!ping.basliklar.get("date"));
    sonuc("Yanit 64 KB'tan kucuk", ping.metin.length < 64 * 1024);
    sonuc("Ping'de guncelleme alani true/false", typeof ping.veri?.guncelleme === "boolean", ping.metin);

    // Uzaktan yazilim guncelleme: yalnizca kayit yazmayan yollar (paket yuklemez, sonuc yazmaz)
    console.log("\nOTA. GET /guncelleme ve paket");
    const gu = await istek("/guncelleme", { anahtar });
    sonuc("GET /guncelleme 200 ve guncelleme true/false", gu.durum === 200 && typeof gu.veri?.guncelleme === "boolean", `${gu.durum} ${gu.metin}`);
    if (gu.veri?.guncelleme === true) {
      sonuc("Teklifte surum, boyut, sha256, yol, kosullar var",
        !!gu.veri.surum && gu.veri.boyut > 0 && /^[0-9a-f]{64}$/.test(gu.veri.sha256) && gu.veri.yol.startsWith("/api/terminal/v1/guncelleme/paket/") && !!gu.veri.kosullar,
        gu.metin);
    }
    hataBicimi("Olmayan paket", await istek(`/guncelleme/paket/${crypto.randomUUID()}`, { anahtar }), 404, "PAKET_YOK");
    hataBicimi("Gecersiz guncelleme sonucu", await istek("/guncelleme/sonuc", { anahtar, yontem: "POST", govde: { surum: "0.0.0", sonuc: "UYDURMA" } }), 400, "SONUC_GECERSIZ");
    const kayit = (await db.query("SELECT cihaz_kimligi, yazilim, son_gorulme FROM terminal_cihaz WHERE id = $1", [cihaz.id])).rows[0];
    sonuc("X-Cihaz-Id ve X-Yazilim cihaz kaydina yazildi", kayit.cihaz_kimligi === "UT-TEST000000" && kayit.yazilim === "sozlesme-testi" && !!kayit.son_gorulme);

    console.log("\n2. POST /oturum ve DELETE /oturum");
    hataBicimi("Kart yok", await istek("/oturum", { yontem: "POST", anahtar, govde: {} }), 400, "KART_YOK");
    hataBicimi("Tanimsiz kart", await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: "PR-99999999" } }), 404, "KART_TANINMADI");
    hataBicimi("Bozuk JSON govdesi", await istek("/oturum", { yontem: "POST", anahtar, ham: "{bozuk" }), 400, "GECERSIZ_JSON");

    if (!yetkili) {
      sonuc("Terminal yetkisi olan, sicil numarali bir kullanici var", false, "Tanimlar -> Kullanicilar / Terminaller'i kontrol edin");
    } else {
      const girisler = yetkili.kart_kodu ? [yetkili.kart_kodu, yetkili.kart_kodu.toLowerCase()] : ["S-", "PR-", ""].map((o) => `${o}${yetkili.sicil_no}`);
      for (const kart of girisler) {
        const r = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart } });
        const v = r.veri || {};
        const bicim =
          r.durum === 200 &&
          v.operator && typeof v.operator.id === "string" && typeof v.operator.ad === "string" &&
          typeof v.vardiya === "string" && typeof v.makine === "string" &&
          Array.isArray(v.roller) && v.roller.length > 0 && v.roller.every((x) => t.TERMINAL_ROLLERI.includes(x));
        sonuc(`Kart "${pk.kartMaskele(kart.toUpperCase())}" ile giris: {operator:{id,ad}, vardiya, makine, roller}`, bicim, `${r.durum} ${r.metin}`);
      }
      const acik = (await db.query("SELECT count(*)::int AS n FROM terminal_oturum WHERE cihaz_id = $1 AND bitis IS NULL", [cihaz.id])).rows[0].n;
      sonuc("Cihazda ayni anda tek acik oturum", acik === 1, `acik oturum: ${acik}`);

      if (yetkili.pin_var) {
        hataBicimi("Yanlis PIN", await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkiliKart, pin: "000000000" } }), 401, "PIN_HATALI");
      }

      console.log("\nTekrar korumasi (Idempotency-Key)");
      const ik = `test-${crypto.randomUUID()}`;
      const ilk = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkiliKart }, basliklar: { "Idempotency-Key": ik } });
      sonuc("Ilk istek kabul edilir", ilk.durum === 200, `${ilk.durum} ${ilk.metin}`);
      const ikinci = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkiliKart }, basliklar: { "Idempotency-Key": ik } });
      sonuc("Ayni anahtar ikinci kez: 409 ve ILK cevabin aynisi", ikinci.durum === 409 && JSON.stringify(ikinci.veri) === JSON.stringify(ilk.veri), `${ikinci.durum} ${ikinci.metin}`);
      const olay = `test-${crypto.randomUUID()}`;
      const o1 = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkiliKart, olay_id: olay } });
      const o2 = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkiliKart, olay_id: olay } });
      sonuc("Govdedeki olay_id de tekrar anahtari sayilir (409 + ilk cevap)", o1.durum === 200 && o2.durum === 409 && JSON.stringify(o2.veri) === JSON.stringify(o1.veri), `${o2.durum} ${o2.metin}`);
      const ik2 = `test-${crypto.randomUUID()}`;
      await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: "PR-99999999" }, basliklar: { "Idempotency-Key": ik2 } });
      const tekrar = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: "PR-99999999" }, basliklar: { "Idempotency-Key": ik2 } });
      sonuc("Basarisiz istegin anahtari saklanmaz (cihaz yeniden deneyebilir)", tekrar.durum === 404, `${tekrar.durum} ${tekrar.metin}`);

      const cikis = await istek("/oturum", { yontem: "DELETE", anahtar });
      sonuc("DELETE /oturum 200 doner", cikis.durum === 200, `${cikis.durum} ${cikis.metin}`);
      const kalanOturum = (await db.query("SELECT count(*)::int AS n FROM terminal_oturum WHERE cihaz_id = $1 AND bitis IS NULL", [cihaz.id])).rows[0].n;
      sonuc("Cikistan sonra acik oturum kalmadi", kalanOturum === 0);
    }
    if (yetkisiz) {
      hataBicimi(`Terminal yetkisi olmayan rol (${yetkisiz.roller.join(",")})`, await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkisiz.kart_kodu || yetkisiz.sicil_no } }), 403, "YETKI_YOK");
    }

    // ================= 3) Okuma uclari (2. asama) =================
    const DURUM_KODLARI = ["planlandi", "uretimde", "duraklatildi", "tamamlandi", "iptal"];
    const isEmriBicimi = (o) =>
      o && typeof o.id === "string" && typeof o.no === "string" && typeof o.urun === "string" && typeof o.makine === "string" &&
      DURUM_KODLARI.includes(o.durum_kod) && typeof o.durum === "string" && typeof o.plan === "number" && typeof o.gercek === "number" &&
      typeof o.birim === "string" && typeof o.operator === "string" && typeof o.termin === "string" &&
      ["sef_planli", "operator_secimli"].includes(o.mod) && typeof o.havuz === "boolean";

    console.log("\n3. GET /is-emirleri");
    const liste = await istek("/is-emirleri", { anahtar });
    sonuc("200 ve {toplam, kayitlar}", liste.durum === 200 && typeof liste.veri?.toplam === "number" && Array.isArray(liste.veri?.kayitlar), `${liste.durum} ${liste.metin.slice(0, 200)}`);
    sonuc("Varsayilan sayfa en cok 5 kayit", (liste.veri?.kayitlar || []).length <= 5);
    sonuc("Her kayit is emri bicimde (id, no, urun, makine, durum_kod, durum, plan, gercek, birim, operator, termin, mod, havuz)", (liste.veri?.kayitlar || []).every(isEmriBicimi), JSON.stringify(liste.veri?.kayitlar?.[0]));
    sonuc("Aktif listede tamamlanan / iptal is yok", (liste.veri?.kayitlar || []).every((k) => !["tamamlandi", "iptal"].includes(k.durum_kod)));
    const tum = await istek("/is-emirleri?durum=tum&adet=20", { anahtar });
    sonuc("durum=tum: tum is emirleri (aktif sayisindan az degil)", tum.durum === 200 && tum.veri.toplam >= liste.veri.toplam && tum.veri.kayitlar.every(isEmriBicimi));
    const bir_ = await istek("/is-emirleri?durum=tum&adet=1&sayfa=1", { anahtar });
    sonuc("adet=1 -> en cok 1 kayit", bir_.durum === 200 && bir_.veri.kayitlar.length <= 1);
    const yokMakine = await istek("/is-emirleri?makine=YOK-MAKINE-999", { anahtar });
    sonuc("Olmayan makine -> bos liste", yokMakine.durum === 200 && yokMakine.veri.toplam === 0);

    const ornek = liste.veri?.kayitlar?.[0] || tum.veri?.kayitlar?.[0];
    if (!ornek) {
      uyar("Veritabaninda hic is emri yok; ayrinti / akis / malzeme uclari denenemedi");
    } else {
      console.log(`\n4. Is emri ${ornek.id}: ayrinti, akis, malzeme`);
      const ayr = await istek(`/is-emirleri/${encodeURIComponent(ornek.id)}`, { anahtar });
      sonuc("GET /is-emirleri/{id} -> {is_emri}", ayr.durum === 200 && isEmriBicimi(ayr.veri?.is_emri) && ayr.veri.is_emri.id === ornek.id, ayr.metin.slice(0, 200));
      const ak = await istek(`/is-emirleri/${encodeURIComponent(ornek.id)}/akis`, { anahtar });
      const adimlar = ak.veri?.adimlar;
      sonuc(
        "GET .../akis -> {adimlar:[{kod, ad, durum, beklenen, okutulan, talimat}]}",
        ak.durum === 200 && Array.isArray(adimlar) && adimlar.length > 0 &&
          adimlar.every((a) => typeof a.kod === "string" && typeof a.ad === "string" && ["bekliyor", "aktif", "tamam"].includes(a.durum) &&
            typeof a.beklenen === "number" && typeof a.okutulan === "number" && typeof a.talimat === "string"),
        ak.metin.slice(0, 300),
      );
      sonuc("Akista en cok bir aktif adim var", (adimlar || []).filter((a) => a.durum === "aktif").length <= 1);
      const mz = await istek(`/is-emirleri/${encodeURIComponent(ornek.id)}/malzeme`, { anahtar });
      const m = mz.veri || {};
      sonuc(
        "GET .../malzeme -> {gereken, okutulan, birim, toplam, kayitlar:[{lot, ad, raf, miktar, birim, durum}]}",
        mz.durum === 200 && typeof m.gereken === "number" && typeof m.okutulan === "number" && typeof m.birim === "string" &&
          typeof m.toplam === "number" && Array.isArray(m.kayitlar) &&
          m.kayitlar.every((k) => typeof k.lot === "string" && typeof k.ad === "string" && typeof k.raf === "string" &&
            typeof k.miktar === "number" && typeof k.birim === "string" && typeof k.durum === "string"),
        mz.metin.slice(0, 300),
      );
    }
    hataBicimi("Olmayan is emri", await istek("/is-emirleri/IE-YOK-0000", { anahtar }), 404, "YOK");
    hataBicimi("Olmayan is emrinin akisi", await istek("/is-emirleri/IE-YOK-0000/akis", { anahtar }), 404, "YOK");

    console.log("\n5. GET /secenekler");
    for (const tur of ["durus", "hata"]) {
      const s_ = await istek(`/secenekler/${tur}`, { anahtar });
      const l = s_.veri?.secenekler;
      sonuc(
        `${tur}: {secenekler:[{kod, ad}]}, en cok 8 secenek, ad en cok 26 karakter`,
        s_.durum === 200 && Array.isArray(l) && l.length <= 8 && l.every((x) => typeof x.kod === "string" && typeof x.ad === "string" && x.ad.length <= 26),
        s_.metin.slice(0, 300),
      );
    }
    const hataSayisi = (await db.query("SELECT count(*)::int AS n FROM hata_kodu WHERE firma_id = $1 AND aktif", [firma.id])).rows[0].n;
    if (hataSayisi > 8) uyar(`Aktif hata kodu ${hataSayisi} tane; terminale ilk 8'i gidiyor (terminal-kurallar.js)`);
    const bilinmeyen = await istek("/secenekler/boyle-liste-yok", { anahtar });
    sonuc("Bilinmeyen liste -> bos liste", bilinmeyen.durum === 200 && Array.isArray(bilinmeyen.veri?.secenekler) && bilinmeyen.veri.secenekler.length === 0);

    console.log("\n6. GET /bildirimler");
    const bicimB = (v) =>
      v && typeof v.toplam === "number" && typeof v.okunmamis === "number" && Array.isArray(v.kayitlar) &&
      v.kayitlar.every((b) => typeof b.id === "string" && typeof b.is_emri_id === "string" && typeof b.baslik === "string" &&
        typeof b.alt === "string" && b.alt.length <= 60 && typeof b.zaman === "string" && typeof b.okundu === "boolean");
    const b0 = await istek("/bildirimler", { anahtar });
    sonuc("{toplam, okunmamis, kayitlar:[{id, is_emri_id, baslik, alt, zaman, okundu}]}", b0.durum === 200 && bicimB(b0.veri), b0.metin.slice(0, 300));
    if (yetkili) {
      testKullanici = yetkili.id;
      await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkiliKart } });
      const once = await istek("/bildirimler", { anahtar });
      const isaret = await istek("/bildirimler?isaretle=1&adet=2", { anahtar });
      const sonra = await istek("/bildirimler", { anahtar });
      const beklenen = Math.max(0, once.veri.okunmamis - isaret.veri.kayitlar.filter((b) => !b.okundu).length);
      sonuc("isaretle=1: o sayfadakiler okundu sayilir", bicimB(isaret.veri) && sonra.veri.okunmamis === beklenen, `once ${once.veri.okunmamis}, sonra ${sonra.veri.okunmamis}, beklenen ${beklenen}`);
      await istek("/oturum", { yontem: "DELETE", anahtar });
    }

    console.log("\n7. POST /okutma: serbest okutma");
    const sonucBicimi = (v) =>
      v && ["OK", "UYARI", "HATA"].includes(v.sonuc) && typeof v.baslik === "string" && Array.isArray(v.satirlar) &&
      v.satirlar.every((x) => typeof x === "string") && typeof v.sonraki_talimat === "string" && typeof v.adim_tamam === "boolean";
    const makineKod = (await db.query("SELECT kod FROM makine WHERE firma_id = $1 ORDER BY kod LIMIT 1", [firma.id])).rows[0]?.kod;
    const birimBarkod = (await db.query("SELECT barkod FROM birim WHERE firma_id = $1 ORDER BY olusturma_zamani DESC LIMIT 1", [firma.id])).rows[0]?.barkod;
    for (const [ad, barkod] of [["makine", makineKod], ["birim", birimBarkod]]) {
      if (!barkod) continue;
      const r = await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod, baglam: { tur: "serbest" } } });
      sonuc(`Serbest okutma (${ad} ${barkod}) -> OK, BARKOD BİLGİSİ`, r.durum === 200 && sonucBicimi(r.veri) && r.veri.sonuc === "OK", r.metin.slice(0, 200));
    }
    const tanimsiz = await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: "XX-YOK-0000" } });
    sonuc("Tanimsiz barkod -> UYARI, TANINMADI", tanimsiz.durum === 200 && sonucBicimi(tanimsiz.veri) && tanimsiz.veri.sonuc === "UYARI", tanimsiz.metin);
    const qr = await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: `https://ornek/b/${makineKod || "X"}` } });
    sonuc("QR adresi de cozulur", qr.durum === 200 && qr.veri?.sonuc === (makineKod ? "OK" : "UYARI"), qr.metin);
    hataBicimi("Bos barkod", await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: "" } }), 400, "BARKOD_YOK");
    const depoOkutma = await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: birimBarkod || "X", baglam: { tur: "depo", islem: "cekis" } } });
    sonuc("Depo okutmasi (5. asama) -> 200 UYARI, kayit yok", depoOkutma.durum === 200 && sonucBicimi(depoOkutma.veri) && depoOkutma.veri.sonuc === "UYARI", depoOkutma.metin);

    // ---- 3a: kayit YAZMAYAN yollar (gercek veride guvenle denenir) ----
    console.log("\n8. Is emri okutmasi, baslat / duraklat (3a) ve is emri islemi (3b) - kayit yazmayan kontroller");
    const ayar3 = await t.ayarOku(db, firma.id);
    const islemci = kullanicilar.find((k) => t.terminalRolleri(k.roller, ayar3.eslesme).length && (k.roller || []).some((r) => ["ADMIN", "OPERATOR", "SEF"].includes(r)));
    // Baslamamis, makinesi henuz okutulmamis bir is emri ve ONUN makinesi olmayan baska bir makine
    const planli = (
      await db.query(
        `SELECT ie.no, ie.durum, ie.makine_id, m.kod AS makine_kod,
                (SELECT x.kod FROM makine x WHERE x.firma_id = ie.firma_id AND x.id <> ie.makine_id ORDER BY x.kod LIMIT 1) AS baska_makine
           FROM is_emri ie JOIN makine m ON m.id = ie.makine_id
          WHERE ie.firma_id = $1 AND ie.durum = 'PLANLANDI'
            AND NOT EXISTS (SELECT 1 FROM terminal_makine_dogrulama d WHERE d.is_emri_id = ie.id AND d.makine_id = ie.makine_id)
          ORDER BY ie.olusturma_zamani DESC LIMIT 1`,
        [firma.id],
      )
    ).rows[0];
    const ieNo = planli?.no || ornek?.id || "IE-YOK-0000";
    hataBicimi("Oturum yokken is emri okutmasi", await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: "X", baglam: { tur: "is_emri", is_emri_id: ieNo } } }), 401, "OTURUM_YOK");
    hataBicimi("Oturum yokken baslat", await istek(`/is-emirleri/${encodeURIComponent(ieNo)}/durum`, { yontem: "POST", anahtar, govde: { islem: "baslat" } }), 401, "OTURUM_YOK");
    if (!islemci) {
      uyar("Operator / Uretim sefi / Yonetici rolu olan sicilli kullanici yok; 3a kontrolleri atlandi");
    } else {
      await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: islemci.kart_kodu || islemci.sicil_no } });
      hataBicimi("Bilinmeyen islem", await istek(`/is-emirleri/${encodeURIComponent(ieNo)}/durum`, { yontem: "POST", anahtar, govde: { islem: "patlat" } }), 400, "ISLEM");
      hataBicimi("Olmayan is emrini baslat", await istek("/is-emirleri/IE-YOK-0000/durum", { yontem: "POST", anahtar, govde: { islem: "baslat" } }), 404, "YOK");
      const yokIe = await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: "X", baglam: { tur: "is_emri", is_emri_id: "IE-YOK-0000" } } });
      sonuc("Olmayan is emrinde okutma -> HATA, İŞ EMRİ YOK", yokIe.durum === 200 && sonucBicimi(yokIe.veri) && yokIe.veri.sonuc === "HATA" && yokIe.veri.baslik === "İŞ EMRİ YOK", yokIe.metin);
      if (!planli) {
        uyar("Baslamamis (PLANLANDI) ve makinesi okutulmamis is emri yok; yanlis makine / baslat kontrolleri atlandi");
      } else {
        const durumSorgu = `SELECT durum, (SELECT count(*) FROM is_emri_baglama g WHERE g.is_emri_id = ie.id) AS bag,
                                   (SELECT count(*) FROM birim b WHERE b.is_emri_id = ie.id) AS birim
                              FROM is_emri ie WHERE no = $1 AND firma_id = $2`;
        const onceki = (await db.query(durumSorgu, [planli.no, firma.id])).rows[0];
        if (planli.baska_makine) {
          const ym = await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: planli.baska_makine, baglam: { tur: "is_emri", is_emri_id: planli.no } } });
          sonuc(`${planli.no}: yanlis makine (${planli.baska_makine}) -> HATA, YANLIŞ MAKİNE`, ym.durum === 200 && sonucBicimi(ym.veri) && ym.veri.sonuc === "HATA" && ym.veri.baslik === "YANLIŞ MAKİNE", ym.metin);
        }
        const yb = await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: "RM-YOK-0000", baglam: { tur: "is_emri", is_emri_id: planli.no } } });
        sonuc(`${planli.no}: baslamadan tanimsiz bobin -> HATA (kayit yok)`, yb.durum === 200 && yb.veri?.sonuc === "HATA", yb.metin);
        hataBicimi(`${planli.no}: baslamamis is duraklatilir`, await istek(`/is-emirleri/${encodeURIComponent(planli.no)}/durum`, { yontem: "POST", anahtar, govde: { islem: "duraklat", neden: "MOLA" } }), 409, "YANLIS_DURUM");
        // BASLAT yalnizca "makine okutulmadi" diye REDDEDILECEGI kesinse denenir (gercek is baslamasin)
        const dogrulandi = (await db.query("SELECT 1 FROM terminal_makine_dogrulama d JOIN is_emri ie ON ie.id = d.is_emri_id WHERE ie.no = $1 AND d.makine_id = ie.makine_id", [planli.no])).rowCount;
        if (ayar3.makineZorunlu && !dogrulandi) {
          hataBicimi(`${planli.no}: makine okutulmadan baslat`, await istek(`/is-emirleri/${encodeURIComponent(planli.no)}/durum`, { yontem: "POST", anahtar, govde: { islem: "baslat" } }), 409, "MAKINE");
        } else {
          uyar("Makine dogrulama ayari kapali; 'makine okutulmadan baslat' denemesi yapilmadi (is gercekten baslardi)");
        }
        if (planli.baska_makine) {
          const cd = await istek("/okutma", {
            yontem: "POST", anahtar,
            govde: { barkod: planli.baska_makine, baglam: { tur: "is_emri", is_emri_id: planli.no }, operator_id: islemci.sicil_no, cevrimdisi: true },
          });
          const sorun = (await db.query("SELECT count(*)::int AS n FROM terminal_sorun WHERE cihaz_id = $1", [cihaz.id])).rows[0].n;
          sonuc("Cevrimdisi gelen hatali okutma 'Sorunlu okutmalar'a yazilir", cd.veri?.sonuc === "HATA" && sorun === 1, `${cd.metin} sorun=${sorun}`);
        }
        // 3b: baslamamis iste makara / bitir / karantina reddedilir (kayit yazmaz); kabul kayit yazmaz
        const isl = (govde) => istek(`/is-emirleri/${encodeURIComponent(planli.no)}/islem`, { yontem: "POST", anahtar, govde });
        const islemHata = (ad, r, baslik) =>
          sonuc(`${planli.no}: ${ad} -> HATA, ${baslik}`, r.durum === 200 && sonucBicimi(r.veri) && r.veri.sonuc === "HATA" && r.veri.baslik === baslik && !!r.veri.is_emri, r.metin.slice(0, 200));
        islemHata("baslamamis iste makara bitti", await isl({ islem: "top-bitir", metraj: 1 }), "ÖNCE BAŞLATIN");
        islemHata("baslamamis isi bitir", await isl({ islem: "bitir", artan_kg: 0 }), "ÖNCE BAŞLATIN");
        // "Diger" hata kodu tanimliysa tanimsiz kod ona yazilmak istenir, is baslamadigi icin yine reddedilir
        const krRed = await isl({ islem: "karantina", hata_kodu: "YOK-KOD-0", miktar: 1 });
        sonuc(`${planli.no}: tanimsiz hata koduyla karantina -> HATA (kayit yok)`, krRed.durum === 200 && krRed.veri?.sonuc === "HATA" && ["HATA KODU YOK", "ÖNCE BAŞLATIN"].includes(krRed.veri.baslik), krRed.metin.slice(0, 200));
        const kb = await isl({ islem: "kabul" });
        sonuc(`${planli.no}: kabul -> UYARI, ZATEN ATANMIŞ (havuz yok)`, kb.durum === 200 && kb.veri?.sonuc === "UYARI" && !!kb.veri.is_emri, kb.metin.slice(0, 200));
        const sonra = (await db.query(durumSorgu, [planli.no, firma.id])).rows[0];
        const mkKayit = (await db.query("SELECT count(*)::int AS n FROM terminal_makine_dogrulama WHERE cihaz_id = $1", [cihaz.id])).rows[0].n;
        sonuc(`${planli.no} bu denemelerden sonra degismedi (durum, baglama, makara/karantina, makine okutmasi)`, onceki.durum === sonra.durum && onceki.bag === sonra.bag && onceki.birim === sonra.birim && mkKayit === 0, `${JSON.stringify(onceki)} -> ${JSON.stringify(sonra)}, makine kaydi ${mkKayit}`);
      }
      await istek("/oturum", { yontem: "DELETE", anahtar });
    }
    hataBicimi("Oturum yokken is emri islemi (3b)", await istek(`/is-emirleri/${encodeURIComponent(ieNo)}/islem`, { yontem: "POST", anahtar, govde: { islem: "bitir", artan_kg: 0 } }), 401, "OTURUM_YOK");

    console.log("\nSozlesmede olmayan adres");
    hataBicimi("GET /boyle-bir-uc-yok", await istek("/boyle-bir-uc-yok", { anahtar }), 404, "ADRES_YOK");

    console.log("\nIptal edilen cihaz");
    await db.query("UPDATE terminal_cihaz SET aktif = false WHERE id = $1", [cihaz.id]);
    hataBicimi("Iptal edilmis anahtar", await istek("/ping", { anahtar }), 401, "ANAHTAR_GECERSIZ");

    console.log("\nMevcut sistem etkilenmedi");
    const saglik = await istek(`${API}/saglik`);
    sonuc("GET /api/saglik 200", saglik.durum === 200 && saglik.veri?.durum === "ok", saglik.metin);
    const web = await istek(`${API}/tanimlar`);
    sonuc("Web uclari hala kullanici oturumu istiyor (401 OTURUM_YOK)", web.durum === 401 && web.veri?.hata?.kod === "OTURUM_YOK", web.metin);
  } finally {
    if (testKullanici) await db.query("DELETE FROM terminal_bildirim_okundu WHERE zaman >= $1 AND kullanici_id = $2", [testBaslangic, testKullanici]);
    await db.query("DELETE FROM terminal_guncelleme_olay WHERE cihaz_id = $1", [cihaz.id]);
    await db.query("DELETE FROM terminal_istek WHERE cihaz_id = $1", [cihaz.id]);
    await db.query("DELETE FROM terminal_sorun WHERE cihaz_id = $1", [cihaz.id]);
    await db.query("DELETE FROM terminal_makine_dogrulama WHERE cihaz_id = $1", [cihaz.id]);
    await db.query("DELETE FROM terminal_oturum WHERE cihaz_id = $1", [cihaz.id]);
    await db.query("DELETE FROM terminal_cihaz WHERE id = $1", [cihaz.id]);
    console.log(`\n(gecici cihaz ${cihazAdi} ve kayitlari silindi)`);
  }

  console.log(`\nSONUC: ${gecen} gecti, ${kalan} kaldi${uyari ? `, ${uyari} uyari` : ""}`);
  console.log(kalan ? "TERMINAL SOZLESME TESTI BASARISIZ" : "TERMINAL SOZLESME TESTI TAMAM");
  await db.end();
  process.exit(kalan ? 1 : 0);
}

main().catch(async (err) => {
  console.error("\n[TEST CALISAMADI]", err.message);
  await db.end().catch(() => {});
  process.exit(2);
});
