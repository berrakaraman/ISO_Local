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
  // Raf, makine, olcum aleti: uzaktan okunsun diye kod buyuk yazilir. ustYazi en ustte kucuk (vurgulu ise siyah bantta)
  buyukKod?: string;
  ustYazi?: string;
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

// 1b) Buyuk kodlu etiket (raf, makine, olcum aleti): ustte tur, ortada kocaman kod, alti bilgi, sagda QR, altta Code 128
function kodEtiketi(e: EtiketIcerik): string {
  const kenar = 4;
  let govde = "";
  if (e.vurgulu) {
    govde +=
      `<div style="position:absolute;left:0;top:0;width:${mm(GENISLIK)};height:7mm;background:#000;color:#fff;` +
      `font-size:4.4mm;font-weight:700;line-height:7mm;padding-left:${mm(kenar)};box-sizing:border-box;letter-spacing:0.4mm">${kac(e.ustYazi || "")}</div>`;
  } else if (e.ustYazi) {
    govde += kutu(kenar, 2.5, kac(e.ustYazi), "font-size:3.4mm;font-weight:700;letter-spacing:0.6mm;");
  }
  const ust = e.vurgulu ? 8.5 : 7.5;
  const qr = qrSvg(e.qrAdresi, 23);
  govde += kutu(GENISLIK - kenar - qr.boyut, ust, qr.svg);
  const alan = GENISLIK - 2 * kenar - qr.boyut - 2;
  const kod = e.buyukKod || e.barkod;
  // Kalin harf ~0,62 em: kod alana sigacak en buyuk boy (en fazla 13 mm)
  const boy = Math.max(5, Math.min(13, alan / (kod.length * 0.62)));
  govde += kutu(kenar, ust, kac(kod), `width:${mm(alan)};font-size:${mm(boy)};line-height:${mm(boy * 1.05)};font-weight:700;` + TEK_SATIR);
  e.satirlar.slice(0, 2).forEach((x, i) => {
    govde += kutu(kenar, ust + boy * 1.05 + 1 + i * 3.9, kac(x), `width:${mm(alan)};font-size:3.1mm;line-height:3.9mm;` + TEK_SATIR);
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

const etiketGovdesi = (tip: BaskiTipi, e: EtiketIcerik) =>
  tip === "qr" ? sadeceQr(e) : tip === "barkod" ? sadeceBarkod(e) : e.buyukKod ? kodEtiketi(e) : tamEtiket(e);

// Bir ya da birden fazla etiket: her biri ayri 100 x 50 mm sayfa (tek baski isinde)
function sayfaHtml(baslik: string, govdeler: string[]): string {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${kac(baslik)}</title><style>
@page { size: ${GENISLIK}mm ${YUKSEKLIK}mm; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.etiket { position: relative; width: ${GENISLIK}mm; height: ${YUKSEKLIK - 0.2}mm; overflow: hidden; color: #000;
  font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact;
  break-after: page; page-break-after: always; }
.etiket:last-child { break-after: auto; page-break-after: auto; }
</style></head><body>${govdeler.map((g) => `<div class="etiket">${g}</div>`).join("")}</body></html>`;
}

export function etiketSayfasi(tip: BaskiTipi, e: EtiketIcerik): string {
  return sayfaHtml(e.barkod, [etiketGovdesi(tip, e)]);
}

// Toplu baski (Depo Paket 1): mal kabulde palet ve paket etiketleri tek seferde
export function etiketleriYazdir(tip: BaskiTipi, liste: EtiketIcerik[]) {
  if (!liste.length) return;
  sayfayiYazdir(sayfaHtml(`${liste.length} etiket`, liste.map((e) => etiketGovdesi(tip, e))));
}

// Etiketi gorunmeyen bir cerceveye yazar ve yazdirma penceresini acar.
// Ana sayfanin stilleri (menu, renkler) baskiya karismaz.
export function etiketiYazdir(tip: BaskiTipi, e: EtiketIcerik) {
  sayfayiYazdir(etiketSayfasi(tip, e));
}

function sayfayiYazdir(html: string) {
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
  belge.write(html);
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

// ---- Personel karti (100 x 50 mm, ayni rulo) ----
// Ust: "PERSONEL KARTI" ve firma; orta: ad soyad, sicil ve yetkiler; alt: Code 128 (kart kodu) ve kod yazisi.
// Birden fazla kart tek baski isinde, her biri ayri etikete basilir.
export type PersonelKarti = { kod: string; adSoyad: string; sicilNo: string; yetkiler: string; firma?: string };

function personelKarti(k: PersonelKarti): string {
  const kenar = 4;
  const b = barkodSvg(k.kod, 17, GENISLIK - 2 * kenar, 4);
  return (
    kutu(kenar, 3, "PERSONEL KARTI", "font-size:2.6mm;font-weight:700;letter-spacing:0.6mm;") +
    (k.firma ? kutu(GENISLIK / 2, 3, kac(k.firma), `width:${mm(GENISLIK / 2 - kenar)};text-align:right;font-size:2.6mm;` + TEK_SATIR) : "") +
    kutu(kenar, 7.5, kac(k.adSoyad), `width:${mm(GENISLIK - 2 * kenar)};font-size:6.2mm;line-height:7.5mm;font-weight:700;` + TEK_SATIR) +
    kutu(kenar, 15.5, kac(`Sicil ${k.sicilNo}${k.yetkiler ? ` · ${k.yetkiler}` : ""}`), `width:${mm(GENISLIK - 2 * kenar)};font-size:3.2mm;` + TEK_SATIR) +
    kutu((GENISLIK - b.genislik) / 2, 21.5, b.svg) +
    kutu(0, 39.5, kac(k.kod), `width:${mm(GENISLIK)};text-align:center;font-size:4.2mm;font-weight:700;letter-spacing:0.4mm;font-family:'Courier New',monospace`)
  );
}

export function personelKartlariSayfasi(kartlar: PersonelKarti[]): string {
  const govde = kartlar.map((k) => `<div class="etiket">${personelKarti(k)}</div>`).join("");
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Personel kartları</title><style>
@page { size: ${GENISLIK}mm ${YUKSEKLIK}mm; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.etiket { position: relative; width: ${GENISLIK}mm; height: ${YUKSEKLIK - 0.2}mm; overflow: hidden; color: #000;
  font-family: Arial, Helvetica, sans-serif; break-after: page; page-break-after: always;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.etiket:last-child { break-after: auto; page-break-after: auto; }
</style></head><body>${govde}</body></html>`;
}

export function personelKartlariniYazdir(kartlar: PersonelKarti[]) {
  if (!kartlar.length) throw new Error("Basılacak kart yok");
  sayfayiYazdir(personelKartlariSayfasi(kartlar));
}

// ---- Sevkiyat ceki listesi (A4): irsaliyeye eklenir. Her parcanin barkodu, urunu, lotu ve boyu. ----
export type CekiListesi = {
  firma: string;
  no: string;
  musteri: string;
  irsaliyeNo: string | null;
  siparisNo: string | null;
  tarih: string;
  durum: string;
  satirlar: { barkod: string; urun: string; lot: string; miktar: string }[];
  toplam: string;
};

export function cekiListesiniYazdir(c: CekiListesi) {
  const b = barkodSvg(c.no, 12, 70, 4);
  const satirlar = c.satirlar
    .map(
      (x, i) =>
        `<tr><td>${i + 1}</td><td class="m">${kac(x.barkod)}</td><td>${kac(x.urun)}</td><td class="m">${kac(x.lot)}</td><td class="s">${kac(x.miktar)}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Çeki listesi ${kac(c.no)}</title><style>
@page { size: A4; margin: 14mm; }
body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 10pt; margin: 0; }
.ust { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 0.6mm solid #000; padding-bottom: 4mm; }
h1 { font-size: 18pt; margin: 0 0 1mm 0; }
.bilgi { margin-top: 4mm; display: grid; grid-template-columns: 1fr 1fr; gap: 1.5mm 8mm; }
.bilgi b { display: inline-block; min-width: 26mm; }
table { width: 100%; border-collapse: collapse; margin-top: 6mm; }
th, td { border-bottom: 0.2mm solid #999; padding: 1.6mm 1.5mm; text-align: left; }
th { font-size: 8.5pt; text-transform: uppercase; border-bottom: 0.4mm solid #000; }
td.m { font-family: 'Courier New', monospace; font-weight: 700; }
td.s, th.s { text-align: right; }
tfoot td { border-bottom: 0; border-top: 0.4mm solid #000; font-weight: 700; }
.imza { margin-top: 16mm; display: grid; grid-template-columns: 1fr 1fr; gap: 20mm; }
.imza div { border-top: 0.2mm solid #000; padding-top: 1.5mm; font-size: 9pt; }
</style></head><body>
<div class="ust"><div><div style="font-size:9pt">${kac(c.firma)}</div><h1>ÇEKİ LİSTESİ</h1><div style="font-family:'Courier New',monospace;font-weight:700;font-size:12pt">${kac(c.no)}</div></div><div>${b.svg}</div></div>
<div class="bilgi">
  <div><b>Müşteri</b> ${kac(c.musteri)}</div><div><b>Tarih</b> ${kac(c.tarih)}</div>
  <div><b>İrsaliye no</b> ${kac(c.irsaliyeNo || "-")}</div><div><b>Sipariş no</b> ${kac(c.siparisNo || "-")}</div>
  <div><b>Durum</b> ${kac(c.durum)}</div><div><b>Parça</b> ${c.satirlar.length}</div>
</div>
<table><thead><tr><th>#</th><th>Barkod</th><th>Ürün</th><th>Lot</th><th class="s">Miktar</th></tr></thead>
<tbody>${satirlar}</tbody>
<tfoot><tr><td></td><td colspan="3">Toplam ${c.satirlar.length} parça</td><td class="s">${kac(c.toplam)}</td></tr></tfoot></table>
<div class="imza"><div>Teslim eden</div><div>Teslim alan</div></div>
</body></html>`;
  sayfayiYazdir(html);
}
