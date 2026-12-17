// El terminali uclari: /api/terminal/v1/...  (Akin Alemdar'in "Sunucu Entegrasyon Sablonu" sozlesmesi)
// 1. asama: kimlik (cihaz anahtari), nabiz (ping), personel karti ile oturum ve ortak kurallar.
// 2. asama: okuma uclari (is emirleri, akis, malzeme, secenekler, bildirimler).
// 3a: is emri baglaminda okutma (makine dogrulama, hammadde baglama) ve baslat / duraklat / devam.
// 3b: is emri islemi (makara bitti, karantina, isi bitir, kabul) ve onay bildirimleri.
//
// Ortak kurallar (sozlesme):
//   - Kimlik: Authorization: Bearer <cihaz anahtari>. Anahtar cihaz basinadir ve iptal edilebilir.
//   - Gelen basliklar: X-Cihaz-Id: UT-<MAC>, X-Yazilim: <surum>
//   - Hata govdesi: {"hata": {"kod": "...", "mesaj": "..."}}; mesaj ekranda aynen gorunur, en cok 60 karakter.
//   - Idempotency-Key ayni gelirse yeni kayit acilmaz, 409 doner.
//   - Yanitlardaki Date basligi cihaz saatini ayarlar (Node her yanita ekler).
// Bu dosyadaki yanitlar camelCase'e CEVRILMEZ: terminal alan adlarini sozlesmedeki gibi bekler.
const express = require("express");
const bcrypt = require("bcryptjs");
const { pool, tx } = require("../config/db");
const { HttpHata, sar } = require("../lib/hata");
const t = require("../services/terminal");
const v = require("../services/terminal-veri");
const { kartlaKullaniciBul } = require("../services/personelKarti");
const islem = require("../services/terminal-islem");
const yazilim = require("../services/terminal-yazilim");

const router = express.Router();
const hata = (durum, kod, mesaj) => new HttpHata(durum, mesaj, kod);

// ---- Kimlik: cihaz anahtari ----
async function cihazDogrula(req, _res, next) {
  try {
    const baslik = req.headers.authorization || "";
    const anahtar = baslik.startsWith("Bearer ") ? baslik.slice(7).trim() : "";
    if (!anahtar) throw hata(401, "ANAHTAR_YOK", "Cihaz anahtarı gerekli");
    const r = await pool.query(
      `SELECT c.id, c.firma_id, c.ad, c.aktif, f.saat_dilimi
         FROM terminal_cihaz c JOIN firma f ON f.id = c.firma_id WHERE c.anahtar_ozeti = $1`,
      [t.anahtarOzeti(anahtar)],
    );
    const cihaz = r.rows[0];
    if (!cihaz || !cihaz.aktif) throw hata(401, "ANAHTAR_GECERSIZ", "Cihaz anahtarı geçersiz");

    const kimlik = String(req.headers["x-cihaz-id"] || "").slice(0, 60) || null;
    const yazilim = String(req.headers["x-yazilim"] || "").slice(0, 60) || null;
    const ekran = String(req.headers["x-ekran"] || "").slice(0, 60) || null; // istege bagli: ekran (DWIN) surumu
    const g = await pool.query(
      `UPDATE terminal_cihaz SET son_gorulme = now(),
              cihaz_kimligi = COALESCE($2, cihaz_kimligi), yazilim = COALESCE($3, yazilim),
              ekran_yazilim = COALESCE($4, ekran_yazilim)
        WHERE id = $1 RETURNING yazilim`,
      [cihaz.id, kimlik, yazilim, ekran],
    );
    cihaz.yazilim = g.rows[0]?.yazilim || null; // guncelleme karari bu surumle verilir
    req.cihaz = cihaz;
    // Mevcut servislerin kullandigi baglam: degisiklik izinde "cihaz" olarak terminalin adi gorunur
    req.ctx = { firmaId: cihaz.firma_id, kullaniciId: null, cihaz: kimlik || cihaz.ad };
    next();
  } catch (err) {
    next(err);
  }
}

// ---- Tekrar korumasi (Idempotency-Key basligi ya da govdedeki olay_id) ----
// Basarili (2xx) islemin anahtari ve CEVABI saklanir. Ayni anahtar tekrar gelirse yeni kayit acilmaz;
// terminal ilk cevabin aynisini 409 ile alir (deneme_sunucusu.py ile ayni davranis).
// Islem basarisiz olursa anahtar silinir, cihaz ayni islemi yeniden deneyebilir.
async function tekrarKoruma(req, res, next) {
  try {
    const ham = req.headers["idempotency-key"] || req.body?.olay_id;
    if (!ham || req.method === "GET") return next();
    const F = req.cihaz.firma_id;
    const anahtar = String(ham).slice(0, 100);
    const r = await pool.query(
      `INSERT INTO terminal_istek (firma_id, anahtar, cihaz_id, yol) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING RETURNING anahtar`,
      [F, anahtar, req.cihaz.id, `${req.method} ${req.path}`],
    );
    if (!r.rowCount) {
      const eski = await pool.query("SELECT cevap FROM terminal_istek WHERE firma_id = $1 AND anahtar = $2", [F, anahtar]);
      if (eski.rows[0]?.cevap) return res.status(409).json(eski.rows[0].cevap);
      throw hata(409, "TEKRAR", "Bu işlem daha önce kaydedildi"); // ilk istek hala isleniyor
    }
    const json = res.json.bind(res);
    res.json = (govde) => {
      res.locals.terminalCevap = govde;
      return json(govde);
    };
    res.on("finish", () => {
      const basarili = res.statusCode >= 200 && res.statusCode < 300;
      const q = basarili
        ? pool.query("UPDATE terminal_istek SET durum = $3, cevap = $4 WHERE firma_id = $1 AND anahtar = $2", [
            F, anahtar, res.statusCode, res.locals.terminalCevap ?? null,
          ])
        : pool.query("DELETE FROM terminal_istek WHERE firma_id = $1 AND anahtar = $2", [F, anahtar]);
      q.catch((e) => console.error("[terminal] tekrar korumasi kaydi yazilamadi:", e.message));
    });
    next();
  } catch (err) {
    next(err);
  }
}

router.use(cihazDogrula, tekrarKoruma);

// ---- 1. GET /ping : dakikada bir nabiz ----
// "guncelleme": true ise bu terminal icin yayinda yeni yazilim paketi var (ayrinti: GET /guncelleme).
router.get(
  "/ping",
  sar(async (req, res) => {
    let guncelleme = false;
    try {
      guncelleme = !!(await yazilim.teklif(pool, req.cihaz));
    } catch (e) {
      console.error("[terminal] guncelleme kontrolu yapilamadi:", e.message); // nabiz yine cevap verir
    }
    res.json({ durum: "ok", zaman: new Date().toISOString(), cihaz: req.cihaz.ad, guncelleme });
  }),
);

// ---- 2. POST /oturum : personel karti okutulunca ----
// Istek: {"kart": "S-1043"}  (Tanimlar -> Terminaller'de "PIN sor" aciksa: {"kart", "pin"})
// Yanit: {"operator": {"id", "ad"}, "vardiya", "makine", "roller": [...]}
const denemeler = new Map(); // cihaz + kart basina: 5 dakikada en cok 10 hatali deneme
function denemeKontrol(anahtar) {
  const k = denemeler.get(anahtar);
  if (!k) return;
  if (Date.now() - k.ilk > 5 * 60 * 1000) return denemeler.delete(anahtar);
  if (k.sayi >= 10) throw hata(429, "COK_DENEME", "Çok fazla hatalı deneme, 5 dk bekleyin");
}
function denemeHatali(anahtar) {
  const k = denemeler.get(anahtar) || { sayi: 0, ilk: Date.now() };
  k.sayi++;
  denemeler.set(anahtar, k);
}

router.post(
  "/oturum",
  sar(async (req, res) => {
    const kart = req.body?.kart;
    if (kart === undefined || kart === null || String(kart).trim() === "") throw hata(400, "KART_YOK", "Personel kartı okutun");
    const F = req.cihaz.firma_id;
    const kod = String(kart).trim().toUpperCase().slice(0, 60);
    const deneme = `${req.cihaz.id}:${kod}`;
    denemeKontrol(deneme);

    // Kart kodu (PR-1215-7K3Q) ya da henuz karti basilmamis kiside sicil no (services/personelKarti.js)
    const k = await kartlaKullaniciBul(pool, kart, { firmaId: F });
    if (!k) {
      denemeHatali(deneme);
      throw hata(404, "KART_TANINMADI", "Kart tanınmadı");
    }

    const ayar = await t.ayarOku(pool, F);
    const pin = req.body?.pin === undefined || req.body?.pin === null ? "" : String(req.body.pin).trim();
    if (ayar.pinZorunlu && !pin) throw hata(401, "PIN_GEREKLI", "PIN gerekli");
    if (pin) {
      const dogru = k.pin_ozeti && (await bcrypt.compare(pin, k.pin_ozeti));
      if (!dogru) {
        denemeHatali(deneme);
        throw hata(401, "PIN_HATALI", "PIN hatalı");
      }
    }

    const roller = t.terminalRolleri(k.roller, ayar.eslesme);
    if (!roller.length) throw hata(403, "YETKI_YOK", "Terminal yetkiniz yok");
    denemeler.delete(deneme);

    // Bu cihazda acik kalmis oturum varsa kapanir; her cihazda ayni anda tek oturum
    await tx(async (c) => {
      await c.query("UPDATE terminal_oturum SET bitis = now() WHERE cihaz_id = $1 AND bitis IS NULL", [req.cihaz.id]);
      await c.query("INSERT INTO terminal_oturum (firma_id, cihaz_id, kullanici_id) VALUES ($1, $2, $3)", [F, req.cihaz.id, k.id]);
    });

    res.json({
      operator: { id: k.sicil_no, ad: t.mesajKisalt(k.ad_soyad, 40) },
      vardiya: t.suAnkiVardiya(k.firma_ayarlar?.vardiyalar, new Date(), k.saat_dilimi || "Europe/Istanbul"),
      makine: "", // operatore sabit makine atanmiyor; makine is emrinden gelir (3. asama)
      roller,
    });
  }),
);

// ---- 2. DELETE /oturum : cikis ----
router.delete(
  "/oturum",
  sar(async (req, res) => {
    await pool.query("UPDATE terminal_oturum SET bitis = now() WHERE cihaz_id = $1 AND bitis IS NULL", [req.cihaz.id]);
    res.json({ durum: "ok" });
  }),
);

// =================== 2. asama: okuma uclari (kayit yazmaz) ===================
// Kurallar: services/terminal-kurallar.js   Veri: services/terminal-veri.js

async function oturumKullanicisi(cihazId) {
  const r = await pool.query(
    "SELECT kullanici_id FROM terminal_oturum WHERE cihaz_id = $1 AND bitis IS NULL ORDER BY baslangic DESC LIMIT 1",
    [cihazId],
  );
  return r.rows[0]?.kullanici_id || null;
}

async function isEmriGetir(req) {
  const ie = await v.isEmriBul(pool, req.cihaz.firma_id, req.params.id);
  if (!ie) throw hata(404, "YOK", "İş emri bulunamadı");
  return ie;
}

// GET /bildirimler?sayfa=1&adet=5&isaretle=1
router.get(
  "/bildirimler",
  sar(async (req, res) => {
    const kullanici = await oturumKullanicisi(req.cihaz.id);
    res.json(await v.bildirimler(pool, req.cihaz.firma_id, kullanici, req.cihaz.saat_dilimi || "Europe/Istanbul", req.query));
  }),
);

// GET /secenekler/durus | /secenekler/hata
router.get(
  "/secenekler/:tur",
  sar(async (req, res) => {
    res.json({ secenekler: await v.secenekler(pool, req.cihaz.firma_id, String(req.params.tur)) });
  }),
);

// GET /is-emirleri?makine=OR03&durum=aktif&sayfa=1&adet=5
router.get(
  "/is-emirleri",
  sar(async (req, res) => {
    res.json(await v.isEmriListesi(pool, req.cihaz.firma_id, req.query));
  }),
);

// GET /is-emirleri/{id}
router.get(
  "/is-emirleri/:id",
  sar(async (req, res) => {
    res.json({ is_emri: v.isEmriDisari(await isEmriGetir(req)) });
  }),
);

// GET /is-emirleri/{id}/akis
router.get(
  "/is-emirleri/:id/akis",
  sar(async (req, res) => {
    res.json({ adimlar: await v.akis(pool, await isEmriGetir(req)) });
  }),
);

// GET /is-emirleri/{id}/malzeme?sayfa=1&adet=5
router.get(
  "/is-emirleri/:id/malzeme",
  sar(async (req, res) => {
    res.json(await v.malzeme(pool, await isEmriGetir(req), req.query));
  }),
);

// POST /okutma  {"barkod", "baglam": {"tur": "serbest" | "is_emri" | "depo", ...}, "olay_id", "cevrimdisi"}
//   serbest : barkod bilgisi, kayit yazmaz
//   is_emri : makine etiketi (makine dogrulama) ya da hammadde bobini (makineye baglama)  -> services/terminal-islem.js
//   depo    : 5. asamada (simdilik "HENUZ ACIK DEGIL", kayit yazmaz)
router.post(
  "/okutma",
  sar(async (req, res) => {
    const barkod = String(req.body?.barkod ?? "").trim();
    if (!barkod) throw hata(400, "BARKOD_YOK", "Barkod okutun");
    const tur = String(req.body?.baglam?.tur || "serbest");
    if (tur === "is_emri") return res.json(await islem.isEmriOkutma(req.cihaz, req.body));
    if (tur !== "serbest") {
      const H = require("../services/terminal-kurallar").HENUZ_ACIK_DEGIL;
      return res.json(v.sonuc("UYARI", H.baslik, H.satirlar));
    }
    const bilgi = await v.barkodBilgisi(pool, req.cihaz.firma_id, barkod);
    res.json(bilgi ? v.sonuc("OK", "BARKOD BİLGİSİ", bilgi) : v.sonuc("UYARI", "TANINMADI", [barkod, "Sistemde kaydı yok"]));
  }),
);

// POST /is-emirleri/{id}/durum  {"islem": "baslat" | "devam" | "duraklat", "neden"?}  -> {"is_emri": {...}}
router.post(
  "/is-emirleri/:id/durum",
  sar(async (req, res) => {
    res.json(await islem.isEmriDurum(req.cihaz, req.params.id, req.body));
  }),
);

// POST /is-emirleri/{id}/islem  {"islem": "kabul" | "top-bitir" | "karantina" | "bitir", ...}  (3b)
router.post(
  "/is-emirleri/:id/islem",
  sar(async (req, res) => {
    res.json(await islem.isEmriIslem(req.cihaz, req.params.id, req.body));
  }),
);

// =================== Uzaktan yazilim guncelleme (OTA) ===================
// Ayrinti: services/terminal-yazilim.js. Terminal, ping cevabinda "guncelleme": true gorunce bu uclari kullanir.

// GET /guncelleme -> {"guncelleme": false} ya da {"guncelleme": true, "surum", "boyut", "sha256", "yol", "notlar", "kosullar"}
router.get(
  "/guncelleme",
  sar(async (req, res) => {
    const p = await yazilim.teklif(pool, req.cihaz);
    res.json(p ? yazilim.teklifDisari(p) : { guncelleme: false, surum_mevcut: req.cihaz.yazilim || "" });
  }),
);

// GET /guncelleme/paket/{id} -> paketin kendisi (application/octet-stream). Range desteklenir (yarida kalan indirme
// kaldigi yerden devam eder). Yalnizca o an bu terminale teklif edilen paket indirilebilir.
router.get(
  "/guncelleme/paket/:id",
  sar(async (req, res) => {
    const p = await yazilim.teklif(pool, req.cihaz);
    if (!p || p.yazilim_id !== req.params.id) throw hata(404, "PAKET_YOK", "Bu terminal için yayında paket yok");
    const yol = yazilim.dosyaYolu(p.yazilim_id);
    await new Promise((resolve, reject) => {
      res.sendFile(
        yol,
        {
          acceptRanges: true,
          cacheControl: false,
          lastModified: false,
          etag: false,
          headers: { "Content-Type": "application/octet-stream", "X-Sha256": p.sha256, "X-Surum": p.surum },
        },
        (err) => {
          if (!err) return resolve();
          if (res.headersSent) return resolve(); // baglanti yarida koptu: terminal Range ile devam eder
          if (err.code === "ENOENT") return reject(hata(404, "PAKET_YOK", "Paket dosyası sunucuda bulunamadı"));
          return reject(err);
        },
      );
    });
  }),
);

// POST /guncelleme/sonuc {"olay_id", "surum", "sonuc", "neden"?, "parcalar"?, "sure_ms"?}
//   sonuc: BASLADI | TAMAM | GERI_DONULDU | HATA | ERTELENDI
//   parcalar: terminalin kendi ayirdigi parcalarin sonucu, ornek {"esp": "TAMAM", "ekran": "ATLANDI"}
router.post(
  "/guncelleme/sonuc",
  sar(async (req, res) => {
    const b = req.body || {};
    const sonuc = String(b.sonuc || "").toUpperCase();
    if (!yazilim.CIHAZ_SONUCLARI.includes(sonuc)) throw hata(400, "SONUC_GECERSIZ", "Geçersiz güncelleme sonucu");
    const surum = String(b.surum ?? "").trim().slice(0, 32);
    if (!surum) throw hata(400, "SURUM_YOK", "Sürüm gerekli");
    let parcalar = null;
    if (b.parcalar && typeof b.parcalar === "object" && !Array.isArray(b.parcalar)) {
      parcalar = {};
      for (const [k, v] of Object.entries(b.parcalar).slice(0, 8)) parcalar[String(k).slice(0, 20)] = String(v ?? "").slice(0, 40);
    }
    const sure = Number.isFinite(Number(b.sure_ms)) && Number(b.sure_ms) >= 0 ? Math.min(Math.round(Number(b.sure_ms)), 2147483647) : null;
    const neden = b.neden ? String(b.neden).slice(0, 200) : null;
    const p = await pool.query(
      "SELECT id FROM terminal_yazilim WHERE firma_id = $1 AND surum = $2 ORDER BY kaldirildi DESC NULLS FIRST LIMIT 1",
      [req.cihaz.firma_id, surum],
    );
    await pool.query(
      `INSERT INTO terminal_guncelleme_olay (firma_id, cihaz_id, yazilim_id, surum, eski_surum, sonuc, neden, parcalar, sure_ms, olay_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [req.cihaz.firma_id, req.cihaz.id, p.rows[0]?.id || null, surum, req.cihaz.yazilim, sonuc, neden, parcalar, sure,
        b.olay_id ? String(b.olay_id).slice(0, 100) : null],
    );
    res.json({ durum: "ok" });
  }),
);

// ---- Sozlesmede olmayan adres ----
router.use((req, _res, next) => next(hata(404, "ADRES_YOK", `Böyle bir uç yok: ${req.method} ${req.path}`)));

// ---- Hata yanitlari: her zaman {"hata": {"kod", "mesaj"}}, mesaj en cok 60 karakter ----
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, _next) => {
  let durum = 500;
  let kod = "SUNUCU_HATASI";
  let mesaj = "Sunucu hatası, tekrar deneyin";
  if (err instanceof HttpHata) {
    durum = err.durum;
    kod = err.kod;
    mesaj = err.message;
  } else if (err.type === "entity.parse.failed") {
    durum = 400;
    kod = "GECERSIZ_JSON";
    mesaj = "İstek gövdesi geçerli JSON değil";
  } else {
    console.error(`[terminal ${new Date().toISOString()}] ${req.method} ${req.originalUrl}\n`, err);
  }
  res.status(durum).json({ hata: { kod, mesaj: t.mesajKisalt(mesaj) } });
});

module.exports = router;
