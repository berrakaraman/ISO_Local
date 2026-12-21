// Rol bazli menu: herkes yalnizca kendi isini gorur. Yonetim ve denetci her sayfayi gorur (denetci salt okunur),
// ADMIN her seyi gorur. Sayfadaki dugmeler ayrica rol kontrolludur; backend de her istegi rolle denetler.
//
// Paket 2 (sadelestirme, 18 Aralik 2026): menu is alanina gore 8 maddedir; her alan tek sayfa, icinde sekmeler.
// Sekmeler eski sayfalardir (icerikleri degismedi). Eski adresler yeni sekmeye yonlenir (ESKI_ADRES).
// Bir sekmeyi kim gorur: eski sayfanin rolleri (SAYFA_ROLLERI). Alan sayfasini, sekmelerinden birini goren gorur.
import type { Rol } from "./oturum";

const HEPSI: Rol[] = ["ADMIN", "YONETIM", "KALITE", "SEF", "DEPO", "OPERATOR", "DENETCI"];
const yonetici: Rol[] = ["YONETIM", "DENETCI"];
const yalnizAdmin: Rol[] = ["ADMIN"];

// yol -> bu sayfayi (sekmeyi) gorecek roller
export const SAYFA_ROLLERI: Record<string, Rol[]> = {
  "/panel": HEPSI,
  "/izle": HEPSI,
  "/makineler": [...yonetici, "SEF", "KALITE"],
  "/kpi": [...yonetici, "SEF", "KALITE"],
  "/tablo/yonetim-paneli": [...yonetici, "SEF", "KALITE"],
  "/tablo/hammadde": [...yonetici, "DEPO", "KALITE", "SEF"],
  "/tablo/uretim-emri": [...yonetici, "SEF", "OPERATOR", "KALITE"],
  "/tablo/uretim-lot": [...yonetici, "SEF", "OPERATOR", "KALITE"],
  "/tablo/karantina-red": [...yonetici, "SEF", "OPERATOR", "KALITE"],
  "/tablo/kalite-kontrol": [...yonetici, "KALITE"],
  "/tablo/sevkiyat": [...yonetici, "DEPO", "SEF", "KALITE"],
  "/depo": [...yonetici, "DEPO", "OPERATOR", "SEF", "KALITE"],
  "/depo-gorunumu": [...yonetici, "DEPO", "OPERATOR", "SEF", "KALITE"],
  "/geri-cagirma": [...yonetici, "KALITE"],
  "/kys": [...yonetici, "KALITE", "SEF"],
  "/surec": HEPSI,
  "/tablo/tanimlar": [...yonetici, "KALITE", "SEF"],
  // Ayarlar sekmeleri: kullanicilar ve firma ayarlari yalnizca yoneticide (eskiden Tanimlar'in icindeydi)
  "/ayarlar/kullanicilar": yalnizAdmin,
  "/ayarlar/firma": yalnizAdmin,
};

// Alan sayfalari ve sekmeleri. "rolYolu": sekmeyi kimin gorecegi (SAYFA_ROLLERI anahtari).
export type AlanSekmesi = { k: string; ad: string; rolYolu: string };
export const ALANLAR: Record<string, AlanSekmesi[]> = {
  "/depo": [
    { k: "gorunum", ad: "Görünüm", rolYolu: "/depo" },
    { k: "mal-kabul", ad: "Mal kabul", rolYolu: "/tablo/hammadde" },
    { k: "hareketler", ad: "Hareketler", rolYolu: "/depo" },
    { k: "belgeler", ad: "Belgeler", rolYolu: "/tablo/hammadde" },
  ],
  "/uretim": [
    { k: "makineler", ad: "Makineler", rolYolu: "/makineler" },
    { k: "is-emirleri", ad: "İş emirleri", rolYolu: "/tablo/uretim-emri" },
    { k: "toplar", ad: "Toplar ve kesim", rolYolu: "/tablo/uretim-lot" },
  ],
  "/kalite": [
    { k: "karantina", ad: "Karantina", rolYolu: "/tablo/karantina-red" },
    { k: "son-kontrol", ad: "Son kontrol", rolYolu: "/tablo/kalite-kontrol" },
    { k: "geri-cagirma", ad: "Geri çağırma", rolYolu: "/geri-cagirma" },
    { k: "kys", ad: "KYS", rolYolu: "/kys" },
  ],
  "/raporlar": [
    { k: "performans", ad: "Performans", rolYolu: "/kpi" },
    { k: "uretim-ozeti", ad: "Üretim özeti", rolYolu: "/tablo/yonetim-paneli" },
  ],
  "/ayarlar": [
    { k: "tanimlar", ad: "Tanımlar", rolYolu: "/tablo/tanimlar" },
    { k: "kullanicilar", ad: "Kullanıcılar", rolYolu: "/ayarlar/kullanicilar" },
    { k: "firma", ad: "Firma", rolYolu: "/ayarlar/firma" },
    { k: "yardim", ad: "Yardım", rolYolu: "/surec" },
  ],
};

// Eski adres -> yeni alan ve sekme (eski baglantilar, yer imleri ve sistem icindeki linkler calismaya devam eder)
export const ESKI_ADRES: Record<string, { to: string; sekme: string }> = {
  "/makineler": { to: "/uretim", sekme: "makineler" },
  "/tablo/uretim-emri": { to: "/uretim", sekme: "is-emirleri" },
  "/tablo/uretim-lot": { to: "/uretim", sekme: "toplar" },
  "/tablo/karantina-red": { to: "/kalite", sekme: "karantina" },
  "/tablo/kalite-kontrol": { to: "/kalite", sekme: "son-kontrol" },
  "/geri-cagirma": { to: "/kalite", sekme: "geri-cagirma" },
  "/kys": { to: "/kalite", sekme: "kys" },
  "/kpi": { to: "/raporlar", sekme: "performans" },
  "/tablo/yonetim-paneli": { to: "/raporlar", sekme: "uretim-ozeti" },
  "/tablo/tanimlar": { to: "/ayarlar", sekme: "tanimlar" },
  "/surec": { to: "/ayarlar", sekme: "yardim" },
  "/tablo/hammadde": { to: "/depo", sekme: "mal-kabul" },
  "/depo-gorunumu": { to: "/depo", sekme: "gorunum" },
};

// Eski adrese yonlendirme (route beforeLoad icinde): arama parametreleri (ac=...) korunur
export function eskiAdres(yol: string, search: unknown) {
  const h = ESKI_ADRES[yol];
  return { to: h.to as any, search: { ...((search as object) || {}), sekme: h.sekme } as any, replace: true };
}

function rolYolGorur(roller: Rol[], yol: string) {
  if (roller.includes("ADMIN")) return true;
  // en uzun eslesen yol (ornek: /izle/FG-... -> /izle)
  const anahtar = Object.keys(SAYFA_ROLLERI)
    .filter((k) => yol === k || yol.startsWith(`${k}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (!anahtar) return true;
  return SAYFA_ROLLERI[anahtar].some((r) => roller.includes(r));
}

// Kullanicinin gorebildigi sekmeler
export function alanSekmeleri(roller: Rol[], alan: string) {
  return (ALANLAR[alan] || []).filter((s) => rolYolGorur(roller, s.rolYolu));
}

export function sayfaGorur(roller: Rol[], yol: string) {
  if (roller.includes("ADMIN")) return true;
  const alan = Object.keys(ALANLAR).find((a) => yol === a || yol.startsWith(`${a}/`));
  if (alan) return alanSekmeleri(roller, alan).length > 0;
  return rolYolGorur(roller, yol);
}

// Link icin yeni adres: eski sayfa yolu + acilacak kayit -> { to, search }
export function yeniAdres(eskiYol: string, ek: Record<string, string> = {}) {
  const h = ESKI_ADRES[eskiYol];
  return h ? { to: h.to as any, search: { sekme: h.sekme, ...ek } as any } : { to: eskiYol as any, search: ek as any };
}
