// El terminali: kayit YAZAN islemler.
//   3a - Is emri baglaminda okutma: makine etiketi (makine dogrulama) ve hammadde bobini (makineye baglama)
//      - Is emri durumu: baslat / devam / duraklat (nedenli)
//   3b - Is emri islemi: makara bitti (top-bitir), karantinaya ayir, isi bitir, kabul
// Is kurallari webdekiyle AYNI fonksiyonlardan gelir (services/isemri-islem.js). Bu dosya yalnizca
// terminalin diline cevirir: ekrandaki baslik, satirlar, ilerleme ve 60 karakterlik hata mesajlari.
// Ekrandaki sabit yazilar ve eslemeler: services/terminal-kurallar.js
const { pool, tx, bir } = require("../config/db");
const { HttpHata } = require("../lib/hata");
const { barkodCoz } = require("../lib/barkod");
const { ROLLER, IS_EMRI_DURUM: S } = require("../lib/sabitler");
const K = require("./terminal-kurallar");
const v = require("./terminal-veri");
const { ayarOku } = require("./terminal");
const { isEmriBaslat, isEmriDuraklat, bobinBagla, karantinaAyir, makaraKapat, isEmriBitir } = require("./isemri-islem");

const hata = (durum, kod, mesaj) => new HttpHata(durum, mesaj, kod);
const n1 = (x) => Math.round(Number(x || 0) * 10) / 10;
const KAPALI = [S.TAMAMLANDI, S.TAMAMLANDI_FARK, S.IPTAL].filter(Boolean);
// Webdeki yetkiyle ayni: baslat / duraklat / bagla -> Operator ya da Uretim sefi (Yonetici her seyi yapar)
const ISLEM_ROLLERI = [ROLLER.OPERATOR, ROLLER.SEF];
// Karantinaya ayirmayi webde Kalite de yapabilir
const KARANTINA_ROLLERI = [ROLLER.OPERATOR, ROLLER.SEF, ROLLER.KALITE];

// ---- Islemi kim yapiyor? ----
// Cihazda acik oturum (personel karti okutulmus) gerekir. Terminal govdede operator_id (sicil no) da gonderir:
//  - cevrimici: oturumdaki kisiyle ayni olmali (degilse kart yeniden okutulmali)
//  - cevrimdisi (kuyruktan sonradan gelen): o kisi son 24 saatte BU cihazda oturum acmis olmali
async function islemYapan(cihaz, govde, izinli = ISLEM_ROLLERI) {
  const F = cihaz.firma_id;
  const acik = await bir(
    pool,
    `SELECT k.id, k.ad_soyad, k.sicil_no, k.roller FROM terminal_oturum o JOIN kullanici k ON k.id = o.kullanici_id
      WHERE o.cihaz_id = $1 AND o.bitis IS NULL AND k.aktif ORDER BY o.baslangic DESC LIMIT 1`,
    [cihaz.id],
  );
  const sicil = govde?.operator_id === undefined || govde?.operator_id === null ? "" : String(govde.operator_id).trim();
  let k = acik;
  if (sicil && (!acik || acik.sicil_no !== sicil)) {
    if (!govde?.cevrimdisi) throw hata(401, "OTURUM_DEGISTI", "Oturum değişti, personel kartını yeniden okutun");
    k = await bir(
      pool,
      `SELECT k.id, k.ad_soyad, k.sicil_no, k.roller FROM kullanici k
        WHERE k.firma_id = $1 AND k.sicil_no = $2 AND k.aktif
          AND EXISTS (SELECT 1 FROM terminal_oturum o WHERE o.cihaz_id = $3 AND o.kullanici_id = k.id
                       AND o.baslangic > now() - interval '24 hours')`,
      [F, sicil, cihaz.id],
    );
  }
  if (!k) throw hata(401, "OTURUM_YOK", "Önce personel kartını okutun");
  const roller = k.roller || [];
  if (!roller.includes(ROLLER.ADMIN) && !roller.some((r) => izinli.includes(r))) {
    throw hata(403, "YETKI_YOK", "Bu işlem için yetkiniz yok");
  }
  // Degisiklik izinde: kisi + cihaz adi (ET-01)
  return { kisi: k, ctx: { firmaId: F, kullaniciId: k.id, cihaz: cihaz.ad } };
}

// ---- Akis adimi (ilerleme ve sonraki talimat icin) ----
async function adim(ie, kod) {
  const adimlar = await v.akis(pool, ie);
  const i = adimlar.findIndex((a) => a.kod === kod);
  const a = adimlar[i] || { beklenen: 0, okutulan: 0, durum: "tamam", talimat: "" };
  const sonraki = adimlar.slice(i + 1).find((x) => x.durum !== "tamam");
  return { a, sonraki, adimlar };
}

async function sorunYaz(cihaz, kisiId, govde, r) {
  await pool.query(
    `INSERT INTO terminal_sorun (firma_id, cihaz_id, kullanici_id, olay_zamani, is_emri_no, barkod, baslik, satirlar)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      cihaz.firma_id,
      cihaz.id,
      kisiId || null,
      zamanCoz(govde?.zaman),
      String(govde?.baglam?.is_emri_no || govde?.baglam?.is_emri_id || "").slice(0, 40) || null,
      String(govde?.barkod || "").slice(0, 100) || null,
      r.baslik,
      JSON.stringify(r.satirlar || []),
    ],
  );
}

function zamanCoz(z) {
  if (!z) return null;
  const t = new Date(z);
  return Number.isNaN(t.getTime()) ? null : t;
}

// =========================== Is emri baglaminda okutma ===========================
// Istek: {"barkod", "baglam": {"tur": "is_emri", "is_emri_id", "adim"?}, "operator_id", "cevrimdisi", "zaman", "olay_id"}
// Barkodun ne oldugu kayittan okunur (onek onemsiz): makine mi, bobin mi?
async function isEmriOkutma(cihaz, govde) {
  const { kisi, ctx } = await islemYapan(cihaz, govde);
  const r = await okutmaSonucu(cihaz, ctx, govde);
  // Baglanti yokken okutulup sonradan gelen ve reddedilen okutma: kayit yazilmadi, sefin gormesi icin listeye
  if (r.sonuc === "HATA" && govde?.cevrimdisi) await sorunYaz(cihaz, kisi.id, govde, r);
  return r;
}

async function okutmaSonucu(cihaz, ctx, govde) {
  const F = cihaz.firma_id;
  const bg = govde?.baglam || {};
  const ie = await v.isEmriBul(pool, F, bg.is_emri_id || bg.is_emri_no);
  if (!ie) return v.sonuc("HATA", "İŞ EMRİ YOK", ["İş emri bulunamadı"]);
  if (KAPALI.includes(ie.durum)) return v.sonuc("HATA", "İŞ KAPALI", [`${ie.no} ${(K.DURUM[ie.durum] || { metin: ie.durum }).metin.toLocaleLowerCase("tr")}`]);

  const b = barkodCoz(govde?.barkod);
  const makine = await bir(pool, "SELECT id, kod, ad FROM makine WHERE firma_id = $1 AND kod = $2", [F, b]);
  if (makine) return makineOkutma(cihaz, ctx, ie, makine, b);

  const ayar = await ayarOku(pool, F);
  const { a: mk } = await adim(ie, "makine");
  if (ayar.makineZorunlu && ie.durum === S.PLANLANDI && mk.durum !== "tamam") {
    return v.sonuc("HATA", "YANLIŞ BARKOD", ["Makine etiketi bekleniyor", `Okunan: ${b}`], { ilerleme: [0, 1], sonraki: mk.talimat });
  }
  return bobinOkutma(ctx, ie, b);
}

// ---- Makine etiketi ----
async function makineOkutma(cihaz, ctx, ie, makine, b) {
  if (makine.id !== ie.makine_id) {
    return v.sonuc("HATA", "YANLIŞ MAKİNE", [`Bu iş ${ie.makine_kod} için planlandı`, `Okunan: ${b}`], {
      ilerleme: [0, 1],
      sonraki: `${ie.makine_kod} etiketini okutun`,
    });
  }
  const tekrar = ie.makine_dogrulandi;
  if (!tekrar) {
    await pool.query(
      `INSERT INTO terminal_makine_dogrulama (firma_id, is_emri_id, makine_id, kullanici_id, cihaz_id) VALUES ($1, $2, $3, $4, $5)`,
      [ctx.firmaId, ie.id, makine.id, ctx.kullaniciId, cihaz.id],
    );
  }
  const guncel = await v.isEmriBul(pool, ctx.firmaId, ie.no);
  const { sonraki } = await adim(guncel, "makine");
  const talimat = guncel.durum === S.PLANLANDI ? "BAŞLAT'a basın" : sonraki?.talimat || "";
  return v.sonuc(tekrar ? "UYARI" : "OK", tekrar ? "ZATEN OKUTULDU" : "MAKİNE ONAYLANDI", [`Makine: ${makine.kod}`, `${ie.no} · ${ie.urun_ad}`], {
    ilerleme: [1, 1],
    sonraki: talimat,
    adimTamam: true,
    isEmri: guncel,
  });
}

// ---- Hammadde bobini: makineye baglama (webdeki "bagla" ile ayni kural) ----
async function bobinOkutma(ctx, ie, b) {
  const F = ctx.firmaId;
  const birim = await bir(
    pool,
    `SELECT b.id, b.barkod, b.tip, b.durum, b.miktar, b.olcu_birimi, COALESCE(m.ad, u.ad) AS ad, l.no AS lot_no
       FROM birim b LEFT JOIN malzeme m ON m.id = b.malzeme_id LEFT JOIN urun u ON u.id = b.urun_id LEFT JOIN lot l ON l.id = b.lot_id
      WHERE b.firma_id = $1 AND b.barkod = $2`,
    [F, b],
  );
  const { a: hm } = await adim(ie, "hammadde");
  const ilerleme = [hm.okutulan, hm.beklenen];
  const red = (baslik, satirlar) => v.sonuc("HATA", baslik, satirlar, { ilerleme, sonraki: hm.talimat });

  if (!birim || !["RM", "WIP"].includes(birim.tip)) {
    // Bobin degil: baska bir sey okutulduysa ne oldugunu soyle; hic tanimiyorsak lot bulunamadi
    const tur = await v.barkodTuru(pool, F, b);
    if (tur) return red("YANLIŞ BARKOD", [`Bu bir ${tur}`, `Okunan: ${b}`, "Hammadde bobini okutun"]);
    if (!birim) return red("LOT BULUNAMADI", [`${b} sistemde yok`, "Depo ile görüşün"]);
    return red("YANLIŞ BARKOD", ["Beklenen: hammadde bobini", `Okunan: ${b}`]);
  }
  if (ie.durum === S.PLANLANDI) return red("ÖNCE BAŞLATIN", [`${ie.no} henüz başlamadı`, "BAŞLAT'a basın, sonra okutun"]);

  const bagli = await bir(
    pool,
    `SELECT ie.no FROM is_emri_baglama g JOIN is_emri ie ON ie.id = g.is_emri_id WHERE g.birim_id = $1 AND g.cikarma_zamani IS NULL`,
    [birim.id],
  );
  if (bagli && bagli.no === ie.no) {
    return v.sonuc("UYARI", "ZATEN OKUTULDU", [`${b} bu işe bağlı`], { ilerleme, sonraki: hm.talimat });
  }

  try {
    await tx((c) => bobinBagla(c, ctx, ie.no, b));
  } catch (err) {
    if (!(err instanceof HttpHata)) throw err;
    const bobin = birim.ad ? [birim.ad, b] : [b]; // satir basina en cok 40 karakter: ad ve barkod ayri satirda
    switch (err.kod) {
      case "BULUNAMADI":
        return red("LOT BULUNAMADI", [`${b} sistemde yok`, "Depo ile görüşün"]);
      case "YANLIS_BIRIM":
        return red("YANLIŞ BARKOD", ["Beklenen: hammadde bobini", `Okunan: ${b}`]);
      case "BLOKE":
        return red("LOT BLOKELİ", [...bobin, "Kalite blokeyi kaldırmalı"]);
      case "ONAYSIZ_MALZEME":
        return red(K.BOBIN_RED_BASLIGI[birim.durum] || "KULLANILAMAZ", [...bobin, `Durum: ${K.BIRIM_DURUM_METNI[birim.durum] || birim.durum}`]);
      case "TUKENMIS":
        return red("LOT TÜKENDİ", [...bobin, "Bobinde malzeme kalmamış"]);
      // Depo Paket 1: depo is icin hazirlamadan bobin yuklenemez
      case "DEPO_HAZIRLAMADI":
        return red("DEPO HAZIRLAMADI", [...bobin, "Önce depo bu iş için hazırlamalı"]);
      case "BASKA_ISE_HAZIRLANDI":
        return red("BAŞKA İŞE AYRILDI", [...bobin, `${err.detay?.isEmriNo || "Başka iş"} için hazırlandı`]);
      case "RECETE_DISI": {
        const rc = await pool.query(
          "SELECT m.ad FROM is_emri_recete r JOIN malzeme m ON m.id = r.malzeme_id WHERE r.is_emri_id = $1 AND r.aktif ORDER BY r.gram_metre DESC, m.ad",
          [ie.id],
        );
        const beklenen = rc.rows.map((x) => x.ad).join(", ");
        return red("YANLIŞ MALZEME", [...bobin, "Bu ürünün reçetesinde yok", ...(beklenen ? [`Beklenen: ${beklenen}`] : [])]);
      }
      case "ZATEN_BAGLI": {
        const baska = await bir(
          pool,
          `SELECT ie.no, m.kod AS makine FROM is_emri_baglama g JOIN is_emri ie ON ie.id = g.is_emri_id JOIN makine m ON m.id = ie.makine_id
            WHERE g.birim_id = $1 AND g.cikarma_zamani IS NULL`,
          [birim.id],
        );
        return red("BAŞKA İŞE BAĞLI", [...bobin, baska ? `${baska.no} · ${baska.makine}` : "Başka bir işe bağlı"]);
      }
      case "YANLIS_DURUM": {
        const g = await v.isEmriBul(pool, F, ie.no);
        return red("İŞ UYGUN DEĞİL", [`${ie.no} · ${v.isEmriDisari(g).durum}`, "Bu durumda bobin bağlanamaz"]);
      }
      default:
        return red("KAYDEDİLEMEDİ", [String(err.message || "").slice(0, 40)]);
    }
  }

  const guncel = await v.isEmriBul(pool, F, ie.no);
  const { a, sonraki } = await adim(guncel, "hammadde");
  const tamam = a.okutulan >= a.beklenen;
  return v.sonuc(
    "OK",
    "KABUL EDİLDİ",
    [`${birim.ad || b} · ${n1(birim.miktar)} ${birim.olcu_birimi || "kg"}`, `Lot ${birim.lot_no || b}`, `Makineye bağlandı: ${ie.makine_kod}`],
    {
      ilerleme: [a.okutulan, a.beklenen],
      sonraki: tamam ? sonraki?.talimat || "Tüm adımlar tamam" : "Sonraki bobini okutun",
      adimTamam: tamam,
      isEmri: guncel,
    },
  );
}

// =========================== Is emri durumu: baslat / devam / duraklat ===========================
// Istek: {"islem": "baslat" | "devam" | "duraklat", "neden"?: "ARIZA", "operator_id", ...}
// Yanit: 200 {"is_emri": {...}}  ya da 4xx {"hata": {"kod", "mesaj"}}
async function isEmriDurum(cihaz, no, govde) {
  const islem = String(govde?.islem || "").trim().toLowerCase();
  if (!["baslat", "devam", "duraklat"].includes(islem)) throw hata(400, "ISLEM", `Bilinmeyen işlem: ${islem || "-"}`);
  const { ctx } = await islemYapan(cihaz, govde);
  const F = cihaz.firma_id;
  const ie = await v.isEmriBul(pool, F, no);
  if (!ie) throw hata(404, "YOK", "İş emri bulunamadı");
  const durumMetni = v.isEmriDisari(ie).durum;

  try {
    if (islem === "duraklat") {
      await tx((c) => isEmriDuraklat(c, ctx, ie.no, durusGerekcesi(govde?.neden)));
    } else {
      const ayar = await ayarOku(pool, F);
      // Yalnizca terminal kurali (web etkilenmez): baslamamis is, makine etiketi okutulmadan baslatilamaz
      if (ayar.makineZorunlu && ie.durum === S.PLANLANDI && !ie.makine_dogrulandi) {
        throw hata(409, "MAKINE", "Önce makine etiketini okutun");
      }
      await tx((c) => isEmriBaslat(c, ctx, ie.no));
    }
  } catch (err) {
    throw durumHatasi(err, islem, ie, durumMetni);
  }
  return { is_emri: v.isEmriDisari(await v.isEmriBul(pool, F, ie.no)) };
}

function durusGerekcesi(neden) {
  const ham = String(neden || "").trim().toUpperCase();
  if (!ham) return "Terminalden duraklatıldı";
  const kod = K.DURUS_KOD_ESLEME[ham] || ham;
  const s = K.DURUS_NEDENLERI.find((x) => x.kod === kod);
  return `Duruş nedeni: ${s ? s.ad : `Diğer (${ham.slice(0, 20)})`}`;
}

// Webdeki hata (ASCII, uzun) -> terminal hatasi (Turkce, en cok 60 karakter)
function durumHatasi(err, islem, ie, durumMetni) {
  if (!(err instanceof HttpHata) || err.kod === "MAKINE") return err;
  const m = String(err.message || "");
  switch (err.kod) {
    case "ONAY_YOK":
      return hata(409, "ONAY_BEKLIYOR", "İş emri onay bekliyor, başlatılamaz");
    case "ONAY_BEKLIYOR":
      if (m.includes("reddedilmis")) return hata(409, "ONAY_BEKLIYOR", "İş emrinin onayı reddedildi, başlatılamaz");
      if (m.includes("askiya")) return hata(409, "ONAY_BEKLIYOR", "İş emrinin onayı askıda, başlatılamaz");
      return hata(409, "ONAY_BEKLIYOR", "İş emri onay bekliyor, başlatılamaz");
    case "MAKINE_DOLU": {
      const baska = (m.match(/(\S+) zaten calisiyor/) || [])[1];
      return hata(409, "MAKINE_DOLU", baska ? `${ie.makine_kod} makinesinde ${baska} çalışıyor` : `${ie.makine_kod} makinesi dolu`);
    }
    case "YANLIS_DURUM":
      if (islem === "duraklat" && ie.durum === S.DURAKLATILDI) return hata(409, "YANLIS_DURUM", "İş zaten duraklatılmış");
      if (islem !== "duraklat" && !KAPALI.includes(ie.durum) && ie.durum !== S.PLANLANDI && ie.durum !== S.DURAKLATILDI) {
        return hata(409, "YANLIS_DURUM", "İş zaten çalışıyor");
      }
      return hata(409, "YANLIS_DURUM", `İş bu durumda: ${durumMetni}`);
    case "BULUNAMADI":
      return hata(404, "YOK", "İş emri bulunamadı");
    case "YETKI_YOK":
      return hata(403, "YETKI_YOK", "Bu işlem için yetkiniz yok");
    default:
      return hata(err.durum || 409, err.kod || "HATA", m);
  }
}

// =========================== 3b: Is emri islemi ===========================
// Istek: {"islem": "kabul" | "top-bitir" | "karantina" | "bitir", "metraj"?, "hata_kodu"?, "miktar"?, "artan_kg"?, ...}
// Yanit: okutma yaniti bicimi + guncel is_emri. Is kurali reddi 200 + sonuc "HATA" (kayit yazilmaz);
// oturum / yetki / bicim hatalari 4xx.
const ISLEMLER = ["kabul", "top-bitir", "karantina", "bitir"];

async function isEmriIslem(cihaz, no, govde) {
  const islem = String(govde?.islem || "").trim().toLowerCase();
  if (!ISLEMLER.includes(islem)) throw hata(400, "ISLEM", `Bilinmeyen işlem: ${islem || "-"}`);
  const { ctx } = await islemYapan(cihaz, govde, islem === "karantina" ? KARANTINA_ROLLERI : ISLEM_ROLLERI);
  const F = cihaz.firma_id;
  const ie = await v.isEmriBul(pool, F, no);
  if (!ie) throw hata(404, "YOK", "İş emri bulunamadı");
  if (KAPALI.includes(ie.durum)) return v.sonuc("HATA", "İŞ KAPALI", [`${ie.no} ${v.isEmriDisari(ie).durum.toLocaleLowerCase("tr")}`], { isEmri: ie });

  if (islem === "kabul") {
    // Bizde havuz yok: her ise sef makine atar. Kayit yazilmaz (deneme sunucusuyla ayni davranis).
    return v.sonuc("UYARI", "ZATEN ATANMIŞ", [`${ie.no} havuzda değil`, `Makine: ${ie.makine_kod}`], { isEmri: ie });
  }
  if (islem === "top-bitir") return makaraBitti(ctx, ie, govde);
  if (islem === "karantina") return karantina(ctx, ie, govde);
  return bitir(ctx, ie, govde);
}

const sayiOku = (x) => (x === undefined || x === null || String(x).trim() === "" ? null : Number(String(x).replace(",", ".")));
const birimAdi = (ie) => ie.olcu_birimi || "m";

// Durum yuzunden reddedilen islem: ekrandaki baslik isin durumuna gore
function durumReddi(ie, guncel) {
  const g = guncel || ie;
  if (g.durum === S.PLANLANDI) return v.sonuc("HATA", "ÖNCE BAŞLATIN", [`${g.no} henüz başlamadı`], { isEmri: g });
  if (g.durum === S.ILK_PARCA_BEKLIYOR) return v.sonuc("HATA", "İLK PARÇA ONAYI YOK", ["Kalite ilk parçayı onaylamalı"], { isEmri: g });
  if (g.durum === S.OLCUM_BEKLIYOR) return v.sonuc("HATA", "ÖLÇÜM BEKLENİYOR", ["Kalite makara ölçümünü yapmalı"], { isEmri: g });
  if (g.durum === S.DURAKLATILDI) return v.sonuc("HATA", "İŞ DURAKLATILDI", ["Önce DEVAM'a basın"], { isEmri: g });
  return v.sonuc("HATA", "İŞ UYGUN DEĞİL", [`${g.no} · ${v.isEmriDisari(g).durum}`], { isEmri: g });
}

// ---- Makara bitti (web: top-bitir) ----
async function makaraBitti(ctx, ie, govde) {
  const metraj = sayiOku(govde?.metraj);
  if (!(metraj > 0)) return v.sonuc("HATA", "METRAJ GİRİN", ["Metraj 0'dan büyük olmalı"], { isEmri: ie });
  let r;
  try {
    r = await tx((c) => makaraKapat(c, ctx, ie.no, { metraj, etiketKaydi: false }));
  } catch (err) {
    if (!(err instanceof HttpHata)) throw err;
    const g = await v.isEmriBul(pool, ctx.firmaId, ie.no);
    const m = String(err.message || "");
    switch (err.kod) {
      case "ILK_PARCA_YOK":
      case "YANLIS_DURUM":
        return durumReddi(ie, g);
      case "PROSES_UYGUN_DEGIL":
        return v.sonuc("HATA", "PROSES UYGUN DEĞİL", ["Son proses ölçümü uygun değil", "Ayarı düzeltip yeniden ölçün"], { isEmri: g });
      case "PROSES_OLCUM_GECIKTI": {
        const [, gecen, aralik] = m.match(/(\d+) dk once, aralik (\d+) dk/) || [];
        return v.sonuc("HATA", "PROSES ÖLÇÜMÜ GECİKTİ", [gecen ? `Son ölçüm ${gecen} dk önce (aralık ${aralik})` : "Periyodik ölçüm gecikti", "Önce proses ölçümü yapın"], { isEmri: g });
      }
      case "MAKARA_OLCUMU_BEKLIYOR":
        return v.sonuc("HATA", "ÖLÇÜM BEKLENİYOR", ["Kalite yeni makarayı ölçmeli"], { isEmri: g });
      case "HAMMADDE_YOK":
        return v.sonuc("HATA", "HAMMADDE YOK", ["Bu makaraya bobin bağlanmamış", "Önce hammadde okutun"], { isEmri: g });
      case "HAMMADDE_ONAYSIZ": {
        const liste = (m.match(/kullanilamaz: ([^.]+)\./) || [])[1] || "";
        return v.sonuc("HATA", "HAMMADDE KULLANILAMAZ", [liste.slice(0, 40), "Kalite kararını bekleyin"].filter(Boolean), { isEmri: g });
      }
      default:
        return v.sonuc("HATA", "KAYDEDİLEMEDİ", [m.slice(0, 40)], { isEmri: g });
    }
  }
  const g = await v.isEmriBul(pool, ctx.firmaId, ie.no);
  return v.sonuc(
    "OK",
    "MAKARA KAPATILDI",
    [`${r.lot.no} · ${n1(metraj)} ${birimAdi(ie)}`, `Toplam: ${n1(r.sayaclar.uretilen)} / ${n1(ie.hedef_miktar)} ${birimAdi(ie)}`, K.ETIKET_TALIMATI],
    { sonraki: r.olcumBekleniyor ? "Kalite ölçümünü bekleyin" : "Sonraki makaraya devam edin", adimTamam: true, isEmri: g },
  );
}

// ---- Karantinaya ayir ----
async function hataKoduBul(F, ham) {
  const kod = String(ham || "").trim().toUpperCase();
  if (!kod) return null;
  const tam = await bir(pool, "SELECT kod, aciklama FROM hata_kodu WHERE firma_id = $1 AND kod = $2 AND aktif", [F, K.HATA_KOD_ESLEME[kod] || kod]);
  if (tam) return { ...tam, terminalKodu: null };
  const diger = await bir(
    pool,
    `SELECT kod, aciklama FROM hata_kodu WHERE firma_id = $1 AND aktif AND (upper(kod) = 'DIGER' OR aciklama ILIKE 'diğer%' OR aciklama ILIKE 'diger%')
      ORDER BY (upper(kod) = 'DIGER') DESC LIMIT 1`,
    [F],
  );
  return diger ? { ...diger, terminalKodu: kod } : null;
}

async function karantina(ctx, ie, govde) {
  const miktar = sayiOku(govde?.miktar);
  if (!(miktar > 0)) return v.sonuc("HATA", "MİKTAR GİRİN", ["Miktar 0'dan büyük olmalı"], { isEmri: ie });
  const kod = await hataKoduBul(ctx.firmaId, govde?.hata_kodu);
  if (!kod) {
    return v.sonuc("HATA", "HATA KODU YOK", [`${String(govde?.hata_kodu || "-").slice(0, 20)} tanımlı değil`, "Tanımlar → Hata kodları"], { isEmri: ie });
  }
  let r;
  try {
    r = await tx((c) =>
      karantinaAyir(c, ctx, ie.no, { hataKodu: kod.kod, miktar, not: kod.terminalKodu ? `Terminal kodu: ${kod.terminalKodu}` : undefined, etiketKaydi: false }),
    );
  } catch (err) {
    if (!(err instanceof HttpHata)) throw err;
    const g = await v.isEmriBul(pool, ctx.firmaId, ie.no);
    if (err.kod === "YANLIS_DURUM") return durumReddi(ie, g);
    return v.sonuc("HATA", "KAYDEDİLEMEDİ", [String(err.message || "").slice(0, 40)], { isEmri: g });
  }
  const g = await v.isEmriBul(pool, ctx.firmaId, ie.no);
  return v.sonuc("OK", "KARANTİNAYA ALINDI", [r.karantina.barkod, `${kod.kod} · ${kod.aciklama}`, `${n1(miktar)} ${birimAdi(ie)}`], {
    sonraki: K.ETIKET_TALIMATI,
    adimTamam: true,
    isEmri: g,
  });
}

// ---- Isi bitir ----
async function bitir(ctx, ie, govde) {
  const artan = sayiOku(govde?.artan_kg);
  if (artan === null || Number.isNaN(artan) || artan < 0) return v.sonuc("HATA", "ARTAN MİKTAR GİRİN", ["Artan hammadde (kg), yoksa 0"], { isEmri: ie });
  const bagli = (
    await pool.query(
      `SELECT b.barkod, g.baglama_miktari FROM is_emri_baglama g JOIN birim b ON b.id = g.birim_id
        WHERE g.is_emri_id = $1 AND g.cikarma_zamani IS NULL ORDER BY g.baglama_zamani`,
      [ie.id],
    )
  ).rows;
  let iadeler = [];
  if (artan > 0) {
    if (!bagli.length) return v.sonuc("HATA", "BAĞLI BOBİN YOK", ["Makinede bağlı bobin yok", "Artanı 0 girin"], { isEmri: ie });
    if (bagli.length > 1) return v.sonuc("HATA", "BİRDEN FAZLA BOBİN", [`${bagli.length} bobin bağlı`, "Web'den bitirin"], { isEmri: ie });
    if (artan > Number(bagli[0].baglama_miktari)) {
      return v.sonuc("HATA", "ARTAN FAZLA", [`En çok ${n1(bagli[0].baglama_miktari)} kg olabilir`, bagli[0].barkod], { isEmri: ie });
    }
    iadeler = [{ barkod: bagli[0].barkod, kalanMiktar: artan }];
  }
  let r;
  try {
    r = await tx((c) => isEmriBitir(c, ctx, ie.no, { iadeler, aciklama: "Terminalden bitirildi" }));
  } catch (err) {
    if (!(err instanceof HttpHata)) throw err;
    const g = await v.isEmriBul(pool, ctx.firmaId, ie.no);
    if (err.kod === "ACIK_KARANTINA") return v.sonuc("HATA", "MAKARA KAPATILMADI", ["Ayrılan karantina parçaları var", "Önce makarayı kapatın"], { isEmri: g });
    if (err.kod === "YANLIS_DURUM") return durumReddi(ie, g);
    return v.sonuc("HATA", "KAYDEDİLEMEDİ", [String(err.message || "").slice(0, 40)], { isEmri: g });
  }
  const g = await v.isEmriBul(pool, ctx.firmaId, ie.no);
  const iade = artan > 0 ? `Artan ${n1(artan)} kg depoya iade` : bagli.length ? "Bobinler tükendi olarak kapandı" : "";
  const uretilen = `Üretilen: ${n1(r.denge.uretilenToplam)} / ${n1(ie.hedef_miktar)} ${birimAdi(ie)}`;
  if (r.durum === S.TAMAMLANDI_FARK) {
    return v.sonuc("UYARI", "İŞ BİTTİ · FARK VAR", [`Malzeme farkı: %${n1(r.denge.farkYuzde)}`, uretilen, "Şef web'den açıklayacak"], { adimTamam: true, isEmri: g });
  }
  return v.sonuc("OK", "İŞ BİTTİ", [`${ie.no} tamamlandı`, uretilen, iade].filter(Boolean), { adimTamam: true, isEmri: g });
}

module.exports = { isEmriOkutma, isEmriDurum, isEmriIslem, durusGerekcesi, islemYapan };
