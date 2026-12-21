// Depo -> Mal kabul -> Yeni mal kabul (Depo Paket 1, 18 Aralik 2026).
// Bir teslimat = bir kamyon / bir irsaliye: tedarikci, irsaliye no, fatura no, tarih, belgeler.
// Icinde kalemler: her hammadde ayri kalem = ayri lot; kalite her kalemi ayri onaylar.
// Her kalem uc bicimde gelebilir (depocu secer):
//   - Tek tek paket   : bobin, cuval, koli... her biri ayri etiket
//   - Palet + paketler: N palet, her palette M paket; her palete palet etiketi, her pakete paket etiketi.
//                       Palet basina paket sayisi ve her paketin kilosu ayri ayri duzeltilebilir.
//   - Palet butun     : palet tek parca (tek etiket)
// Etiketler kayittan hemen sonra burada basilir ("Hepsini bas"); sonra Mal kabul kaydindan ya da
// Hareketler -> Etiket yeniden bas'tan tekrar basilabilir.
import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Layers, Loader2, Package, Paperclip, Plus, Printer, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Alan, PencereBasligi, girdi } from "@/components/iso/FormParcalari";
import { api, hataMesaji } from "@/lib/api";
import { useTanimlar } from "@/lib/tanimlar";
import { useKisiler } from "@/lib/onay";
import { sayi, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";
import { etiketleriYazdir, type EtiketIcerik } from "@/components/barkod/etiketBaski";
import { satirlar as etiketSatirlari, type EtiketCevabi } from "@/components/barkod/Etiket";
import { BELGE_TURU, belgeYukle, boyutYaz } from "./Belgeler";

type Duzen = "TEK" | "PALETLI" | "PALET";
const DUZEN: { k: Duzen; ad: string; alt: string }[] = [
  { k: "TEK", ad: "Tek tek paket", alt: "Bobin, çuval, koli… her birine etiket" },
  { k: "PALETLI", ad: "Palet üzerinde paketler", alt: "Palete ve her pakete etiket" },
  { k: "PALET", ad: "Palet bütün halinde", alt: "Palet tek parça, tek etiket" },
];
const AMBALAJ_TURLERI = ["Bobin", "Çuval", "Koli", "Paket", "Big bag", "Varil", "Diğer"];

type Palet = { raf: string; miktarlar: string[] };
type Kalem = {
  id: number; malzemeId: string; tedarikciLot: string; coaVar: boolean; duzen: Duzen; ambalajTuru: string; raf: string;
  tek: string[]; paletler: Palet[]; butun: { raf: string; miktar: string }[]; ayrinti: boolean;
};
type Dosya = { dosya: File; tur: string };

const say = (s: string) => Number(String(s).replace(",", "."));
const gecerli = (s: string) => s.trim() !== "" && Number.isFinite(say(s)) && say(s) > 0;
let sayac = 1;
const yeniKalem = (raf = ""): Kalem => ({
  id: sayac++, malzemeId: "", tedarikciLot: "", coaVar: false, duzen: "TEK", ambalajTuru: "Bobin", raf,
  tek: [""], paletler: [{ raf: "", miktarlar: [""] }], butun: [{ raf: "", miktar: "" }], ayrinti: false,
});
const turTahmin = (ad: string) => (/fatura|invoice/i.test(ad) ? "FATURA" : /irsaliye|irs/i.test(ad) ? "IRSALIYE" : /coa|analiz|sertifika|certificate/i.test(ad) ? "COA" : "DIGER");

// Kalemin paketleri (API'ye giden bicim)
function paketler(k: Kalem) {
  if (k.duzen === "TEK") return k.tek.map((m) => ({ miktar: say(m), depoYeri: k.raf || undefined }));
  if (k.duzen === "PALET") return k.butun.map((b) => ({ miktar: say(b.miktar), depoYeri: b.raf || k.raf || undefined }));
  return k.paletler.flatMap((p, i) => p.miktarlar.map((m) => ({ miktar: say(m), depoYeri: p.raf || k.raf || undefined, palet: i + 1 })));
}
const kalemMiktarlari = (k: Kalem) => (k.duzen === "TEK" ? k.tek : k.duzen === "PALET" ? k.butun.map((b) => b.miktar) : k.paletler.flatMap((p) => p.miktarlar));

type Sonuc = {
  teslimat: { no: string; gelisTarihi: string };
  kalemler: {
    lot: { no: string; malzemeId: string; tedarikciLot: string };
    birimler: { barkod: string; ilkMiktar: number; olcuBirimi: string; yer: string | null; paletId: string | null }[];
    paletler: { id: string; barkod: string; sira: number }[];
  }[];
};

export function TeslimatFormu({ acik, kapat }: { acik: boolean; kapat: () => void }) {
  const qc = useQueryClient();
  const t = useTanimlar();
  const kisiler = useKisiler("KALITE");
  const raflar = (t.data?.["depo-yerleri"] || []).filter((y) => y.tip === "RAF");
  const [ust, setUst] = useState({ tedarikciId: "", irsaliyeNo: "", faturaNo: "", gelisTarihi: new Date().toISOString().slice(0, 10), atananId: "", aciklama: "" });
  const [kalemler, setKalemler] = useState<Kalem[]>(() => [yeniKalem()]);
  const [dosyalar, setDosyalar] = useState<Dosya[]>([]);
  const [sonuc, setSonuc] = useState<Sonuc | null>(null);
  const [belgeDurumu, setBelgeDurumu] = useState<string | null>(null);
  const dosyaGiris = useRef<HTMLInputElement>(null);

  const kalemGuncelle = (id: number, d: Partial<Kalem>) => setKalemler((l) => l.map((k) => (k.id === id ? { ...k, ...d } : k)));

  const sorunlar = useMemo(() => {
    const s: string[] = [];
    if (!ust.tedarikciId) s.push("Tedarikçiyi seçin.");
    if (!ust.atananId) s.push("Giriş kontrolünü yapacak kaliteciyi seçin.");
    kalemler.forEach((k, i) => {
      const ad = `${i + 1}. kalem`;
      if (!k.malzemeId) s.push(`${ad}: hammaddeyi seçin.`);
      if (!k.tedarikciLot.trim()) s.push(`${ad}: tedarikçinin lot numarasını yazın.`);
      const m = kalemMiktarlari(k);
      if (!m.length || m.some((x) => !gecerli(x))) s.push(`${ad}: bütün miktarlar sıfırdan büyük olmalı.`);
      if (raflar.length && paketler(k).some((p) => !p.depoYeri)) s.push(`${ad}: raf seçin.`);
    });
    return s;
  }, [ust, kalemler, raflar.length]);

  const toplamPaket = kalemler.reduce((t2, k) => t2 + kalemMiktarlari(k).length, 0);

  const kaydet = useMutation({
    mutationFn: () =>
      api<Sonuc>("/depo/teslimatlar", {
        govde: {
          ...ust,
          irsaliyeNo: ust.irsaliyeNo.trim() || undefined,
          faturaNo: ust.faturaNo.trim() || undefined,
          aciklama: ust.aciklama.trim() || undefined,
          kalemler: kalemler.map((k) => ({
            malzemeId: k.malzemeId, tedarikciLot: k.tedarikciLot.trim(), coaVar: k.coaVar,
            ambalajTuru: k.duzen === "PALET" ? "Palet" : k.ambalajTuru, paketler: paketler(k),
          })),
        },
      }),
    onSuccess: async (c) => {
      setSonuc(c);
      qc.invalidateQueries();
      toast.success(`${c.teslimat.no} kaydedildi: ${c.kalemler.length} kalem kaliteye gönderildi.`);
      // Belgeler teslimata yuklenir
      if (dosyalar.length) {
        let tamam = 0;
        for (const [i, d] of dosyalar.entries()) {
          setBelgeDurumu(`Belgeler yükleniyor (${i + 1}/${dosyalar.length})…`);
          try {
            await belgeYukle(d.dosya, { teslimatNo: c.teslimat.no }, d.tur);
            tamam++;
          } catch (e) {
            toast.error(hataMesaji(e, `${d.dosya.name} yüklenemedi.`));
          }
        }
        setBelgeDurumu(`${tamam} / ${dosyalar.length} belge yüklendi.${tamam < dosyalar.length ? " Eksikleri Belgeler sekmesinden ekleyin." : ""}`);
        qc.invalidateQueries();
      }
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaydedilemedi.")),
  });

  const sifirla = () => {
    setUst((u) => ({ ...u, irsaliyeNo: "", faturaNo: "", aciklama: "" }));
    setKalemler([yeniKalem()]);
    setDosyalar([]);
    setSonuc(null);
    setBelgeDurumu(null);
  };
  const kapatVeSifirla = () => {
    if (kaydet.isPending) return;
    kapat();
    setTimeout(sifirla, 200);
  };

  return (
    <Dialog open={acik} onOpenChange={(o) => !o && kapatVeSifirla()}>
      <DialogContent className="max-h-[94vh] max-w-5xl overflow-y-auto p-0">
        <PencereBasligi
          ust="Depo · Mal kabul"
          baslik={sonuc ? `${sonuc.teslimat.no} kaydedildi` : "Yeni mal kabul"}
          aciklama={
            sonuc
              ? "Etiketleri basıp paletlere ve paketlere yapıştırın. Her kalem kalitenin onayına gitti; onaylanınca raflarda görünür."
              : "Gelen kamyonu / irsaliyeyi tek seferde girin. Her hammadde ayrı kalemdir ve kalite tarafından ayrı onaylanır."
          }
        />
        {!sonuc ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!sorunlar.length) kaydet.mutate();
            }}
            className="space-y-5 px-6 pb-6"
          >
            {/* 1) Teslimat */}
            <div className="grid gap-4 sm:grid-cols-4">
              <Alan etiket="Tedarikçi" genis>
                <select className={girdi} value={ust.tedarikciId} onChange={(e) => setUst({ ...ust, tedarikciId: e.target.value })}>
                  <option value="">Seçiniz</option>
                  {t.data?.tedarikciler.map((x) => (
                    <option key={x.id} value={x.id} disabled={x.onayDurumu === "ASKIDA"}>
                      {tr(x.unvan)}
                      {x.onayDurumu === "ASKIDA" ? " (askıda, kabul yapılamaz)" : x.onayDurumu === "SARTLI" ? " (şartlı)" : ""}
                    </option>
                  ))}
                </select>
              </Alan>
              <Alan etiket="İrsaliye no">
                <input className={girdi} value={ust.irsaliyeNo} onChange={(e) => setUst({ ...ust, irsaliyeNo: e.target.value })} />
              </Alan>
              <Alan etiket="Fatura no">
                <input className={girdi} value={ust.faturaNo} onChange={(e) => setUst({ ...ust, faturaNo: e.target.value })} />
              </Alan>
              <Alan etiket="Geliş tarihi">
                <input className={girdi} type="date" value={ust.gelisTarihi} onChange={(e) => setUst({ ...ust, gelisTarihi: e.target.value })} />
              </Alan>
              <Alan etiket="Giriş kontrolünü yapacak kaliteci" aciklama="Her kalem bu kişinin onayına gider. Malı kabul eden kişi kendi kaydını onaylayamaz.">
                <select className={girdi} value={ust.atananId} onChange={(e) => setUst({ ...ust, atananId: e.target.value })}>
                  <option value="">Seçiniz</option>
                  {kisiler.data?.map((k) => (
                    <option key={k.id} value={k.id}>{tr(k.adSoyad)}</option>
                  ))}
                </select>
              </Alan>
              <Alan etiket="Açıklama (isteğe bağlı)" genis>
                <input className={girdi} value={ust.aciklama} onChange={(e) => setUst({ ...ust, aciklama: e.target.value })} />
              </Alan>
            </div>

            {/* 2) Belgeler */}
            <div className="rounded-lg border border-dashed border-tas-300 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Paperclip className="h-4 w-4 text-tas-500" />
                <span className="text-sm font-semibold text-murekkep">Belgeler</span>
                <span className="text-xs text-tas-500">Fatura, irsaliye, analiz sertifikası… her biçim olur, en fazla 20 MB. Kayıttan sonra teslimata eklenir.</span>
                <input
                  ref={dosyaGiris}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const yeni = Array.from(e.target.files || []).map((f) => ({ dosya: f, tur: turTahmin(f.name) }));
                    setDosyalar((d) => [...d, ...yeni]);
                    e.target.value = "";
                  }}
                />
                <Button type="button" variant="outline" size="sm" onClick={() => dosyaGiris.current?.click()} className="ml-auto gap-1.5">
                  <Plus className="h-3.5 w-3.5" /> Belge ekle
                </Button>
              </div>
              {dosyalar.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {dosyalar.map((d, i) => (
                    <div key={`${d.dosya.name}-${i}`} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="min-w-0 max-w-[340px] truncate font-medium">{d.dosya.name}</span>
                      <span className={cn("text-xs", d.dosya.size > 20 * 1024 * 1024 ? "font-semibold text-unity" : "text-tas-400")}>
                        {boyutYaz(d.dosya.size)}{d.dosya.size > 20 * 1024 * 1024 ? " · 20 MB'tan büyük, yüklenmez" : ""}
                      </span>
                      <select className={cn(girdi, "h-8 w-48 text-xs")} value={d.tur} onChange={(e) => setDosyalar((l) => l.map((x, j) => (j === i ? { ...x, tur: e.target.value } : x)))}>
                        {Object.entries(BELGE_TURU).map(([k, ad]) => (
                          <option key={k} value={k}>{ad}</option>
                        ))}
                      </select>
                      <button type="button" onClick={() => setDosyalar((l) => l.filter((_, j) => j !== i))} className="rounded p-1 text-tas-400 hover:text-unity" aria-label="Kaldır">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3) Kalemler */}
            <div className="space-y-3">
              {kalemler.map((k, i) => (
                <KalemKarti
                  key={k.id}
                  no={i + 1}
                  k={k}
                  guncelle={(d) => kalemGuncelle(k.id, d)}
                  sil={kalemler.length > 1 ? () => setKalemler((l) => l.filter((x) => x.id !== k.id)) : undefined}
                  malzemeler={t.data?.malzemeler || []}
                  raflar={raflar}
                />
              ))}
              <button
                type="button"
                onClick={() => setKalemler((l) => [...l, yeniKalem()])}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-tas-300 py-3 text-sm font-semibold text-tas-500 hover:border-unity hover:text-unity"
              >
                <Plus className="h-4 w-4" /> Kalem ekle (aynı teslimatta başka hammadde)
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-tas-200 pt-4">
              <div className="text-sm text-tas-600">
                {kalemler.length} kalem · {toplamPaket} etiket
                {sorunlar.length > 0 && <div className="mt-1 text-xs text-unity">{sorunlar[0]}</div>}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={kapatVeSifirla}>Vazgeç</Button>
                <Button type="submit" disabled={!!sorunlar.length || kaydet.isPending} className="gap-2 bg-unity font-semibold hover:bg-unity-koyu">
                  {kaydet.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                  Kaydet ve etiketleri hazırla
                </Button>
              </div>
            </div>
          </form>
        ) : (
          <TeslimatSonucu sonuc={sonuc} malzemeler={t.data?.malzemeler || []} tedarikci={t.data?.tedarikciler.find((x) => x.id === ust.tedarikciId)?.unvan || ""} belgeDurumu={belgeDurumu} yeni={sifirla} kapat={kapatVeSifirla} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function KalemKarti({ no, k, guncelle, sil, malzemeler, raflar }: {
  no: number; k: Kalem; guncelle: (d: Partial<Kalem>) => void; sil?: () => void;
  malzemeler: { id: string; kod: string; ad: string; olcuBirimi: string }[]; raflar: { kod: string; ad: string | null }[];
}) {
  const malzeme = malzemeler.find((m) => m.id === k.malzemeId);
  const birim = malzeme?.olcuBirimi || "kg";
  const [hizli, setHizli] = useState({ palet: "1", paket: "1", miktar: "" });
  const miktarlar = kalemMiktarlari(k);
  const toplam = miktarlar.reduce((t2, x) => t2 + (gecerli(x) ? say(x) : 0), 0);
  // Hizli doldurma: sayilari ve miktari listeye yazar (sonra tek tek duzeltilebilir)
  const doldur = (h = hizli) => {
    const pal = Math.max(1, Math.min(100, Math.floor(say(h.palet)) || 1));
    const pak = Math.max(1, Math.min(500, Math.floor(say(h.paket)) || 1));
    const m = h.miktar;
    if (k.duzen === "TEK") guncelle({ tek: Array.from({ length: pak }, () => m) });
    if (k.duzen === "PALET") guncelle({ butun: Array.from({ length: pal }, (_, i) => ({ raf: k.butun[i]?.raf || "", miktar: m })) });
    if (k.duzen === "PALETLI") guncelle({ paletler: Array.from({ length: pal }, (_, i) => ({ raf: k.paletler[i]?.raf || "", miktarlar: Array.from({ length: pak }, () => m) })) });
  };
  const hizliDegis = (d: Partial<typeof hizli>) => {
    const h = { ...hizli, ...d };
    setHizli(h);
    doldur(h);
  };
  const rafSecimi = (deger: string, degis: (v: string) => void, bosAd = "Seçiniz", kucuk = true) => (
    <select className={cn(girdi, kucuk && "h-9 text-xs")} value={deger} onChange={(e) => degis(e.target.value)}>
      <option value="">{bosAd}</option>
      {raflar.map((y) => (
        <option key={y.kod} value={y.kod}>{y.kod}{y.ad ? ` — ${tr(y.ad)}` : ""}</option>
      ))}
    </select>
  );

  return (
    <div className="rounded-xl border border-tas-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="font-display text-base font-bold text-murekkep">Kalem {no}</div>
        {sil && (
          <button type="button" onClick={sil} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-tas-500 hover:bg-unity-acik hover:text-unity">
            <Trash2 className="h-3.5 w-3.5" /> Kalemi kaldır
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Alan etiket="Hammadde" genis>
          <select className={girdi} value={k.malzemeId} onChange={(e) => guncelle({ malzemeId: e.target.value })}>
            <option value="">Seçiniz</option>
            {malzemeler.map((m) => (
              <option key={m.id} value={m.id}>{m.kod} — {tr(m.ad)}</option>
            ))}
          </select>
        </Alan>
        <Alan etiket="Tedarikçi lot no" aciklama="Tedarikçinin ambalaj üzerindeki parti numarası.">
          <input className={girdi} value={k.tedarikciLot} onChange={(e) => guncelle({ tedarikciLot: e.target.value })} />
        </Alan>
        <label className="flex items-center gap-2 self-end pb-2.5 text-sm text-murekkep">
          <input type="checkbox" className="h-4 w-4 accent-[#ed1c24]" checked={k.coaVar} onChange={(e) => guncelle({ coaVar: e.target.checked })} /> Analiz sertifikası geldi
        </label>
      </div>

      {/* Nasil geldi? */}
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        {DUZEN.map((x) => (
          <button
            key={x.k}
            type="button"
            onClick={() => {
              guncelle({ duzen: x.k });
              setHizli({ palet: "1", paket: "1", miktar: "" });
            }}
            className={cn(
              "flex items-start gap-2 rounded-lg border px-3 py-2 text-left transition",
              k.duzen === x.k ? "border-murekkep bg-murekkep text-white" : "border-tas-200 text-tas-600 hover:border-tas-400",
            )}
          >
            {x.k === "TEK" ? <Package className="mt-0.5 h-4 w-4 shrink-0" /> : <Layers className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>
              <span className="block text-sm font-semibold">{x.ad}</span>
              <span className={cn("block text-[11px]", k.duzen === x.k ? "text-white/70" : "text-tas-400")}>{x.alt}</span>
            </span>
          </button>
        ))}
      </div>

      {/* Hizli doldurma */}
      <div className="mt-3 grid gap-3 rounded-lg bg-tas-50 p-3 sm:grid-cols-5">
        {k.duzen !== "TEK" && (
          <Alan etiket="Palet sayısı">
            <input className={girdi} type="number" min={1} max={100} value={hizli.palet} onChange={(e) => hizliDegis({ palet: e.target.value })} />
          </Alan>
        )}
        {k.duzen !== "PALET" && (
          <Alan etiket={k.duzen === "PALETLI" ? "Palette paket" : "Paket sayısı"}>
            <input className={girdi} type="number" min={1} max={500} value={hizli.paket} onChange={(e) => hizliDegis({ paket: e.target.value })} />
          </Alan>
        )}
        {k.duzen !== "PALET" && (
          <Alan etiket="Ambalaj türü">
            <select className={girdi} value={k.ambalajTuru} onChange={(e) => guncelle({ ambalajTuru: e.target.value })}>
              {AMBALAJ_TURLERI.map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </select>
          </Alan>
        )}
        <Alan etiket={`${k.duzen === "PALET" ? "Palet başı" : "Paket başı"} (${birim})`} aciklama="Hepsine aynı miktarı yazar; farklı geleni aşağıdan düzeltin.">
          <input className={girdi} inputMode="decimal" value={hizli.miktar} onChange={(e) => hizliDegis({ miktar: e.target.value })} placeholder="25" />
        </Alan>
        <Alan etiket="Raf">{rafSecimi(k.raf, (v) => guncelle({ raf: v }), "Seçiniz", false)}</Alan>
        <div className="flex flex-col justify-end pb-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-tas-500">Toplam</span>
          <span className="sayi font-display text-2xl font-bold text-murekkep">
            {sayi(toplam)} <span className="text-sm text-tas-400">{birim}</span>
          </span>
          <span className="text-[11px] text-tas-400">{miktarlar.length} etiket{k.duzen === "PALETLI" ? ` + ${k.paletler.length} palet etiketi` : ""}</span>
        </div>
      </div>

      {/* Ayrinti: tek tek duzeltme */}
      {k.duzen === "TEK" && k.tek.length > 1 && (
        <MiktarIzgarasi miktarlar={k.tek} degis={(m) => guncelle({ tek: m })} />
      )}
      {k.duzen === "PALET" && (
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {k.butun.map((b, i) => (
            <div key={i} className="flex items-center gap-2 rounded-lg border border-tas-200 p-2">
              <span className="w-14 shrink-0 text-xs font-semibold text-tas-500">Palet {i + 1}</span>
              <input className={cn(girdi, "h-9 w-24 text-right text-xs")} inputMode="decimal" value={b.miktar} onChange={(e) => guncelle({ butun: k.butun.map((x, j) => (j === i ? { ...x, miktar: e.target.value } : x)) })} />
              {rafSecimi(b.raf, (v) => guncelle({ butun: k.butun.map((x, j) => (j === i ? { ...x, raf: v } : x)) }), "Kalemin rafı")}
            </div>
          ))}
        </div>
      )}
      {k.duzen === "PALETLI" && (
        <div className="mt-3 space-y-2">
          {k.paletler.map((p, i) => {
            const pt = p.miktarlar.reduce((t2, x) => t2 + (gecerli(x) ? say(x) : 0), 0);
            return (
              <div key={i} className="rounded-lg border border-tas-200 p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-16 shrink-0 text-xs font-semibold text-murekkep">Palet {i + 1}</span>
                  <label className="flex items-center gap-1 text-xs text-tas-500">
                    paket
                    <input
                      className={cn(girdi, "h-9 w-16 text-right text-xs")}
                      type="number"
                      min={1}
                      max={500}
                      value={p.miktarlar.length}
                      onChange={(e) => {
                        const n = Math.max(1, Math.min(500, Math.floor(say(e.target.value)) || 1));
                        guncelle({ paletler: k.paletler.map((x, j) => (j === i ? { ...x, miktarlar: Array.from({ length: n }, (_, z) => x.miktarlar[z] ?? hizli.miktar) } : x)) });
                      }}
                    />
                  </label>
                  <span className="text-xs text-tas-500">{sayi(pt)} {birim}</span>
                  <div className="w-52">{rafSecimi(p.raf, (v) => guncelle({ paletler: k.paletler.map((x, j) => (j === i ? { ...x, raf: v } : x)) }), "Kalemin rafı")}</div>
                </div>
                {k.ayrinti && <MiktarIzgarasi miktarlar={p.miktarlar} degis={(m) => guncelle({ paletler: k.paletler.map((x, j) => (j === i ? { ...x, miktarlar: m } : x)) })} />}
              </div>
            );
          })}
          <button type="button" onClick={() => guncelle({ ayrinti: !k.ayrinti })} className="text-xs font-semibold text-tas-500 underline underline-offset-4 hover:text-unity">
            {k.ayrinti ? "Paket kilolarını gizle" : "Paketlerin kilosunu tek tek düzelt"}
          </button>
        </div>
      )}
    </div>
  );
}

function MiktarIzgarasi({ miktarlar, degis }: { miktarlar: string[]; degis: (m: string[]) => void }) {
  return (
    <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-10">
      {miktarlar.map((m, i) => (
        <label key={i} className="block">
          <span className="font-mono text-[10px] text-tas-400">-{String(i + 1).padStart(2, "0")}</span>
          <input className={cn(girdi, "h-8 px-2 text-right text-xs", !gecerli(m) && "border-unity")} inputMode="decimal" value={m} onChange={(e) => degis(miktarlar.map((x, j) => (j === i ? e.target.value : x)))} />
        </label>
      ))}
    </div>
  );
}

// Kayit sonrasi: etiketler (palet + paket) ve belge durumu
function TeslimatSonucu({ sonuc, malzemeler, tedarikci, belgeDurumu, yeni, kapat }: {
  sonuc: Sonuc; malzemeler: { id: string; kod: string; ad: string }[]; tedarikci: string; belgeDurumu: string | null; yeni: () => void; kapat: () => void;
}) {
  const [basiliyor, setBasiliyor] = useState(false);
  const paletEtiketleri = (): EtiketIcerik[] =>
    sonuc.kalemler.flatMap((k) => {
      const m = malzemeler.find((x) => x.id === k.lot.malzemeId);
      return k.paletler.map((p) => {
        const icindekiler = k.birimler.filter((b) => b.paletId === p.id);
        const toplam = icindekiler.reduce((t2, b) => t2 + Number(b.ilkMiktar), 0);
        return {
          barkod: p.barkod,
          baslik: `PALET · ${m?.kod || ""} ${tr(m?.ad || "")}`,
          satirlar: [
            `Lot: ${k.lot.no}   Teslimat: ${sonuc.teslimat.no}`,
            `Tedarikçi: ${tr(tedarikci)}`,
            `Tedarikçi lot: ${k.lot.tedarikciLot}`,
            `İçinde: ${icindekiler.length} paket · ${sayi(toplam)} ${icindekiler[0]?.olcuBirimi || ""}`,
            `Raf: ${(icindekiler[0]?.yer || "").replace(/^DEPO:?/, "") || "-"}`,
          ],
          qrAdresi: `${location.origin}/b/${p.barkod}`,
        };
      });
    });
  const paketEtiketleri = async (): Promise<EtiketIcerik[]> => {
    const barkodlar = sonuc.kalemler.flatMap((k) => k.birimler.map((b) => b.barkod));
    const sonucListe: EtiketIcerik[] = [];
    for (let i = 0; i < barkodlar.length; i += 8) {
      const parca = await Promise.all(barkodlar.slice(i, i + 8).map((b) => api<EtiketCevabi>(`/birimler/${encodeURIComponent(b)}/etiket`)));
      for (const c of parca) {
        const e = etiketSatirlari(c.veri);
        sonucListe.push({ barkod: c.veri.barkod, baslik: e.baslik, satirlar: e.satirlar, qrAdresi: /\^FDQA,([^^]+)\^FS/.exec(c.zpl)?.[1] || `${location.origin}/b/${c.veri.barkod}` });
      }
    }
    return sonucListe;
  };
  const bas = async (ne: "hepsi" | "palet" | "paket") => {
    setBasiliyor(true);
    try {
      const liste = [...(ne !== "paket" ? paletEtiketleri() : []), ...(ne !== "palet" ? await paketEtiketleri() : [])];
      etiketleriYazdir("tam", liste);
    } catch (e) {
      toast.error(hataMesaji(e, "Etiketler hazırlanamadı."));
    } finally {
      setBasiliyor(false);
    }
  };
  const paletSayisi = sonuc.kalemler.reduce((t2, k) => t2 + k.paletler.length, 0);
  const paketSayisi = sonuc.kalemler.reduce((t2, k) => t2 + k.birimler.length, 0);
  return (
    <div className="space-y-4 px-6 pb-6">
      <div className="overflow-hidden rounded-xl border border-tas-200">
        <table className="w-full text-sm">
          <thead className="bg-tas-50 text-left text-[11px] uppercase tracking-wider text-tas-500">
            <tr>
              <th className="px-3 py-2 font-semibold">Kalem / lot</th>
              <th className="px-3 py-2 font-semibold">Hammadde</th>
              <th className="px-3 py-2 text-right font-semibold">Paket</th>
              <th className="px-3 py-2 text-right font-semibold">Palet</th>
              <th className="px-3 py-2 text-right font-semibold">Toplam</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-tas-100">
            {sonuc.kalemler.map((k) => {
              const m = malzemeler.find((x) => x.id === k.lot.malzemeId);
              const toplam = k.birimler.reduce((t2, b) => t2 + Number(b.ilkMiktar), 0);
              return (
                <tr key={k.lot.no}>
                  <td className="px-3 py-2 font-mono text-xs font-semibold">{k.lot.no}</td>
                  <td className="px-3 py-2">{m?.kod} <span className="text-xs text-tas-500">{tr(m?.ad || "")}</span></td>
                  <td className="sayi px-3 py-2 text-right">{k.birimler.length}</td>
                  <td className="sayi px-3 py-2 text-right">{k.paletler.length || "—"}</td>
                  <td className="sayi px-3 py-2 text-right">{sayi(toplam)} {k.birimler[0]?.olcuBirimi}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {belgeDurumu && <p className="rounded-lg bg-tas-50 px-3 py-2 text-sm text-tas-600">{belgeDurumu}</p>}
      <div className="rounded-xl border border-tas-200 p-4">
        <div className="flex items-center gap-2 font-semibold text-murekkep">
          <Printer className="h-4 w-4 text-unity" /> Etiketler
        </div>
        <p className="mt-1 text-sm text-tas-500">
          {paletSayisi ? `${paletSayisi} palet etiketi + ` : ""}
          {paketSayisi} paket etiketi tek baskıda, her biri ayrı 100 × 50 mm etikete çıkar.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => bas("hepsi")} disabled={basiliyor} className="gap-1.5 bg-unity hover:bg-unity-koyu">
            {basiliyor ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />} Hepsini bas ({paletSayisi + paketSayisi})
          </Button>
          {paletSayisi > 0 && (
            <>
              <Button variant="outline" onClick={() => bas("palet")} disabled={basiliyor}>Yalnızca palet etiketleri</Button>
              <Button variant="outline" onClick={() => bas("paket")} disabled={basiliyor}>Yalnızca paket etiketleri</Button>
            </>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-tas-200 pt-4">
        <Button variant="outline" onClick={yeni} className="gap-1.5"><Plus className="h-4 w-4" /> Yeni mal kabul</Button>
        <Button onClick={kapat}>Kapat</Button>
      </div>
    </div>
  );
}
