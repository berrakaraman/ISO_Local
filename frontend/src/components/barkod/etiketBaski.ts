// Etiketi tarayicidan basar (Plan A): etiket 100 x 50 mm'lik bir sayfa olarak hazirlanir ve
// yazdirma penceresi acilir. Kiosk'ta Chrome --kiosk-printing ile acilinca pencere cikmadan basar.
// Olculer mm ile verilir, bu yuzden 203 ya da 300 DPI fark etmez.
// Barkod ve QR'in modul (en ince cubuk/kare) genisligi 203 DPI yazicinin tam nokta katina yuvarlanir;
// boylece cubuklar yazicida esit kalinlikta cikar ve okuyucu rahat okur.
import qrcode from "@/lib/qrcode.js";
import { code128 } from "@/lib/code128";

export type BaskiTipi = "tam" | "qr" | "barkod";

export type EtiketIcerik = {
  barkod: string;
  baslik: string;
  vurgulu?: boolean; // KARANTINA: siyah bant uzerine beyaz yazi
  satirlar: string[];
  qrAdresi: string;
};

const GENISLIK = 100; // mm
const YUKSEKLIK = 50; // mm
const NOKTA = 25.4 / 203; // 203 DPI yazicida bir noktanin boyu (mm), ~0,125

const kac = (s: string) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const mm = (x: number) => `${x.toFixed(3)}mm`;

// Modul genisligi: verilen alana sigan en buyuk tam nokta sayisi (en fazla enCok nokta)
function modul(alanMm: number, modulSayisi: number, enCok: number): number {
  const k = Math.min(enCok, Math.floor(alanMm / (modulSayisi * NOKTA)));
  return k >= 1 ? k * NOKTA : alanMm / modulSayisi; // cok uzun barkodda tam nokta tutmaz, alana yayilir
}

// Code 128 (sessiz bolge dahil). Genisligi ve SVG'yi dondurur.
function barkodSvg(deger: string, yukseklikMm: number, alanMm: number, enCokNokta: number) {
  const { cubuklar, genislik } = code128(deger);
  const g = genislik * modul(alanMm, genislik, enCokNokta);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${genislik} 1" preserveAspectRatio="none" shape-rendering="crispEdges" ` +
    `style="display:block;width:${mm(g)};height:${mm(yukseklikMm)}">` +
    `<rect width="${genislik}" height="1" fill="#fff"/>` +
    cubuklar.map(([x, w]) => `<rect x="${x}" width="${w}" height="1" fill="#000"/>`).join("") +
    `</svg>`;
  return { svg, genislik: g };
}

// QR (2 modul sessiz bolge dahil; etiketin beyaz kenari da sessiz bolgeye eklenir)
function qrSvg(deger: string, alanMm: number) {
  const q = qrcode(0, "M");
  q.addData(deger);
  q.make();
  const n = q.getModuleCount();
  const boyut = (n + 4) * modul(alanMm, n + 4, 16);
  let yol = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) yol += `M${c + 2},${r + 2}h1v1h-1z`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges" ` +
    `style="display:block;width:${mm(boyut)};height:${mm(boyut)}">` +
    `<rect width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${yol}" fill="#000"/></svg>`;
  return { svg, boyut };
}

const kutu = (sol: number, ust: number, ic: string, ek = "") =>
  `<div style="position:absolute;left:${mm(sol)};top:${mm(ust)};${ek}">${ic}</div>`;

// 1) Tam etiket: baslik, numara, bilgi satirlari, sagda QR, altta Code 128
function tamEtiket(e: EtiketIcerik): string {
  const kenar = 4;
  let govde = "";
  if (e.vurgulu) {
    govde +=
      `<div style="position:absolute;left:0;top:0;width:${mm(GENISLIK)};height:9mm;background:#000;color:#fff;` +
      `font-size:6mm;font-weight:700;line-height:9mm;padding-left:${mm(kenar)};box-sizing:border-box;letter-spacing:0.3mm">${kac(e.baslik)}</div>`;
  } else if (e.baslik) {
    // Uzun adlar tek satira sigsin diye yazi kuculur (Arial kalin: harf basina ~0,6 em), en az 2,8 mm
    const boy = Math.max(2.8, Math.min(4.2, (GENISLIK - 2 * kenar) / (e.baslik.length * 0.6)));
    govde += kutu(kenar, 3, kac(e.baslik), `width:${mm(GENISLIK - 2 * kenar)};font-size:${mm(boy)};line-height:4.6mm;font-weight:700;` + TEK_SATIR);
  }
  const ust = e.vurgulu ? 10.5 : e.baslik ? 8.5 : 3.5;

  const qr = qrSvg(e.qrAdresi, 23);
  govde += kutu(GENISLIK - kenar - qr.boyut, ust, qr.svg);

  const yaziGenisligi = GENISLIK - 2 * kenar - qr.boyut - 2;
  govde += kutu(kenar, ust, kac(e.barkod), `width:${mm(yaziGenisligi)};font-size:3.4mm;font-weight:700;font-family:'Courier New',monospace;` + TEK_SATIR);
  e.satirlar.slice(0, 5).forEach((s, i) => {
    govde += kutu(kenar, ust + 5 + i * 3.7, kac(s), `width:${mm(yaziGenisligi)};font-size:2.9mm;line-height:3.7mm;` + TEK_SATIR);
  });

  const b = barkodSvg(e.barkod, 11, GENISLIK - 2 * kenar, 4);
  govde += kutu(kenar, 36, b.svg);
  return govde;
}

// 2) Sadece QR: ortada buyuk QR, altinda numara
function sadeceQr(e: EtiketIcerik): string {
  const qr = qrSvg(e.qrAdresi, 40);
  const ust = 1.5;
  return (
    kutu((GENISLIK - qr.boyut) / 2, ust, qr.svg) +
    kutu(0, ust + qr.boyut + 0.8, kac(e.barkod), `width:${mm(GENISLIK)};text-align:center;font-size:4mm;font-weight:700;font-family:'Courier New',monospace`)
  );
}

// 3) Sadece barkod: etiketi enine kaplayan Code 128, altinda numara
function sadeceBarkod(e: EtiketIcerik): string {
  const b = barkodSvg(e.barkod, 30, GENISLIK - 6, 6);
  return (
    kutu((GENISLIK - b.genislik) / 2, 5, b.svg) +
    kutu(0, 37, kac(e.barkod), `width:${mm(GENISLIK)};text-align:center;font-size:6mm;font-weight:700;font-family:'Courier New',monospace`)
  );
}

const TEK_SATIR = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";

export function etiketSayfasi(tip: BaskiTipi, e: EtiketIcerik): string {
  const govde = tip === "qr" ? sadeceQr(e) : tip === "barkod" ? sadeceBarkod(e) : tamEtiket(e);
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${kac(e.barkod)}</title><style>
@page { size: ${GENISLIK}mm ${YUKSEKLIK}mm; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.etiket { position: relative; width: ${GENISLIK}mm; height: ${YUKSEKLIK - 0.2}mm; overflow: hidden; color: #000;
  font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body><div class="etiket">${govde}</div></body></html>`;
}

// Etiketi gorunmeyen bir cerceveye yazar ve yazdirma penceresini acar.
// Ana sayfanin stilleri (menu, renkler) baskiya karismaz.
export function etiketiYazdir(tip: BaskiTipi, e: EtiketIcerik) {
  const cerceve = document.createElement("iframe");
  cerceve.setAttribute("aria-hidden", "true");
  Object.assign(cerceve.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0", visibility: "hidden" });
  document.body.appendChild(cerceve);

  const pencere = cerceve.contentWindow;
  const belge = cerceve.contentDocument;
  if (!pencere || !belge) {
    cerceve.remove();
    throw new Error("Yazdırma sayfası açılamadı");
  }
  belge.open();
  belge.write(etiketSayfasi(tip, e));
  belge.close();

  let kaldirildi = false;
  const kaldir = () => {
    if (kaldirildi) return;
    kaldirildi = true;
    cerceve.remove();
  };
  pencere.addEventListener("afterprint", () => setTimeout(kaldir, 100));
  setTimeout(() => {
    pencere.focus();
    pencere.print();
    setTimeout(kaldir, 60_000); // afterprint gelmezse (bazi tarayicilar) bir dakika sonra temizle
  }, 200);
}
