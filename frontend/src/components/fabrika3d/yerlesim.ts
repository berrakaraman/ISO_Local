// Fabrika yerlesim plani (patronun 20 m x 34 m orgu hatti semasi).
// Olculer metredir: x = sol duvardan (raf duvari) saga, z = ust duvardan asagi (ana cikis altta).
// Makinenin sistemdeki kodu (OR01, MS01, MT01 ...) planda hangi yere oturur: yerBul().
export const SALON = { en: 20, boy: 34 };

export type Grup = "ORG" | "ACIK" | "ARER" | "HAZIRLIK" | "METRAJ" | "SON";
export type Yon = "+x" | "-x" | "+z" | "-z"; // makinenin on yuzunun baktigi yon
export type Yer = { id: string; etiket: string; grup: Grup; x: number; z: number; w: number; d: number; yon: Yon };

export const GRUP_ADI: Record<Grup, string> = {
  ORG: "ÖRG tipi örgü",
  ACIK: "Açık tip örgü",
  ARER: "Arer Tres örgü",
  HAZIRLIK: "Hazırlık",
  METRAJ: "Metraj",
  SON: "Son işlem",
};

const yerler: Yer[] = [];
// ORG tipi orgu 1-16: sol duvar boyunca, on yuzu operator koridoruna bakar
for (let n = 1; n <= 16; n++) {
  yerler.push({ id: `O${n}`, etiket: `Örgü ${n}`, grup: "ORG", x: 1.75, z: 25.57 - (n - 1) * 1.597, w: 1.3, d: 1.15, yon: "+x" });
}
// Acik tip orgu 17-31: 17-26 alt blok, 27-31 koridorun ustunde; on yuzu operator koridoruna bakar
for (let n = 17; n <= 31; n++) {
  const z = n <= 26 ? 25.75 - (n - 17) * 1.607 : 8.1 - (n - 27) * 1.607;
  yerler.push({ id: `O${n}`, etiket: `Örgü ${n}`, grup: "ACIK", x: 5.15, z, w: 1.35, d: 1.3, yon: "-x" });
}
// Arer Tres orgu 32-41: acik tiplerin sirt sirta karsisi, on yuzu ana koridora bakar
for (let n = 32; n <= 41; n++) {
  yerler.push({ id: `O${n}`, etiket: `Örgü ${n}`, grup: "ARER", x: 6.75, z: 25.75 - (n - 32) * 1.607, w: 1.35, d: 1.3, yon: "+x" });
}
// Hazirlik (IS1-IS7)
[6.9, 8.4, 9.8, 11.9].forEach((x, i) => yerler.push({ id: `IS${i + 1}`, etiket: `İS${i + 1}`, grup: "HAZIRLIK", x, z: 2.15, w: 1.2, d: 2.8, yon: "+z" }));
[4.38, 5.9, 7.4].forEach((z, i) => yerler.push({ id: `IS${i + 5}`, etiket: `İS${i + 5}`, grup: "HAZIRLIK", x: 18.3, z, w: 2.8, d: 1.2, yon: "-x" }));
// Metraj
yerler.push({ id: "MT", etiket: "MT", grup: "METRAJ", x: 16.55, z: 1.6, w: 1.3, d: 1.3, yon: "-x" });
// Son islem
yerler.push({ id: "M1", etiket: "M1", grup: "SON", x: 18.8, z: 12.5, w: 1.8, d: 1.05, yon: "-x" });
yerler.push({ id: "M2", etiket: "M2", grup: "SON", x: 18.8, z: 14.1, w: 1.8, d: 1.05, yon: "-x" });
yerler.push({ id: "B1", etiket: "B1", grup: "SON", x: 19.2, z: 15.85, w: 1.0, d: 0.95, yon: "-x" });
yerler.push({ id: "B2", etiket: "B2", grup: "SON", x: 19.2, z: 17.25, w: 1.0, d: 0.95, yon: "-x" });

export const YERLER: readonly Yer[] = yerler;

export const KORIDORLAR = [
  { ad: "OPERATÖR KORİDORU", x1: 2.4, x2: 4.4, z1: 0.46, z2: 33.5, yazi: true },
  { ad: "KORİDOR", x1: 4.4, x2: 10.6, z1: 8.8, z2: 10.4, yazi: false },
  { ad: "ANA KORİDOR", x1: 7.65, x2: 10.6, z1: 8.8, z2: 34, yazi: true },
];

// Kacis yollari (yesil kesikli oklar): nokta listesi [x, z]
export const KACIS_YOLLARI: [number, number][][] = [
  [[3.04, 1], [3.04, 33.2], [8.6, 33.2], [8.6, 34.6]],
  [[3.04, 9.6], [8.6, 9.6], [8.6, 33.2]],
  [[13.9, 1.4], [13.9, 9.95], [20.6, 9.95]],
];

export const CIKISLAR = [
  { ad: "ANA ÇIKIŞ", duvar: "alt" as const, orta: 9.1, genislik: 2.9 },
  { ad: "ACİL ÇIKIŞ", duvar: "sag" as const, orta: 9.95, genislik: 1.4 },
];

// Sistem kodu -> plan yeri. Kural: ORnn -> Örgü nn, MSnn veya İSn -> İSn, MT01 -> MT.
// Kurala uymayan makineler buraya elle yazilir (ornek: EX01: "IS4").
export const ELLE_ESLESME: Record<string, string> = { MT01: "MT" };

const yerById = (id: string) => YERLER.find((y) => y.id === id);

export function yerBul(kod: string): Yer | undefined {
  const k = kod.trim().toUpperCase();
  if (ELLE_ESLESME[k]) return yerById(ELLE_ESLESME[k]);
  let m = /^OR(\d+)$/.exec(k);
  if (m) return yerById(`O${Number(m[1])}`);
  m = /^(?:MS|[Iİ]S)0*(\d+)$/.exec(k);
  if (m) return yerById(`IS${Number(m[1])}`);
  if (k === "MT") return yerById("MT");
  return undefined;
}

// Durum -> renk (3D lamba, zemin isigi ve sayfadaki lejant ayni renkleri kullanir).
// Sensor verisi gelince ARIZA (kirmizi) da buradan yanar.
export type DurumStili = { renk: string; ad: string; yanip?: boolean; doner?: boolean; isik: number };
export const DURUM_STIL: Record<string, DurumStili> = {
  CALISIYOR: { renk: "#2fd27a", ad: "Üretimde", doner: true, isik: 1 },
  ILK_PARCA: { renk: "#ffab2e", ad: "İlk parça bekliyor", yanip: true, isik: 0.9 },
  OLCUM: { renk: "#5b9bff", ad: "Ölçüm bekliyor (yeni makara)", yanip: true, isik: 0.95 },
  OLCUM_GECIKTI: { renk: "#ff3b3b", ad: "Ölçüm gecikti", yanip: true, isik: 1 },
  DURUYOR: { renk: "#ffd166", ad: "Duraklatıldı", isik: 0.6 },
  ARIZA: { renk: "#ff3b3b", ad: "Arıza", yanip: true, isik: 1 },
  BOS: { renk: "#8a9099", ad: "Boş", isik: 0 },
};
export const durumStili = (d: string): DurumStili => DURUM_STIL[d] ?? { renk: "#8fb3ff", ad: d, isik: 0.7 };
