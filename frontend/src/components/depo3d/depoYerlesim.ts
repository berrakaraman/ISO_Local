// ============================================================================================
//  ÖRNEK DEPO PLANI (18 Aralik 2026). GERCEK DEPO PLANI GELINCE YALNIZCA BU DOSYA DEGISIR.
// ============================================================================================
// Olculer metredir: x = sol duvardan saga, z = arka (ust) duvardan one (kapilar onde, z = BOY).
// Raflar sistemdeki depo yeri koduyla (Tanimlar -> Depo yerleri) eslesir: planda kodu olan raf, sistemde de
// tanimliysa renkli ve dolu cizilir; tanimli degilse gri ("tanimsiz") cizilir. Sistemde tanimli olup planda
// yeri olmayan raflar sayfada ayrica listelenir (icindekiler kaybolmaz).
// Alanlar (mal kabul, yeri belirsiz, karantina, numune, sevk) depo yeri kodundan degil parcanin durumundan dolar
// (backend: routes/depo.routes.js -> bolgeBul).
export const ORNEK_PLAN = true; // gercek plan gelince false yapilir (sayfadaki "ornek yerlesim" uyarisi kalkar)

export const SALON = { en: 24, boy: 16 };

export type Raf = { kod: string; etiket: string; x: number; z: number; uzunluk: number; derinlik: number; kat: number; goz: number };
export type AlanId = "KABUL_ALANI" | "YERSIZ" | "KARANTINA" | "NUMUNE" | "SEVK";
export type Alan = { id: AlanId; ad: string; alt: string; x: number; z: number; w: number; d: number; renk: string };

// Raflar: 3 sira x 2 raf; her raf 4 goz x 3 kat (x, z = rafin merkezi)
const raflar: Raf[] = [];
[2.4, 6.4, 10.4].forEach((z, sira) => {
  [10.4, 16.2].forEach((x, i) => {
    const no = sira * 2 + i + 1;
    raflar.push({ kod: `YR-D1-R${String(no).padStart(2, "0")}`, etiket: `R${String(no).padStart(2, "0")}`, x, z, uzunluk: 5.2, derinlik: 1.1, kat: 3, goz: 4 });
  });
});
export const RAFLAR: readonly Raf[] = raflar;

export const ALANLAR: readonly Alan[] = [
  { id: "KABUL_ALANI", ad: "Mal kabul alanı", alt: "Kalite onayı bekleyen", x: 3.6, z: 13.0, w: 5.2, d: 3.4, renk: "#ffab2e" },
  { id: "YERSIZ", ad: "Yeri belirsiz", alt: "Raf seçilmemiş", x: 3.6, z: 7.6, w: 5.2, d: 3.6, renk: "#9aa3ad" },
  { id: "KARANTINA", ad: "Karantina alanı", alt: "Kullanılamaz", x: 21.9, z: 3.2, w: 3.4, d: 5.0, renk: "#ff3b3b" },
  { id: "NUMUNE", ad: "Numune dolabı", alt: "Şahit numuneler", x: 21.9, z: 7.6, w: 3.0, d: 1.2, renk: "#a78bfa" },
  { id: "SEVK", ad: "Sevk alanı", alt: "Sevkiyata ayrılan", x: 21.9, z: 12.6, w: 3.4, d: 4.0, renk: "#5b9bff" },
];

export const KAPILAR = [
  { ad: "MAL KABUL KAPISI", orta: 3.6, genislik: 3.4 },
  { ad: "SEVK KAPISI", orta: 21.9, genislik: 3.0 },
];

// Koridor: raf siralarinin arasi (zemine sari cizgi)
export const KORIDORLAR = [
  { x1: 7.2, x2: 19.4, z1: 3.3, z2: 5.5 },
  { x1: 7.2, x2: 19.4, z1: 7.3, z2: 9.5 },
  { x1: 7.2, x2: 19.4, z1: 11.3, z2: 15.6 },
];

export const rafBul = (kod?: string | null) => RAFLAR.find((r) => r.kod === kod);
export const alanBul = (id?: string | null) => ALANLAR.find((a) => a.id === id);

// Parcanin durum rengi (3D ve sayfadaki lejant ayni renkleri kullanir)
export const DEPO_RENK = {
  kullanilabilir: "#2fd27a",
  bekliyor: "#ffab2e",
  kullanilamaz: "#ff3b3b",
  bloke: "#ff3b3b",
  numune: "#a78bfa",
  sevk: "#5b9bff",
  tanimsiz: "#5a6069",
};
