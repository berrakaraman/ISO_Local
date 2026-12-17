// Tanimlar (bolum 15.1): makine, malzeme, urun, recete, kontrol plani, hata kodu...
// Silme yoktur; kayit "aktif: false" yapilarak pasife alinir. Her degisiklik izlenir.
const express = require("express");
const bcrypt = require("bcryptjs");
const { pool, tx, bir } = require("../config/db");
const { sar, hatalar } = require("../lib/hata");
const d = require("../lib/dogrula");
const { ROLLER } = require("../lib/sabitler");
const { rol } = require("../middleware/auth");
const { izYaz, farklar } = require("../services/iz");
const { urunAtamaKontrol, calisanIsKontrol, urunHazirMi } = require("../services/makine");

const router = express.Router();

// Her tanim turu: tablo, alanlar (istek adi -> kolon + tip), siralama
// Tip: 'kod' | 'metin' | 'sayi' | 'uuid' | dizi (secenekler). Sonu '?' ise zorunlu degil.
const TURLER = {
  // Makine cinsi: her firma kendisi tanimlar (Orgu, Ekstruder, Bobinoz...). Proses olcum kurali ve
  // ilk parca / makara olcumunu kimin yaptigi cinse gore belirlenir.
  "makine-cinsleri": {
    tablo: "makine_cinsi",
    sirala: "kod",
    alanlar: {
      kod: "kod",
      ad: "metin",
      olcumKurali: ["MAKARA", "SURE", "IKISI", "YOK"],
      olcumHerMakara: "sayi?",
      olcumAraligiDk: "sayi?",
      olcumUyariDk: "sayi?",
      olcumuYapan: ["KALITE", "IKISI"],
    },
  },
  // Makine karti: cinsi, urettigi urun, makineden cikanin ve kesilen parcanin adi. Is emri bunlari buradan alir.
  makineler: {
    tablo: "makine",
    sirala: "kod",
    alanlar: { kod: "kod", ad: "metin", cinsiId: "uuid", urunId: "uuid?", ciktiAdi: "metin?", parcaAdi: "metin?", planX: "sayi?", planY: "sayi?" },
  },
  malzemeler: {
    tablo: "malzeme",
    sirala: "kod",
    alanlar: {
      kod: "kod", ad: "metin", olcuBirimi: "metin?",
    },
  },
  tedarikciler: { tablo: "tedarikci", sirala: "unvan", alanlar: { unvan: "metin", onayDurumu: ["ONAYLI", "SARTLI", "ASKIDA"] } },
  musteriler: { tablo: "musteri", sirala: "unvan", alanlar: { unvan: "metin", crmRef: "metin?" } },
  urunler: {
    tablo: "urun",
    sirala: "kod",
    alanlar: { kod: "kod", ad: "metin", olcuBirimi: "metin?", kesimBoyu: "sayi?", numuneBoyu: "sayi?" },
  },
  receteler: { tablo: "recete", sirala: "urun_id", alanlar: { urunId: "uuid", malzemeId: "uuid", gramMetre: "sayi" }, aktifYok: true },
  karakteristikler: {
    tablo: "karakteristik",
    sirala: "urun_id, asama, sira",
    alanlar: {
      urunId: "uuid",
      asama: ["ILK_PARCA", "PROSES", "METRAJ", "SON_KONTROL"],
      ad: "metin",
      nominal: "sayi?",
      altSinir: "sayi?",
      ustSinir: "sayi?",
      olcuBirimi: "metin?",
      sira: "sayi?",
    },
  },
  "hata-kodlari": { tablo: "hata_kodu", sirala: "kod", alanlar: { kod: "kod", aciklama: "metin" } },
  "depo-yerleri": { tablo: "depo_yeri", sirala: "kod", alanlar: { kod: "kod", ad: "metin?", tip: ["RAF", "KARANTINA", "NUMUNE", "SEVK"] } },
};

const kolon = (ad) => ad.replace(/[A-Z]/g, (h) => `_${h.toLowerCase()}`);

// Istek govdesinden alanlari dogrular. kismi=true ise yalnizca gonderilenler (PATCH)
function alanlariOku(tur, govde, kismi) {
  const sonuc = {};
  for (const [ad, tip] of Object.entries(tur.alanlar)) {
    if (kismi && !(ad in govde)) continue;
    const istege = typeof tip === "string" && tip.endsWith("?");
    const t = typeof tip === "string" ? tip.replace("?", "") : tip;
    const v = govde[ad];
    let deger;
    if (Array.isArray(t)) deger = d.secim(v, ad, t, { zorunlu: !kismi });
    else if (t === "kod") deger = v === undefined && kismi ? undefined : d.kod(v, ad);
    else if (t === "sayi") deger = d.sayi(v, ad, { zorunlu: !istege && !kismi });
    else if (t === "uuid") deger = d.metin(v, ad, { zorunlu: !istege && !kismi, max: 40 });
    else if (t === "bool") deger = v === undefined || v === null || v === "" ? (kismi ? undefined : null) : d.bool(v);
    else deger = d.metin(v, ad, { zorunlu: !istege && !kismi });
    // Yeni kayitta bos birakilan istege bagli alan gonderilmez: veritabanindaki varsayilan (ornek: olcu birimi 'm') kullanilir
    if (deger === null && !kismi) continue;
    if (deger !== undefined) sonuc[kolon(ad)] = deger;
  }
  if (!tur.aktifYok && "aktif" in govde) sonuc.aktif = d.bool(govde.aktif);
  return sonuc;
}

function turAl(req) {
  const tur = TURLER[req.params.tur];
  if (!tur) throw hatalar.bulunamadi(`Boyle bir tanim turu yok: ${req.params.tur}`);
  return tur;
}

// GET /api/tanimlar  -> tum aktif tanimlar tek seferde (formlardaki secim listeleri icin)
router.get(
  "/",
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const sonuc = {};
    for (const [ad, tur] of Object.entries(TURLER)) {
      const aktifFiltre = tur.aktifYok ? "" : "AND aktif";
      const r = await pool.query(`SELECT * FROM ${tur.tablo} WHERE firma_id = $1 ${aktifFiltre} ORDER BY ${tur.sirala}`, [F]);
      sonuc[ad] = r.rows;
    }
    const firma = await pool.query("SELECT kod, unvan, saat_dilimi, ayarlar FROM firma WHERE id = $1", [F]);
    sonuc.firma = firma.rows[0];
    res.json(sonuc);
  }),
);

// ---- Kullanicilar (yalnizca ADMIN) ----
const KULLANICI_ALANLARI = "id, kullanici_adi, ad_soyad, sicil_no, roller, aktif, son_giris, olusturma_zamani, kart_kodu, kart_zamani, pin_ozeti IS NOT NULL AS pin_var";
const rolDogrula = (roller) => {
  d.dizi(roller, "Roller");
  for (const r of roller) d.secim(r, "Rol", Object.values(ROLLER));
  return roller;
};

router.get(
  "/kullanicilar",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const r = await pool.query(`SELECT ${KULLANICI_ALANLARI} FROM kullanici WHERE firma_id = $1 ORDER BY ad_soyad`, [req.ctx.firmaId]);
    res.json(r.rows);
  }),
);

router.post(
  "/kullanicilar",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const b = req.body;
    const adSoyad = d.metin(b.adSoyad, "Ad soyad", { max: 100 });
    const kullaniciAdi = d.metin(b.kullaniciAdi, "Kullanici adi", { zorunlu: false, max: 60 })?.toLowerCase() || null;
    const sicilNo = d.metin(b.sicilNo, "Sicil no", { zorunlu: false, max: 30 });
    const sifre = d.metin(b.sifre, "Sifre", { zorunlu: false, max: 200 });
    const pin = d.metin(b.pin, "PIN", { zorunlu: false, max: 12 });
    const roller = rolDogrula(b.roller);
    if (sifre && sifre.length < 8) throw hatalar.gecersiz("Sifre en az 8 karakter olmali");
    if (pin && !/^\d{4,8}$/.test(pin)) throw hatalar.gecersiz("PIN 4-8 haneli rakam olmali");
    if (!kullaniciAdi && !sicilNo) throw hatalar.gecersiz("Kullanici adi ya da sicil no gerekli");
    if (kullaniciAdi && !sifre) throw hatalar.gecersiz("Kullanici adi verildiyse sifre de gerekli");
    if (sicilNo && !pin) throw hatalar.gecersiz("Sicil no verildiyse PIN de gerekli");

    const yeni = await tx(async (c) => {
      const k = await bir(
        c,
        `INSERT INTO kullanici (firma_id, kullanici_adi, ad_soyad, sicil_no, sifre_ozeti, pin_ozeti, roller)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${KULLANICI_ALANLARI}`,
        [req.ctx.firmaId, kullaniciAdi, adSoyad, sicilNo, sifre ? await bcrypt.hash(sifre, 10) : null, pin ? await bcrypt.hash(pin, 10) : null, roller],
      );
      await izYaz(c, req.ctx, {
        tablo: "kullanici",
        kayitId: k.id,
        islem: "EKLEME",
        degisiklikler: farklar({}, { kullanici_adi: kullaniciAdi, ad_soyad: adSoyad, sicil_no: sicilNo, roller }, ["kullanici_adi", "ad_soyad", "sicil_no", "roller"]),
      });
      return k;
    });
    res.status(201).json(yeni);
  }),
);

router.patch(
  "/kullanicilar/:id",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const b = req.body;
    const guncel = await tx(async (c) => {
      const eski = await bir(c, "SELECT * FROM kullanici WHERE id = $1 AND firma_id = $2 FOR UPDATE", [req.params.id, req.ctx.firmaId]);
      if (!eski) throw hatalar.bulunamadi("Kullanici bulunamadi");
      const yeni = {};
      if ("adSoyad" in b) yeni.ad_soyad = d.metin(b.adSoyad, "Ad soyad", { max: 100 });
      if ("roller" in b) yeni.roller = rolDogrula(b.roller);
      if ("aktif" in b) yeni.aktif = d.bool(b.aktif);
      if ("sicilNo" in b) {
        const sicil = d.metin(b.sicilNo, "Sicil no", { zorunlu: false, max: 30 }) || null;
        if (sicil !== eski.sicil_no) {
          if (sicil && !/^[A-Za-z0-9]{1,30}$/.test(sicil)) throw hatalar.gecersiz("Sicil no yalnizca harf ve rakam olmali");
          if (sicil && !eski.pin_ozeti && !b.pin) throw hatalar.gecersiz("Sicil no verildiyse PIN de gerekli");
          if (!sicil && !eski.kullanici_adi) throw hatalar.gecersiz("Kullanici adi olmayan kisinin sicil no'su silinemez");
          yeni.sicil_no = sicil;
          // Sicil degisince eski kart gecersiz olur (kart kodu sicili icerir); yeni kart basilmali
          if (eski.kart_kodu) {
            yeni.kart_kodu = null;
            yeni.kart_zamani = null;
          }
        }
      }
      if (eski.id === req.ctx.kullaniciId && yeni.aktif === false) throw hatalar.engel("Kendi hesabinizi pasife alamazsiniz");
      const degisiklikler = farklar(eski, yeni, ["ad_soyad", "roller", "aktif", "sicil_no"]);
      if ("kart_kodu" in yeni) degisiklikler.push({ alan: "kart", eski: kartMaskele(eski.kart_kodu), yeni: "(sicil degisti, kart gecersiz)" });
      if (b.sifre) {
        if (String(b.sifre).length < 8) throw hatalar.gecersiz("Sifre en az 8 karakter olmali");
        yeni.sifre_ozeti = await bcrypt.hash(String(b.sifre), 10);
        degisiklikler.push({ alan: "sifre", eski: "***", yeni: "*** (degistirildi)" });
      }
      if (b.pin) {
        if (!/^\d{4,8}$/.test(String(b.pin))) throw hatalar.gecersiz("PIN 4-8 haneli rakam olmali");
        yeni.pin_ozeti = await bcrypt.hash(String(b.pin), 10);
        degisiklikler.push({ alan: "pin", eski: "***", yeni: "*** (degistirildi)" });
      }
      const kolonlar = Object.keys(yeni);
      if (!kolonlar.length) throw hatalar.gecersiz("Degistirilecek alan yok");
      const set = kolonlar.map((k, i) => `${k} = $${i + 3}`).join(", ");
      if (yeni.sicil_no) {
        const ayni = await c.query("SELECT 1 FROM kullanici WHERE firma_id = $1 AND sicil_no = $2 AND id <> $3", [req.ctx.firmaId, yeni.sicil_no, eski.id]);
        if (ayni.rowCount) throw hatalar.engel(`${yeni.sicil_no} sicil numarasi baska bir kisiye ait`, "ZATEN_VAR");
      }
      const r = await bir(c, `UPDATE kullanici SET ${set} WHERE id = $1 AND firma_id = $2 RETURNING ${KULLANICI_ALANLARI}`, [
        eski.id,
        req.ctx.firmaId,
        ...kolonlar.map((k) => yeni[k]),
      ]);
      await izYaz(c, req.ctx, { tablo: "kullanici", kayitId: eski.id, islem: "GUNCELLEME", degisiklikler, gerekce: b.gerekce });
      return r;
    });
    res.json(guncel);
  }),
);

// ---- Personel kartlari (yalnizca ADMIN) ----
// Kart kodu: PR-<sicil>-<4 rastgele> (services/personelKarti.js). Kart basilinca kisi terminalde ve
// kiosk'ta yalnizca bu kodla taninir; yenilenince eski kart o an gecersiz olur.
async function kartVer(c, ctx, kisi, gerekce) {
  for (let deneme = 0; deneme < 5; deneme++) {
    const kod = kartKoduUret(kisi.sicil_no);
    const cakisma = await c.query("SELECT 1 FROM kullanici WHERE firma_id = $1 AND kart_kodu = $2", [ctx.firmaId, kod]);
    if (cakisma.rowCount) continue;
    const r = await bir(c, `UPDATE kullanici SET kart_kodu = $2, kart_zamani = now() WHERE id = $1 RETURNING ${KULLANICI_ALANLARI}`, [kisi.id, kod]);
    await izYaz(c, ctx, {
      tablo: "kullanici",
      kayitId: kisi.id,
      islem: "GUNCELLEME",
      degisiklikler: [{ alan: "kart", eski: kartMaskele(kisi.kart_kodu), yeni: kartMaskele(kod) }],
      gerekce: gerekce || (kisi.kart_kodu ? null : "Ilk personel karti"),
    });
    return r;
  }
  throw hatalar.engel("Kart kodu uretilemedi, tekrar deneyin");
}

// POST /api/tanimlar/kullanicilar/:id/kart  { gerekce? }  -> kart yoksa olusturur, varsa YENILER (gerekce zorunlu)
router.post(
  "/kullanicilar/:id/kart",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const gerekce = d.metin(req.body?.gerekce, "Gerekce", { zorunlu: false, max: 500 });
    const sonuc = await tx(async (c) => {
      const k = await bir(c, "SELECT * FROM kullanici WHERE id = $1 AND firma_id = $2 FOR UPDATE", [req.params.id, req.ctx.firmaId]);
      if (!k) throw hatalar.bulunamadi("Kullanici bulunamadi");
      if (!k.aktif) throw hatalar.engel("Pasif kullaniciya kart verilmez", "YANLIS_DURUM");
      if (!k.sicil_no) throw hatalar.engel("Kart icin once sicil no girin (Duzenle)", "SICIL_YOK");
      if (k.kart_kodu && (!gerekce || gerekce.length < 3)) throw hatalar.gecersiz("Karti yenilemek icin gerekce yazin (orn. kart kayboldu)");
      return kartVer(c, req.ctx, k, gerekce);
    });
    res.json(sonuc);
  }),
);

// POST /api/tanimlar/kullanicilar/kartlar  -> karti olmayan aktif ve sicilli herkese kart olusturur;
// basilacak liste olarak tum aktif ve sicilli kisileri doner (mevcut kartlar DEGISMEZ)
router.post(
  "/kullanicilar/kartlar",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const liste = await tx(async (c) => {
      const kisiler = await c.query(
        "SELECT * FROM kullanici WHERE firma_id = $1 AND aktif AND sicil_no IS NOT NULL ORDER BY ad_soyad FOR UPDATE",
        [req.ctx.firmaId],
      );
      const sonuc = [];
      for (const k of kisiler.rows) {
        if (k.kart_kodu) {
          sonuc.push(await bir(c, `SELECT ${KULLANICI_ALANLARI} FROM kullanici WHERE id = $1`, [k.id]));
        } else {
          sonuc.push(await kartVer(c, req.ctx, k, null));
        }
      }
      return sonuc;
    });
    res.json(liste);
  }),
);

// Tanimlarin mantik kontrolu (kayit birlesik haliyle kontrol edilir: PATCH'te eski + yeni; eski: PATCH'te onceki hali)
async function tanimKontrol(c, tabloAdi, F, k, eski = null) {
  const sahip = async (tablo, id, ad) => {
    if (!id) return;
    const r = await bir(c, `SELECT 1 FROM ${tablo} WHERE id = $1 AND firma_id = $2`, [id, F]);
    if (!r) throw hatalar.gecersiz(`${ad} bulunamadi`);
  };
  const num = (v) => (v === null || v === undefined ? null : Number(v));
  if (tabloAdi === "karakteristik") {
    await sahip("urun", k.urun_id, "Urun");
    const [alt, ust, nom] = [num(k.alt_sinir), num(k.ust_sinir), num(k.nominal)];
    if (alt === null && ust === null) throw hatalar.gecersiz("Karakteristik icin en az bir sinir (alt ya da ust) girilmeli");
    if (alt !== null && ust !== null && alt > ust) throw hatalar.gecersiz(`Alt sinir (${alt}) ust sinirdan (${ust}) buyuk olamaz`);
    if (nom !== null && ((alt !== null && nom < alt) || (ust !== null && nom > ust))) throw hatalar.gecersiz(`Nominal (${nom}) sinirlarin disinda`);
  }
  if (tabloAdi === "recete") {
    await sahip("urun", k.urun_id, "Urun");
    await sahip("malzeme", k.malzeme_id, "Malzeme");
    if (!(num(k.gram_metre) > 0)) throw hatalar.gecersiz("Gram/metre sifirdan buyuk olmali");
  }
  if (tabloAdi === "makine") {
    for (const [ad, x] of [["Plan X", num(k.plan_x)], ["Plan Y", num(k.plan_y)]]) {
      if (x !== null && (x < 0 || x > 100)) throw hatalar.gecersiz(`${ad} 0 ile 100 arasinda olmali (yerlesim planinda yuzde)`);
    }
    if (!k.cinsi_id) throw hatalar.gecersiz("Makine cinsi zorunlu (Tanimlar -> Makine cinsleri)");
    const cins = await bir(c, "SELECT * FROM makine_cinsi WHERE id = $1 AND firma_id = $2", [k.cinsi_id, F]);
    if (!cins) throw hatalar.gecersiz("Makine cinsi bulunamadi");
    if (!cins.aktif && (!eski || eski.cinsi_id !== k.cinsi_id)) throw hatalar.gecersiz(`${cins.ad} cinsi pasif; makineye secilemez`);
    for (const [ad, alan] of [["Makineden cikanin adi", "cikti_adi"], ["Kesilen parcanin adi", "parca_adi"]]) {
      if (!eski && k[alan] === undefined) continue; // yeni kayitta bos: varsayilan (Top / Makara)
      const v = k[alan] === null || k[alan] === undefined ? "" : String(k[alan]).trim();
      if (!v) throw hatalar.gecersiz(`${ad} bos olamaz (ornek: Top, Makara, Bobin)`);
      if (v.length > 30) throw hatalar.gecersiz(`${ad} en fazla 30 karakter olabilir`);
    }
    const urunDegisti = !eski ? !!k.urun_id : eski.urun_id !== (k.urun_id || null);
    if (eski && urunDegisti) await calisanIsKontrol(c, eski.id, eski.kod);
    // Urun yeni atandiysa ya da cins degistiyse (olcum kurali degisebilir) urun karti bu cinse uygun olmali
    if (k.urun_id && (urunDegisti || (eski && eski.cinsi_id !== k.cinsi_id))) await urunAtamaKontrol(c, F, k.urun_id, cins.olcum_kurali);
  }
  if (tabloAdi === "makine_cinsi") {
    const tam = (v, ad, min, max) => {
      if (v === null || v === undefined) return;
      const n = Number(v);
      if (!Number.isInteger(n) || n < min || n > max) throw hatalar.gecersiz(`${ad} ${min} ile ${max} arasinda tam sayi olmali`);
    };
    tam(k.olcum_her_makara, "Kac makarada bir olcum", 1, 100);
    tam(k.olcum_araligi_dk, "Olcum araligi (dk)", 1, 1440);
    tam(k.olcum_uyari_dk, "Olcum bekleme uyarisi (dk)", 0, 1440);
    if (["SURE", "IKISI"].includes(k.olcum_kurali) && (k.olcum_araligi_dk === null || k.olcum_araligi_dk === undefined)) {
      throw hatalar.gecersiz("Sureye gore olcumde 'en gec kac dakikada bir' girilmeli");
    }
    // Cinsin kurali proses olcumu istiyorsa, bu cinsteki makinelerin urunlerinin proses kontrol plani olmali
    if (eski && k.olcum_kurali !== "YOK" && eski.olcum_kurali !== k.olcum_kurali) {
      const mk = await c.query("SELECT kod, urun_id FROM makine WHERE cinsi_id = $1 AND aktif AND urun_id IS NOT NULL", [eski.id]);
      for (const m of mk.rows) {
        const eksik = await urunHazirMi(c, m.urun_id, k.olcum_kurali);
        if (eksik.length) throw hatalar.engel(`${m.kod} makinesinin urununde eksik var: ${eksik.join(", ")}. Once urun kartini tamamlayin.`, "URUN_KARTI_EKSIK");
      }
    }
  }
  if (tabloAdi === "urun") {
    if (k.kesim_boyu !== null && k.kesim_boyu !== undefined && !(num(k.kesim_boyu) > 0)) throw hatalar.gecersiz("Kesim boyu sifirdan buyuk olmali");
    if (k.numune_boyu !== null && k.numune_boyu !== undefined && !(num(k.numune_boyu) > 0)) throw hatalar.gecersiz("Numune boyu sifirdan buyuk olmali");
  }
}

// ---- Firma ayarlari (yalnizca ADMIN) ----
// Her anahtar dogrulanir; bilinmeyen anahtar kabul edilmez. Her degisiklik izlenir.
// Proses olcum araligi ve ilk parcayi kimin onaylayacagi artik makine cinsindedir (Tanimlar -> Makine cinsleri).
const AYAR_TURU = {
  dengeToleransiYuzde: ["sayi", 0, 50],
  kesimToleransiYuzde: ["sayi", 0, 10],
  numuneSaklamaYil: ["sayi", 0, 30],
  isEmriOnayZorunlu: ["bool"],
  sevkiyatOnayZorunlu: ["bool"],
  numuneZorunlu: ["bool"],
  olcumAletiZorunlu: ["bool"],
  vardiyalar: ["vardiya"],
  kpiHedefleri: ["kpi"],
};
const SAAT = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
function ayarOku(ad, v) {
  const [tip, min, max] = AYAR_TURU[ad];
  if (tip === "sayi") return d.sayi(v, ad, { min, max });
  if (tip === "bool") return d.bool(v);
  if (tip === "vardiya") {
    const l = d.dizi(v, "Vardiyalar", { min: 1, max: 6 }).map((x, i) => {
      const bas = d.metin(x?.bas, `${i + 1}. vardiya baslangici`, { max: 5 });
      const bit = d.metin(x?.bit, `${i + 1}. vardiya bitisi`, { max: 5 });
      if (!SAAT.test(bas) || !SAAT.test(bit)) throw hatalar.gecersiz("Vardiya saatleri SS:DD olmali (ornek 08:00, 24:00)");
      if (bas === bit) throw hatalar.gecersiz(`${i + 1}. vardiyanin suresi sifir`);
      return { ad: d.metin(x?.ad, "Vardiya adi", { zorunlu: false, max: 40 }) || `${i + 1}. vardiya`, bas, bit };
    });
    // Gunun her dakikasi en fazla bir vardiyada olmali (gece vardiyasi ertesi gune tasar)
    const dk = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
    const dolu = new Array(1440).fill(null);
    for (const x of l) {
      const sure = (dk(x.bit) - dk(x.bas) + 1440) % 1440 || 1440;
      for (let m = 0; m < sure; m++) {
        const i = (dk(x.bas) + m) % 1440;
        if (dolu[i]) throw hatalar.gecersiz(`${x.ad} ile ${dolu[i]} cakisiyor`);
        dolu[i] = x.ad;
      }
    }
    return l;
  }
  if (tip === "kpi") {
    const izinli = ["ilkParcaIlkSeferde", "fireOrani", "karantinaOrani", "zamanindaTamamlama", "musteriIadePpm", "kullanilabilirlik"];
    const o = {};
    for (const [k, x] of Object.entries(v || {})) {
      if (!izinli.includes(k)) throw hatalar.gecersiz(`Bilinmeyen KPI: ${k}`);
      o[k] = d.sayi(x, k, { min: 0, max: k === "musteriIadePpm" ? 1e6 : 100 });
    }
    return o;
  }
}

router.patch(
  "/firma/ayarlar",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const yeni = {};
    for (const [k, v] of Object.entries(req.body || {})) {
      if (k === "gerekce") continue;
      if (!AYAR_TURU[k]) throw hatalar.gecersiz(`Bilinmeyen ayar: ${k}`);
      yeni[k] = ayarOku(k, v);
    }
    if (!Object.keys(yeni).length) throw hatalar.gecersiz("Degistirilecek ayar yok");
    const sonuc = await tx(async (c) => {
      const f = await bir(c, "SELECT id, ayarlar FROM firma WHERE id = $1 FOR UPDATE", [req.ctx.firmaId]);
      // KPI hedefleri tek tek guncellenir (gonderilmeyen hedef korunur)
      if (yeni.kpiHedefleri) yeni.kpiHedefleri = { ...(f.ayarlar.kpiHedefleri || {}), ...yeni.kpiHedefleri };
      const ayarlar = { ...f.ayarlar, ...yeni };
      await c.query("UPDATE firma SET ayarlar = $1 WHERE id = $2", [ayarlar, f.id]);
      await izYaz(c, req.ctx, {
        tablo: "firma", kayitId: f.id, islem: "GUNCELLEME",
        degisiklikler: farklar(f.ayarlar, yeni, Object.keys(yeni)),
        gerekce: d.metin(req.body.gerekce, "Gerekce", { zorunlu: false, max: 500 }),
      });
      return ayarlar;
    });
    res.json(sonuc);
  }),
);

// ---- Makinenin urununu degistir (Makineler ekrani; sef ve yonetici) ----
// POST /api/tanimlar/makineler/:kod/urun  { urunId, gerekce }
// Makinede calisan is varken degistirilemez. Acilmis is emirleri kendi urunleriyle kalir (kayitlari degismez).
router.post(
  "/makineler/:kod/urun",
  rol(ROLLER.SEF),
  sar(async (req, res) => {
    const urunId = d.metin(req.body.urunId, "Urun", { max: 40 });
    const gerekce = d.metin(req.body.gerekce, "Gerekce", { max: 500 });
    if (gerekce.length < 5) throw hatalar.gecersiz("Gerekce en az 5 karakter olmali");
    const sonuc = await tx(async (c) => {
      const F = req.ctx.firmaId;
      const m = await bir(
        c,
        `SELECT m.*, mc.olcum_kurali, u.kod AS urun_kod FROM makine m JOIN makine_cinsi mc ON mc.id = m.cinsi_id
           LEFT JOIN urun u ON u.id = m.urun_id
          WHERE m.firma_id = $1 AND m.kod = $2 FOR UPDATE OF m`,
        [F, String(req.params.kod).toUpperCase()],
      );
      if (!m) throw hatalar.bulunamadi("Makine bulunamadi");
      if (!m.aktif) throw hatalar.engel(`${m.kod} pasif`, "YANLIS_DURUM");
      if (m.urun_id === urunId) throw hatalar.gecersiz(`${m.kod} zaten bu urunu uretiyor`);
      await calisanIsKontrol(c, m.id, m.kod);
      const urun = await urunAtamaKontrol(c, F, urunId, m.olcum_kurali);
      await c.query("UPDATE makine SET urun_id = $1 WHERE id = $2", [urun.id, m.id]);
      await izYaz(c, req.ctx, {
        tablo: "makine", kayitId: m.id, islem: "GUNCELLEME",
        degisiklikler: [{ alan: "urun", eski: m.urun_kod || null, yeni: urun.kod }],
        gerekce,
      });
      const planli = await c.query(
        "SELECT no FROM is_emri WHERE makine_id = $1 AND durum = 'PLANLANDI' AND urun_id <> $2 ORDER BY olusturma_zamani",
        [m.id, urun.id],
      );
      return { kod: m.kod, eskiUrun: m.urun_kod || null, yeniUrun: urun.kod, eskiUrunlePlanlanan: planli.rows.map((x) => x.no) };
    });
    res.json(sonuc);
  }),
);

// ---- El terminalleri (yalnizca ADMIN): cihaz anahtarlari, rol eslesmesi, PIN ayari ----
// Terminal yazilimi yalnizca OPERATOR / DEPO / SEF / ADMIN rollerini tanir. Bizim rollerimizin
// terminalde hangi rolu acacagi burada secilir; rol adlarimiz degisse de terminal yazilimi degismez.
const terminal = require("../services/terminal");
const { kartKoduUret, kartMaskele } = require("../services/personelKarti");
const terminalKurallar = require("../services/terminal-kurallar");

async function terminalDurumu(db, F) {
  const cihazlar = await db.query(
    `SELECT c.id, c.ad, c.anahtar_onek, c.cihaz_kimligi, c.yazilim, c.aktif, c.son_gorulme, c.olusturma_zamani, c.iptal_zamani,
            (SELECT k.ad_soyad FROM terminal_oturum o JOIN kullanici k ON k.id = o.kullanici_id
              WHERE o.cihaz_id = c.id AND o.bitis IS NULL ORDER BY o.baslangic DESC LIMIT 1) AS acik_oturum
       FROM terminal_cihaz c WHERE c.firma_id = $1 ORDER BY c.aktif DESC, c.ad`,
    [F],
  );
  const ayar = await terminal.ayarOku(db, F);
  return {
    cihazlar: cihazlar.rows,
    roller: Object.values(ROLLER),
    terminalRolleri: terminal.TERMINAL_ROLLERI,
    eslesme: ayar.eslesme,
    pinZorunlu: ayar.pinZorunlu,
    makineZorunlu: ayar.makineZorunlu,
    varsayilan: ayar.varsayilan,
  };
}

// GET /api/tanimlar/terminal
router.get(
  "/terminal",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => res.json(await terminalDurumu(pool, req.ctx.firmaId))),
);

// GET /api/tanimlar/terminal/test-barkodlari -> terminali denemek icin GERCEK verimizden barkodlar
// (personel karti, makine, hammadde bobini, is emri, raf). Ekrandan okutulabilir.
router.get(
  "/terminal/test-barkodlari",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const ayar = await terminal.ayarOku(pool, F);
    const [personel, makineler, hammadde, isEmirleri, raflar] = await Promise.all([
      pool.query("SELECT sicil_no, ad_soyad, roller, kart_kodu FROM kullanici WHERE firma_id = $1 AND aktif AND sicil_no IS NOT NULL ORDER BY sicil_no", [F]),
      pool.query("SELECT kod, ad FROM makine WHERE firma_id = $1 AND aktif ORDER BY kod LIMIT 12", [F]),
      pool.query(
        `SELECT b.barkod, m.ad, b.yer FROM birim b LEFT JOIN malzeme m ON m.id = b.malzeme_id
          WHERE b.firma_id = $1 AND b.tip = 'RM' AND b.durum = 'KABUL' AND NOT b.bloke
          ORDER BY (b.yer LIKE 'HAT:%') DESC, b.olusturma_zamani DESC LIMIT 12`,
        [F],
      ),
      pool.query(
        `SELECT ie.no, u.ad FROM is_emri ie JOIN urun u ON u.id = ie.urun_id
          WHERE ie.firma_id = $1 AND ie.durum = ANY($2) ORDER BY ie.olusturma_zamani DESC LIMIT 8`,
        [F, terminalKurallar.AKTIF_DURUMLAR],
      ),
      pool.query("SELECT kod, ad FROM depo_yeri WHERE firma_id = $1 AND aktif AND tip = 'RAF' ORDER BY kod LIMIT 8", [F]),
    ]);
    res.json({
      personel: personel.rows
        .map((k) => ({ barkod: k.kart_kodu || `PR-${k.sicil_no}`, ad: k.ad_soyad, roller: terminal.terminalRolleri(k.roller, ayar.eslesme) }))
        .filter((k) => k.roller.length),
      makineler: makineler.rows.map((m) => ({ barkod: m.kod, ad: m.ad })),
      hammadde: hammadde.rows.map((b) => ({ barkod: b.barkod, ad: b.ad || "", yer: b.yer || "" })),
      isEmirleri: isEmirleri.rows.map((i) => ({ barkod: i.no, ad: i.ad })),
      raflar: raflar.rows.map((r) => ({ barkod: r.kod, ad: r.ad || "Raf" })),
    });
  }),
);

// PATCH /api/tanimlar/terminal/ayar  { eslesme: { KALITE: ["OPERATOR"], ... }, pinZorunlu, gerekce? }
router.patch(
  "/terminal/ayar",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const b = req.body || {};
    const roller = Object.values(ROLLER);
    if (!b.eslesme || typeof b.eslesme !== "object" || Array.isArray(b.eslesme)) throw hatalar.gecersiz("Rol eslesmesi gerekli");
    const eslesme = {};
    for (const r of roller) {
      const liste = b.eslesme[r] === undefined ? [] : d.dizi(b.eslesme[r], `${r} rolu`, { min: 0, max: 4 });
      for (const x of liste) d.secim(x, "Terminal rolu", terminal.TERMINAL_ROLLERI);
      eslesme[r] = terminal.TERMINAL_ROLLERI.filter((x) => liste.includes(x));
    }
    for (const r of Object.keys(b.eslesme)) if (!roller.includes(r)) throw hatalar.gecersiz(`Bilinmeyen rol: ${r}`);
    const pinZorunlu = !!b.pinZorunlu;
    const gerekce = d.metin(b.gerekce, "Gerekce", { zorunlu: false, max: 500 });

    await tx(async (c) => {
      const eski = await terminal.ayarOku(c, req.ctx.firmaId);
      // Gonderilmezse eski deger korunur (eski istemciler bu alani bilmez)
      const makineZorunlu = b.makineZorunlu === undefined ? eski.makineZorunlu : !!b.makineZorunlu;
      await c.query(
        `INSERT INTO terminal_ayar (firma_id, rol_eslesme, pin_zorunlu, makine_dogrulama_zorunlu, guncelleme) VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (firma_id) DO UPDATE SET rol_eslesme = EXCLUDED.rol_eslesme, pin_zorunlu = EXCLUDED.pin_zorunlu,
                                             makine_dogrulama_zorunlu = EXCLUDED.makine_dogrulama_zorunlu, guncelleme = now()`,
        [req.ctx.firmaId, eslesme, pinZorunlu, makineZorunlu],
      );
      const alanlar = ["rol_eslesme", "pin_zorunlu", "makine_dogrulama_zorunlu"];
      await izYaz(c, req.ctx, {
        tablo: "terminal_ayar",
        kayitId: req.ctx.firmaId,
        islem: "GUNCELLEME",
        degisiklikler: farklar(
          { rol_eslesme: eski.eslesme, pin_zorunlu: eski.pinZorunlu, makine_dogrulama_zorunlu: eski.makineZorunlu },
          { rol_eslesme: eslesme, pin_zorunlu: pinZorunlu, makine_dogrulama_zorunlu: makineZorunlu },
          alanlar,
        ),
        gerekce,
      });
    });
    res.json(await terminalDurumu(pool, req.ctx.firmaId));
  }),
);

// GET /api/tanimlar/terminal/sorunlar?tumu=1 -> baglanti yokken okutulup sonradan gelen ve kurala uymayan okutmalar
// (kayit yazilmadi). Varsayilan: gorulmemisler; tumu=1 ile son 200 kayit.
router.get(
  "/terminal/sorunlar",
  rol(ROLLER.ADMIN, ROLLER.SEF),
  sar(async (req, res) => {
    const tumu = String(req.query.tumu || "") === "1";
    const r = await pool.query(
      `SELECT s.id, s.olay_zamani, s.kayit_zamani, s.is_emri_no, s.barkod, s.baslik, s.satirlar, s.goruldu, s.gorulme_zamani,
              c.ad AS cihaz, k.ad_soyad AS personel, g.ad_soyad AS goren
         FROM terminal_sorun s
         LEFT JOIN terminal_cihaz c ON c.id = s.cihaz_id
         LEFT JOIN kullanici k ON k.id = s.kullanici_id
         LEFT JOIN kullanici g ON g.id = s.goren
        WHERE s.firma_id = $1 AND ($2 OR NOT s.goruldu)
        ORDER BY s.kayit_zamani DESC LIMIT 200`,
      [req.ctx.firmaId, tumu],
    );
    const sayi = await pool.query("SELECT count(*)::int AS n FROM terminal_sorun WHERE firma_id = $1 AND NOT goruldu", [req.ctx.firmaId]);
    res.json({ gorulmemis: sayi.rows[0].n, kayitlar: r.rows });
  }),
);

// POST /api/tanimlar/terminal/sorunlar/:id/goruldu -> sef inceledi (kayit silinmez)
router.post(
  "/terminal/sorunlar/:id/goruldu",
  rol(ROLLER.ADMIN, ROLLER.SEF),
  sar(async (req, res) => {
    const id = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw hatalar.bulunamadi("Kayit bulunamadi");
    const r = await pool.query(
      `UPDATE terminal_sorun SET goruldu = true, goren = $3, gorulme_zamani = now()
        WHERE id = $1 AND firma_id = $2 AND NOT goruldu RETURNING id`,
      [id, req.ctx.firmaId, req.ctx.kullaniciId],
    );
    if (!r.rowCount) throw hatalar.bulunamadi("Kayit bulunamadi ya da zaten goruldu");
    res.json({ id, goruldu: true });
  }),
);

// POST /api/tanimlar/terminal/cihazlar  { ad: "ET-01" }  -> anahtar YALNIZCA bu yanitta bir kez gorunur
router.post(
  "/terminal/cihazlar",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const ad = d.metin(req.body?.ad, "Cihaz adi", { max: 20 }).toUpperCase();
    if (!/^[A-Z0-9-]{2,20}$/.test(ad)) throw hatalar.gecersiz("Cihaz adi harf, rakam ve tire olmali (ornek: ET-01)");
    const anahtar = terminal.anahtarUret();
    const yeni = await tx(async (c) => {
      const var_ = await c.query("SELECT 1 FROM terminal_cihaz WHERE firma_id = $1 AND ad = $2", [req.ctx.firmaId, ad]);
      if (var_.rowCount) throw hatalar.engel(`${ad} adinda bir cihaz zaten var`, "ZATEN_VAR");
      const r = await bir(
        c,
        `INSERT INTO terminal_cihaz (firma_id, ad, anahtar_ozeti, anahtar_onek, olusturan)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, ad, anahtar_onek, aktif, olusturma_zamani`,
        [req.ctx.firmaId, ad, terminal.anahtarOzeti(anahtar), anahtar.slice(0, 10), req.ctx.kullaniciId],
      );
      await izYaz(c, req.ctx, { tablo: "terminal_cihaz", kayitId: r.id, islem: "EKLEME", degisiklikler: [{ alan: "ad", eski: null, yeni: ad }] });
      return r;
    });
    res.status(201).json({ ...yeni, anahtar });
  }),
);

// POST /api/tanimlar/terminal/cihazlar/:id/iptal  { gerekce }  -> anahtar o an gecersiz olur, acik oturum kapanir
router.post(
  "/terminal/cihazlar/:id/iptal",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const gerekce = d.metin(req.body?.gerekce, "Gerekce", { max: 500 });
    if (gerekce.length < 3) throw hatalar.gecersiz("Gerekce en az 3 karakter olmali");
    await tx(async (c) => {
      const cihaz = await bir(c, "SELECT * FROM terminal_cihaz WHERE id = $1 AND firma_id = $2 FOR UPDATE", [req.params.id, req.ctx.firmaId]);
      if (!cihaz) throw hatalar.bulunamadi("Cihaz bulunamadi");
      if (!cihaz.aktif) throw hatalar.engel(`${cihaz.ad} zaten iptal edilmis`, "YANLIS_DURUM");
      await c.query("UPDATE terminal_cihaz SET aktif = false, iptal_zamani = now() WHERE id = $1", [cihaz.id]);
      await c.query("UPDATE terminal_oturum SET bitis = now() WHERE cihaz_id = $1 AND bitis IS NULL", [cihaz.id]);
      await izYaz(c, req.ctx, { tablo: "terminal_cihaz", kayitId: cihaz.id, islem: "IPTAL", degisiklikler: [{ alan: "aktif", eski: "true", yeni: "false" }], gerekce });
    });
    res.json(await terminalDurumu(pool, req.ctx.firmaId));
  }),
);

// ---- El terminali yazilim guncelleme (yalnizca ADMIN) ----
// Raf -> yayin -> terminal kendisi alir. Ayrinti: services/terminal-yazilim.js
const tYazilim = require("../services/terminal-yazilim");
const fsp = require("fs/promises");

// GET /api/tanimlar/terminal/yazilim -> raf, yayin, cihazlarin durumu, son olaylar
router.get(
  "/terminal/yazilim",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => res.json(await tYazilim.panelDurumu(pool, req.ctx.firmaId))),
);

// POST /api/tanimlar/terminal/yazilim?surum=1.5.0&dosyaAdi=et.bin&notlar=...
// Govde: dosyanin kendisi (Content-Type: application/octet-stream). Paket rafa konur; hicbir cihaz gormez.
router.post(
  "/terminal/yazilim",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    // Govdeyi okumadan once yapilan kontroller: reddedilirse once govde bosaltilir, sonra cevap verilir (takilma olmasin)
    const reddet = async (e) => {
      await tYazilim.govdeyiBosalt(req);
      throw e;
    };
    const surum = String(req.query.surum || "").trim();
    if (!tYazilim.SURUM_DESENI.test(surum)) await reddet(hatalar.gecersiz("Surum harf, rakam ve nokta olmali (ornek: 1.5.0)"));
    const dosyaAdi = String(req.query.dosyaAdi || "paket.bin").replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 120) || "paket.bin";
    const notlar = req.query.notlar ? String(req.query.notlar).trim().slice(0, 300) : null;
    if (!String(req.headers["content-type"] || "").startsWith("application/octet-stream")) {
      await reddet(hatalar.gecersiz("Dosya application/octet-stream olarak gonderilmeli"));
    }
    const var_ = await pool.query("SELECT 1 FROM terminal_yazilim WHERE firma_id = $1 AND surum = $2 AND kaldirildi IS NULL", [F, surum]);
    if (var_.rowCount) {
      await reddet(hatalar.engel(`${surum} surumu rafta zaten var. Once raftan kaldirin ya da yeni surum numarasi verin.`, "ZATEN_VAR"));
    }

    let kayit;
    try {
      kayit = await tYazilim.govdeyiKaydet(req);
    } catch (e) {
      if (e.kod === "COK_BUYUK") throw new (require("../lib/hata").HttpHata)(413, "Dosya en cok 16 MB olabilir", "COK_BUYUK");
      throw hatalar.gecersiz("Dosya alinamadi, tekrar deneyin");
    }
    try {
      if (kayit.boyut === 0) throw hatalar.gecersiz("Dosya bos");
      const yeni = await tx(async (c) => {
        const r = await bir(
          c,
          `INSERT INTO terminal_yazilim (firma_id, surum, dosya_adi, boyut, sha256, notlar, yukleyen)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, surum, boyut, sha256`,
          [F, surum, dosyaAdi, kayit.boyut, kayit.sha256, notlar, req.ctx.kullaniciId],
        );
        await fsp.rename(kayit.gecici, tYazilim.dosyaYolu(r.id)); // dosya yerine konmadan kayit tamamlanmaz
        await izYaz(c, req.ctx, {
          tablo: "terminal_yazilim",
          kayitId: r.id,
          islem: "EKLEME",
          degisiklikler: [{ alan: "surum", eski: null, yeni: `${surum} · ${kayit.boyut} bayt · sha256 ${kayit.sha256}` }],
        });
        return r;
      });
      res.status(201).json({ ...yeni, boyut: Number(yeni.boyut) });
    } catch (e) {
      await fsp.rm(kayit.gecici, { force: true }).catch(() => {});
      if (e.code === "23505") throw hatalar.engel(`${surum} surumu rafta zaten var`, "ZATEN_VAR");
      throw e;
    }
  }),
);

// POST /api/tanimlar/terminal/yazilim/:id/raftan-kaldir { gerekce? }
// Yanlis yuklenen paket icin. Kayit silinmez (gecmis ona bagli), "kaldirildi" isaretlenir ve dosyasi diskten silinir.
// Surum numarasi bosa cikar; ayni numarayla dogru dosya yeniden yuklenebilir. Yayindaki paket kaldirilamaz.
router.post(
  "/terminal/yazilim/:id/raftan-kaldir",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const gerekce = d.metin(req.body?.gerekce, "Gerekce", { zorunlu: false, max: 500 });
    const p = await tx(async (c) => {
      const p = await bir(c, "SELECT id, surum, kaldirildi FROM terminal_yazilim WHERE id = $1 AND firma_id = $2 FOR UPDATE", [req.params.id, F]);
      if (!p || p.kaldirildi) throw hatalar.bulunamadi("Paket rafta bulunamadi");
      const yayin = await tYazilim.yayinOku(c, F);
      if (yayin && yayin.yazilim_id === p.id) throw hatalar.engel("Bu paket yayinda. Once yayindan kaldirin.", "YAYINDA");
      await c.query("UPDATE terminal_yazilim SET kaldirildi = now(), kaldiran = $2 WHERE id = $1", [p.id, req.ctx.kullaniciId]);
      await izYaz(c, req.ctx, {
        tablo: "terminal_yazilim",
        kayitId: p.id,
        islem: "DURUM",
        degisiklikler: [{ alan: "raf", eski: p.surum, yeni: "raftan kaldirildi" }],
        gerekce,
      });
      return p;
    });
    await fsp.rm(tYazilim.dosyaYolu(p.id), { force: true }).catch((e) => console.error("[terminal-yazilim] dosya silinemedi:", e.message));
    res.json(await tYazilim.panelDurumu(pool, F));
  }),
);

// POST /api/tanimlar/terminal/yazilim/:id/yayinla  { hedefTumu: boolean, hedefCihazlar: [cihazId], gerekce? }
// Ayni anda tek paket yayinda olur; yeni paket yayina alininca onceki yayindan kalkar.
router.post(
  "/terminal/yazilim/:id/yayinla",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const b = req.body || {};
    const hedefTumu = !!b.hedefTumu;
    const hedefler = hedefTumu ? [] : d.dizi(b.hedefCihazlar, "Hedef terminaller", { min: 1, max: 200 }).map(String);
    const gerekce = d.metin(b.gerekce, "Gerekce", { zorunlu: false, max: 500 });
    await tx(async (c) => {
      const p = await bir(c, "SELECT id, surum FROM terminal_yazilim WHERE id = $1 AND firma_id = $2 AND kaldirildi IS NULL", [req.params.id, F]);
      if (!p) throw hatalar.bulunamadi("Paket rafta bulunamadi");
      try {
        await fsp.access(tYazilim.dosyaYolu(p.id));
      } catch {
        throw hatalar.engel("Paket dosyasi sunucuda yok; paketi yeniden yukleyin", "DOSYA_YOK");
      }
      let adlar = [];
      if (!hedefTumu) {
        const r = await c.query("SELECT id, ad FROM terminal_cihaz WHERE firma_id = $1 AND aktif AND id = ANY($2::uuid[])", [F, hedefler]);
        if (r.rowCount !== new Set(hedefler).size) throw hatalar.gecersiz("Secilen terminallerden biri bulunamadi ya da iptal edilmis");
        adlar = r.rows.map((x) => x.ad).sort();
      }
      const eski = await tYazilim.yayinOku(c, F);
      await c.query(
        `INSERT INTO terminal_yazilim_yayin (firma_id, yazilim_id, hedef_tumu, hedef_cihazlar, yayinlayan, guncelleme)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (firma_id) DO UPDATE SET yazilim_id = EXCLUDED.yazilim_id, hedef_tumu = EXCLUDED.hedef_tumu,
              hedef_cihazlar = EXCLUDED.hedef_cihazlar, yayinlayan = EXCLUDED.yayinlayan, guncelleme = now()`,
        [F, p.id, hedefTumu, hedefTumu ? [] : [...new Set(hedefler)], req.ctx.kullaniciId],
      );
      await izYaz(c, req.ctx, {
        tablo: "terminal_yazilim_yayin",
        kayitId: F,
        islem: "GUNCELLEME",
        degisiklikler: [
          { alan: "yayindaki_surum", eski: eski?.surum || null, yeni: p.surum },
          { alan: "hedef", eski: null, yeni: hedefTumu ? "Tum terminaller" : adlar.join(", ") },
        ],
        gerekce,
      });
    });
    res.json(await tYazilim.panelDurumu(pool, F));
  }),
);

// POST /api/tanimlar/terminal/yazilim/yayindan-kaldir { gerekce? } -> terminaller yeni paket gormez (kurulmus olan kalir)
router.post(
  "/terminal/yazilim/yayindan-kaldir",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const gerekce = d.metin(req.body?.gerekce, "Gerekce", { zorunlu: false, max: 500 });
    await tx(async (c) => {
      const eski = await tYazilim.yayinOku(c, F);
      if (!eski) throw hatalar.engel("Yayinda paket yok", "YANLIS_DURUM");
      await c.query("UPDATE terminal_yazilim_yayin SET yazilim_id = NULL, yayinlayan = $2, guncelleme = now() WHERE firma_id = $1", [
        F,
        req.ctx.kullaniciId,
      ]);
      await izYaz(c, req.ctx, {
        tablo: "terminal_yazilim_yayin",
        kayitId: F,
        islem: "DURUM",
        degisiklikler: [{ alan: "yayindaki_surum", eski: eski.surum, yeni: null }],
        gerekce,
      });
    });
    res.json(await tYazilim.panelDurumu(pool, F));
  }),
);

// POST /api/tanimlar/terminal/yazilim/cihaz/:cihazId/yeniden-dene
// Terminal bu paketi kuramadigini bildirdiyse (GERI_DONULDU / HATA) paket ona bir daha teklif edilmez; bu kayitla yeniden edilir.
router.post(
  "/terminal/yazilim/cihaz/:cihazId/yeniden-dene",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const yayin = await tYazilim.yayinOku(pool, F);
    if (!yayin) throw hatalar.engel("Yayinda paket yok", "YANLIS_DURUM");
    const cihaz = await bir(pool, "SELECT id, ad, yazilim FROM terminal_cihaz WHERE id = $1 AND firma_id = $2 AND aktif", [req.params.cihazId, F]);
    if (!cihaz) throw hatalar.bulunamadi("Terminal bulunamadi");
    await pool.query(
      `INSERT INTO terminal_guncelleme_olay (firma_id, cihaz_id, yazilim_id, surum, eski_surum, sonuc, kullanici_id)
       VALUES ($1, $2, $3, $4, $5, 'YENIDEN_DENE', $6)`,
      [F, cihaz.id, yayin.yazilim_id, yayin.surum, cihaz.yazilim, req.ctx.kullaniciId],
    );
    res.json(await tYazilim.panelDurumu(pool, F));
  }),
);

// ---- Genel tanim uclari ----

// GET /api/tanimlar/:tur?hepsi=1  (hepsi=1 pasifleri de getirir)
router.get(
  "/:tur",
  sar(async (req, res) => {
    const tur = turAl(req);
    const filtre = tur.aktifYok || req.query.hepsi === "1" ? "" : "AND aktif";
    const r = await pool.query(`SELECT * FROM ${tur.tablo} WHERE firma_id = $1 ${filtre} ORDER BY ${tur.sirala}`, [req.ctx.firmaId]);
    res.json(r.rows);
  }),
);

// POST /api/tanimlar/:tur
router.post(
  "/:tur",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const tur = turAl(req);
    const alanlar = alanlariOku(tur, req.body, false);
    const kolonlar = Object.keys(alanlar);
    const yeni = await tx(async (c) => {
      await tanimKontrol(c, tur.tablo, req.ctx.firmaId, alanlar);
      const r = await bir(
        c,
        `INSERT INTO ${tur.tablo} (firma_id, ${kolonlar.join(", ")}) VALUES ($1, ${kolonlar.map((_, i) => `$${i + 2}`).join(", ")}) RETURNING *`,
        [req.ctx.firmaId, ...kolonlar.map((k) => alanlar[k])],
      );
      await izYaz(c, req.ctx, { tablo: tur.tablo, kayitId: r.id, islem: "EKLEME", degisiklikler: farklar({}, alanlar, kolonlar) });
      return r;
    });
    res.status(201).json(yeni);
  }),
);

// PATCH /api/tanimlar/:tur/:id   { ...degisen alanlar, aktif?, gerekce? }
router.patch(
  "/:tur/:id",
  rol(ROLLER.ADMIN),
  sar(async (req, res) => {
    const tur = turAl(req);
    const alanlar = alanlariOku(tur, req.body, true);
    const kolonlar = Object.keys(alanlar);
    if (!kolonlar.length) throw hatalar.gecersiz("Degistirilecek alan yok");
    const guncel = await tx(async (c) => {
      const eski = await bir(c, `SELECT * FROM ${tur.tablo} WHERE id = $1 AND firma_id = $2 FOR UPDATE`, [req.params.id, req.ctx.firmaId]);
      if (!eski) throw hatalar.bulunamadi();
      await tanimKontrol(c, tur.tablo, req.ctx.firmaId, { ...eski, ...alanlar }, eski);
      const set = kolonlar.map((k, i) => `${k} = $${i + 3}`).join(", ");
      const r = await bir(c, `UPDATE ${tur.tablo} SET ${set} WHERE id = $1 AND firma_id = $2 RETURNING *`, [
        eski.id,
        req.ctx.firmaId,
        ...kolonlar.map((k) => alanlar[k]),
      ]);
      const islem = alanlar.aktif === false ? "IPTAL" : "GUNCELLEME";
      await izYaz(c, req.ctx, { tablo: tur.tablo, kayitId: eski.id, islem, degisiklikler: farklar(eski, alanlar, kolonlar), gerekce: req.body.gerekce });
      return r;
    });
    res.json(guncel);
  }),
);

module.exports = router;
