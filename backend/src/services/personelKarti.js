// Personel karti: terminalde ve kiosk'ta kisiyi taniyan barkod.
// Kod bicimi: PR-<sicil>-<4 rastgele karakter>   ornek: PR-1215-7K3Q
//   - Rastgele kisim kartin tahmin edilmesini engeller (terminalde PIN yok, kart kimlik yerine gecer).
//   - Kart kaybolursa yeni kod uretilir; eski kart o an gecersiz olur.
// Kural: kart kodu olan kisi YALNIZCA kartinin tam koduyla taninir. Henuz kart basilmamis kisi
// eskisi gibi sicil numarasiyla (PR-1215, S-1215, 1215) taninir; kart basilinca bu yol kapanir.
const crypto = require("crypto");
const { barkodCoz } = require("../lib/barkod");
const { kartSicil } = require("./terminal");

const KART_ONEK = "PR-";
// Karistirilabilecek karakterler yok: 0/O, 1/I/L, 2/Z, 5/S, 6/G, 8/B
const ALFABE = "ACDEFHJKMNPQRTUVWXY3479";

function kartKoduUret(sicil) {
  const b = crypto.randomBytes(4);
  let ek = "";
  for (let i = 0; i < 4; i++) ek += ALFABE[b[i] % ALFABE.length];
  return `${KART_ONEK}${String(sicil).trim().toUpperCase()}-${ek}`;
}

// Kart barkodu loglarda acik yazilmaz: PR-1215-7K3Q -> PR-1215-••••
const kartMaskele = (kod) => (kod ? String(kod).replace(/^([A-Z]+-[^-]+)-[A-Z0-9]{4}$/i, "$1-••••") : null);

// Okutulan karttan kisi. firmaId verilmezse (kiosk) firmaKodu ile ya da tek firmada aranir.
// Donen satir: kullanici + firma_kod + firma_unvan (aktif kisiler)
async function kartlaKullaniciBul(db, kartHam, { firmaId = null, firmaKodu = null } = {}) {
  const kod = barkodCoz(kartHam);
  if (!kod || kod.length > 60) return null;
  const sorgu = async (kosul, deger) => {
    const r = await db.query(
      `SELECT k.*, f.kod AS firma_kod, f.unvan AS firma_unvan, f.ayarlar AS firma_ayarlar, f.saat_dilimi
         FROM kullanici k JOIN firma f ON f.id = k.firma_id
        WHERE ${kosul} AND k.aktif AND ($2::uuid IS NULL OR k.firma_id = $2) AND ($3::text IS NULL OR f.kod = $3)`,
      [deger, firmaId, firmaKodu],
    );
    return r.rows.length === 1 ? r.rows[0] : null; // birden fazla firmada eslesme: belirsiz, tanima
  };
  // 1) Kartin tam kodu
  const kartla = await sorgu("k.kart_kodu = $1", kod);
  if (kartla) return kartla;
  // 2) Henuz kart basilmamis kisi: sicil numarasiyla (onek onemsiz)
  const sicil = kartSicil(kod);
  if (!sicil || sicil.length > 30) return null;
  return sorgu("k.sicil_no = $1 AND k.kart_kodu IS NULL", sicil);
}

module.exports = { KART_ONEK, ALFABE, kartKoduUret, kartMaskele, kartlaKullaniciBul };
