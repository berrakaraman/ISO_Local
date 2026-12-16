// El terminali "tercuman katmani"nin ortak parcalari.
// Terminal (Akin'in cihazi) is kurali bilmez; ekranda ne gorunecegine sunucu karar verir.
// Bizim sistemde degisen her sey (rol adlari, barkod onekleri, hata kodlari) burada terminalin
// bekledigi sabit bicime cevrilir. Terminalle konusma bicimi (sozlesme) burada korunur:
//   - hata govdesi: { "hata": { "kod", "mesaj" } }, mesaj en cok 60 karakter
//   - terminalin tanidigi roller: OPERATOR, DEPO, SEF, ADMIN
const crypto = require("crypto");
const { ROLLER } = require("../lib/sabitler");
const { barkodCoz } = require("../lib/barkod");

// Terminal yazilimina sabit yazilmis roller (sozlesme). Bizim rollerimiz Tanimlar -> Terminaller'de bunlara eslenir.
const TERMINAL_ROLLERI = ["OPERATOR", "DEPO", "SEF", "ADMIN"];

// Firma ayar kaydi yoksa kullanilan eslesme. Yonetici ekrandan degistirince bu kullanilmaz.
const VARSAYILAN_ESLESME = {
  [ROLLER.ADMIN]: ["ADMIN"],
  [ROLLER.SEF]: ["SEF"],
  [ROLLER.DEPO]: ["DEPO"],
  [ROLLER.OPERATOR]: ["OPERATOR"],
  [ROLLER.KALITE]: ["OPERATOR"],
  [ROLLER.YONETIM]: [],
  [ROLLER.DENETCI]: [],
};

const MESAJ_SINIRI = 60; // terminal ekrani

// Uzun mesaji terminal ekranina sigacak sekilde kisaltir
function mesajKisalt(mesaj, sinir = MESAJ_SINIRI) {
  const s = String(mesaj ?? "").replace(/\s+/g, " ").trim();
  return s.length <= sinir ? s : `${s.slice(0, sinir - 1).trimEnd()}…`;
}

// Yeni cihaz anahtari: "utk_" + 32 rastgele bayt. Bir kez gosterilir, yalnizca ozeti saklanir.
function anahtarUret() {
  return `utk_${crypto.randomBytes(32).toString("base64url")}`;
}
const anahtarOzeti = (anahtar) => crypto.createHash("sha256").update(String(anahtar)).digest("hex");

// Personel kartindan sicil numarasi: onek ne olursa olsun (PR-1215, S-1215, 1215) "1215".
// Onek koda bagli degildir; kart basim bicimi degisse de giris calisir.
function kartSicil(kart) {
  const s = barkodCoz(kart);
  return s.replace(/^[A-Z]+-/, "");
}

// Bizim rollerimizden terminal rollerine: eslesmede olmayan rol terminalde hicbir menu acmaz.
function terminalRolleri(roller, eslesme) {
  const tablo = eslesme && Object.keys(eslesme).length ? eslesme : VARSAYILAN_ESLESME;
  const sonuc = new Set();
  for (const r of roller || []) for (const t of tablo[r] || []) if (TERMINAL_ROLLERI.includes(t)) sonuc.add(t);
  return TERMINAL_ROLLERI.filter((t) => sonuc.has(t)); // sirasi her zaman ayni
}

// Firma vardiyalarindan su anki vardiya: "1. vardiya · 08:00-16:00". Gece vardiyasi (22:00-06:00) da desteklenir.
function suAnkiVardiya(vardiyalar, simdi = new Date(), saatDilimi = "Europe/Istanbul") {
  if (!Array.isArray(vardiyalar)) return "";
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: saatDilimi, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(simdi);
  const dk = (s) => Number(String(s).slice(0, 2)) * 60 + Number(String(s).slice(3, 5));
  const su = dk(hm);
  for (const v of vardiyalar) {
    if (!/^\d\d:\d\d$/.test(v.bas || "") || !/^\d\d:\d\d$/.test(v.bit || "")) continue;
    const b = dk(v.bas);
    const e = dk(v.bit) % 1440; // 24:00 -> 00:00
    const icinde = b < e ? su >= b && su < e : su >= b || su < e;
    if (icinde) return mesajKisalt(`${v.ad} · ${v.bas}-${v.bit}`);
  }
  return "";
}

async function ayarOku(db, firmaId) {
  const r = await db.query("SELECT rol_eslesme, pin_zorunlu, makine_dogrulama_zorunlu FROM terminal_ayar WHERE firma_id = $1", [firmaId]);
  const a = r.rows[0];
  const kaynak = a && a.rol_eslesme && Object.keys(a.rol_eslesme).length ? a.rol_eslesme : VARSAYILAN_ESLESME;
  // Her zaman ayni sira: once bizim rol listemiz, sonra (varsa) eski kayitlardan kalan roller
  const eslesme = {};
  for (const r of [...Object.values(ROLLER), ...Object.keys(kaynak)]) if (!(r in eslesme)) eslesme[r] = kaynak[r] || [];
  // Makine dogrulama: ayar kaydi yoksa varsayilan ACIK (Tanimlar -> Terminaller'den kapatilabilir)
  return { eslesme, pinZorunlu: !!a?.pin_zorunlu, makineZorunlu: a ? a.makine_dogrulama_zorunlu !== false : true, varsayilan: !a };
}

module.exports = {
  TERMINAL_ROLLERI,
  VARSAYILAN_ESLESME,
  MESAJ_SINIRI,
  mesajKisalt,
  anahtarUret,
  anahtarOzeti,
  kartSicil,
  terminalRolleri,
  suAnkiVardiya,
  ayarOku,
};
