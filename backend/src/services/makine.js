// Makine karti ve makine cinsi kurallari (12 Kasim 2026).
// Makineden gelenler: proses olcumu ne zaman ve kim tarafindan yapilir (cinsten), makineden cikana ve kesilen
// parcaya ne denir. Urun makineden GELMEZ: her urun her makinede uretilebilir, is emrinde secilir (17 Aralik 2026).
const { bir } = require("../config/db");
const { hatalar } = require("../lib/hata");
const { ROLLER } = require("../lib/sabitler");

// Calisan sayilan is emri durumlari (makinede is var)
const CALISAN_DURUMLAR = ["ILK_PARCA_BEKLIYOR", "URETIMDE", "OLCUM_BEKLIYOR", "DURAKLATILDI"];

// Makinenin karti + cinsinin kurallari
async function makineKurali(c, makineId) {
  const k = await bir(
    c,
    `SELECT m.id, m.kod, m.ad, m.cikti_adi, m.parca_adi, m.aktif,
            mc.kod AS cins_kod, mc.ad AS cins_ad, mc.olcum_kurali, mc.olcum_her_makara, mc.olcum_araligi_dk,
            mc.olcum_uyari_dk, mc.olcumu_yapan
       FROM makine m JOIN makine_cinsi mc ON mc.id = m.cinsi_id
      WHERE m.id = $1`,
    [makineId],
  );
  if (!k) throw hatalar.bulunamadi("Makine bulunamadi");
  return k;
}

const makaraKurali = (kural) => kural === "MAKARA" || kural === "IKISI";
const sureKurali = (kural) => kural === "SURE" || kural === "IKISI";

// Ilk parca ve makara olcumunu bu kullanici yapabilir mi? (KALITE: yalnizca kalite; IKISI: kalite veya operator/sef)
function olcumYetkili(kullanici, olcumuYapan) {
  const r = kullanici?.roller || [];
  if (r.includes(ROLLER.ADMIN) || r.includes(ROLLER.KALITE)) return true;
  return olcumuYapan === "IKISI" && (r.includes(ROLLER.OPERATOR) || r.includes(ROLLER.SEF));
}

// Urun karti uretime hazir mi? Gecerli recete surumu (en az bir hammadde) ve kontrol plani olmadan miktar dengesi ve kalite
// gecitleri calismaz. Makine cinsi proses olcumu istiyorsa urunun proses kontrol plani da olmali.
async function urunHazirMi(c, urunId, olcumKurali = "YOK") {
  const r = await bir(
    c,
    `SELECT (SELECT count(*) FROM recete_surum s JOIN recete_kalem k ON k.surum_id = s.id WHERE s.urun_id = $1 AND s.gecerli) AS recete,
            (SELECT count(*) FROM karakteristik WHERE urun_id = $1 AND asama = 'ILK_PARCA' AND aktif) AS ilk_parca,
            (SELECT count(*) FROM karakteristik WHERE urun_id = $1 AND asama = 'METRAJ' AND aktif) AS metraj,
            (SELECT count(*) FROM karakteristik WHERE urun_id = $1 AND asama = 'PROSES' AND aktif) AS proses`,
    [urunId],
  );
  const eksik = [];
  if (!r.recete) eksik.push("recete (gram/metre)");
  if (!r.ilk_parca) eksik.push("ilk parca kontrol plani");
  if (!r.metraj) eksik.push("metraj kontrol plani");
  if (olcumKurali && olcumKurali !== "YOK" && !r.proses) eksik.push("proses kontrol plani (makine cinsi proses olcumu istiyor)");
  return eksik;
}

module.exports = { CALISAN_DURUMLAR, makineKurali, makaraKurali, sureKurali, olcumYetkili, urunHazirMi };
