// Ortak etiket basici (18 Aralik 2026): her etiket, ait oldugu seyin sayfasinda bu dugmeyle basilir.
//   <EtiketDugmesi kodlar={["YR-D1-R01"]} />                 raf, makine, is emri, sevkiyat, alet, palet, parca
//   <EtiketDugmesi kaynak="/etiketler/lot/RM-2612-0005" />   bir lotun butun etiketleri (paletler + ambalajlar)
//   <EtiketDugmesi kaynak="/etiketler/bloke/<id>" durum />   durum etiketleri (BLOKE / RET / KARANTINA / HURDA)
// Pencerede etiket(ler) basilacagi gibi gorunur, tek dugmeyle yazdirilir. Parca / ambalaj etiketi basilinca
// kaydedilir (ilk baski kopya 1; daha once basildiysa neden sorulur). Raf, makine, alet... etiketleri kaydedilmez.
// Icerik: GET /api/etiketler (backend/src/routes/etiket.routes.js).
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Printer, Tag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { PencereBasligi, SatirDugmesi } from "@/components/iso/FormParcalari";
import { api, hataMesaji } from "@/lib/api";
import { cn } from "@/lib/utils";
import { satirlar as birimSatirlari } from "./Etiket";
import { etiketleriYazdir, etiketSayfasi, type EtiketIcerik } from "./etiketBaski";

export type EtiketKaydi = {
  tur?: "BIRIM" | "PALET" | "RAF" | "MAKINE" | "IS_EMRI" | "SEVKIYAT" | "ALET";
  kod: string;
  qrAdresi?: string;
  veri?: Record<string, any>;
  kopya?: number;
  gecersiz?: string | null;
  etiket?: { baslik: string; vurgulu?: boolean; satirlar: string[]; buyukKod?: string; ustYazi?: string };
  durumEtiketi?: { baslik: string; vurgulu?: boolean; satirlar: string[] } | null;
  hata?: string;
  hedef?: { to: string; search?: Record<string, string>; params?: Record<string, string> };
};

export const TUR_ADI: Record<string, string> = {
  BIRIM: "Parça / ambalaj",
  PALET: "Palet",
  RAF: "Raf / depo yeri",
  MAKINE: "Makine",
  IS_EMRI: "İş emri",
  SEVKIYAT: "Sevkiyat",
  ALET: "Ölçüm aleti",
};

// Kaydi basilacak etikete cevirir; basilamiyorsa null
export function etiketIcerigi(x: EtiketKaydi, durum = false): EtiketIcerik | null {
  if (x.hata) return null;
  const qrAdresi = x.qrAdresi || `${location.origin}/b/${x.kod}`;
  if (durum) return x.durumEtiketi ? { barkod: x.kod, baslik: x.durumEtiketi.baslik, vurgulu: true, satirlar: x.durumEtiketi.satirlar, qrAdresi } : null;
  if (x.tur === "BIRIM") {
    if (x.gecersiz || !x.veri) return null;
    const e = birimSatirlari(x.veri);
    return { barkod: x.kod, baslik: e.baslik, vurgulu: e.vurgulu, satirlar: e.satirlar, qrAdresi };
  }
  return x.etiket ? { barkod: x.kod, qrAdresi, ...x.etiket } : null;
}

export const etiketGetir = (kodlar: string[]) => api<EtiketKaydi[]>(`/etiketler?kodlar=${encodeURIComponent(kodlar.join(","))}`);

type Kaynak = { kodlar?: string[]; kaynak?: string };

function useEtiketKayitlari({ kodlar, kaynak }: Kaynak, acik = true) {
  return useQuery({
    queryKey: ["etiketler", kaynak || kodlar?.join(",")],
    queryFn: async () => (kaynak ? (await api<{ etiketler: EtiketKaydi[] }>(kaynak)).etiketler : etiketGetir(kodlar || [])),
    enabled: acik && (!!kaynak || !!kodlar?.length),
    staleTime: 0,
  });
}

// Satirlarda ve sayfa basliklarinda kullanilan dugme. satir: tablo satiri icin kucuk dugme
export function EtiketDugmesi({
  kodlar,
  kaynak,
  durum,
  yazi = "Etiket",
  baslik,
  satir,
  vurgu,
}: Kaynak & { durum?: boolean; yazi?: string; baslik?: string; satir?: boolean; vurgu?: boolean }) {
  const [acik, setAcik] = useState(false);
  const ikon = durum ? <AlertTriangle className="h-3.5 w-3.5" /> : <Printer className="h-3.5 w-3.5" />;
  return (
    <>
      {satir ? (
        <SatirDugmesi vurgu={vurgu} onClick={() => setAcik(true)} title={baslik || yazi}>
          {ikon} {yazi}
        </SatirDugmesi>
      ) : (
        <Button type="button" variant={vurgu ? "default" : "outline"} onClick={() => setAcik(true)} className={cn("gap-1.5", vurgu && "bg-unity hover:bg-unity-koyu")}>
          {durum ? <AlertTriangle className="h-4 w-4" /> : <Printer className="h-4 w-4" />} {yazi}
        </Button>
      )}
      {/* Pencere tablo satirinin icinde acilabilir: icindeki tiklamalar satira gecmesin (satir ayrintisi acilmasin) */}
      {acik && (
        <span onClick={(e) => e.stopPropagation()} className="contents">
        <Dialog open onOpenChange={(o) => !o && setAcik(false)}>
          <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto p-0">
            <PencereBasligi ust="Etiket" baslik={baslik || yazi} />
            <div className="p-6">
              <EtiketPaneli kodlar={kodlar} kaynak={kaynak} durum={durum} bitti={() => setAcik(false)} />
            </div>
          </DialogContent>
        </Dialog>
        </span>
      )}
    </>
  );
}

// Etiketin basilacagi haliyle onizlemesi (yazdirilacak sayfanin aynisi, 100 x 50 mm)
export function EtiketGorunumu({ e }: { e: EtiketIcerik }) {
  return (
    <div className="flex justify-center rounded-xl bg-tas-100 p-4">
      <div className="overflow-hidden bg-white shadow-[0_8px_30px_-12px_rgba(0,0,0,0.35)] ring-1 ring-black/10" style={{ width: "135mm", height: "67.5mm", maxWidth: "100%" }}>
        <iframe
          title={`${e.barkod} etiketi`}
          srcDoc={etiketSayfasi("tam", e)}
          className="pointer-events-none origin-top-left border-0"
          style={{ width: "100mm", height: "50mm", transform: "scale(1.35)" }}
        />
      </div>
    </div>
  );
}

// Pencerenin (ya da Depo -> Hareketler -> Etiket bas ekraninin) icerigi
export function EtiketPaneli({ kodlar, kaynak, durum, bitti, ust }: Kaynak & { durum?: boolean; bitti?: () => void; ust?: ReactNode }) {
  const qc = useQueryClient();
  const q = useEtiketKayitlari({ kodlar, kaynak });
  const [durumModu, setDurumModu] = useState(!!durum);
  const [secili, setSecili] = useState(0);
  const [neden, setNeden] = useState("");

  const kayitlar = q.data || [];
  const basilacak = kayitlar.map((x) => ({ x, e: etiketIcerigi(x, durumModu) })).filter((y) => y.e) as { x: EtiketKaydi; e: EtiketIcerik }[];
  const basilamayan = kayitlar.filter((x) => !etiketIcerigi(x, durumModu));
  const durumluVar = !durumModu && kayitlar.some((x) => x.durumEtiketi);
  // Parca / ambalaj etiketi basilinca kaydedilir (durum etiketi kaydedilmez)
  const kayitli = durumModu ? [] : basilacak.filter((y) => y.x.tur === "BIRIM");
  const yenidenBaski = kayitli.filter((y) => (y.x.kopya ?? 0) > 0);
  const nedenEksik = yenidenBaski.length > 0 && neden.trim().length < 3;

  const bas = useMutation({
    mutationFn: async () => {
      if (kayitli.length) await api("/etiketler/baski", { govde: { barkodlar: kayitli.map((y) => y.x.kod), neden: neden.trim() || undefined } });
      etiketleriYazdir("tam", basilacak.map((y) => y.e));
    },
    onSuccess: () => {
      toast.success(`${basilacak.length} etiket yazdırma penceresine gönderildi.`);
      if (kayitli.length) qc.invalidateQueries();
      bitti?.();
    },
    onError: (e) => toast.error(hataMesaji(e, "Etiket basılamadı.")),
  });

  if (q.isLoading) return <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-tas-400" />;
  if (q.isError) return <p className="text-sm text-unity">{hataMesaji(q.error, "Etiket bulunamadı.")}</p>;

  const gosterilen = basilacak[Math.min(secili, basilacak.length - 1)];

  const tek = kayitlar.length === 1 && !kayitlar[0].hata ? kayitlar[0] : null;

  return (
    <div className="space-y-4">
      {ust}
      {tek?.tur && (
        <div className="flex items-center gap-2 text-sm">
          <span className="rounded-full bg-tas-100 px-2.5 py-0.5 text-xs font-semibold text-tas-600">{TUR_ADI[tek.tur]}</span>
          <span className="font-mono font-semibold text-murekkep">{tek.kod}</span>
          {tek.tur === "BIRIM" && (tek.kopya ?? 0) > 0 && <span className="text-xs text-tas-400">{tek.kopya} kez basıldı</span>}
        </div>
      )}
      {durumModu && (
        <p className="flex items-start gap-2 text-sm text-tas-600">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-unity" />
          Durum etiketi parçanın üstüne, mevcut etiketin yanına yapıştırılır. Parça kullanılamaz olduğu sürece üstünde kalır.
        </p>
      )}

      {basilacak.length > 1 && (
        <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
          {basilacak.map((y, i) => (
            <button
              key={y.x.kod}
              type="button"
              onClick={() => setSecili(i)}
              className={cn(
                "rounded-md border px-2.5 py-1 font-mono text-xs font-semibold transition",
                gosterilen === y ? "border-murekkep bg-murekkep text-white" : "border-tas-200 bg-white text-tas-600 hover:border-unity hover:text-unity",
              )}
            >
              {y.x.kod}
            </button>
          ))}
        </div>
      )}

      {gosterilen ? (
        <EtiketGorunumu e={gosterilen.e} />
      ) : (
        <p className="rounded-lg bg-tas-50 px-4 py-6 text-center text-sm text-tas-500">Basılacak etiket yok.</p>
      )}

      {basilamayan.length > 0 && (
        <div className="rounded-lg border border-tas-200 px-4 py-2.5 text-xs text-tas-500">
          <b className="text-tas-600">{basilamayan.length} etiket basılmaz:</b>{" "}
          {basilamayan
            .slice(0, 6)
            .map((x) => x.hata || x.gecersiz || `${x.kod} kullanılabilir durumda, durum etiketi gerekmez`)
            .join(" · ")}
          {basilamayan.length > 6 ? ` · ve ${basilamayan.length - 6} tane daha` : ""}
        </div>
      )}

      {yenidenBaski.length > 0 && (
        <div className="space-y-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-tas-500">
            Yeniden baskı nedeni ({yenidenBaski.length === 1 ? `${yenidenBaski[0].x.kod} daha önce basıldı` : `${yenidenBaski.length} etiket daha önce basıldı`})
          </label>
          <Textarea value={neden} onChange={(e) => setNeden(e.target.value)} rows={2} placeholder="Örnek: etiket yırtıldı, okunmuyor" />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {durumluVar && (
            <Button type="button" variant="outline" onClick={() => { setDurumModu(true); setSecili(0); }} className="gap-1.5">
              <AlertTriangle className="h-4 w-4 text-unity" /> Durum etiketine geç
            </Button>
          )}
          {durumModu && !durum && (
            <Button type="button" variant="outline" onClick={() => { setDurumModu(false); setSecili(0); }} className="gap-1.5">
              <Tag className="h-4 w-4" /> Normal etikete dön
            </Button>
          )}
        </div>
        <Button
          type="button"
          disabled={!basilacak.length || nedenEksik || bas.isPending}
          onClick={() => bas.mutate()}
          className="gap-2 bg-unity font-semibold hover:bg-unity-koyu"
        >
          {bas.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
          {basilacak.length > 1 ? `Hepsini yazdır (${basilacak.length})` : "Yazdır"}
        </Button>
      </div>
      <p className="text-[11px] text-tas-400">Etiket 100 × 50 mm basılır. Yazdırma penceresinde etiket yazıcısını seçin.</p>
    </div>
  );
}
