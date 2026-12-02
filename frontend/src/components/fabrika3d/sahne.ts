// Fabrikanin 3D dijital ikizi (three.js). React'ten bagimsiz: bir kutuya kurulur, veri verilir, yok edilir.
// Makineler yerlesim.ts'deki plana gore cizilir; sistemde karsiligi olan makinede durum lambasi ve zemin isigi yanar,
// "Uretimde" olan makinenin masura halkasi doner. Sistemde tanimli olmayan yerler sade (lambasiz) cizilir.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { CIKISLAR, GRUP_ADI, KACIS_YOLLARI, KORIDORLAR, SALON, YERLER, durumStili, yerBul, type Yer } from "./yerlesim";

export type SahneMakine = {
  kod: string;
  ad?: string | null;
  cinsAd?: string | null;
  durum: string;
  isEmriNo?: string | null;
  urunKod?: string | null;
  uretilen?: number | string | null;
  hedefMiktar?: number | string | null;
  makineUrunKod?: string | null; // makinenin tanimli urunu (is yokken gosterilir)
  olcumBekleyenDk?: number | string | null;
};
export type KameraAdi = "genel" | "ustten" | "giris" | "operator" | "hazirlik";
export { DURUM_STIL, durumStili } from "./yerlesim";

export interface FabrikaSahnesi {
  veriGuncelle(makineler: SahneMakine[]): void;
  kamera(ad: KameraAdi): void;
  sec(kod: string | null): void;
  etiketler(acik: boolean): void;
  otomatikTur(acik: boolean): void;
  yokEt(): void;
}

type Ayar = { secince?: (kod: string | null) => void };

const W = (x: number) => x - SALON.en / 2; // plan x -> dunya x
const Z = (z: number) => z - SALON.boy / 2; // plan z -> dunya z
const YON_ACI: Record<Yer["yon"], number> = { "+z": 0, "-z": Math.PI, "+x": Math.PI / 2, "-x": -Math.PI / 2 };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const sayiTr = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : Number(v).toLocaleString("tr-TR", { maximumFractionDigits: 0 }));

// ---------- ortak malzemeler ----------
function malzemeler() {
  const S = (color: number, metalness: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  return {
    govde: S(0xc4c9d0, 0.45, 0.42),
    govdeKoyu: S(0x30343b, 0.5, 0.55),
    beyaz: S(0xdde0e4, 0.1, 0.42),
    teal: S(0x2fc2b0, 0.55, 0.32),
    turuncu: S(0xff6a1a, 0.2, 0.45, { emissive: 0xff5a00, emissiveIntensity: 0.25 }),
    bobinKahve: S(0xbf8448, 0.05, 0.72),
    bobinBeyaz: S(0xd8d3c7, 0.05, 0.65),
    bobinKoyu: S(0x262a31, 0.3, 0.5),
    krom: S(0xe3e7ec, 0.95, 0.18),
    yesil: S(0x8fd3a0, 0.25, 0.45),
    karton: S(0xb88450, 0.0, 0.92),
    raf: S(0x2d63b8, 0.6, 0.38),
    rafKiris: S(0xff7a1a, 0.4, 0.5),
    cam: S(0x0d1b24, 0.2, 0.15, { emissive: 0x1d6f9a, emissiveIntensity: 0.25 }),
  };
}
type Malz = ReturnType<typeof malzemeler>;

function kutu(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const k = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  k.position.set(x, y, z);
  k.castShadow = true;
  k.receiveShadow = true;
  return k;
}
function silindir(r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 20) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m);
  c.position.set(x, y, z);
  c.castShadow = true;
  c.receiveShadow = true;
  return c;
}
// Halka seklinde dizilmis masuralar tek geometride (cizim cagrisi az olsun)
function masuraHalkasi(adet: number, yaricap: number, r: number, h: number) {
  const parcalar: THREE.BufferGeometry[] = [];
  for (let i = 0; i < adet; i++) {
    const a = (i / adet) * Math.PI * 2;
    const g = new THREE.CylinderGeometry(r * 0.75, r, h, 10);
    g.translate(Math.cos(a) * yaricap, h / 2, Math.sin(a) * yaricap);
    parcalar.push(g);
  }
  return mergeGeometries(parcalar)!;
}

// ---------- makine modelleri (yerel eksen: on yuz +z, genislik x = G, derinlik z = D) ----------
type Model = { kok: THREE.Group; doner?: THREE.Object3D; donEkseni: "y" | "x"; lambaY: number; lambaX: number; lambaZ: number; ekran?: THREE.Mesh };

function orgModel(G: number, D: number, m: Malz): Model {
  const g = new THREE.Group();
  g.add(kutu(G, 0.78, D, m.govde, 0, 0.39, 0));
  g.add(kutu(G * 0.97, 0.05, D * 0.97, m.govdeKoyu, 0, 0.805, 0));
  g.add(kutu(G * 0.86, 0.09, 0.02, m.turuncu, 0, 0.68, D / 2 + 0.011));
  g.add(kutu(0.26, 0.17, 0.03, m.govdeKoyu, G * 0.28, 0.48, D / 2 + 0.016));
  const halka = new THREE.Group();
  halka.position.set(0, 0.83, 0);
  const R = Math.min(G, D) * 0.34;
  const mas = new THREE.Mesh(masuraHalkasi(14, R, 0.055, 0.2), m.bobinKahve);
  mas.castShadow = true;
  halka.add(mas);
  const tor = new THREE.Mesh(new THREE.TorusGeometry(R, 0.014, 6, 40), m.krom);
  tor.rotation.x = Math.PI / 2;
  tor.position.y = 0.02;
  halka.add(tor);
  g.add(halka);
  g.add(silindir(0.035, 0.75, m.krom, 0, 1.2, 0, 10));
  g.add(kutu(0.55, 0.03, 0.03, m.krom, 0.1, 1.56, 0));
  g.add(silindir(0.09, 0.08, m.govdeKoyu, 0, 1.6, 0, 16));
  return { kok: g, doner: halka, donEkseni: "y", lambaX: -G / 2 + 0.08, lambaZ: -D / 2 + 0.08, lambaY: 0.83 };
}

function acikModel(G: number, D: number, m: Malz): Model {
  const g = new THREE.Group();
  const H = 1.7, t = 0.05;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(kutu(t, H, t, m.teal, (sx * (G - t)) / 2, H / 2, (sz * (D - t)) / 2));
  for (const y of [0.06, 0.9, H]) {
    for (const sz of [-1, 1]) g.add(kutu(G, t, t, m.teal, 0, y, (sz * (D - t)) / 2));
    for (const sx of [-1, 1]) g.add(kutu(t, t, D, m.teal, (sx * (G - t)) / 2, y, 0));
  }
  g.add(kutu(G * 0.9, 0.03, D * 0.9, m.govdeKoyu, 0, 0.9, 0));
  const halka = new THREE.Group();
  halka.position.set(0, 0.93, 0);
  const R = Math.min(G, D) * 0.33;
  halka.add(new THREE.Mesh(masuraHalkasi(18, R, 0.042, 0.17), m.bobinBeyaz));
  const disk = silindir(R + 0.06, 0.03, m.govde, 0, 0.0, 0, 32);
  halka.add(disk);
  g.add(halka);
  g.add(silindir(0.03, 0.75, m.krom, 0, 1.3, 0, 8));
  const teker = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 28), m.teal);
  teker.position.set(G * 0.22, 0.5, D / 2 + 0.03);
  teker.castShadow = true;
  g.add(teker);
  g.add(kutu(0.18, 0.12, 0.12, new THREE.MeshStandardMaterial({ color: 0x5b8fe0, metalness: 0.3, roughness: 0.4 }), -G * 0.3, 0.2, D / 2 - 0.1));
  return { kok: g, doner: halka, donEkseni: "y", lambaX: -G / 2 + 0.03, lambaZ: -D / 2 + 0.03, lambaY: H };
}

function arerModel(G: number, D: number, m: Malz): Model {
  const g = new THREE.Group();
  const H = 1.45;
  const govde = new THREE.Mesh(new RoundedBoxGeometry(G * 0.96, H, D * 0.96, 3, 0.06), m.beyaz);
  govde.position.y = H / 2;
  govde.castShadow = govde.receiveShadow = true;
  g.add(govde);
  // on: menfez seritleri + durum ekrani
  for (let i = 0; i < 5; i++) g.add(kutu(0.07, 0.75, 0.02, m.govdeKoyu, G * 0.18 + i * 0.1 - 0.2, 0.75, D * 0.48 + 0.01));
  const ekranMat = new THREE.MeshStandardMaterial({ color: 0x0b1015, emissive: 0x000000, roughness: 0.3 });
  const ekran = kutu(0.3, 0.2, 0.02, ekranMat, -G * 0.24, 1.08, D * 0.48 + 0.012);
  g.add(ekran);
  g.add(kutu(G * 0.8, 0.06, 0.02, m.turuncu, 0, 0.12, D * 0.48 + 0.012));
  // ust: cam kapak ve donen kafa
  g.add(kutu(G * 0.5, 0.02, D * 0.5, m.cam, 0, H + 0.005, 0));
  const kafa = new THREE.Group();
  kafa.position.set(0, H + 0.02, 0);
  kafa.add(silindir(0.2, 0.05, m.krom, 0, 0.025, 0, 24));
  kafa.add(kutu(0.36, 0.03, 0.05, m.govdeKoyu, 0, 0.06, 0));
  g.add(kafa);
  return { kok: g, doner: kafa, donEkseni: "y", lambaX: G * 0.4, lambaZ: -D * 0.4, lambaY: H, ekran };
}

function hazirlikModel(G: number, D: number, m: Malz): Model {
  const g = new THREE.Group();
  // on tarafta sarim makinesi
  const mz = D / 2 - 0.45;
  g.add(kutu(G, 0.8, 0.9, m.beyaz, 0, 0.4, mz));
  g.add(kutu(G * 0.9, 0.08, 0.02, m.turuncu, 0, 0.12, mz + 0.451));
  const iler: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const c = new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8);
    c.translate(-G / 2 + 0.12 + i * ((G - 0.24) / 5), 0.91, mz + 0.25);
    iler.push(c);
  }
  const ig = new THREE.Mesh(mergeGeometries(iler)!, m.bobinKahve);
  ig.castShadow = true;
  g.add(ig);
  // arkada cağlık (bobin rafi)
  const cz1 = -D / 2 + 0.05, cz2 = mz - 0.5;
  const H = 1.75;
  for (const x of [-G / 2 + 0.03, G / 2 - 0.03]) for (const z of [cz1, cz2]) g.add(kutu(0.04, H, 0.04, m.govdeKoyu, x, H / 2, z));
  for (const y of [0.25, 0.62, 0.99, 1.36, H]) for (const x of [-G / 2 + 0.03, G / 2 - 0.03]) g.add(kutu(0.03, 0.03, cz2 - cz1, m.govdeKoyu, x, y, (cz1 + cz2) / 2));
  const konik: THREE.BufferGeometry[] = [];
  const satir = 5, sutun = 4, katman = 3;
  for (let s = 0; s < satir; s++)
    for (let c = 0; c < sutun; c++)
      for (let k = 0; k < katman; k++) {
        const kg = new THREE.CylinderGeometry(0.045, 0.085, 0.2, 10);
        kg.rotateX(Math.PI / 2);
        kg.translate(-G / 2 + 0.2 + c * ((G - 0.4) / (sutun - 1)), 0.28 + s * 0.33, cz1 + 0.25 + k * ((cz2 - cz1 - 0.5) / (katman - 1)));
        konik.push(kg);
      }
  const kon = new THREE.Mesh(mergeGeometries(konik)!, m.bobinKoyu);
  kon.castShadow = true;
  g.add(kon);
  return { kok: g, donEkseni: "y", lambaX: G / 2 - 0.08, lambaZ: mz - 0.35, lambaY: 0.8 };
}

function metrajModel(G: number, D: number, m: Malz): Model {
  const g = new THREE.Group();
  const R = Math.min(G, D) * 0.42;
  g.add(silindir(R, 0.8, m.govde, 0, 0.4, 0, 32));
  g.add(kutu(R * 1.2, 0.08, 0.02, m.turuncu, 0, 0.62, R + 0.005));
  const tambur = new THREE.Group();
  tambur.position.set(0, 0.8, 0);
  tambur.add(silindir(R * 0.85, 0.22, m.beyaz, 0, 0.11, 0, 32));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    tambur.add(kutu(0.06, 0.24, 0.06, m.govdeKoyu, Math.cos(a) * R * 0.85, 0.11, Math.sin(a) * R * 0.85));
  }
  g.add(tambur);
  return { kok: g, doner: tambur, donEkseni: "y", lambaX: -R * 0.7, lambaZ: -R * 0.7, lambaY: 0.8 };
}

function sonModel(G: number, D: number, m: Malz): Model {
  const g = new THREE.Group();
  const kucuk = G < 1.2;
  const H = kucuk ? 0.95 : 0.85;
  g.add(kutu(G, H, D, m.yesil, 0, H / 2, 0));
  g.add(kutu(G * 0.86, 0.07, 0.02, m.turuncu, 0, H - 0.15, D / 2 + 0.011));
  const rulo = new THREE.Group();
  if (kucuk) {
    rulo.position.set(0, H, 0);
    rulo.add(silindir(0.22, 0.32, m.beyaz, 0, 0.16, 0, 24));
    rulo.add(silindir(0.06, 0.36, m.govdeKoyu, 0, 0.18, 0, 10));
  } else {
    rulo.position.set(0, H + 0.2, 0);
    const c = silindir(0.18, G * 0.8, m.beyaz, 0, 0, 0, 24);
    c.rotation.z = Math.PI / 2;
    rulo.add(c);
    const mil = silindir(0.03, G * 0.92, m.krom, 0, 0, 0, 8);
    mil.rotation.z = Math.PI / 2;
    rulo.add(mil);
    for (const sx of [-1, 1]) g.add(kutu(0.05, 0.25, 0.05, m.govdeKoyu, (sx * G * 0.46), H + 0.1, 0));
  }
  g.add(rulo);
  return { kok: g, doner: rulo, donEkseni: kucuk ? "y" : "x", lambaX: -G / 2 + 0.06, lambaZ: -D / 2 + 0.06, lambaY: H };
}

const MODEL: Record<Yer["grup"], (G: number, D: number, m: Malz) => Model> = {
  ORG: orgModel,
  ACIK: acikModel,
  ARER: arerModel,
  HAZIRLIK: hazirlikModel,
  METRAJ: metrajModel,
  SON: sonModel,
};

// ---------- doku yardimcilari ----------
function isikDokusu() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d")!;
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.35, "rgba(255,255,255,0.55)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function zeminYazisi(metin: string, uzunluk: number, renk = "rgba(150,190,255,0.55)") {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 96;
  const x = c.getContext("2d")!;
  x.font = "700 64px 'Barlow Condensed', 'Barlow', sans-serif";
  x.fillStyle = renk;
  x.textAlign = "center";
  x.textBaseline = "middle";
  // harf araligi
  const harfler = metin.split("").join(String.fromCharCode(8202));
  x.fillText(harfler, 512, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(uzunluk, (uzunluk * 96) / 1024),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

const STIL_ID = "fabrika3d-stil";
const STIL = `
.f3d-kap{position:relative;width:100%;height:100%;overflow:hidden;touch-action:none;font-family:Barlow,system-ui,sans-serif}
.f3d-kap canvas{display:block;outline:none}
.f3d-etiket-kat{position:absolute;inset:0;pointer-events:none;z-index:1;isolation:isolate}
.f3d-et{pointer-events:auto;cursor:pointer;display:flex;align-items:center;gap:5px;padding:2px 7px 2px 6px;border-radius:999px;background:rgba(14,15,18,.78);border:1px solid rgba(255,255,255,.14);color:#e9edf2;font:600 10.5px/1.25 'Barlow',sans-serif;white-space:nowrap;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);transition:transform .15s,background .15s,border-color .15s;user-select:none}
.f3d-et b{font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.02em}
.f3d-et i{display:inline-block;width:7px;height:7px;border-radius:50%;box-shadow:0 0 8px currentColor;background:currentColor}
.f3d-et.pasif{background:rgba(14,15,18,.42);color:rgba(233,237,242,.5);border-color:rgba(255,255,255,.07);font-weight:500}
.f3d-et.secili{background:#ed1c24;border-color:#ff8a8f;color:#fff;transform:scale(1.12)}
.f3d-et.ustte{border-color:rgba(255,255,255,.55);transform:scale(1.08)}
.f3d-et .bar{width:30px;height:3px;border-radius:2px;background:rgba(255,255,255,.18);overflow:hidden}
.f3d-et .bar span{display:block;height:100%;background:currentColor}
.f3d-et .dk{font-weight:700;font-size:10px}
.f3d-cikis{pointer-events:none;padding:3px 9px;border-radius:4px;background:#14a04a;color:#fff;font:700 11px/1.2 'Barlow Condensed',sans-serif;letter-spacing:.08em;box-shadow:0 0 16px rgba(30,220,110,.55)}
.f3d-ipucu{position:absolute;z-index:20;pointer-events:none;min-width:190px;max-width:260px;padding:10px 12px;border-radius:10px;background:rgba(14,15,18,.92);border:1px solid rgba(255,255,255,.12);color:#e9edf2;font:500 12px/1.45 'Barlow',sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.45);opacity:0;transform:translateY(4px);transition:opacity .12s,transform .12s}
.f3d-ipucu.acik{opacity:1;transform:none}
.f3d-ipucu .ust{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px}
.f3d-ipucu .kod{font:700 14px/1 ui-monospace,SFMono-Regular,Menlo,monospace}
.f3d-ipucu .rozet{font:700 10px/1 'Barlow',sans-serif;padding:3px 7px;border-radius:999px;color:#0e0f12}
.f3d-ipucu .alt{color:rgba(233,237,242,.6);font-size:11px}
.f3d-ipucu .ilerleme{margin-top:6px;height:4px;border-radius:2px;background:rgba(255,255,255,.12);overflow:hidden}
.f3d-ipucu .ilerleme span{display:block;height:100%}
`;

// ---------- sahne ----------
export function fabrikaSahnesiKur(kap: HTMLElement, ayar: Ayar = {}): FabrikaSahnesi {
  if (!document.getElementById(STIL_ID)) {
    const st = document.createElement("style");
    st.id = STIL_ID;
    st.textContent = STIL;
    document.head.appendChild(st);
  }
  kap.classList.add("f3d-kap");
  const boyut = () => ({ w: Math.max(kap.clientWidth, 10), h: Math.max(kap.clientHeight, 10) });
  let { w, h } = boyut();

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  kap.appendChild(renderer.domElement);

  const etiketR = new CSS2DRenderer();
  etiketR.setSize(w, h);
  etiketR.domElement.className = "f3d-etiket-kat";
  kap.appendChild(etiketR.domElement);

  const ipucu = document.createElement("div");
  ipucu.className = "f3d-ipucu";
  kap.appendChild(ipucu);

  const sahne = new THREE.Scene();
  const ARKA = 0x0e0f12;
  sahne.background = new THREE.Color(ARKA);
  sahne.fog = new THREE.Fog(ARKA, 55, 130);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const ortam = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  sahne.environment = ortam;
  (sahne as any).environmentIntensity = 0.35;

  const kamera = new THREE.PerspectiveCamera(40, w / h, 0.1, 400);
  const kontrol = new OrbitControls(kamera, renderer.domElement);
  kontrol.enableDamping = true;
  kontrol.dampingFactor = 0.08;
  kontrol.maxPolarAngle = THREE.MathUtils.degToRad(86);
  kontrol.minDistance = 2.5;
  kontrol.maxDistance = 95;
  kontrol.screenSpacePanning = false;
  kontrol.autoRotateSpeed = 0.55;
  kontrol.zoomToCursor = true;

  // isiklar
  sahne.add(new THREE.HemisphereLight(0xdfe8ff, 0x16171c, 0.55));
  const gunes = new THREE.DirectionalLight(0xffffff, 1.35);
  gunes.position.set(14, 30, 16);
  gunes.castShadow = true;
  gunes.shadow.mapSize.set(2048, 2048);
  const sc = gunes.shadow.camera;
  sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 5; sc.far = 80;
  gunes.shadow.bias = -0.0004;
  gunes.shadow.normalBias = 0.03;
  sahne.add(gunes);
  const dolgu = new THREE.DirectionalLight(0x9ab8ff, 0.35);
  dolgu.position.set(-18, 12, -20);
  sahne.add(dolgu);

  // bloom: yalnizca parlak lambalar ve oklar isildar
  const kompozer = new EffectComposer(renderer);
  kompozer.addPass(new RenderPass(sahne, kamera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.65, 0.4, 0.97);
  kompozer.addPass(bloom);
  kompozer.addPass(new OutputPass());
  kompozer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  kompozer.setSize(w, h);

  const m = malzemeler();
  const { en: EN, boy: BOY } = SALON;

  // ---- zemin ----
  const dis = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x121317, roughness: 1 }));
  dis.rotation.x = -Math.PI / 2;
  dis.position.y = -0.02;
  dis.receiveShadow = true;
  sahne.add(dis);
  const zemin = new THREE.Mesh(new THREE.PlaneGeometry(EN, BOY), new THREE.MeshStandardMaterial({ color: 0x24262c, roughness: 0.78, metalness: 0.15 }));
  zemin.rotation.x = -Math.PI / 2;
  zemin.receiveShadow = true;
  sahne.add(zemin);
  // izgara (1 m ince, 5 m kalin)
  const ince: number[] = [], kalin: number[] = [];
  for (let x = 0; x <= EN; x++) (x % 5 ? ince : kalin).push(W(x), 0.003, Z(0), W(x), 0.003, Z(BOY));
  for (let z = 0; z <= BOY; z++) (z % 5 ? ince : kalin).push(W(0), 0.003, Z(z), W(EN), 0.003, Z(z));
  const cizgi = (dz: number[], renk: number, op: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(dz, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: renk, transparent: true, opacity: op }));
  };
  sahne.add(cizgi(ince, 0x6f7a8c, 0.12), cizgi(kalin, 0x8fa3c0, 0.22));

  // ---- koridorlar ----
  const sari = new THREE.MeshBasicMaterial({ color: 0xf2c230 });
  const koridorMat = new THREE.MeshBasicMaterial({ color: 0x4d86e0, transparent: true, opacity: 0.13, depthWrite: false });
  for (const k of KORIDORLAR) {
    const kw = k.x2 - k.x1, kd = k.z2 - k.z1;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(kw, kd), koridorMat);
    p.rotation.x = -Math.PI / 2;
    p.position.set(W(k.x1 + kw / 2), 0.006, Z(k.z1 + kd / 2));
    sahne.add(p);
    const t = 0.07;
    for (const [x, z, a, b] of [
      [k.x1 + kw / 2, k.z1, kw, t], [k.x1 + kw / 2, k.z2, kw, t], [k.x1, k.z1 + kd / 2, t, kd], [k.x2, k.z1 + kd / 2, t, kd],
    ]) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(a, b), sari);
      s.rotation.x = -Math.PI / 2;
      s.position.set(W(x), 0.009, Z(z));
      sahne.add(s);
    }
    if (k.yazi) {
      const y = zeminYazisi(k.ad, Math.min(kd * 0.6, 11));
      y.rotation.z = Math.PI / 2;
      y.position.set(W(k.x1 + kw / 2 + (k.ad === "ANA KORİDOR" ? 0.6 : 0)), 0.012, Z(k.z1 + kd * 0.62));
      sahne.add(y);
    }
  }

  // ---- duvarlar (cam, alcak) ----
  const camMat = new THREE.MeshStandardMaterial({ color: 0x9fc0e8, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, roughness: 0.1 });
  const kenarMat = new THREE.MeshBasicMaterial({ color: 0x9cc4ff, transparent: true, opacity: 0.55 });
  const DH = 1.1;
  const duvar = (x1: number, z1: number, x2: number, z2: number) => {
    const L = Math.hypot(x2 - x1, z2 - z1);
    if (L < 0.05) return;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(L, DH), camMat);
    p.position.set(W((x1 + x2) / 2), DH / 2, Z((z1 + z2) / 2));
    p.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    sahne.add(p);
    const e = new THREE.Mesh(new THREE.BoxGeometry(L, 0.025, 0.025), kenarMat);
    e.position.set(W((x1 + x2) / 2), DH, Z((z1 + z2) / 2));
    e.rotation.y = p.rotation.y;
    sahne.add(e);
    const e2 = e.clone();
    e2.position.y = 0.012;
    sahne.add(e2);
  };
  const ana = CIKISLAR.find((c) => c.duvar === "alt")!;
  const acil = CIKISLAR.find((c) => c.duvar === "sag")!;
  duvar(0, 0, EN, 0);
  duvar(0, 0, 0, BOY);
  duvar(0, BOY, ana.orta - ana.genislik / 2, BOY);
  duvar(ana.orta + ana.genislik / 2, BOY, EN, BOY);
  duvar(EN, 0, EN, acil.orta - acil.genislik / 2);
  duvar(EN, acil.orta + acil.genislik / 2, EN, BOY);
  // cikis kapilari (yesil cerceve) + tabelalar
  const yesilIsik = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.35, 0.55) });
  const kapi = (x: number, z: number, gen: number, dik: boolean, ad: string) => {
    const g = new THREE.Group();
    g.position.set(W(x), 0, Z(z));
    if (dik) g.rotation.y = Math.PI / 2;
    for (const s of [-1, 1]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.045, 2.2, 0.045), yesilIsik).translateX((s * gen) / 2).translateY(1.1));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(gen + 0.045, 0.045, 0.045), yesilIsik).translateY(2.2));
    const d = document.createElement("div");
    d.className = "f3d-cikis";
    d.textContent = ad;
    const o = new CSS2DObject(d);
    o.position.set(0, 2.55, 0);
    g.add(o);
    sahne.add(g);
  };
  kapi(ana.orta, BOY, ana.genislik, false, ana.ad);
  kapi(EN, acil.orta, acil.genislik, true, acil.ad);

  // ---- sol duvar: raf ve kolilar ----
  {
    const rx = 0.32, rd = 0.55;
    const govde: THREE.BufferGeometry[] = [], kiris: THREE.BufferGeometry[] = [], koli: THREE.BufferGeometry[] = [];
    const kutuG = (w2: number, h2: number, d2: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w2, h2, d2).translate(x, y, z);
    let tohum = 7;
    const rast = () => ((tohum = (tohum * 16807) % 2147483647) / 2147483647);
    for (let z = 0.3; z <= BOY - 0.2; z += 2.7) {
      govde.push(kutuG(0.06, 2.4, 0.06, W(rx - rd / 2), 1.2, Z(z)), kutuG(0.06, 2.4, 0.06, W(rx + rd / 2), 1.2, Z(z)));
    }
    for (const y of [0.35, 1.15, 1.95]) {
      kiris.push(kutuG(0.05, 0.08, BOY - 0.5, W(rx - rd / 2), y, Z(BOY / 2 + 0.05)), kutuG(0.05, 0.08, BOY - 0.5, W(rx + rd / 2), y, Z(BOY / 2 + 0.05)));
      for (let z = 0.6; z < BOY - 0.5; z += 0.62) {
        if (rast() < 0.18) continue;
        const kh = 0.3 + rast() * 0.32;
        koli.push(kutuG(0.44, kh, 0.52, W(rx), y + 0.04 + kh / 2, Z(z)));
        if (rast() < 0.4) koli.push(kutuG(0.4, 0.22, 0.46, W(rx), y + 0.04 + kh + 0.11, Z(z)));
      }
    }
    for (const [geo, mat] of [[govde, m.raf], [kiris, m.rafKiris], [koli, m.karton]] as const) {
      const me = new THREE.Mesh(mergeGeometries(geo as THREE.BufferGeometry[])!, mat);
      me.castShadow = me.receiveShadow = true;
      sahne.add(me);
    }
  }

  // ---- kacis yollari: akan yesil oklar ----
  const okSekil = new THREE.Shape();
  okSekil.moveTo(-0.16, -0.12); okSekil.lineTo(0, 0.06); okSekil.lineTo(0.16, -0.12); okSekil.lineTo(0.16, -0.02); okSekil.lineTo(0, 0.16); okSekil.lineTo(-0.16, -0.02); okSekil.closePath();
  const okGeo = new THREE.ShapeGeometry(okSekil);
  okGeo.rotateX(-Math.PI / 2); // duz yatsin, ucu -z'ye
  const yollar = KACIS_YOLLARI.map((nok) => {
    const p = nok.map(([x, z]) => new THREE.Vector3(W(x), 0.015, Z(z)));
    const boylar = p.slice(1).map((q, i) => q.distanceTo(p[i]));
    return { p, boylar, L: boylar.reduce((a, b) => a + b, 0) };
  });
  const OK_ARA = 0.85;
  const okSayi = yollar.reduce((t, y) => t + Math.floor(y.L / OK_ARA), 0);
  const okMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 1.5, 0.6), transparent: true, opacity: 0.9, depthWrite: false });
  const oklar = new THREE.InstancedMesh(okGeo, okMat, okSayi);
  sahne.add(oklar);
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _yuk = new THREE.Vector3(0, 1, 0);
  const oklariGuncelle = (t: number) => {
    let i = 0;
    for (const y of yollar) {
      const n = Math.floor(y.L / OK_ARA);
      for (let k = 0; k < n; k++) {
        let s = (k * OK_ARA + t * 0.9) % y.L;
        let seg = 0;
        while (seg < y.boylar.length - 1 && s > y.boylar[seg]) s -= y.boylar[seg++];
        const a = y.p[seg], b = y.p[seg + 1];
        _v.copy(a).lerp(b, Math.min(s / y.boylar[seg], 1));
        const aci = Math.atan2(-(b.x - a.x), -(b.z - a.z));
        _q.setFromAxisAngle(_yuk, aci);
        _m4.compose(_v, _q, _s);
        oklar.setMatrixAt(i++, _m4);
      }
    }
    oklar.instanceMatrix.needsUpdate = true;
  };

  // ---- makineler ----
  const isikTex = isikDokusu();
  const lambaGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.13, 14);
  const direkGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.42, 6);
  type Kayit = {
    yer: Yer; model: Model; lamba: THREE.Mesh; lambaMat: THREE.MeshStandardMaterial; andon: THREE.Group;
    hale: THREE.Mesh; haleMat: THREE.MeshBasicMaterial; hit: THREE.Mesh; et: HTMLDivElement; makine: SahneMakine | null; faz: number;
  };
  const kayitlar = new Map<string, Kayit>();
  const hitler: THREE.Mesh[] = [];
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  for (const yer of YERLER) {
    const yanal = yer.yon === "+x" || yer.yon === "-x";
    const G = yanal ? yer.d : yer.w, D = yanal ? yer.w : yer.d;
    const model = MODEL[yer.grup](G, D, m);
    const kok = model.kok;
    kok.position.set(W(yer.x), 0, Z(yer.z));
    kok.rotation.y = YON_ACI[yer.yon];
    // andon (durum lambasi)
    const andon = new THREE.Group();
    andon.position.set(model.lambaX, model.lambaY, model.lambaZ);
    const direk = new THREE.Mesh(direkGeo, m.govdeKoyu);
    direk.position.y = 0.21;
    andon.add(direk);
    const lambaMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0x000000, roughness: 0.3, transparent: true, opacity: 0.95 });
    const lamba = new THREE.Mesh(lambaGeo, lambaMat);
    lamba.position.y = 0.48;
    andon.add(lamba);
    andon.visible = false;
    kok.add(andon);
    sahne.add(kok);
    // zemin isigi
    const haleMat = new THREE.MeshBasicMaterial({ map: isikTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const hale = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(yer.w, yer.d) * 2, Math.max(yer.w, yer.d) * 2), haleMat);
    hale.rotation.x = -Math.PI / 2;
    hale.position.set(W(yer.x), 0.02, Z(yer.z));
    sahne.add(hale);
    // tiklama kutusu
    const hit = new THREE.Mesh(new THREE.BoxGeometry(yer.w + 0.1, 1.9, yer.d + 0.1), hitMat);
    hit.position.set(W(yer.x), 0.95, Z(yer.z));
    hit.userData.yerId = yer.id;
    sahne.add(hit);
    hitler.push(hit);
    // etiket
    const et = document.createElement("div");
    et.className = "f3d-et pasif";
    et.textContent = yer.etiket;
    et.addEventListener("click", (e) => { e.stopPropagation(); yereTikla(yer.id); });
    et.addEventListener("pointerenter", () => uzerine(yer.id, null));
    et.addEventListener("pointerleave", () => uzerine(null, null));
    const eo = new CSS2DObject(et);
    const ust = yer.grup === "ACIK" || yer.grup === "HAZIRLIK" ? 2.05 : yer.grup === "ARER" ? 1.85 : 1.75;
    eo.position.set(W(yer.x), ust, Z(yer.z));
    sahne.add(eo);
    kayitlar.set(yer.id, { yer, model, lamba, lambaMat, andon, hale, haleMat, hit, et, makine: null, faz: Math.random() * 6 });
  }

  // secim halkasi
  const secimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.25, 0.3), transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide });
  const secimHalka = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 64), secimMat);
  secimHalka.rotation.x = -Math.PI / 2;
  secimHalka.visible = false;
  sahne.add(secimHalka);
  const ustteMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
  const ustteHalka = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 64), ustteMat);
  ustteHalka.rotation.x = -Math.PI / 2;
  ustteHalka.visible = false;
  sahne.add(ustteHalka);

  // ---- etiket + ipucu icerigi ----
  // Orgu makinelerinde sistem kodu (OR07), digerlerinde plandaki ad (İS1) yazilir
  const gorunenAd = (k: Kayit) => (k.makine && k.yer.id.startsWith("O") ? k.makine.kod : k.yer.etiket);
  const etiketCiz = (k: Kayit) => {
    const mk = k.makine;
    if (!mk) {
      k.et.className = "f3d-et pasif";
      k.et.textContent = k.yer.etiket;
      return;
    }
    const st = durumStili(mk.durum);
    const hedef = Number(mk.hedefMiktar) || 0;
    const yuzde = hedef > 0 ? Math.min(100, (Number(mk.uretilen) / hedef) * 100) : 0;
    const olcum = mk.durum.startsWith("OLCUM");
    k.et.className = "f3d-et" + (seciliYer === k.yer.id ? " secili" : "") + (ustteYer === k.yer.id ? " ustte" : "");
    k.et.innerHTML =
      `<i style="color:${st.renk}"></i><b>${esc(gorunenAd(k))}</b>` +
      (olcum && mk.olcumBekleyenDk != null
        ? `<span class="dk" style="color:${st.renk}">${sayiTr(mk.olcumBekleyenDk)} dk</span>`
        : mk.isEmriNo && hedef > 0
          ? `<span class="bar" style="color:${st.renk}"><span style="width:${yuzde.toFixed(0)}%"></span></span>`
          : "");
  };
  const ipucuIcerik = (k: Kayit) => {
    const mk = k.makine;
    if (!mk)
      return `<div class="ust"><span class="kod">${esc(k.yer.etiket)}</span><span class="rozet" style="background:#565c66;color:#fff">Bağlı değil</span></div>
        <div class="alt">${esc(GRUP_ADI[k.yer.grup])}</div>
        <div class="alt" style="margin-top:6px">Bu yer planda var ama sistemde karşılığı olan makine yok.</div>`;
    const st = durumStili(mk.durum);
    const hedef = Number(mk.hedefMiktar) || 0;
    const yuzde = hedef > 0 ? Math.min(100, (Number(mk.uretilen) / hedef) * 100) : 0;
    const ad = gorunenAd(k);
    const kim = [mk.cinsAd || mk.ad || GRUP_ADI[k.yer.grup], ad === mk.kod ? `planda ${k.yer.etiket}` : `sistemde ${mk.kod}`];
    let is: string;
    if (mk.isEmriNo) {
      is = `<div style="margin-top:6px"><b>${esc(mk.isEmriNo)}</b> · ${esc(mk.urunKod)}</div>`;
      if (mk.durum.startsWith("OLCUM"))
        is += `<div class="alt">Yeni makaranın ölçümü bekleniyor${mk.olcumBekleyenDk != null ? ` · ${sayiTr(mk.olcumBekleyenDk)} dk` : ""}</div>`;
      else
        is += `<div class="alt">Üretilen ${sayiTr(mk.uretilen)} / ${sayiTr(mk.hedefMiktar)}</div>
           <div class="ilerleme"><span style="width:${yuzde.toFixed(0)}%;background:${st.renk}"></span></div>`;
    } else {
      is = `<div class="alt" style="margin-top:6px">Üzerinde açık iş emri yok.${mk.makineUrunKod ? ` Ürettiği ürün: ${esc(mk.makineUrunKod)}` : ""}</div>`;
    }
    return `<div class="ust"><span class="kod">${esc(ad)}</span><span class="rozet" style="background:${st.renk}">${esc(st.ad)}</span></div>
      <div class="alt">${kim.map(esc).join(" · ")}</div>${is}
      <div class="alt" style="margin-top:6px;opacity:.75">Ayrıntı için tıklayın</div>`;
  };

  // ---- etkilesim ----
  let seciliYer: string | null = null;
  let ustteYer: string | null = null;
  const ray = new THREE.Raycaster();
  const fare = new THREE.Vector2();
  const yerAl = (e: PointerEvent): string | null => {
    const r = renderer.domElement.getBoundingClientRect();
    fare.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(fare, kamera);
    const h = ray.intersectObjects(hitler, false)[0];
    return h ? (h.object.userData.yerId as string) : null;
  };
  const uzerine = (id: string | null, e: PointerEvent | null) => {
    if (ustteYer !== id) {
      const once = ustteYer;
      ustteYer = id;
      if (once && kayitlar.get(once)) etiketCiz(kayitlar.get(once)!);
      if (id && kayitlar.get(id)) etiketCiz(kayitlar.get(id)!);
      renderer.domElement.style.cursor = id ? "pointer" : "grab";
    }
    const k = id ? kayitlar.get(id) : null;
    if (!k) {
      ipucu.classList.remove("acik");
      ustteHalka.visible = false;
      return;
    }
    ipucu.innerHTML = ipucuIcerik(k);
    ipucu.classList.add("acik");
    const r = kap.getBoundingClientRect();
    let px: number, py: number;
    if (e) {
      px = e.clientX - r.left + 16;
      py = e.clientY - r.top + 16;
    } else {
      const v = new THREE.Vector3(W(k.yer.x), 1.6, Z(k.yer.z)).project(kamera);
      px = ((v.x + 1) / 2) * r.width + 18;
      py = ((1 - v.y) / 2) * r.height - 10;
    }
    const iw = ipucu.offsetWidth || 220, ih = ipucu.offsetHeight || 120;
    if (px + iw > r.width - 8) px -= iw + 32;
    if (py + ih > r.height - 8) py -= ih + 32;
    ipucu.style.left = `${Math.max(8, px)}px`;
    ipucu.style.top = `${Math.max(8, py)}px`;
    const s = Math.max(k.yer.w, k.yer.d) * 0.85;
    ustteHalka.scale.set(s, s, s);
    ustteHalka.position.set(W(k.yer.x), 0.025, Z(k.yer.z));
    ustteHalka.visible = id !== seciliYer;
  };
  let basla: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => { basla = { x: e.clientX, y: e.clientY }; };
  const onMove = (e: PointerEvent) => {
    if (e.buttons) { ipucu.classList.remove("acik"); return; }
    uzerine(yerAl(e), e);
  };
  const onUp = (e: PointerEvent) => {
    if (!basla) return;
    const kaydi = Math.hypot(e.clientX - basla.x, e.clientY - basla.y) > 6;
    basla = null;
    if (kaydi) return;
    const id = yerAl(e);
    if (id) yereTikla(id);
    else secimYap(null, true);
  };
  const onLeave = () => uzerine(null, null);
  const el = renderer.domElement;
  el.style.cursor = "grab";
  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointerleave", onLeave);

  function yereTikla(id: string) {
    const k = kayitlar.get(id);
    if (!k) return;
    secimYap(id, true);
    if (!k.makine) {
      ipucu.innerHTML = ipucuIcerik(k);
      ipucu.classList.add("acik");
    }
  }
  function secimYap(id: string | null, bildir: boolean) {
    const once = seciliYer;
    seciliYer = id;
    for (const x of [once, id]) if (x && kayitlar.get(x)) etiketCiz(kayitlar.get(x)!);
    const k = id ? kayitlar.get(id) : null;
    if (k) {
      const s = Math.max(k.yer.w, k.yer.d) * 0.9;
      secimHalka.userData.s = s;
      secimHalka.scale.set(s, s, s);
      secimHalka.position.set(W(k.yer.x), 0.03, Z(k.yer.z));
      secimHalka.visible = true;
      odaklan(k.yer);
    } else secimHalka.visible = false;
    if (bildir && id !== once) ayar.secince?.(k?.makine?.kod ?? null);
  }

  // ---- kamera ----
  type Gecis = { p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; bas: number; sure: number };
  let gecis: Gecis | null = null;
  const ucus = (p: THREE.Vector3, t: THREE.Vector3, sure = 1100) => {
    gecis = { p0: kamera.position.clone(), t0: kontrol.target.clone(), p1: p, t1: t, bas: performance.now(), sure };
  };
  kontrol.addEventListener("start", () => { gecis = null; });
  const KAMERA = (ad: KameraAdi): [THREE.Vector3, THREE.Vector3] => {
    const a = kamera.aspect;
    const dar = a < 1 ? Math.min(2.2, 1.25 / a) : 1; // dar ekranda (telefon) biraz geri cekil
    switch (ad) {
      case "ustten": {
        const yarim = THREE.MathUtils.degToRad(kamera.fov / 2);
        if (a >= 1.1) {
          const d = Math.max(11.5 / Math.tan(yarim), 18.5 / (Math.tan(yarim) * a));
          return [new THREE.Vector3(d * 0.02, d, 0), new THREE.Vector3(0, 0, 0)];
        }
        const d = Math.max(18.5 / Math.tan(yarim), 11.5 / (Math.tan(yarim) * a));
        return [new THREE.Vector3(0, d, d * 0.02), new THREE.Vector3(0, 0, 0)];
      }
      case "giris":
        return [new THREE.Vector3(W(9.6), 2.5, Z(BOY - 0.8)), new THREE.Vector3(W(7.6), 0.8, Z(16))];
      case "operator":
        return [new THREE.Vector3(W(3.4), 2.2, Z(BOY - 0.6)), new THREE.Vector3(W(3.4), 0.7, Z(14))];
      case "hazirlik":
        return [new THREE.Vector3(W(14.5), 9 * dar, Z(15)), new THREE.Vector3(W(12), 0.4, Z(3.5))];
      default:
        return [new THREE.Vector3(14 * dar, 17 * dar, 22 * dar), new THREE.Vector3(-1.5, 0, 0.5)];
    }
  };
  const odaklan = (yer: Yer) => {
    const t = new THREE.Vector3(W(yer.x), 0.7, Z(yer.z));
    const yon = kamera.position.clone().sub(kontrol.target);
    const d = THREE.MathUtils.clamp(yon.length(), 6, 12);
    yon.setLength(d);
    if (yon.y < 2.5) yon.y = 2.5;
    ucus(t.clone().add(yon), t, 900);
  };
  {
    const [p, t] = KAMERA("genel");
    kamera.position.copy(p).multiplyScalar(1.35);
    kontrol.target.copy(t);
    ucus(p, t, 1800); // acilista yumusak yaklasma
  }

  // ---- boyut ----
  const ro = new ResizeObserver(() => {
    ({ w, h } = boyut());
    kamera.aspect = w / h;
    kamera.updateProjectionMatrix();
    renderer.setSize(w, h);
    etiketR.setSize(w, h);
    kompozer.setSize(w, h);
    bloom.resolution.set(w, h);
  });
  ro.observe(kap);

  // ---- dongu ----
  const saat = new THREE.Clock();
  let raf = 0;
  const kolay = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const sinirla = () => {
    const t = kontrol.target;
    t.x = THREE.MathUtils.clamp(t.x, -EN / 2 - 4, EN / 2 + 4);
    t.z = THREE.MathUtils.clamp(t.z, -BOY / 2 - 4, BOY / 2 + 4);
    t.y = THREE.MathUtils.clamp(t.y, 0, 3);
  };
  const dongu = () => {
    raf = requestAnimationFrame(dongu);
    const dt = Math.min(saat.getDelta(), 0.05);
    const t = saat.elapsedTime;
    if (gecis) {
      const x = Math.min((performance.now() - gecis.bas) / gecis.sure, 1);
      const e = kolay(x);
      kamera.position.lerpVectors(gecis.p0, gecis.p1, e);
      kontrol.target.lerpVectors(gecis.t0, gecis.t1, e);
      if (x >= 1) gecis = null;
    }
    sinirla();
    kontrol.update();
    oklariGuncelle(t);
    for (const k of kayitlar.values()) {
      const mk = k.makine;
      if (!mk) continue;
      const st = durumStili(mk.durum);
      if (st.doner && k.model.doner) {
        if (k.model.donEkseni === "x") k.model.doner.rotation.x += dt * 2.2;
        else k.model.doner.rotation.y += dt * 1.6;
      }
      const nabiz = st.yanip ? 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 5 + k.faz), 2) : 0.82 + 0.18 * Math.sin(t * 1.6 + k.faz);
      k.lambaMat.emissiveIntensity = st.isik > 0 ? 2.2 + 3 * nabiz : 0.15;
      k.haleMat.opacity = st.isik * (0.22 + 0.28 * nabiz);
    }
    if (secimHalka.visible) {
      secimHalka.scale.setScalar((secimHalka.userData.s ?? 1) * (1 + 0.04 * Math.sin(t * 4)));
    }
    kompozer.render();
    etiketR.render(sahne, kamera);
  };
  dongu();

  return {
    veriGuncelle(list) {
      const yeni = new Map<string, SahneMakine>();
      for (const mk of list) {
        const y = yerBul(mk.kod);
        if (y && !yeni.has(y.id)) yeni.set(y.id, mk);
      }
      for (const k of kayitlar.values()) {
        const mk = yeni.get(k.yer.id) ?? null;
        k.makine = mk;
        k.andon.visible = !!mk;
        if (mk) {
          const st = durumStili(mk.durum);
          k.lambaMat.color.set(st.isik > 0 ? st.renk : 0x3a3d42);
          k.lambaMat.emissive.set(st.isik > 0 ? st.renk : 0x000000);
          k.haleMat.color.set(st.renk);
          if (k.model.ekran) {
            const em = (k.model.ekran.material as THREE.MeshStandardMaterial);
            em.emissive.set(st.isik > 0 ? st.renk : 0x1a2630);
            em.emissiveIntensity = st.isik > 0 ? 0.9 : 0.4;
          }
        } else k.haleMat.opacity = 0;
        etiketCiz(k);
      }
      if (ustteYer && kayitlar.get(ustteYer) && ipucu.classList.contains("acik")) ipucu.innerHTML = ipucuIcerik(kayitlar.get(ustteYer)!);
    },
    kamera(ad) {
      const [p, t] = KAMERA(ad);
      ucus(p, t);
    },
    sec(kod) {
      const y = kod ? yerBul(kod) : undefined;
      const id = y?.id ?? null;
      if (id === seciliYer) return;
      secimYap(id, false);
    },
    etiketler(acik) {
      etiketR.domElement.style.display = acik ? "" : "none";
    },
    otomatikTur(acik) {
      kontrol.autoRotate = acik;
    },
    yokEt() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointerleave", onLeave);
      kontrol.dispose();
      const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
      sahne.traverse((o) => {
        const me = o as THREE.Mesh;
        if (me.geometry) geos.add(me.geometry);
        if (me.material) (Array.isArray(me.material) ? me.material : [me.material]).forEach((x) => mats.add(x));
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((x) => { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); });
      ortam.dispose();
      pmrem.dispose();
      kompozer.dispose();
      renderer.dispose();
      kap.replaceChildren();
      kap.classList.remove("f3d-kap");
    },
  };
}
