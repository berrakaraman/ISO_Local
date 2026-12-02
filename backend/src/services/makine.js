// Makine karti ve makine cinsi kurallari (12 Kasim 2026).
// Her sey makineden gelir: hangi urunu uretir, proses olcumu ne zaman ve kim tarafindan yapilir,
// makineden cikana ve kesilen parcaya ne denir. Is emrinde bu bilgiler bir daha sorulmaz.
const { bir } = require("../config/db");
const { hatalar } = require("../lib/hata");
const { ROLLER } = require("../lib/sabitler");

// Calisan sayilan is emri durumlari (makinede is var)
const CALISAN_DURUMLAR = ["ILK_PARCA_BEKLIYOR", "URETIMDE", "OLCUM_BEKLIYOR", "DURAKLATILDI"];

// Makinenin karti + cinsinin kurallari
async function makineKurali(c, makineId) {
  const k = await bir(
    c,
    `SELECT m.id, m.kod, m.ad, m.urun_id, m.cikti_adi, m.parca_adi, m.aktif,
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

// Urun karti uretime hazir mi? Recete (gram/metre) ve kontrol plani olmadan miktar dengesi ve kalite
// gecitleri calismaz. Makine cinsi proses olcumu istiyorsa urunun proses kontrol plani da olmali.
async function urunHazirMi(c, urunId, olcumKurali = "YOK") {
  const r = await bir(
    c,
    `SELECT (SELECT count(*) FROM recete WHERE urun_id = $1) AS recete,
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

// Makineye urun atanabilir mi? Urun bu firmanin, aktif ve uretime hazir olmali.
async function urunAtamaKontrol(c, F, urunId, olcumKurali) {
  const urun = await bir(c, "SELECT id, kod, aktif FROM urun WHERE id = $1 AND firma_id = $2", [urunId, F]);
  if (!urun) throw hatalar.gecersiz("Urun bulunamadi");
  if (!urun.aktif) throw hatalar.gecersiz(`${urun.kod} pasif; makineye atanamaz`);
  const eksik = await urunHazirMi(c, urun.id, olcumKurali);
  if (eksik.length) throw hatalar.engel(`${urun.kod} urun kartinda eksik var: ${eksik.join(", ")}. Tanimlar'dan tamamlayin.`, "URUN_KARTI_EKSIK");
  return urun;
}

// Makinede calisan is varken urunu degistirilemez
async function calisanIsKontrol(c, makineId, makineKod) {
  const is = await bir(c, "SELECT no FROM is_emri WHERE makine_id = $1 AND durum = ANY($2) LIMIT 1", [makineId, CALISAN_DURUMLAR]);
  if (is) throw hatalar.engel(`${makineKod || "Makine"} uzerinde ${is.no} calisiyor. Is bitmeden ya da duraklatilmis is kapanmadan urun degistirilemez.`, "MAKINE_CALISIYOR");
}

module.exports = { CALISAN_DURUMLAR, makineKurali, makaraKurali, sureKurali, olcumYetkili, urunHazirMi, urunAtamaKontrol, calisanIsKontrol };
