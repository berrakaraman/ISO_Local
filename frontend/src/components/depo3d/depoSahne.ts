// Deponun 3D gorunumu (three.js). React'ten bagimsiz: bir kutuya kurulur, veri verilir, yok edilir.
// Plan depoYerlesim.ts'den gelir (ORNEK plan; gercek plan gelince yalnizca o dosya degisir).
// Raftaki her ambalaj / makara ayri cizilir: hammadde dik bobin (renk malzemeye gore), mamul yatik makara.
// Alanlardaki (mal kabul, karantina, sevk...) parcalar zemindeki paletlerde durur.
// Raf ya da alana tiklayinca secince(kod) cagrilir; sayfa icindekileri listeler.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ALANLAR, DEPO_RENK, KAPILAR, KORIDORLAR, RAFLAR, SALON, type Alan, type Raf } from "./depoYerlesim";

export type SahneParca = {
  barkod: string;
  tip: string; // RM | FG | KR | NM | WIP
  bolge: string; // RAF | KABUL_ALANI | YERSIZ | KARANTINA | NUMUNE | SEVK
  rafKod?: string | null;
  hedefRaf?: string | null;
  malzemeKod?: string | null;
  urunKod?: string | null;
  lotNo?: string | null;
  miktar: number;
  olcuBirimi: string;
  durum: string;
  bloke?: boolean;
  tasinmali?: boolean;
  yer?: string | null; // fiziksel yer kaydi (DEPO:YR-D1-R01, KARANTINA ...)
};
export type DepoKamera = "genel" | "ustten" | "giris" | "koridor";
export interface DepoSahnesi {
  veriGuncelle(parcalar: SahneParca[], tanimliRaflar: string[]): void;
  sec(id: string | null): void;
  vurgula(barkodlar: string[]): void;
  kamera(ad: DepoKamera): void;
  etiketler(acik: boolean): void;
  otomatikTur(acik: boolean): void;
  yokEt(): void;
}
type Ayar = { secince?: (id: string | null) => void; durumAdi?: (d: string) => string };

const W = (x: number) => x - SALON.en / 2;
const Z = (z: number) => z - SALON.boy / 2;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const sayiTr = (v: number) => Number(v).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

// Malzeme kodundan sabit renk (ayni malzeme her yerde ayni renk)
const PALET = [0x7fb8ff, 0xf2c36b, 0x9be37f, 0xf28fb1, 0x8ad8d0, 0xc9a6ff, 0xffa36b];
function malzemeRengi(kod?: string | null) {
  if (!kod) return 0xb8bec7;
  if (/^MB|SYH|SIYAH/i.test(kod)) return 0x3a3d44;
  let h = 0;
  for (const c of kod) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALET[h % PALET.length];
}

const STIL_ID = "depo3d-stil";
const STIL = `
.d3d-kap{position:relative;width:100%;height:100%;overflow:hidden;touch-action:none;font-family:Barlow,system-ui,sans-serif}
.d3d-kap canvas{display:block;outline:none}
.d3d-etiket-kat{position:absolute;inset:0;pointer-events:none;z-index:1}
.d3d-et{pointer-events:auto;cursor:pointer;display:flex;align-items:center;gap:5px;padding:2px 8px 2px 6px;border-radius:999px;background:rgba(14,15,18,.8);border:1px solid rgba(255,255,255,.16);color:#e9edf2;font:600 10.5px/1.3 'Barlow',sans-serif;white-space:nowrap;user-select:none;transition:transform .15s,background .15s}
.d3d-et b{font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace}
.d3d-et i{display:inline-block;width:7px;height:7px;border-radius:50%;background:currentColor;box-shadow:0 0 8px currentColor}
.d3d-et .sy{opacity:.7;font-weight:500}
.d3d-et .uy{color:#ffab2e;font-weight:700}
.d3d-et.pasif{background:rgba(14,15,18,.45);color:rgba(233,237,242,.45);border-color:rgba(255,255,255,.07);font-weight:500}
.d3d-et.secili{background:#ed1c24;border-color:#ff8a8f;color:#fff;transform:scale(1.1)}
.d3d-et.vurgu{border-color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.35);transform:scale(1.08)}
.d3d-alan{pointer-events:auto;cursor:pointer;padding:4px 9px;border-radius:6px;background:rgba(14,15,18,.82);border-left:3px solid;color:#e9edf2;font:600 11px/1.3 'Barlow',sans-serif;white-space:nowrap;user-select:none}
.d3d-alan small{display:block;font-weight:500;opacity:.65;font-size:10px}
.d3d-alan.secili{background:#ed1c24;color:#fff}
.d3d-alan.vurgu{box-shadow:0 0 0 2px rgba(255,255,255,.5)}
.d3d-kapi{pointer-events:none;padding:3px 9px;border-radius:4px;background:#14a04a;color:#fff;font:700 11px/1.2 'Barlow Condensed',sans-serif;letter-spacing:.08em}
.d3d-ipucu{position:absolute;z-index:20;pointer-events:none;min-width:200px;max-width:280px;padding:10px 12px;border-radius:10px;background:rgba(14,15,18,.94);border:1px solid rgba(255,255,255,.12);color:#e9edf2;font:500 12px/1.45 'Barlow',sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.45);opacity:0;transition:opacity .12s}
.d3d-ipucu.acik{opacity:1}
.d3d-ipucu .kod{font:700 14px/1 ui-monospace,SFMono-Regular,Menlo,monospace}
.d3d-ipucu .alt{color:rgba(233,237,242,.6);font-size:11px}
.d3d-ipucu .sat{display:flex;justify-content:space-between;gap:10px;font-size:11px}
.d3d-ipucu .sat span:first-child{font-family:ui-monospace,Menlo,monospace}
`;

export function depoSahnesiKur(kap: HTMLElement, ayar: Ayar = {}): DepoSahnesi {
  if (!document.getElementById(STIL_ID)) {
    const st = document.createElement("style");
    st.id = STIL_ID;
    st.textContent = STIL;
    document.head.appendChild(st);
  }
  kap.classList.add("d3d-kap");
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
  etiketR.domElement.className = "d3d-etiket-kat";
  kap.appendChild(etiketR.domElement);
  const ipucu = document.createElement("div");
  ipucu.className = "d3d-ipucu";
  kap.appendChild(ipucu);

  const sahne = new THREE.Scene();
  const ARKA = 0x0e0f12;
  sahne.background = new THREE.Color(ARKA);
  sahne.fog = new THREE.Fog(ARKA, 50, 120);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const ortam = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  sahne.environment = ortam;
  (sahne as any).environmentIntensity = 0.35;
  const kamera = new THREE.PerspectiveCamera(40, w / h, 0.1, 400);
  const kontrol = new OrbitControls(kamera, renderer.domElement);
  kontrol.enableDamping = true;
  kontrol.dampingFactor = 0.08;
  kontrol.maxPolarAngle = THREE.MathUtils.degToRad(86);
  kontrol.minDistance = 2;
  kontrol.maxDistance = 80;
  kontrol.screenSpacePanning = false;
  kontrol.autoRotateSpeed = 0.55;
  kontrol.zoomToCursor = true;

  sahne.add(new THREE.HemisphereLight(0xdfe8ff, 0x16171c, 0.6));
  const gunes = new THREE.DirectionalLight(0xffffff, 1.4);
  gunes.position.set(12, 26, 14);
  gunes.castShadow = true;
  gunes.shadow.mapSize.set(2048, 2048);
  Object.assign(gunes.shadow.camera, { left: -18, right: 18, top: 14, bottom: -14, near: 5, far: 70 });
  gunes.shadow.bias = -0.0004;
  gunes.shadow.normalBias = 0.03;
  sahne.add(gunes);
  const dolgu = new THREE.DirectionalLight(0x9ab8ff, 0.35);
  dolgu.position.set(-16, 10, -18);
  sahne.add(dolgu);

  const { en: EN, boy: BOY } = SALON;
  const S = (color: number, metalness: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const mRaf = S(0x2d63b8, 0.6, 0.38);
  const mKiris = S(0xff7a1a, 0.4, 0.5);
  const mRafPasif = S(0x3a3e46, 0.4, 0.6);
  const mKirisPasif = S(0x4a4e56, 0.3, 0.6);
  const mPalet = S(0xa87a4a, 0.0, 0.9);
  const mDolap = S(0xd9dce1, 0.3, 0.45);
  const mCam = S(0x9fc0e8, 0.1, 0.1, { transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });

  // ---- zemin ve izgara ----
  const dis = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), S(0x121317, 0, 1));
  dis.rotation.x = -Math.PI / 2;
  dis.position.y = -0.02;
  dis.receiveShadow = true;
  sahne.add(dis);
  const zemin = new THREE.Mesh(new THREE.PlaneGeometry(EN, BOY), S(0x26282e, 0.15, 0.78));
  zemin.rotation.x = -Math.PI / 2;
  zemin.receiveShadow = true;
  sahne.add(zemin);
  {
    const ince: number[] = [];
    for (let x = 0; x <= EN; x++) ince.push(W(x), 0.003, Z(0), W(x), 0.003, Z(BOY));
    for (let z = 0; z <= BOY; z++) ince.push(W(0), 0.003, Z(z), W(EN), 0.003, Z(z));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(ince, 3));
    sahne.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x6f7a8c, transparent: true, opacity: 0.12 })));
  }
  const duzlem = (x: number, z: number, ww: number, dd: number, mat: THREE.Material, y = 0.006) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(ww, dd), mat);
    p.rotation.x = -Math.PI / 2;
    p.position.set(W(x), y, Z(z));
    sahne.add(p);
    return p;
  };
  const sari = new THREE.MeshBasicMaterial({ color: 0xf2c230 });
  const cerceve = (x: number, z: number, ww: number, dd: number, mat: THREE.Material, t = 0.07, y = 0.009) => {
    duzlem(x, z - dd / 2, ww, t, mat, y);
    duzlem(x, z + dd / 2, ww, t, mat, y);
    duzlem(x - ww / 2, z, t, dd, mat, y);
    duzlem(x + ww / 2, z, t, dd, mat, y);
  };
  const koridorMat = new THREE.MeshBasicMaterial({ color: 0x4d86e0, transparent: true, opacity: 0.1, depthWrite: false });
  for (const k of KORIDORLAR) {
    duzlem((k.x1 + k.x2) / 2, (k.z1 + k.z2) / 2, k.x2 - k.x1, k.z2 - k.z1, koridorMat);
  }

  // ---- duvarlar (cam, alcak) ve kapilar ----
  const DH = 1.1;
  const kenarMat = new THREE.MeshBasicMaterial({ color: 0x9cc4ff, transparent: true, opacity: 0.5 });
  const duvar = (x1: number, z1: number, x2: number, z2: number) => {
    const L = Math.hypot(x2 - x1, z2 - z1);
    if (L < 0.05) return;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(L, DH), mCam);
    p.position.set(W((x1 + x2) / 2), DH / 2, Z((z1 + z2) / 2));
    p.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    sahne.add(p);
    const e = new THREE.Mesh(new THREE.BoxGeometry(L, 0.025, 0.025), kenarMat);
    e.position.set(W((x1 + x2) / 2), DH, Z((z1 + z2) / 2));
    e.rotation.y = p.rotation.y;
    sahne.add(e);
  };
  duvar(0, 0, EN, 0);
  duvar(0, 0, 0, BOY);
  duvar(EN, 0, EN, BOY);
  {
    const kesik = [...KAPILAR].sort((a, b) => a.orta - b.orta);
    let x = 0;
    for (const k of kesik) {
      duvar(x, BOY, k.orta - k.genislik / 2, BOY);
      x = k.orta + k.genislik / 2;
    }
    duvar(x, BOY, EN, BOY);
  }
  const yesil = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.1, 0.5) });
  for (const k of KAPILAR) {
    const g = new THREE.Group();
    g.position.set(W(k.orta), 0, Z(BOY));
    for (const s of [-1, 1]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.6, 0.05), yesil).translateX((s * k.genislik) / 2).translateY(1.3));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(k.genislik + 0.05, 0.05, 0.05), yesil).translateY(2.6));
    const d = document.createElement("div");
    d.className = "d3d-kapi";
    d.textContent = k.ad;
    const o = new CSS2DObject(d);
    o.position.set(0, 2.95, 0);
    g.add(o);
    sahne.add(g);
  }

  // ---- alanlar: zemin boyasi, cerceve, karantina cit, numune dolabi ----
  type AlanKayit = { alan: Alan; et: HTMLDivElement; hit: THREE.Mesh; zeminMat: THREE.MeshBasicMaterial };
  const alanKayit = new Map<string, AlanKayit>();
  const hitler: THREE.Mesh[] = [];
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  for (const a of ALANLAR) {
    const renk = new THREE.Color(a.renk);
    const zeminMat = new THREE.MeshBasicMaterial({ color: renk, transparent: true, opacity: 0.1, depthWrite: false });
    duzlem(a.x, a.z, a.w, a.d, zeminMat, 0.007);
    cerceve(a.x, a.z, a.w, a.d, new THREE.MeshBasicMaterial({ color: renk }), 0.08);
    if (a.id === "KARANTINA") {
      // kirmizi-beyaz direkler ve serit
      const direk: THREE.BufferGeometry[] = [];
      const serit: THREE.BufferGeometry[] = [];
      const kose = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => [a.x + (sx * a.w) / 2, a.z + (sz * a.d) / 2]);
      for (let i = 0; i < 4; i++) {
        const [x1, z1] = kose[i], [x2, z2] = kose[(i + 1) % 4];
        const L = Math.hypot(x2 - x1, z2 - z1);
        const n = Math.max(1, Math.round(L / 1.2));
        for (let k = 0; k < n; k++) {
          const t = k / n;
          direk.push(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 8).translate(W(x1 + (x2 - x1) * t), 0.5, Z(z1 + (z2 - z1) * t)));
        }
        if (i === 2 && Math.abs(x2 - x1) > 0.1) continue; // on taraf acik (giris)
        const sg = new THREE.BoxGeometry(L, 0.06, 0.01);
        sg.rotateY(-Math.atan2(z2 - z1, x2 - x1));
        sg.translate(W((x1 + x2) / 2), 0.92, Z((z1 + z2) / 2));
        serit.push(sg);
      }
      const dm = new THREE.Mesh(mergeGeometries(direk)!, S(0xe9edf2, 0.2, 0.5));
      dm.castShadow = true;
      sahne.add(dm);
      sahne.add(new THREE.Mesh(mergeGeometries(serit)!, new THREE.MeshBasicMaterial({ color: 0xff3b3b })));
    }
    if (a.id === "NUMUNE") {
      const H = 1.9;
      const g = new THREE.Group();
      g.position.set(W(a.x), 0, Z(a.z));
      const yan = (x: number) => g.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, H, a.d), mDolap).translateX(x).translateY(H / 2));
      yan(-a.w / 2);
      yan(a.w / 2);
      g.add(new THREE.Mesh(new THREE.BoxGeometry(a.w, H, 0.03), mDolap).translateZ(-a.d / 2).translateY(H / 2));
      for (const y of [0.05, 0.5, 0.95, 1.4, H]) g.add(new THREE.Mesh(new THREE.BoxGeometry(a.w, 0.03, a.d), mDolap).translateY(y));
      const cam = new THREE.Mesh(new THREE.PlaneGeometry(a.w, H), mCam);
      cam.position.set(0, H / 2, a.d / 2);
      g.add(cam);
      g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
      sahne.add(g);
    }
    const hit = new THREE.Mesh(new THREE.BoxGeometry(a.w, a.id === "NUMUNE" ? 1.9 : 0.6, a.d), hitMat);
    hit.position.set(W(a.x), a.id === "NUMUNE" ? 0.95 : 0.3, Z(a.z));
    hit.userData.id = a.id;
    sahne.add(hit);
    hitler.push(hit);
    const et = document.createElement("div");
    et.className = "d3d-alan";
    et.style.borderColor = a.renk;
    et.innerHTML = `${esc(a.ad)}<small>${esc(a.alt)}</small>`;
    et.addEventListener("click", (e) => { e.stopPropagation(); tikla(a.id); });
    et.addEventListener("pointerenter", () => uzerine(a.id, null));
    et.addEventListener("pointerleave", () => uzerine(null, null));
    const eo = new CSS2DObject(et);
    eo.position.set(W(a.x), a.id === "NUMUNE" ? 2.3 : 1.35, Z(a.z - a.d / 2 + 0.2));
    sahne.add(eo);
    alanKayit.set(a.id, { alan: a, et, hit, zeminMat });
  }

  // ---- raflar ----
  const KAT_Y = (r: Raf) => Array.from({ length: r.kat }, (_, i) => 0.12 + i * 0.8);
  type RafKayit = { raf: Raf; aktif: THREE.Group; pasif: THREE.Group; et: HTMLDivElement; hit: THREE.Mesh; tanimli: boolean };
  const rafKayit = new Map<string, RafKayit>();
  const rafGrubu = (r: Raf, govde: THREE.Material, kiris: THREE.Material) => {
    const g = new THREE.Group();
    g.position.set(W(r.x), 0, Z(r.z));
    const H = 0.12 + r.kat * 0.8 + 0.3;
    const dikG: THREE.BufferGeometry[] = [], kirG: THREE.BufferGeometry[] = [];
    for (let i = 0; i <= r.goz; i++) {
      const x = -r.uzunluk / 2 + (i * r.uzunluk) / r.goz;
      for (const s of [-1, 1]) dikG.push(new THREE.BoxGeometry(0.07, H, 0.07).translate(x, H / 2, (s * r.derinlik) / 2));
      // yan caprazlar
      for (let y = 0.4; y < H - 0.2; y += 0.8) kirG.push(new THREE.BoxGeometry(0.02, 0.02, r.derinlik).translate(x, y, 0));
    }
    for (const y of KAT_Y(r)) {
      for (const s of [-1, 1]) kirG.push(new THREE.BoxGeometry(r.uzunluk, 0.09, 0.05).translate(0, y, (s * r.derinlik) / 2));
      kirG.push(new THREE.BoxGeometry(r.uzunluk, 0.015, r.derinlik).translate(0, y + 0.05, 0));
    }
    const a = new THREE.Mesh(mergeGeometries(dikG)!, govde);
    const b = new THREE.Mesh(mergeGeometries(kirG)!, kiris);
    a.castShadow = b.castShadow = true;
    a.receiveShadow = b.receiveShadow = true;
    g.add(a, b);
    return g;
  };
  for (const r of RAFLAR) {
    const aktif = rafGrubu(r, mRaf, mKiris);
    const pasif = rafGrubu(r, mRafPasif, mKirisPasif);
    aktif.visible = false;
    sahne.add(aktif, pasif);
    const H = 0.12 + r.kat * 0.8 + 0.3;
    const hit = new THREE.Mesh(new THREE.BoxGeometry(r.uzunluk + 0.1, H, r.derinlik + 0.2), hitMat);
    hit.position.set(W(r.x), H / 2, Z(r.z));
    hit.userData.id = r.kod;
    sahne.add(hit);
    hitler.push(hit);
    const et = document.createElement("div");
    et.className = "d3d-et pasif";
    et.textContent = r.etiket;
    et.addEventListener("click", (e) => { e.stopPropagation(); tikla(r.kod); });
    et.addEventListener("pointerenter", () => uzerine(r.kod, null));
    et.addEventListener("pointerleave", () => uzerine(null, null));
    const eo = new CSS2DObject(et);
    eo.position.set(W(r.x), H + 0.25, Z(r.z));
    sahne.add(eo);
    rafKayit.set(r.kod, { raf: r, aktif, pasif, et, hit, tanimli: false });
  }

  // ---- parcalar (her guncellemede yeniden cizilir; tek cizim cagrisi / tur) ----
  const bobinGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.3, 18).translate(0, 0.15, 0);
  const makaraGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.24, 20).rotateX(Math.PI / 2).translate(0, 0.19, 0);
  const numuneGeo = new THREE.BoxGeometry(0.16, 0.12, 0.22).translate(0, 0.06, 0);
  const paletGeo = new THREE.BoxGeometry(0.95, 0.12, 0.95).translate(0, 0.06, 0);
  const isaretGeo = new THREE.ConeGeometry(0.08, 0.2, 10).rotateX(Math.PI).translate(0, 0.1, 0);
  const parcaMat = S(0xffffff, 0.15, 0.55);
  const isaretMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
  const vurguMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  let cizimler: THREE.Object3D[] = [];
  let konum = new Map<string, THREE.Vector3>(); // barkod -> dunya konumu (vurgulama icin)
  let parcalarSon: SahneParca[] = [];
  let vurguIsaret: THREE.InstancedMesh | null = null;
  let vurgulananlar = new Set<string>();
  const icerik = new Map<string, SahneParca[]>(); // raf kodu / alan id -> parcalar

  function temizle() {
    for (const o of cizimler) {
      sahne.remove(o);
      (o as THREE.InstancedMesh).dispose?.();
    }
    cizimler = [];
  }
  function ornekle(geo: THREE.BufferGeometry, mat: THREE.Material, liste: { p: THREE.Vector3; renk: number; ry?: number }[]) {
    if (!liste.length) return;
    const im = new THREE.InstancedMesh(geo, mat, liste.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), yuk = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    liste.forEach((x, i) => {
      q.setFromAxisAngle(yuk, x.ry || 0);
      im.setMatrixAt(i, m4.compose(x.p, q, s1));
      im.setColorAt(i, c.set(x.renk));
    });
    im.castShadow = true;
    im.receiveShadow = true;
    sahne.add(im);
    cizimler.push(im);
  }
  const parcaRengi = (p: SahneParca) => {
    if (p.tip === "RM" || p.tip === "WIP") return malzemeRengi(p.malzemeKod);
    if (p.tip === "KR") return 0xff7b7b;
    if (p.tip === "NM") return 0xc9b6ff;
    return 0xeae6dc; // mamul makara
  };
  function ciz() {
    temizle();
    konum = new Map();
    const bobin: { p: THREE.Vector3; renk: number }[] = [];
    const makara: { p: THREE.Vector3; renk: number; ry?: number }[] = [];
    const numune: { p: THREE.Vector3; renk: number }[] = [];
    const palet: { p: THREE.Vector3; renk: number }[] = [];
    const isaret: { p: THREE.Vector3; renk: number }[] = [];
    const koy = (p: SahneParca, v: THREE.Vector3, ry = 0) => {
      konum.set(p.barkod, v.clone());
      if (p.tip === "NM") numune.push({ p: v, renk: parcaRengi(p) });
      else if (p.tip === "RM" || p.tip === "WIP") bobin.push({ p: v, renk: parcaRengi(p) });
      else makara.push({ p: v, renk: parcaRengi(p), ry });
      if (p.bloke) isaret.push({ p: v.clone().add(new THREE.Vector3(0, 0.45, 0)), renk: 0xff3b3b });
    };
    // raflar: goz basina 3 parca yan yana, 2 sira derin; tasarsa sayilir
    for (const [kod, k] of rafKayit) {
      const liste = icerik.get(kod) || [];
      const r = k.raf;
      const yerler: THREE.Vector3[] = [];
      for (const y of KAT_Y(r)) for (let gz = 0; gz < r.goz; gz++) for (const dz of [0.22, -0.22]) for (let i = 0; i < 3; i++) {
        const x = -r.uzunluk / 2 + (gz + (i + 0.5) / 3) * (r.uzunluk / r.goz);
        yerler.push(new THREE.Vector3(W(r.x) + x, y + 0.06, Z(r.z) + dz));
      }
      // once on sira dolar: siralamayi kat > goz > on/arka > yan yana yerine kat > on sira
      yerler.sort((a, b) => a.y - b.y || (b.z - Z(r.z)) - (a.z - Z(r.z)) || a.x - b.x);
      liste.forEach((p, i) => { if (i < yerler.length) koy(p, yerler[i]); });
    }
    // alanlar: paletler (2 x 2 parca), sigmazsa ust uste
    for (const [id, a] of alanKayit) {
      const liste = icerik.get(id) || [];
      if (id === "NUMUNE") {
        const al = a.alan;
        liste.forEach((p, i) => {
          const kat = Math.floor(i / 12) % 4, s = i % 12;
          koy(p, new THREE.Vector3(W(al.x - al.w / 2 + 0.2 + s * ((al.w - 0.4) / 11)), [0.07, 0.52, 0.97, 1.42][kat], Z(al.z)));
        });
        continue;
      }
      const al = a.alan;
      const sutun = Math.max(1, Math.floor((al.w - 0.3) / 1.1)), satir = Math.max(1, Math.floor((al.d - 0.3) / 1.1));
      const paletSayisi = Math.ceil(liste.length / 4);
      for (let pi = 0; pi < paletSayisi; pi++) {
        const kat = Math.floor(pi / (sutun * satir));
        const s = pi % (sutun * satir);
        const px = al.x - ((sutun - 1) * 1.1) / 2 + (s % sutun) * 1.1;
        const pz = al.z - ((satir - 1) * 1.1) / 2 + Math.floor(s / sutun) * 1.1;
        const taban = kat * 0.55;
        palet.push({ p: new THREE.Vector3(W(px), taban, Z(pz)), renk: 0xffffff });
        for (let j = 0; j < 4; j++) {
          const p = liste[pi * 4 + j];
          if (!p) break;
          const ox = j % 2 ? 0.22 : -0.22, oz = j < 2 ? -0.22 : 0.22;
          koy(p, new THREE.Vector3(W(px) + ox, taban + 0.12, Z(pz) + oz), Math.PI / 2);
        }
      }
    }
    ornekle(bobinGeo, parcaMat, bobin);
    ornekle(makaraGeo, parcaMat, makara);
    ornekle(numuneGeo, parcaMat, numune);
    ornekle(paletGeo, mPalet, palet);
    ornekle(isaretGeo, isaretMat, isaret);
    vurguCiz();
  }
  function vurguCiz() {
    if (vurguIsaret) {
      sahne.remove(vurguIsaret);
      vurguIsaret.dispose();
      vurguIsaret = null;
    }
    const v = [...vurgulananlar].map((b) => konum.get(b)).filter(Boolean) as THREE.Vector3[];
    if (v.length) {
      vurguIsaret = new THREE.InstancedMesh(isaretGeo, vurguMat, v.length);
      sahne.add(vurguIsaret);
      vurguIsaretleri = v;
    } else vurguIsaretleri = [];
    // etiketler
    const yerler = new Set(parcalarSon.filter((p) => vurgulananlar.has(p.barkod)).map((p) => yerId(p)));
    for (const [kod, k] of rafKayit) k.et.classList.toggle("vurgu", yerler.has(kod));
    for (const [id, k] of alanKayit) k.et.classList.toggle("vurgu", yerler.has(id));
  }
  let vurguIsaretleri: THREE.Vector3[] = [];
  const yerId = (p: SahneParca) => (p.bolge === "RAF" && p.rafKod ? p.rafKod : p.bolge);

  // ---- etiketler ----
  const toplamYazi = (liste: SahneParca[]) => {
    const m = new Map<string, number>();
    for (const p of liste) m.set(p.olcuBirimi, (m.get(p.olcuBirimi) || 0) + Number(p.miktar));
    return [...m.entries()].map(([b, x]) => `${sayiTr(x)} ${b}`).join(" + ");
  };
  function etiketleriCiz() {
    for (const [kod, k] of rafKayit) {
      const liste = icerik.get(kod) || [];
      // Kullanilamaz karari verilmis ama fiziksel olarak hala bu rafta duran parcalar (karantina alanina tasinmali)
      const tasinmali = parcalarSon.filter((p) => p.tasinmali && p.yer === `DEPO:${kod}`).length;
      if (!k.tanimli) {
        k.et.className = "d3d-et pasif" + (secili === kod ? " secili" : "");
        k.et.innerHTML = `${esc(k.raf.etiket)} <span class="sy">tanımsız</span>`;
        continue;
      }
      const dolu = liste.length > 0;
      const bloke = liste.some((p) => p.bloke);
      const renk = bloke ? DEPO_RENK.bloke : dolu ? DEPO_RENK.kullanilabilir : "#8a9099";
      k.et.className = "d3d-et" + (secili === kod ? " secili" : "") + (vurgulananYerler().has(kod) ? " vurgu" : "");
      k.et.innerHTML = `<i style="color:${renk}"></i><b>${esc(k.raf.etiket)}</b><span class="sy">${dolu ? `${liste.length} parça` : "boş"}</span>${tasinmali ? `<span class="uy">⚠ ${tasinmali} taşınmalı</span>` : ""}`;
    }
    for (const [id, k] of alanKayit) {
      const liste = icerik.get(id) || [];
      const tas = liste.filter((p) => p.tasinmali).length;
      k.et.className = "d3d-alan" + (secili === id ? " secili" : "") + (vurgulananYerler().has(id) ? " vurgu" : "");
      k.et.innerHTML = `${esc(k.alan.ad)} · <b>${liste.length}</b><small>${liste.length ? esc(toplamYazi(liste)) : esc(k.alan.alt)}${tas ? ` · <span style="color:#ffab2e">${tas} taşınmalı</span>` : ""}</small>`;
      k.zeminMat.opacity = liste.length ? 0.16 : 0.07;
    }
  }
  const vurgulananYerler = () => new Set(parcalarSon.filter((p) => vurgulananlar.has(p.barkod)).map((p) => yerId(p)));

  // ---- ipucu ----
  const ipucuIcerik = (id: string) => {
    const liste = icerik.get(id) || [];
    const r = rafKayit.get(id);
    const a = alanKayit.get(id);
    const baslik = r ? `<span class="kod">${esc(r.raf.kod)}</span>` : `<b>${esc(a?.alan.ad)}</b>`;
    if (r && !r.tanimli) return `${baslik}<div class="alt" style="margin-top:4px">Örnek planda var, sistemde tanımlı değil. Tanımlar → Depo yerleri'nden bu kodla eklenince kullanılır.</div>`;
    if (!liste.length) return `${baslik}<div class="alt" style="margin-top:4px">Boş</div>`;
    const satirlar = liste.slice(0, 6).map((p) => `<div class="sat"><span>${esc(p.barkod)}</span><span>${sayiTr(p.miktar)} ${esc(p.olcuBirimi)}</span></div>`).join("");
    return `${baslik}<div class="alt">${liste.length} parça · ${esc(toplamYazi(liste))}</div><div style="margin-top:6px">${satirlar}</div>${liste.length > 6 ? `<div class="alt">… ve ${liste.length - 6} parça daha</div>` : ""}<div class="alt" style="margin-top:6px;opacity:.75">Ayrıntı için tıklayın</div>`;
  };
  let ustte: string | null = null;
  let secili: string | null = null;
  const merkez = (id: string) => {
    const r = rafKayit.get(id)?.raf;
    if (r) return new THREE.Vector3(W(r.x), 2.2, Z(r.z));
    const a = alanKayit.get(id)?.alan;
    return a ? new THREE.Vector3(W(a.x), 1.2, Z(a.z)) : new THREE.Vector3();
  };
  const uzerine = (id: string | null, e: PointerEvent | null) => {
    ustte = id;
    renderer.domElement.style.cursor = id ? "pointer" : "grab";
    if (!id) {
      ipucu.classList.remove("acik");
      return;
    }
    ipucu.innerHTML = ipucuIcerik(id);
    ipucu.classList.add("acik");
    const r = kap.getBoundingClientRect();
    let px: number, py: number;
    if (e) {
      px = e.clientX - r.left + 16;
      py = e.clientY - r.top + 16;
    } else {
      const v = merkez(id).project(kamera);
      px = ((v.x + 1) / 2) * r.width + 18;
      py = ((1 - v.y) / 2) * r.height - 10;
    }
    const iw = ipucu.offsetWidth || 220, ih = ipucu.offsetHeight || 140;
    if (px + iw > r.width - 8) px -= iw + 32;
    if (py + ih > r.height - 8) py -= ih + 32;
    ipucu.style.left = `${Math.max(8, px)}px`;
    ipucu.style.top = `${Math.max(8, py)}px`;
  };

  // secim cercevesi
  const secimMat = new THREE.LineBasicMaterial({ color: 0xff3b44, transparent: true });
  const secimKutu = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), secimMat);
  secimKutu.visible = false;
  sahne.add(secimKutu);
  function secimYap(id: string | null, bildir: boolean) {
    const once = secili;
    secili = id;
    etiketleriCiz();
    const r = id ? rafKayit.get(id)?.raf : undefined;
    const a = id ? alanKayit.get(id)?.alan : undefined;
    if (r) {
      const H = 0.12 + r.kat * 0.8 + 0.3;
      secimKutu.scale.set(r.uzunluk + 0.3, H + 0.1, r.derinlik + 0.3);
      secimKutu.position.set(W(r.x), H / 2, Z(r.z));
      secimKutu.visible = true;
      odaklan(new THREE.Vector3(W(r.x), 1, Z(r.z)));
    } else if (a) {
      const H = a.id === "NUMUNE" ? 2 : 0.8;
      secimKutu.scale.set(a.w + 0.2, H, a.d + 0.2);
      secimKutu.position.set(W(a.x), H / 2, Z(a.z));
      secimKutu.visible = true;
      odaklan(new THREE.Vector3(W(a.x), 0.5, Z(a.z)));
    } else secimKutu.visible = false;
    if (bildir && once !== id) ayar.secince?.(id);
  }
  function tikla(id: string) {
    secimYap(id, true);
  }

  const ray = new THREE.Raycaster();
  const fare = new THREE.Vector2();
  const neyinUstunde = (e: PointerEvent): string | null => {
    const r = renderer.domElement.getBoundingClientRect();
    fare.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(fare, kamera);
    const x = ray.intersectObjects(hitler, false)[0];
    return x ? (x.object.userData.id as string) : null;
  };
  let basla: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => { basla = { x: e.clientX, y: e.clientY }; };
  const onMove = (e: PointerEvent) => {
    if (e.buttons) { ipucu.classList.remove("acik"); return; }
    uzerine(neyinUstunde(e), e);
  };
  const onUp = (e: PointerEvent) => {
    if (!basla) return;
    const kaydi = Math.hypot(e.clientX - basla.x, e.clientY - basla.y) > 6;
    basla = null;
    if (kaydi) return;
    const id = neyinUstunde(e);
    if (id) tikla(id);
    else secimYap(null, true);
  };
  const onLeave = () => uzerine(null, null);
  const el = renderer.domElement;
  el.style.cursor = "grab";
  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointerleave", onLeave);

  // ---- kamera ----
  type Gecis = { p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; bas: number; sure: number };
  let gecis: Gecis | null = null;
  const ucus = (p: THREE.Vector3, t: THREE.Vector3, sure = 1100) => {
    gecis = { p0: kamera.position.clone(), t0: kontrol.target.clone(), p1: p, t1: t, bas: performance.now(), sure };
  };
  kontrol.addEventListener("start", () => { gecis = null; });
  const KAMERA = (ad: DepoKamera): [THREE.Vector3, THREE.Vector3] => {
    const a = kamera.aspect;
    const dar = a < 1 ? Math.min(2.2, 1.25 / a) : 1;
    switch (ad) {
      case "ustten": {
        const yarim = THREE.MathUtils.degToRad(kamera.fov / 2);
        const d = Math.max((BOY / 2 + 1) / Math.tan(yarim), (EN / 2 + 1) / (Math.tan(yarim) * a));
        return [new THREE.Vector3(0, d, d * 0.02), new THREE.Vector3(0, 0, 0)];
      }
      case "giris":
        return [new THREE.Vector3(W(3.6), 2.6, Z(BOY + 3)), new THREE.Vector3(W(9), 0.8, Z(7))];
      case "koridor":
        return [new THREE.Vector3(W(6.5), 2.0, Z(4.4)), new THREE.Vector3(W(18), 0.9, Z(4.4))];
      default:
        return [new THREE.Vector3(-4 * dar, 15 * dar, 19 * dar), new THREE.Vector3(0.5, 0, 0.5)];
    }
  };
  const odaklan = (t: THREE.Vector3) => {
    const yon = kamera.position.clone().sub(kontrol.target);
    yon.setLength(THREE.MathUtils.clamp(yon.length(), 6, 11));
    if (yon.y < 2.8) yon.y = 2.8;
    ucus(t.clone().add(yon), t, 900);
  };
  {
    const [p, t] = KAMERA("genel");
    kamera.position.copy(p).multiplyScalar(1.3);
    kontrol.target.copy(t);
    ucus(p, t, 1600);
  }

  const ro = new ResizeObserver(() => {
    ({ w, h } = boyut());
    kamera.aspect = w / h;
    kamera.updateProjectionMatrix();
    renderer.setSize(w, h);
    etiketR.setSize(w, h);
  });
  ro.observe(kap);

  // ---- dongu ----
  const saat = new THREE.Clock();
  let raf = 0;
  const kolay = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), tmp = new THREE.Vector3();
  const dongu = () => {
    raf = requestAnimationFrame(dongu);
    const t = saat.getElapsedTime();
    if (gecis) {
      const x = Math.min((performance.now() - gecis.bas) / gecis.sure, 1);
      const e = kolay(x);
      kamera.position.lerpVectors(gecis.p0, gecis.p1, e);
      kontrol.target.lerpVectors(gecis.t0, gecis.t1, e);
      if (x >= 1) gecis = null;
    }
    const tg = kontrol.target;
    tg.x = THREE.MathUtils.clamp(tg.x, -EN / 2 - 4, EN / 2 + 4);
    tg.z = THREE.MathUtils.clamp(tg.z, -BOY / 2 - 4, BOY / 2 + 4);
    tg.y = THREE.MathUtils.clamp(tg.y, 0, 3);
    kontrol.update();
    if (vurguIsaret) {
      const zipla = 0.42 + 0.12 * Math.abs(Math.sin(t * 4));
      vurguIsaretleri.forEach((v, i) => vurguIsaret!.setMatrixAt(i, m4.compose(tmp.copy(v).setY(v.y + zipla), q0, s1)));
      vurguIsaret.instanceMatrix.needsUpdate = true;
    }
    if (secimKutu.visible) secimMat.opacity = 0.6 + 0.4 * Math.sin(t * 4);
    renderer.render(sahne, kamera);
    etiketR.render(sahne, kamera);
  };
  dongu();

  return {
    veriGuncelle(parcalar, tanimliRaflar) {
      parcalarSon = parcalar;
      const tanimli = new Set(tanimliRaflar);
      for (const [kod, k] of rafKayit) {
        k.tanimli = tanimli.has(kod);
        k.aktif.visible = k.tanimli;
        k.pasif.visible = !k.tanimli;
      }
      icerik.clear();
      for (const p of parcalar) {
        const id = yerId(p);
        if (p.bolge === "RAF" && !rafKayit.has(id)) continue; // planda yeri olmayan raf: sayfada ayrica listelenir
        if (!icerik.has(id)) icerik.set(id, []);
        icerik.get(id)!.push(p);
      }
      ciz();
      etiketleriCiz();
      if (ustte && ipucu.classList.contains("acik")) ipucu.innerHTML = ipucuIcerik(ustte);
    },
    sec(id) {
      if (id === secili) return;
      secimYap(id, false);
    },
    vurgula(barkodlar) {
      vurgulananlar = new Set(barkodlar);
      vurguCiz();
      etiketleriCiz();
    },
    kamera(ad) {
      const [p, t] = KAMERA(ad);
      ucus(p, t);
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
      temizle();
      const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
      sahne.traverse((o) => {
        const me = o as THREE.Mesh;
        if (me.geometry) geos.add(me.geometry);
        if (me.material) (Array.isArray(me.material) ? me.material : [me.material]).forEach((x) => mats.add(x));
      });
      [bobinGeo, makaraGeo, numuneGeo, paletGeo, isaretGeo].forEach((g) => geos.add(g));
      [parcaMat, isaretMat, vurguMat, mPalet].forEach((m) => mats.add(m));
      geos.forEach((g) => g.dispose());
      mats.forEach((x) => x.dispose());
      ortam.dispose();
      pmrem.dispose();
      renderer.dispose();
      kap.replaceChildren();
      kap.classList.remove("d3d-kap");
    },
  };
}
