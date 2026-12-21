// Recete (17 Aralik 2026, Tanimlar Paket B).
//
// Urunun recetesi surumludur: her kayit yeni surum (Rev), eskisi silinmez. Bir urun birden fazla hammaddeyle
// (farkli gramajlarla) uretilir. Recete iki turlu girilir:
//   GRAM : her satirin gram / birim (m) degeri yazilir; oran (%) hesaplanir.
//   YUZDE: toplam gram / birim + her satirin yuzdesi yazilir; gram hesaplanir (yuzdeler toplami 100 olmali).
//          Ornek: toplam 19 g/m, PA6 %99, boya %1 -> 18,81 + 0,19 g/m.
// Fire payi (%) isteğe baglidir: yalnizca hammadde IHTIYACINI buyutur (ihtiyac = miktar x gram x (1 + fire/100)).
// Miktar dengesi (beklenen metre) gram/metre ile yapilir, fire payindan etkilenmez.
//
// Is emri acilirken recete is emrine KOPYALANIR (is_emri_recete). Sef bu ise ozel recete girebilir (gerekceli).
// Bobin baglama kontrolu, miktar dengesi, ihtiyac ve el terminali is emrinin kendi recetesini kullanir.
const { bir } = require("../config/db");
const { hatalar } = require("../lib/hata");
const { izYaz } = require("./iz");
const { yuvarla } = require("../lib/miktar");

const g4 = (n) => yuvarla(n, 4); // gram: 0,0001 g hassasiyet

// Urunun gecerli recetesi: { surum, kalemler: [{ malzeme_id, kod, ad, gram_metre, oran_yuzde, sira }] } ya da null
async function gecerliRecete(c, urunId) {
  const surum = await bir(c, "SELECT * FROM recete_surum WHERE urun_id = $1 AND gecerli", [urunId]);
  if (!surum) return null;
  const k = await c.query(
    `SELECT k.malzeme_id, m.kod, m.ad, m.aktif AS malzeme_aktif, k.gram_metre, k.oran_yuzde, k.sira
       FROM recete_kalem k JOIN malzeme m ON m.id = k.malzeme_id WHERE k.surum_id = $1 ORDER BY k.sira, m.kod`,
    [surum.id],
  );
  return { surum, kalemler: k.rows };
}

// Is emrinin (aktif) recetesi
async function isEmriRecetesi(c, isEmriId) {
  const r = await c.query(
    `SELECT r.malzeme_id, m.kod, m.ad, r.gram_metre, r.sira
       FROM is_emri_recete r JOIN malzeme m ON m.id = r.malzeme_id
      WHERE r.is_emri_id = $1 AND r.aktif ORDER BY r.sira, m.kod`,
    [isEmriId],
  );
  return r.rows;
}

// Hammadde ihtiyaci (kg): miktar x gram / 1000, fire payiyla buyutulmus
function ihtiyac(kalemler, miktar, fireYuzde) {
  const kat = 1 + (Number(fireYuzde) || 0) / 100;
  return kalemler.map((k) => ({
    malzemeId: k.malzeme_id, kod: k.kod, ad: k.ad, gramMetre: Number(k.gram_metre),
    netKg: yuvarla((Number(miktar) * Number(k.gram_metre)) / 1000, 2),
    ihtiyacKg: yuvarla(((Number(miktar) * Number(k.gram_metre)) / 1000) * kat, 2),
  }));
}

const sayiOku = (v, ad) => {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  if (!Number.isFinite(n)) throw hatalar.gecersiz(`${ad} sayi olmali`);
  return n;
};

function fireOku(v) {
  const f = sayiOku(v, "Fire payi");
  if (f === null) return null;
  if (f < 0 || f >= 100) throw hatalar.gecersiz("Fire payi 0 ile 100 arasinda olmali (ornek: 3)");
  return yuvarla(f, 2);
}

// Gelen satirlari dogrular ve gram/metre'ye cevirir.
// govde: { giris: 'GRAM'|'YUZDE', toplamGram?, kalemler: [{ malzemeId, gramMetre?, oranYuzde? }] }
async function kalemleriOku(c, F, govde) {
  const giris = govde.giris === "YUZDE" ? "YUZDE" : "GRAM";
  const ham = Array.isArray(govde.kalemler) ? govde.kalemler : null;
  if (!ham || !ham.length) throw hatalar.gecersiz("Recetede en az bir hammadde olmali");
  if (ham.length > 20) throw hatalar.gecersiz("Recetede en fazla 20 hammadde olabilir");
  const toplamGram = giris === "YUZDE" ? sayiOku(govde.toplamGram, "Toplam gram") : null;
  if (giris === "YUZDE" && !(toplamGram > 0)) throw hatalar.gecersiz("Yuzdeyle giriste toplam gram / birim zorunlu (ornek: 19)");
  const gorulen = new Set();
  const kalemler = [];
  for (const [i, x] of ham.entries()) {
    const malzemeId = String(x?.malzemeId || "").trim();
    if (!malzemeId) throw hatalar.gecersiz(`${i + 1}. satirda hammadde secilmedi`);
    if (gorulen.has(malzemeId)) throw hatalar.gecersiz("Ayni hammadde recetede iki kez olamaz");
    gorulen.add(malzemeId);
    const m = await bir(c, "SELECT id, kod, ad, aktif FROM malzeme WHERE id = $1 AND firma_id = $2", [malzemeId, F]);
    if (!m) throw hatalar.gecersiz(`${i + 1}. satirdaki hammadde bulunamadi`);
    let gram;
    let oran = null;
    if (giris === "YUZDE") {
      oran = sayiOku(x.oranYuzde, `${m.kod} orani`);
      if (!(oran > 0) || oran > 100) throw hatalar.gecersiz(`${m.kod}: oran 0'dan buyuk, en fazla 100 olmali`);
      gram = g4((toplamGram * oran) / 100);
    } else {
      gram = sayiOku(x.gramMetre, `${m.kod} gram`);
      if (!(gram > 0)) throw hatalar.gecersiz(`${m.kod}: gram sifirdan buyuk olmali`);
      gram = g4(gram);
    }
    if (!(gram > 0)) throw hatalar.gecersiz(`${m.kod}: hesaplanan gram sifir; orani buyutun`);
    kalemler.push({ malzeme_id: m.id, kod: m.kod, ad: m.ad, malzeme_aktif: m.aktif, gram_metre: gram, oran_yuzde: oran, sira: i + 1 });
  }
  if (giris === "YUZDE") {
    const t = yuvarla(kalemler.reduce((a, k) => a + k.oran_yuzde, 0), 4);
    if (Math.abs(t - 100) > 0.001) throw hatalar.engel(`Oranlarin toplami %${t}; %100 olmali`, "ORAN_TUTMUYOR");
  }
  return { giris, toplamGram: toplamGram === null ? null : g4(toplamGram), kalemler };
}

const ozet = (kalemler) => kalemler.map((k) => `${k.kod} ${Number(k.gram_metre)}`).join(" + ");
const ayniMi = (a, b) =>
  a.length === b.length && a.every((x) => b.some((y) => y.malzeme_id === x.malzeme_id && Math.abs(Number(y.gram_metre) - Number(x.gram_metre)) < 0.00005));

// Urunun recetesini kaydeder: yeni surum olur, oncekinin gecerliligi biter. Pasif hammadde yeni receteye eklenemez.
async function receteKaydet(c, ctx, urunId, govde) {
  const F = ctx.firmaId;
  const urun = await bir(c, "SELECT id, kod, aktif FROM urun WHERE id = $1 AND firma_id = $2 FOR UPDATE", [urunId, F]);
  if (!urun) throw hatalar.bulunamadi("Urun bulunamadi");
  const { giris, toplamGram, kalemler } = await kalemleriOku(c, F, govde);
  const pasif = kalemler.filter((k) => !k.malzeme_aktif);
  if (pasif.length) throw hatalar.gecersiz(`Pasif hammadde receteye eklenemez: ${pasif.map((k) => k.kod).join(", ")}`);
  const fire = fireOku(govde.fireYuzde);
  const onceki = await gecerliRecete(c, urun.id);
  const gerekce = govde.gerekce ? String(govde.gerekce).trim().slice(0, 1000) : null;
  if (onceki) {
    if (!gerekce || gerekce.length < 3) throw hatalar.gecersiz("Recete degisikliginde gerekce zorunlu (en az 3 karakter)");
    const ayniFire = (Number(onceki.surum.fire_yuzde) || 0) === (fire || 0);
    if (ayniMi(onceki.kalemler, kalemler) && ayniFire && onceki.surum.giris === giris) throw hatalar.gecersiz("Degisiklik yok");
    await c.query("UPDATE recete_surum SET gecerli = false WHERE id = $1", [onceki.surum.id]);
  }
  const no = await bir(c, "SELECT COALESCE(max(surum_no), 0) + 1 AS n FROM recete_surum WHERE urun_id = $1", [urun.id]);
  const surum = await bir(
    c,
    `INSERT INTO recete_surum (firma_id, urun_id, surum_no, fire_yuzde, giris, toplam_gram, gerekce, olusturan)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [F, urun.id, no.n, fire, giris, toplamGram, gerekce, ctx.kullaniciId || null],
  );
  for (const k of kalemler) {
    await c.query(
      "INSERT INTO recete_kalem (firma_id, surum_id, malzeme_id, gram_metre, oran_yuzde, sira) VALUES ($1,$2,$3,$4,$5,$6)",
      [F, surum.id, k.malzeme_id, k.gram_metre, k.oran_yuzde, k.sira],
    );
  }
  await izYaz(c, ctx, {
    tablo: "recete_surum", kayitId: surum.id, islem: onceki ? "GUNCELLEME" : "EKLEME",
    degisiklikler: [{
      alan: "recete",
      eski: onceki ? `Rev ${onceki.surum.surum_no}: ${ozet(onceki.kalemler)}${onceki.surum.fire_yuzde ? ` (fire %${Number(onceki.surum.fire_yuzde)})` : ""}` : null,
      yeni: `${urun.kod} Rev ${surum.surum_no}: ${ozet(kalemler)}${fire ? ` (fire %${fire})` : ""}`,
    }],
    gerekce,
  });
  return { surum, kalemler };
}

// Is emrine recete yazar (acilista ya da baslamadan once degisince). Onceki satirlar pasife alinir (silinmez).
// ozel: { kalemler: [{ malzemeId, gramMetre }], fireYuzde?, gerekce? } verilmezse urunun gecerli recetesi kopyalanir.
// Standarttan farkliysa recete_ozel = true ve gerekce zorunlu.
async function isEmriReceteYaz(c, ctx, ie, urunId, ozel) {
  const F = ctx.firmaId;
  const std = await gecerliRecete(c, urunId);
  if (!std || !std.kalemler.length) throw hatalar.engel("Urunun recetesi yok. Tanimlar -> Receteler'den ekleyin.", "URUN_KARTI_EKSIK");
  let kalemler = std.kalemler;
  let fire = std.surum.fire_yuzde === null ? null : Number(std.surum.fire_yuzde);
  let farkli = false;
  let gerekce = null;
  if (ozel) {
    const okunan = await kalemleriOku(c, F, { giris: "GRAM", kalemler: ozel.kalemler });
    const yeniFire = "fireYuzde" in ozel ? fireOku(ozel.fireYuzde) : fire;
    farkli = !ayniMi(std.kalemler, okunan.kalemler) || (yeniFire || 0) !== (fire || 0);
    if (farkli) {
      const pasif = okunan.kalemler.filter((k) => !k.malzeme_aktif && !std.kalemler.some((s) => s.malzeme_id === k.malzeme_id));
      if (pasif.length) throw hatalar.gecersiz(`Pasif hammadde secilemez: ${pasif.map((k) => k.kod).join(", ")}`);
      gerekce = ozel.gerekce ? String(ozel.gerekce).trim().slice(0, 1000) : "";
      if (gerekce.length < 5) throw hatalar.gecersiz("Standart receteden farkli recetede gerekce zorunlu (en az 5 karakter)");
    }
    kalemler = okunan.kalemler;
    fire = yeniFire;
  }
  await c.query("UPDATE is_emri_recete SET aktif = false WHERE is_emri_id = $1 AND aktif", [ie.id]);
  for (const k of kalemler) {
    await c.query(
      "INSERT INTO is_emri_recete (firma_id, is_emri_id, malzeme_id, gram_metre, sira) VALUES ($1,$2,$3,$4,$5)",
      [F, ie.id, k.malzeme_id, k.gram_metre, k.sira],
    );
  }
  await c.query("UPDATE is_emri SET recete_surum_id = $2, recete_ozel = $3, recete_gerekce = $4, fire_yuzde = $5 WHERE id = $1", [
    ie.id, std.surum.id, farkli, farkli ? gerekce : null, fire,
  ]);
  return { kalemler, fireYuzde: fire, ozel: farkli, gerekce, surumNo: std.surum.surum_no, ozet: ozet(kalemler) };
}

module.exports = { gecerliRecete, isEmriRecetesi, ihtiyac, receteKaydet, isEmriReceteYaz, kalemleriOku, fireOku };
