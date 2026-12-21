// El terminali: bizim veriden terminalin bekledigi cevaplar (yalnizca OKUMA).
// Cevaplarin bicimi Akin'in deneme_sunucusu.py dosyasiyla birebir aynidir; kurallar terminal-kurallar.js'de.
// Bu dosya hicbir kayit yazmaz (bildirim "okundu" isareti haric: terminal_bildirim_okundu).
const K = require("./terminal-kurallar");
const { mesajKisalt, kartSicil } = require("./terminal");
const { barkodCoz } = require("../lib/barkod");
const { kartlaKullaniciBul } = require("./personelKarti");

const n1 = (x) => Math.round(Number(x || 0) * 10) / 10; // tek ondalik
const tarih = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join(".") : ""); // 2026-12-15 -> 15.12.2026

function saatMetni(zaman, saatDilimi = "Europe/Istanbul", simdi = new Date()) {
  const f = (o) => new Intl.DateTimeFormat("tr-TR", { timeZone: saatDilimi, ...o }).format(zaman);
  const gun = (x) => new Intl.DateTimeFormat("en-CA", { timeZone: saatDilimi }).format(x);
  const saat = f({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return gun(zaman) === gun(simdi) ? saat : `${f({ day: "2-digit", month: "2-digit" })} ${saat}`;
}

function sayfala(liste, q) {
  const adet = Math.min(K.SAYFA_ADET_EN_COK, Math.max(1, parseInt(q.adet, 10) || K.SAYFA_ADET));
  const sayfa = Math.max(1, parseInt(q.sayfa, 10) || 1);
  return liste.slice((sayfa - 1) * adet, sayfa * adet);
}

// ---- Is emri ----
const IS_EMRI_SQL = `
  SELECT ie.id, ie.firma_id, ie.no, ie.durum, ie.hedef_miktar, ie.planlanan_tarih, ie.urun_id, ie.oncelik, ie.olusturma_zamani,
         ie.makine_id, u.ad AS urun_ad, u.olcu_birimi, m.kod AS makine_kod,
         (SELECT o.durum FROM onay o WHERE o.firma_id = ie.firma_id AND o.kayit_turu = 'IS_EMRI' AND o.kayit_no = ie.no) AS onay_durum,
         ((SELECT f.ayarlar -> 'isEmriOnayZorunlu' FROM firma f WHERE f.id = ie.firma_id) IS DISTINCT FROM 'false'::jsonb) AS onay_zorunlu,
         EXISTS (SELECT 1 FROM terminal_makine_dogrulama d WHERE d.is_emri_id = ie.id AND d.makine_id = ie.makine_id) AS makine_dogrulandi,
         COALESCE(s.uretilen, 0) AS uretilen,
         (SELECT k.ad_soyad FROM birim b JOIN kullanici k ON k.id = b.olusturan
           WHERE b.is_emri_id = ie.id AND b.tip = 'FG_LOT' ORDER BY b.olusturma_zamani DESC LIMIT 1) AS son_top_operator,
         (SELECT k.ad_soyad FROM is_emri_baglama g JOIN kullanici k ON k.id = g.kullanici_id
           WHERE g.is_emri_id = ie.id ORDER BY g.baglama_zamani DESC LIMIT 1) AS son_baglayan
    FROM is_emri ie
    JOIN urun u ON u.id = ie.urun_id
    JOIN makine m ON m.id = ie.makine_id
    LEFT JOIN LATERAL (
      SELECT sum(ilk_miktar) AS uretilen FROM birim
       WHERE is_emri_id = ie.id AND tip = 'FG_LOT' AND durum <> 'IPTAL') s ON true`;

// Terminale giden is emri nesnesi (deneme_sunucusu.py -> disari())
// Baslamamis is emrinin onayi eksikse ekranda onay durumu yazar (null: onay sorunu yok)
function onayMetni(r) {
  if (r.durum !== "PLANLANDI" || r.onay_durum === "ONAYLANDI") return null;
  if (r.onay_durum) return K.ONAY_METNI[r.onay_durum] || K.ONAY_METNI.BEKLIYOR;
  return r.onay_zorunlu ? K.ONAY_METNI.YOK : null;
}

function isEmriDisari(r) {
  const d = K.DURUM[r.durum] || { kod: "planlandi", metin: r.durum };
  const onay = onayMetni(r);
  return {
    id: r.no,
    no: r.no,
    urun: mesajKisalt(r.urun_ad, 40),
    makine: r.makine_kod || "",
    durum_kod: d.kod,
    plan: Number(r.hedef_miktar),
    gercek: n1(r.uretilen),
    birim: r.olcu_birimi || "m",
    operator: mesajKisalt(r.son_top_operator || r.son_baglayan || "", 30),
    termin: tarih(r.planlanan_tarih),
    mod: K.IS_EMRI_MODU,
    havuz: K.HAVUZ,
    durum: onay || d.metin,
  };
}

async function isEmriListesi(db, F, q) {
  const makine = q.makine ? String(q.makine).trim().toUpperCase() : null;
  const tumu = String(q.durum || "aktif") !== "aktif";
  const r = await db.query(
    `${IS_EMRI_SQL}
      WHERE ie.firma_id = $1 AND ($2::text IS NULL OR m.kod = $2) AND ($3 OR ie.durum = ANY($4))
      ORDER BY ie.oncelik, ie.planlanan_tarih NULLS LAST, ie.olusturma_zamani
      LIMIT 500`,
    [F, makine, tumu, K.AKTIF_DURUMLAR],
  );
  return { toplam: r.rowCount, kayitlar: sayfala(r.rows, q).map(isEmriDisari) };
}

async function isEmriBul(db, F, id) {
  const r = await db.query(`${IS_EMRI_SQL} WHERE ie.firma_id = $1 AND ie.no = $2`, [F, String(id || "").trim().toUpperCase()]);
  return r.rows[0] || null;
}

// ---- Akis adimlari: is emrinin o anki halinden hesaplanir (kurallar: terminal-kurallar.js -> AKIS) ----
async function akis(db, ie) {
  const [recete, baglanan, ilkParca] = await Promise.all([
    db.query("SELECT DISTINCT malzeme_id FROM is_emri_recete WHERE is_emri_id = $1 AND aktif", [ie.id]),
    db.query(
      `SELECT DISTINCT b.malzeme_id FROM is_emri_baglama g JOIN birim b ON b.id = g.birim_id WHERE g.is_emri_id = $1`,
      [ie.id],
    ),
    db.query("SELECT 1 FROM olcum WHERE is_emri_id = $1 AND asama = 'ILK_PARCA' AND sonuc = 'UYGUN' LIMIT 1", [ie.id]),
  ]);
  const receteMalzeme = new Set(recete.rows.map((x) => x.malzeme_id));
  const bagliMalzeme = baglanan.rows.filter((x) => receteMalzeme.has(x.malzeme_id)).length;
  const basladi = ie.durum !== "PLANLANDI";

  const hesap = {
    makine: () => ({ beklenen: 1, okutulan: ie.makine_dogrulandi || basladi || baglanan.rowCount ? 1 : 0 }),
    hammadde: () => ({ beklenen: receteMalzeme.size, okutulan: Math.min(bagliMalzeme, receteMalzeme.size) }),
    ilk_parca: () => ({ beklenen: 1, okutulan: ilkParca.rowCount ? 1 : 0 }),
  };
  const adimlar = [];
  let aktifVerildi = false;
  for (const a of K.AKIS) {
    if (!hesap[a.kod]) {
      console.warn(`[terminal] terminal-kurallar.js AKIS: '${a.kod}' adiminin hesabi yok, atlandi`);
      continue;
    }
    const { beklenen, okutulan } = hesap[a.kod]();
    const tamam = okutulan >= beklenen;
    let durum = "bekliyor";
    if (tamam) durum = "tamam";
    else if (!aktifVerildi) {
      durum = "aktif";
      aktifVerildi = true;
    }
    const talimat = durum === "aktif" && !basladi && a.baslamadan ? a.baslamadan : a.talimat;
    adimlar.push({ kod: a.kod, ad: a.ad, durum, beklenen, okutulan, talimat });
  }
  return adimlar;
}

// ---- Malzeme: gereken / baglanan kg ve hattaki bobinler ----
async function malzeme(db, ie, q) {
  const [recete, bagli, hatta, depoda] = await Promise.all([
    // Is emrinin kendi recetesi; fire payi varsa gereken kg onunla buyur
    db.query(
      `SELECT r.malzeme_id, r.gram_metre, ie.fire_yuzde FROM is_emri_recete r JOIN is_emri ie ON ie.id = r.is_emri_id
        WHERE r.is_emri_id = $1 AND r.aktif`,
      [ie.id],
    ),
    db.query(
      `SELECT b.barkod, b.miktar, b.olcu_birimi, b.yer, g.baglama_miktari, m.ad AS malzeme_ad
         FROM is_emri_baglama g JOIN birim b ON b.id = g.birim_id LEFT JOIN malzeme m ON m.id = b.malzeme_id
        WHERE g.is_emri_id = $1 AND g.cikarma_zamani IS NULL ORDER BY g.baglama_zamani`,
      [ie.id],
    ),
    // Hatta (makinenin yaninda) duran, bu isin recetesindeki malzemeden, henuz baglanmamis bobinler
    db.query(
      `SELECT b.barkod, b.miktar, b.olcu_birimi, b.yer, m.ad AS malzeme_ad
         FROM birim b LEFT JOIN malzeme m ON m.id = b.malzeme_id
        WHERE b.firma_id = $1 AND b.tip = 'RM' AND b.durum = 'KABUL' AND NOT b.bloke AND b.yer = $2
          AND b.malzeme_id IN (SELECT malzeme_id FROM is_emri_recete WHERE is_emri_id = $3 AND aktif)
          AND NOT EXISTS (SELECT 1 FROM is_emri_baglama g WHERE g.birim_id = b.id AND g.cikarma_zamani IS NULL)
        ORDER BY b.barkod`,
      [ie.firma_id, `HAT:${ie.makine_kod}`, ie.id],
    ),
    // Depoda duran uygun bobinler: operator nereden alacagini gorsun (en eski once)
    db.query(
      `SELECT b.barkod, b.miktar, b.olcu_birimi, b.yer, m.ad AS malzeme_ad
         FROM birim b LEFT JOIN malzeme m ON m.id = b.malzeme_id
        WHERE b.firma_id = $1 AND b.tip = 'RM' AND b.durum = 'KABUL' AND NOT b.bloke AND b.miktar > 0
          AND (b.yer = 'DEPO' OR b.yer LIKE 'DEPO:%')
          AND b.malzeme_id IN (SELECT malzeme_id FROM is_emri_recete WHERE is_emri_id = $2 AND aktif)
          AND NOT EXISTS (SELECT 1 FROM is_emri_baglama g WHERE g.birim_id = b.id AND g.cikarma_zamani IS NULL)
        ORDER BY b.olusturma_zamani, b.barkod LIMIT $3`,
      [ie.firma_id, ie.id, K.MALZEME_DEPO_EN_COK],
    ),
  ]);
  const raf = (yer) => (yer ? String(yer).replace(/^DEPO:/, "").replace(/^HAT:/, "Hat ").replace(/^DEPO$/, "Depo") : "");
  const satir = (b, durum) => ({
    lot: b.barkod,
    ad: mesajKisalt(b.malzeme_ad || b.barkod, 30),
    raf: raf(b.yer),
    miktar: n1(b.miktar),
    birim: b.olcu_birimi || "kg",
    durum,
  });
  const D = K.MALZEME_DURUM;
  const kayitlar = [...bagli.rows.map((b) => satir(b, D.bagli)), ...hatta.rows.map((b) => satir(b, D.hatta)), ...depoda.rows.map((b) => satir(b, D.depoda))];
  // Recete gram/metre; urun metre ile planlanir -> kg (fire payi varsa: x (1 + fire/100))
  const fireKat = 1 + (Number(recete.rows[0]?.fire_yuzde) || 0) / 100;
  const gereken = n1((recete.rows.reduce((t, r) => t + Number(r.gram_metre) * Number(ie.hedef_miktar), 0) / 1000) * fireKat);
  const okutulan = n1(bagli.rows.reduce((t, b) => t + Number(b.baglama_miktari || 0), 0));
  return { gereken, okutulan, birim: "kg", toplam: kayitlar.length, kayitlar: sayfala(kayitlar, q) };
}

// ---- Secenek listeleri ----
async function secenekler(db, F, tur) {
  const kirp = (liste) =>
    liste.slice(0, K.SECENEK_EN_COK).map((s) => ({ kod: s.kod, ad: mesajKisalt(s.ad, K.SECENEK_AD_EN_COK) }));
  if (tur === "durus") return kirp(K.DURUS_NEDENLERI);
  if (tur === "hata") {
    const r = await db.query("SELECT kod, aciklama AS ad FROM hata_kodu WHERE firma_id = $1 AND aktif ORDER BY kod", [F]);
    return kirp(r.rows);
  }
  return []; // bilinmeyen liste: bos (deneme sunucusuyla ayni)
}

// ---- Bildirimler ----
// Bildirim KAYNAGI: bildirim modulu eklenince yalnizca bu fonksiyon degisir.
// Donen her kayit: { id, is_emri_id, baslik, alt, zaman: Date }  (yeniden eskiye)
async function bildirimKaynagi(db, F) {
  const r = await db.query(
    `SELECT ie.no, ie.hedef_miktar, ie.olusturma_zamani, u.ad AS urun_ad, u.olcu_birimi, m.kod AS makine_kod
       FROM is_emri ie JOIN urun u ON u.id = ie.urun_id JOIN makine m ON m.id = ie.makine_id
      WHERE ie.firma_id = $1 AND ie.durum = ANY($2) AND ie.olusturma_zamani > now() - make_interval(days => $3)
      ORDER BY ie.olusturma_zamani DESC LIMIT 50`,
    [F, K.AKTIF_DURUMLAR, K.BILDIRIM_GUN],
  );
  const yeni = r.rows.map((x) => ({
    id: `ie:${x.no}`,
    is_emri_id: x.no,
    baslik: `YENİ İŞ EMRİ · ${x.no}`,
    alt: `${x.urun_ad} · ${Number(x.hedef_miktar)} ${x.olcu_birimi || "m"} · ${x.makine_kod}`,
    zaman: x.olusturma_zamani,
  }));
  // Onay kararlari (onaylandi / reddedildi). Kimlik karar anini da icerir: onay sifirlanip yeniden
  // verilirse yeni bir bildirim olur.
  const o = await db.query(
    `SELECT o.kayit_no, o.durum, o.karar_zamani, o.karar_notu, u.ad AS urun_ad, m.kod AS makine_kod
       FROM onay o JOIN is_emri ie ON ie.firma_id = o.firma_id AND ie.no = o.kayit_no
       JOIN urun u ON u.id = ie.urun_id JOIN makine m ON m.id = ie.makine_id
      WHERE o.firma_id = $1 AND o.kayit_turu = 'IS_EMRI' AND o.durum = ANY($2) AND o.karar_zamani IS NOT NULL
        AND o.karar_zamani > now() - make_interval(days => $3) AND ie.durum = ANY($4)
      ORDER BY o.karar_zamani DESC LIMIT 50`,
    [F, Object.keys(K.ONAY_BILDIRIMI), K.BILDIRIM_GUN, K.AKTIF_DURUMLAR],
  );
  const onay = o.rows.map((x) => ({
    id: `onay:${x.kayit_no}:${new Date(x.karar_zamani).getTime()}`,
    is_emri_id: x.kayit_no,
    baslik: `${K.ONAY_BILDIRIMI[x.durum]} · ${x.kayit_no}`,
    alt: x.durum === "REDDEDILDI" && x.karar_notu ? `Neden: ${x.karar_notu}` : `${x.urun_ad} · ${x.makine_kod}`,
    zaman: x.karar_zamani,
  }));
  return [...yeni, ...onay].sort((a, b) => new Date(b.zaman) - new Date(a.zaman)).slice(0, 50);
}

async function bildirimler(db, F, kullaniciId, saatDilimi, q) {
  const liste = await bildirimKaynagi(db, F);
  const okunan = new Set();
  if (kullaniciId) {
    const r = await db.query("SELECT bildirim_id FROM terminal_bildirim_okundu WHERE kullanici_id = $1", [kullaniciId]);
    r.rows.forEach((x) => okunan.add(x.bildirim_id));
  }
  const parca = sayfala(liste, q);
  const kayitlar = parca.map((b) => ({
    id: b.id,
    is_emri_id: b.is_emri_id,
    baslik: mesajKisalt(b.baslik, 40),
    alt: mesajKisalt(b.alt, 60),
    zaman: saatMetni(new Date(b.zaman), saatDilimi),
    okundu: okunan.has(b.id),
  }));
  const okunmamis = liste.filter((b) => !okunan.has(b.id)).length;
  // ?isaretle=1 : bu sayfadakiler okundu sayilir (oturum acik degilse isaretlenmez)
  if (String(q.isaretle) === "1" && kullaniciId && parca.length) {
    await db.query(
      `INSERT INTO terminal_bildirim_okundu (firma_id, kullanici_id, bildirim_id)
       SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING`,
      [F, kullaniciId, parca.map((b) => b.id)],
    );
  }
  return { toplam: liste.length, okunmamis, kayitlar };
}

// ---- Okutma cevabi (deneme_sunucusu.py -> sonuc()) ----
// tur: OK | UYARI | HATA ; satirlar terminal ekraninda alt alta (en cok 4 satir)
function sonuc(tur, baslik, satirlar, { ilerleme, sonraki = "", adimTamam = false, isEmri } = {}) {
  const r = {
    sonuc: tur,
    baslik: mesajKisalt(baslik, 30),
    satirlar: (satirlar || []).slice(0, 4).map((x) => mesajKisalt(x, 40)),
    sonraki_talimat: mesajKisalt(sonraki, 60),
    adim_tamam: !!adimTamam,
  };
  if (ilerleme) r.ilerleme = { okutulan: ilerleme[0], beklenen: ilerleme[1] };
  if (isEmri) r.is_emri = isEmriDisari(isEmri);
  return r;
}

// Barkod bobin degilse ne oldugu (hammadde adiminda dogru uyari icin). Bilinmiyorsa null.
async function barkodTuru(db, F, b) {
  const birim = await db.query("SELECT tip FROM birim WHERE firma_id = $1 AND barkod = $2", [F, b]);
  if (birim.rows[0]) return K.BARKOD_TURU[birim.rows[0].tip] || null;
  if ((await db.query("SELECT 1 FROM is_emri WHERE firma_id = $1 AND no = $2", [F, b])).rowCount) return K.BARKOD_TURU.IS_EMRI;
  if ((await db.query("SELECT 1 FROM makine WHERE firma_id = $1 AND kod = $2", [F, b])).rowCount) return K.BARKOD_TURU.MAKINE;
  if ((await db.query("SELECT 1 FROM depo_yeri WHERE firma_id = $1 AND kod = $2", [F, b])).rowCount) return K.BARKOD_TURU.RAF;
  if (await kartlaKullaniciBul(db, b, { firmaId: F })) return K.BARKOD_TURU.PERSONEL;
  return null;
}

// Serbest okutma: barkodun ne oldugunu soyler, hicbir kayit yazmaz.
// Arama sirasi: birim (bobin, makara, numune...) -> is emri -> makine -> raf -> personel karti
async function barkodBilgisi(db, F, ham) {
  const b = barkodCoz(ham);
  if (!b) return null;
  const birim = await db.query(
    `SELECT b.barkod, b.tip, b.durum, b.miktar, b.olcu_birimi, b.yer, b.bloke, COALESCE(m.ad, u.ad) AS ad
       FROM birim b LEFT JOIN malzeme m ON m.id = b.malzeme_id LEFT JOIN urun u ON u.id = b.urun_id
      WHERE b.firma_id = $1 AND b.barkod = $2`,
    [F, b],
  );
  if (birim.rows[0]) {
    const x = birim.rows[0];
    const yer = x.yer ? String(x.yer).replace(/^DEPO:/, "Raf ").replace(/^HAT:/, "Hat ") : "";
    const durum = (K.BIRIM_DURUM_METNI[x.durum] || x.durum) + (x.bloke ? " · BLOKE" : "");
    return [`${x.ad || x.barkod} · ${n1(x.miktar)} ${x.olcu_birimi}`, `Durum: ${durum}${yer ? ` · ${yer}` : ""}`];
  }
  const ie = await isEmriBul(db, F, b);
  if (ie) return [`${ie.no} · ${(K.DURUM[ie.durum] || { metin: ie.durum }).metin}`, ie.urun_ad];
  const mk = await db.query("SELECT kod, ad FROM makine WHERE firma_id = $1 AND kod = $2", [F, b]);
  if (mk.rows[0]) return [`Makine ${mk.rows[0].kod}`, mk.rows[0].ad];
  const raf = await db.query("SELECT kod, ad FROM depo_yeri WHERE firma_id = $1 AND kod = $2", [F, b]);
  if (raf.rows[0]) return [`Raf ${raf.rows[0].kod}`, raf.rows[0].ad || "Depo"];
  if (kartSicil(b) !== b) {
    const k = await kartlaKullaniciBul(db, b, { firmaId: F });
    if (k) return [`Personel kartı: ${k.ad_soyad}`];
  }
  return null;
}

module.exports = { onayMetni, barkodTuru, sonuc, barkodBilgisi, isEmriDisari, isEmriListesi, isEmriBul, akis, malzeme, secenekler, bildirimKaynagi, bildirimler, saatMetni };
