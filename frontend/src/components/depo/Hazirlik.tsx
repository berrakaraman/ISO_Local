// Depo -> Hareketler -> Is emri hazirligi (Depo Paket 1, 18 Aralik 2026).
// Akis: sef is emrini acar (depoda yeterli onayli hammadde yoksa acilmaz) -> is burada depocunun onune duser ->
// depocu receteye gore hammaddeyi raftan alir, okutup "Hazirla" der (stoktan duser, makine yanina konur) ->
// operator makinede barkodu okutup yukler. Kural acikken operator hazirlanmamis ambalaji yukleyemez.
// Oneriler: en eski giren once (FIFO), rafi yazili. Ambalajin bir kismi alinirsa ambalaj bolunur, yeni etiket basilir.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, ChevronRight, PackageCheck, ScanBarcode } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { EtiketListesi, girdi } from "@/components/iso/FormParcalari";
import { EtiketDugmesi } from "@/components/barkod/EtiketBasici";
import { nokta, sayiMi, useIslem } from "@/components/iso/Islem";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { durumAdi, sayi, tr } from "@/lib/sozluk";
import { barkodAyikla } from "@/components/izle/BarkodArama";
import { cn } from "@/lib/utils";

type Oneri = { barkod: string; miktar: number; olcuBirimi: string; yer: string | null; lotNo: string; paletBarkod: string | null };
type Kalem = { malzemeId: string; kod: string; ad: string; olcuBirimi: string; ihtiyac: number; teslim: number; kalan: number; oneriler: Oneri[] };
type Hazirlanan = { barkod: string; durum: "HAZIR" | "KULLANILDI"; miktar: number; kalan: number; olcuBirimi: string; yer: string | null; malzemeKod: string; hazirlayanAd: string | null };
type Is = {
  id: string; no: string; durum: string; hedefMiktar: number; makineKod: string; urunKod: string; urunAd: string; urunBirimi: string;
  planlananTarih: string | null; onayDurum: string | null; hazir: boolean; kalemler: Kalem[]; hazirlananlar: Hazirlanan[];
};
type Cevap = {
  ayar: { isEmriStokKontrolu: boolean; depoHazirlikZorunlu: boolean };
  isler: Is[];
  iadeBekleyen: { barkod: string; miktar: number; olcuBirimi: string; yer: string | null; isEmriNo: string; isEmriDurum: string }[];
};

const rafAdi = (y?: string | null) => (y ? y.replace(/^DEPO:?/, "") || "yeri belirsiz" : "—");

export function Hazirlik() {
  const q = useQuery({ queryKey: ["depo", "hazirlik"], queryFn: () => api<Cevap>("/depo/hazirlik"), refetchInterval: 15_000 });
  const [acik, setAcik] = useState<string | null>(null);
  const d = q.data;
  if (!d) return <p className="text-sm text-tas-400">Yükleniyor…</p>;
  const bekleyen = d.isler.filter((x) => !x.hazir);
  const hazir = d.isler.filter((x) => x.hazir);
  const seciliNo = acik ?? bekleyen[0]?.no ?? null;
  return (
    <div className="space-y-4">
      <p className="text-sm text-tas-500">
        Şefin açtığı işler burada. Hammaddeyi raftan alın, barkodu okutup <b className="text-murekkep">Hazırla</b> deyin: stoktan düşer, makine yanına konur.
        {d.ayar.depoHazirlikZorunlu && " Operatör yalnızca burada hazırlanan ambalajı makineye yükleyebilir."}
      </p>

      {d.iadeBekleyen.length > 0 && (
        <div className="rounded-lg border border-dikkat/30 bg-dikkat-acik px-4 py-3 text-sm text-dikkat">
          <b>Kapanan işlerden kenarda kalan:</b> {d.iadeBekleyen.map((x) => `${x.barkod} (${x.isEmriNo})`).join(", ")}. Hattan iade ile depoya geri alın.
        </div>
      )}

      {!d.isler.length && (
        <div className="rounded-xl border border-tas-200 bg-white p-8 text-center text-sm text-tas-500">
          <PackageCheck className="mx-auto mb-2 h-6 w-6 text-uygun" />
          Hazırlanacak iş yok.
        </div>
      )}

      {bekleyen.map((x) => (
        <IsKarti key={x.no} is={x} acik={seciliNo === x.no} ac={() => setAcik(seciliNo === x.no ? "" : x.no)} />
      ))}

      {hazir.length > 0 && (
        <div className="pt-2">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-tas-400">Hazır ({hazir.length})</div>
          <div className="space-y-2">
            {hazir.map((x) => (
              <IsKarti key={x.no} is={x} acik={seciliNo === x.no} ac={() => setAcik(seciliNo === x.no ? "" : x.no)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function IsKarti({ is: x, acik, ac }: { is: Is; acik: boolean; ac: () => void }) {
  const toplamIhtiyac = x.kalemler.reduce((t, k) => t + k.ihtiyac, 0);
  const toplamTeslim = x.kalemler.reduce((t, k) => t + Math.min(k.teslim, k.ihtiyac), 0);
  const yuzde = toplamIhtiyac > 0 ? Math.min(100, (toplamTeslim / toplamIhtiyac) * 100) : 100;
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-white", acik ? "border-murekkep/30 shadow-sm" : "border-tas-200")}>
      <button type="button" onClick={ac} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left">
        {acik ? <ChevronDown className="h-4 w-4 text-tas-400" /> : <ChevronRight className="h-4 w-4 text-tas-400" />}
        <span className="font-mono text-sm font-bold text-murekkep">{x.no}</span>
        <span className="text-sm text-tas-600">
          {x.makineKod} · {x.urunKod} · {sayi(x.hedefMiktar, 0)} {x.urunBirimi}
        </span>
        <span className="text-xs text-tas-400">{durumAdi(x.durum)}{x.onayDurum === "BEKLIYOR" ? " · onay bekliyor" : ""}</span>
        <span className="ml-auto flex items-center gap-2">
          <span className="h-1.5 w-28 overflow-hidden rounded-full bg-tas-100">
            <span className={cn("block h-full rounded-full", x.hazir ? "bg-uygun" : "bg-dikkat")} style={{ width: `${yuzde}%` }} />
          </span>
          {x.hazir ? (
            <span className="flex items-center gap-1 text-xs font-semibold text-uygun">
              <CheckCircle2 className="h-3.5 w-3.5" /> Hazır
            </span>
          ) : (
            <span className="text-xs font-semibold text-dikkat">%{sayi(yuzde, 0)} hazır</span>
          )}
        </span>
      </button>
      {acik && <IsAyrinti is={x} />}
    </div>
  );
}

function IsAyrinti({ is: x }: { is: Is }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ barkod: "", miktar: "" });
  const [etiket, setEtiket] = useState<string[]>([]);
  const m = useIslem(
    () => api<any>("/hammadde/cekis", { govde: { barkod: barkodAyikla(v.barkod), isEmriNo: x.no, miktar: v.miktar ? nokta(v.miktar) : undefined } }),
    {
      basari: (c) => `${c.birim.barkod} hazırlandı (${sayi(c.birim.miktar)} ${c.birim.olcuBirimi})${c.kalanAnaAmbalaj ? ` · ana ambalajda ${sayi(c.kalanAnaAmbalaj)} kaldı` : ""}`,
      sonra: (c) => {
        setEtiket(c.etiket ? [c.birim.barkod] : []);
        setV({ barkod: "", miktar: "" });
        qc.invalidateQueries({ queryKey: ["depo"] });
      },
    },
  );
  return (
    <div className="space-y-4 border-t border-tas-100 px-4 pb-4 pt-3">
      <div className="flex items-center justify-between gap-3 text-xs text-tas-500">
        <span>Hazırladığınız malzemenin yanına iş emri etiketini koyun; operatör hangi işe ait olduğunu görür.</span>
        <EtiketDugmesi satir kodlar={[x.no]} yazi="İş emri etiketi" baslik={`${x.no} iş emri etiketi`} />
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-tas-400">
            <th className="py-1.5 font-semibold">Hammadde</th>
            <th className="py-1.5 text-right font-semibold">Gerekli</th>
            <th className="py-1.5 text-right font-semibold">Hazırlanan</th>
            <th className="py-1.5 text-right font-semibold">Kalan</th>
            <th className="py-1.5 pl-4 font-semibold">Raftan alın</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-tas-100">
          {x.kalemler.map((k) => (
            <tr key={k.malzemeId} className="align-top">
              <td className="py-2">
                <div className="font-semibold text-murekkep">{k.kod}</div>
                <div className="text-[11px] text-tas-500">{tr(k.ad)}</div>
              </td>
              <td className="sayi py-2 text-right">{sayi(k.ihtiyac)} {k.olcuBirimi}</td>
              <td className="sayi py-2 text-right">{sayi(k.teslim)}</td>
              <td className={cn("sayi py-2 text-right font-semibold", k.kalan > 0 ? "text-dikkat" : "text-uygun")}>{k.kalan > 0 ? sayi(k.kalan) : "Tamam"}</td>
              <td className="py-2 pl-4">
                {k.oneriler.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {k.oneriler.map((o) => (
                      <button
                        key={o.barkod}
                        type="button"
                        onClick={() => setV({ barkod: o.barkod, miktar: "" })}
                        title="Barkodu forma yaz"
                        className="rounded-md border border-tas-200 bg-tas-50 px-2 py-1 text-left text-[11px] hover:border-unity"
                      >
                        <span className="font-mono font-semibold text-murekkep">{o.barkod}</span>
                        <span className="text-tas-500"> · {sayi(o.miktar)} {o.olcuBirimi} · {rafAdi(o.yer)}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-tas-400">{k.kalan > 0 ? "Depoda uygun ambalaj yok" : "—"}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {!x.hazir && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (v.barkod && (!v.miktar || sayiMi(v.miktar))) m.mutate();
          }}
          className="flex flex-wrap items-end gap-2 rounded-lg bg-tas-50 p-3"
        >
          <label className="min-w-[240px] flex-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-tas-500">Ambalaj barkodu</span>
            <div className="relative mt-1">
              <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-tas-400" />
              <input className={cn(girdi, "h-11 pl-11 font-mono")} value={v.barkod} onChange={(e) => setV({ ...v, barkod: e.target.value })} placeholder="Okutun ya da yazın" autoFocus spellCheck={false} />
            </div>
          </label>
          <label className="w-40">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-tas-500">Miktar (boş = tamamı)</span>
            <input className={cn(girdi, "mt-1 h-11")} inputMode="decimal" value={v.miktar} onChange={(e) => setV({ ...v, miktar: e.target.value })} />
          </label>
          <Button type="submit" disabled={!v.barkod || m.isPending || (!!v.miktar && !sayiMi(v.miktar))} className="h-11 bg-unity px-5 font-semibold hover:bg-unity-koyu">
            Hazırla
          </Button>
        </form>
      )}
      {etiket.length > 0 && <EtiketListesi barkodlar={etiket} baslik="Bölünen ambalajın yeni etiketi" />}

      {x.hazirlananlar.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-tas-400">Bu iş için hazırlananlar</div>
          <div className="flex flex-wrap gap-1.5">
            {x.hazirlananlar.map((h) => (
              <span key={h.barkod} className={cn("rounded-md px-2 py-1 text-[11px]", h.durum === "KULLANILDI" ? "bg-uygun-acik text-uygun" : "bg-tas-100 text-tas-600")}>
                <Link to="/izle/$barkod" params={{ barkod: h.barkod } as any} className="font-mono font-semibold underline-offset-2 hover:underline">
                  {h.barkod}
                </Link>{" "}
                · {sayi(h.miktar)} {h.olcuBirimi} · {h.durum === "KULLANILDI" ? "makinede" : "kenarda bekliyor"}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
