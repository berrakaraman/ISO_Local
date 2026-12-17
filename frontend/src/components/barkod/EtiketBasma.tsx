// Makara / karantina etiketi: "basildi mi?" durumu ve kiosk'tan basma.
// El terminali yaziciya bagli degil: terminalden kapatilan makara / karantina "Etiket basilmadi" olarak gelir,
// personel kiosk'ta buradan basar. Ayni dugme Uretim Emri (satirin alti), Uretim Lot ve Karantina / Red'de durur;
// basilma bilgisi birimin kendisinde tutuldugu icin hangi sayfadan basilirsa basilsin digerlerinde de gorunur.
//  - Ilk baski gerekce istemez: yazdirma penceresi acilinca POST /birimler/:barkod/ilk-etiket ile kaydedilir.
//  - Daha once basilmissa yeniden baski nedeni sorulur: POST /birimler/:barkod/etiket (Depo -> Etiket yeniden bas
//    ile ayni kural; ayni barkodlu iki etiket dolasabilecegi icin neden izlenir).
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Printer, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { PencereBasligi, SatirDugmesi } from "@/components/iso/FormParcalari";
import { EtiketOnizleme } from "./Etiket";
import { api, ApiHatasi, hataMesaji } from "@/lib/api";
import { saat, tarihSaat, tr } from "@/lib/sozluk";

export type EtiketDurumu = { etiketKopya?: number | null; etiketZamani?: string | null; etiketKisi?: string | null };

export function EtiketRozeti({ d }: { d: EtiketDurumu }) {
  const kopya = d.etiketKopya ?? 0;
  if (!kopya) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-unity-acik px-2 py-0.5 text-[11px] font-semibold text-unity">
        <Printer className="h-3 w-3" /> Etiket basılmadı
      </span>
    );
  }
  return (
    <span className="whitespace-nowrap text-[11px] text-tas-500" title={`İlk baskı: ${tarihSaat(d.etiketZamani)} · ${tr(d.etiketKisi) || "—"}`}>
      Basıldı · {saat(d.etiketZamani)}
      {d.etiketKisi ? ` · ${tr(d.etiketKisi)}` : ""}
      {kopya > 1 ? ` · ${kopya} kopya` : ""}
    </span>
  );
}

// yazi: dugmede "Etiket bas" yerine baska yazi (ornek: karantina kararindan cikan parca icin "Yeni etiketi bas")
export function EtiketBasDugmesi({ barkod, d, yazi }: { barkod: string; d: EtiketDurumu; yazi?: string }) {
  const [acik, setAcik] = useState(false);
  const basilmadi = !(d.etiketKopya ?? 0);
  return (
    <>
      <SatirDugmesi vurgu={basilmadi} onClick={() => setAcik(true)} title={basilmadi ? `${barkod} etiketini bas` : "Etiket basıldı; yeniden basmak için neden sorulur"}>
        {basilmadi ? <Printer className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />} {basilmadi ? yazi || "Etiket bas" : "Yeniden bas"}
      </SatirDugmesi>
      {acik && <EtiketBasPenceresi barkod={barkod} ilkBaski={basilmadi} kapat={() => setAcik(false)} />}
    </>
  );
}

function EtiketBasPenceresi({ barkod, ilkBaski, kapat }: { barkod: string; ilkBaski: boolean; kapat: () => void }) {
  const qc = useQueryClient();
  const [asama, setAsama] = useState<"bas" | "neden">(ilkBaski ? "bas" : "neden");
  const [kaydedildi, setKaydedildi] = useState(!ilkBaski);
  const [neden, setNeden] = useState("");
  const yenile = () => qc.invalidateQueries();

  const ilk = useMutation({
    mutationFn: () => api(`/birimler/${encodeURIComponent(barkod)}/ilk-etiket`, { govde: {} }),
    onSuccess: () => {
      setKaydedildi(true);
      toast.success(`${barkod} etiketi basıldı olarak kaydedildi.`);
      yenile();
    },
    onError: (e) => {
      if (e instanceof ApiHatasi && e.kod === "ZATEN_BASILDI") {
        toast.error("Bu etiket başka bir ekrandan basılmış. Yeniden basmak için neden girin.");
        setAsama("neden");
        yenile();
      } else toast.error(hataMesaji(e, "Baskı kaydedilemedi."));
    },
  });
  const yeniden = useMutation({
    mutationFn: () => api(`/birimler/${encodeURIComponent(barkod)}/etiket`, { govde: { neden: neden.trim() } }),
    onSuccess: () => {
      setKaydedildi(true);
      setAsama("bas");
      yenile();
    },
    onError: (e) => toast.error(hataMesaji(e, "Yeniden baskı kaydedilemedi.")),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      {/* Pencere tablo satirinin icinde acilir: tiklamalar satira gidip baska pencere acmasin */}
      <DialogContent className="max-h-[94vh] max-w-2xl overflow-y-auto p-0" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <PencereBasligi ust={asama === "neden" ? "Etiket · yeniden baskı" : "Etiket"} baslik={barkod} mono />
        <div className="space-y-4 px-6 pb-6">
          {asama === "neden" ? (
            <>
              <p className="text-sm text-tas-600">
                Bu etiket daha önce basıldı. Aynı barkodla ikinci bir etiket basılacak; kaçıncı kopya olduğu ve nedeni kayda geçer.
              </p>
              <label className="block">
                <span className="text-xs font-semibold uppercase tracking-wider text-tas-500">Yeniden baskı nedeni</span>
                <input
                  className="mt-1 h-10 w-full rounded-lg border border-tas-300 px-3 text-sm outline-none focus:border-unity focus:ring-2 focus:ring-unity/15"
                  value={neden}
                  onChange={(e) => setNeden(e.target.value)}
                  placeholder="Etiket yırtıldı / yazıcı bozuk bastı"
                  autoFocus
                />
              </label>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={kapat}>
                  Vazgeç
                </Button>
                <Button onClick={() => yeniden.mutate()} disabled={neden.trim().length < 3 || yeniden.isPending} className="bg-unity hover:bg-unity-koyu">
                  {yeniden.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Devam
                </Button>
              </div>
            </>
          ) : (
            <>
              {!kaydedildi && (
                <p className="rounded-lg bg-tas-100 px-3 py-2 text-xs text-tas-600">
                  Aşağıdaki düğmelerden biriyle basın; baskı penceresi açılınca etiket "basıldı" olarak kaydedilir.
                </p>
              )}
              <EtiketOnizleme barkod={barkod} basildi={() => !kaydedildi && !ilk.isPending && ilk.mutate()} />
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Etiketi hic basilmamis birimlerin ilk baskisini kaydeder (karar penceresinde "yazdir" acilinca).
// Baska ekrandan basilmissa (ZATEN_BASILDI) sessizce gecer.
export function useIlkBaski() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (barkod: string) => api(`/birimler/${encodeURIComponent(barkod)}/ilk-etiket`, { govde: {} }),
    onSuccess: (_v, barkod) => {
      toast.success(`${barkod} etiketi basıldı olarak kaydedildi.`);
      qc.invalidateQueries();
    },
    onError: (e) => {
      if (e instanceof ApiHatasi && e.kod === "ZATEN_BASILDI") return;
      toast.error(hataMesaji(e, "Baskı kaydedilemedi."));
    },
  });
}
