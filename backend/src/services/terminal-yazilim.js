// El terminali uzaktan yazilim guncelleme (OTA).
//
// Akis:
//   1. Yonetici paketi yukler (Tanimlar -> Terminaller -> Yazilim guncelleme). Paket rafta bekler, hicbir cihaz gormez.
//   2. Yonetici paketi yayina alir: once secili terminallere (deneme), sonra hepsine.
//   3. Terminal dakikada bir ping atar; ping cevabinda "guncelleme": true gorurse GET /guncelleme ile ayrintiyi,
//      sonra paketi indirir, kurar ve POST /guncelleme/sonuc ile sonucu bildirir.
//
// Sunucu paketin icine BAKMAZ: ESP yazilimi ile ekran (DWIN) dosyalarini ayirmak terminalin isidir.
// Paketin surumu = terminalin kurulumdan sonra X-Yazilim basliginda bildirecegi surum. Sunucu "guncel mi?"
// sorusunu bununla cevaplar.
//
// Sonsuz dongu korumasi: terminal bir paketi kuramadigini (GERI_DONULDU / HATA) bildirirse o paket o terminale
// bir daha teklif edilmez; yonetici ekrandan "Yeniden dene" diyene kadar.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Paket dosyalarinin klasoru. Sunucuda docker volume (sunucu/docker-compose.yml: terminal-yazilim).
const DIZIN = path.resolve(process.env.TERMINAL_YAZILIM_DIZINI || path.join(__dirname, "../../veri/terminal-yazilim"));

// ESP32-S3'te 16 MB flash var; bundan buyuk paket zaten cihaza sigmaz.
const EN_BUYUK = 16 * 1024 * 1024;

// Surum: harf, rakam, nokta, tire, alt cizgi, arti (1.5.0, 1.5.0-rc1). Terminal X-Yazilim'de aynisini gonderir.
const SURUM_DESENI = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$/;

// Terminale "ne zaman kurabilirsin" bilgisi. Karari terminal verir; sunucu yalnizca soyler.
const KURULUM_KOSULLARI = { oturum_kapali: true, kuyruk_bos: true, pil_en_az: 30 };

// Terminalin bildirebilecegi sonuclar
const CIHAZ_SONUCLARI = ["BASLADI", "TAMAM", "GERI_DONULDU", "HATA", "ERTELENDI"];

// Terminal "TAMAM" dedikten sonra yeni surumle donmesi icin beklenen sure. Gecerse surum uyusmadi sayilir.
const TAMAM_BEKLEME_MS = 10 * 60 * 1000;

const dosyaYolu = (id) => path.join(DIZIN, `${id}.bin`);

function dizinHazirla() {
  fs.mkdirSync(DIZIN, { recursive: true });
}

// Yukleme daha basinda reddedilirse (surum zaten var, gecersiz surum...) tarayici dosyayi gondermeye devam eder.
// Govde okunmadan cevap verilirse araya giren Caddy yuklemeyi yarida birakir ve tarayici takili kalir (%14'te
// takilan yukleme, 17 Aralik). Bu yuzden cevaptan once govde okunup atilir; sinir asilirsa baglanti kesilir.
function govdeyiBosalt(req) {
  return new Promise((resolve) => {
    if (req.complete || req.readableEnded) return resolve();
    let okunan = 0;
    const bitir = () => resolve();
    req.on("data", (p) => {
      okunan += p.length;
      if (okunan > EN_BUYUK + 1024 * 1024) req.destroy();
    });
    req.on("end", bitir);
    req.on("close", bitir);
    req.on("error", bitir);
    req.resume();
  });
}

// Istek govdesini gecici dosyaya yazar; ayni anda sha256 ve boyutu hesaplar. Sinir asilirsa yarida keser.
// Donus: { gecici, boyut, sha256 }. Hata olursa gecici dosya silinir.
function govdeyiKaydet(req) {
  dizinHazirla();
  const gecici = path.join(DIZIN, `.yukleniyor-${crypto.randomBytes(8).toString("hex")}`);
  return new Promise((resolve, reject) => {
    const ozet = crypto.createHash("sha256");
    const yaz = fs.createWriteStream(gecici, { flags: "wx" });
    let boyut = 0;
    let bitti = false;
    const hataylaBitir = (err) => {
      if (bitti) return;
      bitti = true;
      req.unpipe(yaz);
      yaz.destroy();
      fs.rm(gecici, { force: true }, () => reject(err));
    };
    req.on("data", (parca) => {
      boyut += parca.length;
      if (boyut > EN_BUYUK) {
        const e = new Error("Dosya cok buyuk");
        e.kod = "COK_BUYUK";
        hataylaBitir(e);
        req.resume(); // kalan veriyi bosalt ki cevap gidebilsin
        return;
      }
      ozet.update(parca);
    });
    req.on("aborted", () => hataylaBitir(new Error("Yukleme yarida kesildi")));
    req.on("error", hataylaBitir);
    yaz.on("error", hataylaBitir);
    yaz.on("finish", () => {
      if (bitti) return;
      bitti = true;
      resolve({ gecici, boyut, sha256: ozet.digest("hex") });
    });
    req.pipe(yaz);
  });
}

async function yayinOku(db, firmaId) {
  const r = await db.query(
    `SELECT y.yazilim_id, y.hedef_tumu, y.hedef_cihazlar, y.guncelleme, k.ad_soyad AS yayinlayan,
            p.surum, p.boyut, p.sha256, p.notlar, p.dosya_adi
       FROM terminal_yazilim_yayin y
       LEFT JOIN terminal_yazilim p ON p.id = y.yazilim_id
       LEFT JOIN kullanici k ON k.id = y.yayinlayan
      WHERE y.firma_id = $1 AND y.yazilim_id IS NOT NULL`,
    [firmaId],
  );
  return r.rows[0] || null;
}

// Bir cihazin yayindaki paket icin son olayi (YENIDEN_DENE dahil)
async function sonOlay(db, cihazId, yazilimId) {
  const r = await db.query(
    `SELECT sonuc, neden, parcalar, zaman FROM terminal_guncelleme_olay
      WHERE cihaz_id = $1 AND yazilim_id = $2 ORDER BY zaman DESC LIMIT 1`,
    [cihazId, yazilimId],
  );
  return r.rows[0] || null;
}

// Saf karar fonksiyonu (veritabanina gitmez, test edilebilir).
//   cihaz: { id, yazilim }   yayin: yayinOku sonucu ya da null   olay: sonOlay sonucu ya da null
// Donus: { durum, teklif }
//   durum: YAYIN_YOK | HEDEF_DISI | GUNCEL | BEKLIYOR | KURULUYOR | ERTELENDI | BASARISIZ
function karar(cihaz, yayin, olay, simdi = Date.now()) {
  if (!yayin) return { durum: "YAYIN_YOK", teklif: false };
  if (!yayin.hedef_tumu && !(yayin.hedef_cihazlar || []).includes(cihaz.id)) return { durum: "HEDEF_DISI", teklif: false };
  if (cihaz.yazilim && cihaz.yazilim === yayin.surum) return { durum: "GUNCEL", teklif: false };
  const s = olay?.sonuc;
  if (s === "GERI_DONULDU" || s === "HATA") return { durum: "BASARISIZ", teklif: false };
  if (s === "TAMAM") {
    // Terminal kurdu ve yeniden basliyor; yeni surumle gelmesi bekleniyor. Uzun surerse surum uyusmuyor demektir.
    const gecen = simdi - new Date(olay.zaman).getTime();
    return gecen < TAMAM_BEKLEME_MS ? { durum: "KURULUYOR", teklif: false } : { durum: "BASARISIZ", teklif: false, surumUyusmadi: true };
  }
  if (s === "BASLADI") return { durum: "KURULUYOR", teklif: true }; // yarida kalirsa terminal yeniden isteyebilir
  if (s === "ERTELENDI") return { durum: "ERTELENDI", teklif: true };
  return { durum: "BEKLIYOR", teklif: true };
}

// Bu terminale su an teklif edilen paket (yoksa null)
async function teklif(db, cihaz) {
  const yayin = await yayinOku(db, cihaz.firma_id);
  if (!yayin) return null;
  const olay = await sonOlay(db, cihaz.id, yayin.yazilim_id);
  return karar(cihaz, yayin, olay).teklif ? yayin : null;
}

// Terminale gonderilen ayrinti (GET /guncelleme)
function teklifDisari(p) {
  return {
    guncelleme: true,
    surum: p.surum,
    boyut: Number(p.boyut),
    sha256: p.sha256,
    yol: `/api/terminal/v1/guncelleme/paket/${p.yazilim_id}`,
    notlar: p.notlar || "",
    kosullar: KURULUM_KOSULLARI,
  };
}

// Yonetici ekrani: raf, yayin, her cihazin durumu, son olaylar
async function panelDurumu(db, firmaId) {
  const [paketler, yayin, cihazlar, olaylar] = await Promise.all([
    db.query(
      `SELECT p.id, p.surum, p.dosya_adi, p.boyut, p.sha256, p.notlar, p.yukleme_zamani, k.ad_soyad AS yukleyen
         FROM terminal_yazilim p LEFT JOIN kullanici k ON k.id = p.yukleyen
        WHERE p.firma_id = $1 AND p.kaldirildi IS NULL ORDER BY p.yukleme_zamani DESC`,
      [firmaId],
    ),
    yayinOku(db, firmaId),
    db.query(
      `SELECT id, ad, yazilim, ekran_yazilim, son_gorulme,
              (SELECT count(*)::int FROM terminal_oturum o WHERE o.cihaz_id = c.id AND o.bitis IS NULL) AS acik_oturum
         FROM terminal_cihaz c WHERE firma_id = $1 AND aktif ORDER BY ad`,
      [firmaId],
    ),
    db.query(
      `SELECT o.id, o.zaman, o.sonuc, o.neden, o.parcalar, o.surum, o.eski_surum, o.sure_ms, c.ad AS cihaz, k.ad_soyad AS kullanici
         FROM terminal_guncelleme_olay o
         JOIN terminal_cihaz c ON c.id = o.cihaz_id
         LEFT JOIN kullanici k ON k.id = o.kullanici_id
        WHERE o.firma_id = $1 ORDER BY o.zaman DESC LIMIT 30`,
      [firmaId],
    ),
  ]);
  const cihazDurum = [];
  for (const c of cihazlar.rows) {
    const olay = yayin ? await sonOlay(db, c.id, yayin.yazilim_id) : null;
    const k = karar(c, yayin, olay);
    cihazDurum.push({ ...c, durum: k.durum, surum_uyusmadi: !!k.surumUyusmadi, son_olay: olay });
  }
  return {
    paketler: paketler.rows.map((p) => ({ ...p, boyut: Number(p.boyut), yayinda: !!yayin && yayin.yazilim_id === p.id })),
    yayin: yayin
      ? {
          yazilim_id: yayin.yazilim_id,
          surum: yayin.surum,
          hedef_tumu: yayin.hedef_tumu,
          hedef_cihazlar: yayin.hedef_cihazlar || [],
          yayinlayan: yayin.yayinlayan,
          guncelleme: yayin.guncelleme,
        }
      : null,
    cihazlar: cihazDurum,
    olaylar: olaylar.rows,
    en_buyuk: EN_BUYUK,
    kosullar: KURULUM_KOSULLARI,
  };
}

module.exports = {
  DIZIN,
  EN_BUYUK,
  SURUM_DESENI,
  KURULUM_KOSULLARI,
  CIHAZ_SONUCLARI,
  TAMAM_BEKLEME_MS,
  dosyaYolu,
  dizinHazirla,
  govdeyiBosalt,
  govdeyiKaydet,
  yayinOku,
  sonOlay,
  karar,
  teklif,
  teklifDisari,
  panelDurumu,
};
