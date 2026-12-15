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
// Okuma uclari (2. asama) yalnizca okur.
const crypto = require("crypto");
const { pool: db } = require("../src/config/db");
const t = require("../src/services/terminal");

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

async function main() {
  await birimTestleri();

  // Hazirlik: gecici test cihazi
  const firma = (await db.query("SELECT id, kod FROM firma ORDER BY olusturma_zamani LIMIT 1")).rows[0];
  if (!firma) throw new Error("Veritabaninda firma yok");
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
      await db.query("SELECT id, sicil_no, roller, pin_ozeti IS NOT NULL AS pin_var FROM kullanici WHERE firma_id = $1 AND aktif AND sicil_no IS NOT NULL ORDER BY sicil_no", [firma.id])
    ).rows;
    const yetkili = kullanicilar.find((k) => t.terminalRolleri(k.roller, ayar.eslesme).length);
    const yetkisiz = kullanicilar.find((k) => !t.terminalRolleri(k.roller, ayar.eslesme).length);

    console.log(`\nKimlik (cihaz anahtari) - firma ${firma.kod}, gecici cihaz ${cihazAdi}`);
    hataBicimi("Anahtarsiz istek", await istek("/ping"), 401, "ANAHTAR_YOK");
    hataBicimi("Yanlis anahtar", await istek("/ping", { anahtar: "utk_yanlis" }), 401, "ANAHTAR_GECERSIZ");

    console.log("\n1. GET /ping");
    const ping = await istek("/ping", { anahtar });
    sonuc("200 doner", ping.durum === 200, `${ping.durum} ${ping.metin}`);
    sonuc("Govde JSON ve durum = ok", ping.veri?.durum === "ok", ping.metin);
    sonuc("Date basligi var (cihaz saati buradan ayarlanir)", !!ping.basliklar.get("date"));
    sonuc("Yanit 64 KB'tan kucuk", ping.metin.length < 64 * 1024);
    const kayit = (await db.query("SELECT cihaz_kimligi, yazilim, son_gorulme FROM terminal_cihaz WHERE id = $1", [cihaz.id])).rows[0];
    sonuc("X-Cihaz-Id ve X-Yazilim cihaz kaydina yazildi", kayit.cihaz_kimligi === "UT-TEST000000" && kayit.yazilim === "sozlesme-testi" && !!kayit.son_gorulme);

    console.log("\n2. POST /oturum ve DELETE /oturum");
    hataBicimi("Kart yok", await istek("/oturum", { yontem: "POST", anahtar, govde: {} }), 400, "KART_YOK");
    hataBicimi("Tanimsiz kart", await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: "PR-99999999" } }), 404, "KART_TANINMADI");
    hataBicimi("Bozuk JSON govdesi", await istek("/oturum", { yontem: "POST", anahtar, ham: "{bozuk" }), 400, "GECERSIZ_JSON");

    if (!yetkili) {
      sonuc("Terminal yetkisi olan, sicil numarali bir kullanici var", false, "Tanimlar -> Kullanicilar / Terminaller'i kontrol edin");
    } else {
      for (const onek of ["S-", "PR-", ""]) {
        const r = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: `${onek}${yetkili.sicil_no}` } });
        const v = r.veri || {};
        const bicim =
          r.durum === 200 &&
          v.operator && typeof v.operator.id === "string" && typeof v.operator.ad === "string" &&
          typeof v.vardiya === "string" && typeof v.makine === "string" &&
          Array.isArray(v.roller) && v.roller.length > 0 && v.roller.every((x) => t.TERMINAL_ROLLERI.includes(x));
        sonuc(`Kart "${onek}${yetkili.sicil_no}" ile giris: {operator:{id,ad}, vardiya, makine, roller}`, bicim, `${r.durum} ${r.metin}`);
      }
      const acik = (await db.query("SELECT count(*)::int AS n FROM terminal_oturum WHERE cihaz_id = $1 AND bitis IS NULL", [cihaz.id])).rows[0].n;
      sonuc("Cihazda ayni anda tek acik oturum", acik === 1, `acik oturum: ${acik}`);

      if (yetkili.pin_var) {
        hataBicimi("Yanlis PIN", await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkili.sicil_no, pin: "000000000" } }), 401, "PIN_HATALI");
      }

      console.log("\nTekrar korumasi (Idempotency-Key)");
      const ik = `test-${crypto.randomUUID()}`;
      const ilk = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkili.sicil_no }, basliklar: { "Idempotency-Key": ik } });
      sonuc("Ilk istek kabul edilir", ilk.durum === 200, `${ilk.durum} ${ilk.metin}`);
      const ikinci = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkili.sicil_no }, basliklar: { "Idempotency-Key": ik } });
      sonuc("Ayni anahtar ikinci kez: 409 ve ILK cevabin aynisi", ikinci.durum === 409 && JSON.stringify(ikinci.veri) === JSON.stringify(ilk.veri), `${ikinci.durum} ${ikinci.metin}`);
      const olay = `test-${crypto.randomUUID()}`;
      const o1 = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkili.sicil_no, olay_id: olay } });
      const o2 = await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkili.sicil_no, olay_id: olay } });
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
      hataBicimi(`Terminal yetkisi olmayan rol (${yetkisiz.roller.join(",")})`, await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkisiz.sicil_no } }), 403, "YETKI_YOK");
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
      await istek("/oturum", { yontem: "POST", anahtar, govde: { kart: yetkili.sicil_no } });
      const once = await istek("/bildirimler", { anahtar });
      const isaret = await istek("/bildirimler?isaretle=1&adet=2", { anahtar });
      const sonra = await istek("/bildirimler", { anahtar });
      const beklenen = Math.max(0, once.veri.okunmamis - isaret.veri.kayitlar.filter((b) => !b.okundu).length);
      sonuc("isaretle=1: o sayfadakiler okundu sayilir", bicimB(isaret.veri) && sonra.veri.okunmamis === beklenen, `once ${once.veri.okunmamis}, sonra ${sonra.veri.okunmamis}, beklenen ${beklenen}`);
      await istek("/oturum", { yontem: "DELETE", anahtar });
    }

    console.log("\n7. POST /okutma (2. asama: yalnizca serbest okutma) ve henuz acik olmayan islemler");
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
    const ieOkutma = await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: makineKod || "X", baglam: { tur: "is_emri", is_emri_id: ornek?.id || "X" } } });
    sonuc("Is emri okutmasi (3. asama) -> 200 UYARI, kayit yok", ieOkutma.durum === 200 && sonucBicimi(ieOkutma.veri) && ieOkutma.veri.sonuc === "UYARI", ieOkutma.metin);
    hataBicimi("Bos barkod", await istek("/okutma", { yontem: "POST", anahtar, govde: { barkod: "" } }), 400, "BARKOD_YOK");
    if (ornek) {
      hataBicimi("Is emri durum degistirme (3. asama)", await istek(`/is-emirleri/${encodeURIComponent(ornek.id)}/durum`, { yontem: "POST", anahtar, govde: { islem: "baslat" } }), 409, "HENUZ_ACIK_DEGIL");
      hataBicimi("Is emri islemi (3. asama)", await istek(`/is-emirleri/${encodeURIComponent(ornek.id)}/islem`, { yontem: "POST", anahtar, govde: { islem: "top-bitir", metraj: 1 } }), 409, "HENUZ_ACIK_DEGIL");
      const sonraki = await istek(`/is-emirleri/${encodeURIComponent(ornek.id)}`, { anahtar });
      sonuc("Bu denemelerden sonra is emri degismedi", JSON.stringify(sonraki.veri?.is_emri) === JSON.stringify(ornek) || sonraki.veri?.is_emri?.durum_kod === ornek.durum_kod);
    }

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
    await db.query("DELETE FROM terminal_istek WHERE cihaz_id = $1", [cihaz.id]);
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
