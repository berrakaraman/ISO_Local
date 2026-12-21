// Belgeler (Depo Paket 1, 18 Aralik 2026): fatura, irsaliye, analiz sertifikasi (CoA)...
// Belge teslimata (kamyon / irsaliye) ya da tek bir hammadde lotuna baglanir. Her dosya bicimi kabul edilir (en fazla
// 20 MB). Belge silinmez; yanlis yuklenen gerekceyle iptal edilir. Dosya veritabaninda durur (gece yedegine girer).
// Hammaddenin gorundugu her yerden belgeye ulasilir: mal kabul kaydi, Depo Gorunumu (atac isareti), Belgeler sekmesi.
import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Download, ExternalLink, FileText, Loader2, Paperclip, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Alan, PencereBasligi, girdi } from "@/components/iso/FormParcalari";
import { api, ApiHatasi, hataMesaji } from "@/lib/api";
import { oturumKapat, oturumOku, rolVar, useOturum } from "@/lib/oturum";
import { tarihSaat, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";
import { EtiketDugmesi } from "@/components/barkod/EtiketBasici";

export const BELGE_TURU: Record<string, string> = { FATURA: "Fatura", IRSALIYE: "İrsaliye", COA: "Analiz sertifikası (CoA)", DIGER: "Diğer" };
export const BELGE_EN_COK = 20 * 1024 * 1024;

export type Belge = {
  id: string; tur: string; aciklama: string | null; dosyaAdi: string; mime: string | null; boyut: number; yuklemeZamani: string;
  yukleyenAd: string | null; teslimatNo: string | null; irsaliyeNo: string | null; faturaNo: string | null; lotNo: string | null;
  tedarikci: string | null; teslimatLotlari: string | null; iptalZamani: string | null; iptalGerekcesi: string | null; iptalEdenAd: string | null;
};

export const boyutYaz = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// Dosyayi oturumla indirir; tarayicinin acabildigi bicimler (PDF, resim, metin) yeni sekmede acilir, digerleri iner
export async function belgeyiAc(b: Pick<Belge, "id" | "dosyaAdi" | "mime">, indir = false) {
  const token = oturumOku()?.token;
  const r = await fetch(`/api/depo/belgeler/${b.id}/dosya`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (r.status === 401) {
    oturumKapat();
    return;
  }
  if (!r.ok) {
    toast.error("Belge açılamadı.");
    return;
  }
  const url = URL.createObjectURL(await r.blob());
  const acilir = !indir && /^(application\/pdf|image\/|text\/plain)/.test(b.mime || "");
  if (acilir) {
    const w = window.open(url, "_blank", "noopener");
    if (!w) toast.error("Tarayıcı yeni sekmeyi engelledi; indirme ile deneyin.");
  } else {
    const a = document.createElement("a");
    a.href = url;
    a.download = b.dosyaAdi;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Tek dosya yukler. Hedef: teslimat ya da lot (biri yeterli)
export async function belgeYukle(dosya: File, hedef: { teslimatNo?: string | null; lotNo?: string | null }, tur: string, aciklama?: string) {
  if (dosya.size > BELGE_EN_COK) throw new ApiHatasi(400, "GECERSIZ_ISTEK", `${dosya.name}: dosya en fazla 20 MB olabilir`);
  if (!dosya.size) throw new ApiHatasi(400, "GECERSIZ_ISTEK", `${dosya.name}: dosya boş`);
  const q = new URLSearchParams({ tur });
  if (hedef.teslimatNo) q.set("teslimatNo", hedef.teslimatNo);
  if (hedef.lotNo) q.set("lotNo", hedef.lotNo);
  if (aciklama) q.set("aciklama", aciklama);
  const token = oturumOku()?.token;
  const r = await fetch(`/api/depo/belgeler?${q}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Dosya-Adi": encodeURIComponent(dosya.name),
      "X-Dosya-Turu": dosya.type || "application/octet-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: dosya,
  });
  const v = await r.json().catch(() => null);
  if (!r.ok) throw new ApiHatasi(r.status, v?.hata?.kod || "HATA", v?.hata?.mesaj || `Yüklenemedi (${r.status})`);
  return v;
}

// Belge satirlari (ac / indir / iptal)
export function BelgeSatirlari({ belgeler, bos = "Belge yok." }: { belgeler?: Belge[]; bos?: string }) {
  const o = useOturum();
  const iptalEdebilir = rolVar(o, "DEPO", "KALITE");
  const [iptal, setIptal] = useState<Belge | null>(null);
  if (!belgeler?.length) return <p className="text-sm text-tas-400">{bos}</p>;
  return (
    <div className="divide-y divide-tas-100 rounded-lg border border-tas-200">
      {belgeler.map((b) => (
        <div key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
          <FileText className="h-4 w-4 shrink-0 text-tas-400" />
          <button type="button" onClick={() => belgeyiAc(b)} className="min-w-0 max-w-[260px] truncate text-left font-semibold text-murekkep underline decoration-tas-300 underline-offset-4 hover:text-unity" title={b.dosyaAdi}>
            {b.dosyaAdi}
          </button>
          <span className="rounded bg-tas-100 px-1.5 py-0.5 text-[11px] font-semibold text-tas-600">{BELGE_TURU[b.tur] || b.tur}</span>
          <span className="text-[11px] text-tas-400">
            {boyutYaz(b.boyut)} · {tr(b.yukleyenAd)} · {tarihSaat(b.yuklemeZamani)}
          </span>
          <span className="ml-auto flex gap-1">
            <button type="button" onClick={() => belgeyiAc(b)} title="Aç" className="rounded p-1 text-tas-500 hover:bg-tas-100 hover:text-unity">
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => belgeyiAc(b, true)} title="İndir" className="rounded p-1 text-tas-500 hover:bg-tas-100 hover:text-unity">
              <Download className="h-3.5 w-3.5" />
            </button>
            {iptalEdebilir && (
              <button type="button" onClick={() => setIptal(b)} title="İptal et (silinmez)" className="rounded p-1 text-tas-400 hover:bg-unity-acik hover:text-unity">
                <Ban className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
          {b.aciklama && <div className="w-full pl-7 text-xs text-tas-500">{tr(b.aciklama)}</div>}
        </div>
      ))}
      {iptal && <BelgeIptal belge={iptal} kapat={() => setIptal(null)} />}
    </div>
  );
}

function BelgeIptal({ belge, kapat }: { belge: Belge; kapat: () => void }) {
  const qc = useQueryClient();
  const [gerekce, setGerekce] = useState("");
  const m = useMutation({
    mutationFn: () => api(`/depo/belgeler/${belge.id}/iptal`, { govde: { gerekce: gerekce.trim() } }),
    onSuccess: () => {
      toast.success("Belge iptal edildi; kayıtta duruyor.");
      qc.invalidateQueries();
      kapat();
    },
    onError: (e) => toast.error(hataMesaji(e, "İptal edilemedi.")),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-w-md p-0">
        <PencereBasligi ust="Belge · iptal" baslik={belge.dosyaAdi} aciklama="Belge silinmez; listelerden kalkar, kim ne zaman neden iptal ettiği kayıtta kalır." />
        <div className="space-y-4 px-6 pb-6">
          <Alan etiket="Gerekçe">
            <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} placeholder="Yanlış dosya yüklendi" autoFocus />
          </Alan>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={kapat}>Vazgeç</Button>
            <Button onClick={() => m.mutate()} disabled={gerekce.trim().length < 5 || m.isPending} className="bg-unity hover:bg-unity-koyu">
              {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />} İptal et
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Dosya secip yukleyen kucuk form. hedef verilmezse kullanici teslimat / lot numarasini yazar.
export function BelgeYukleme({ hedef, sonra }: { hedef?: { teslimatNo?: string | null; lotNo?: string | null }; sonra?: () => void }) {
  const qc = useQueryClient();
  const giris = useRef<HTMLInputElement>(null);
  const [tur, setTur] = useState("FATURA");
  const [aciklama, setAciklama] = useState("");
  const [kayitNo, setKayitNo] = useState("");
  const [dosyalar, setDosyalar] = useState<File[]>([]);
  const [yukleniyor, setYukleniyor] = useState(false);
  const elle = !hedef;
  const yukle = async () => {
    const no = kayitNo.trim().toUpperCase();
    const h = hedef ?? (no.startsWith("MK-") ? { teslimatNo: no } : { lotNo: no });
    setYukleniyor(true);
    let tamam = 0;
    for (const f of dosyalar) {
      try {
        await belgeYukle(f, h, tur, aciklama.trim() || undefined);
        tamam++;
      } catch (e) {
        toast.error(hataMesaji(e, `${f.name} yüklenemedi.`));
      }
    }
    setYukleniyor(false);
    if (tamam) {
      toast.success(`${tamam} belge yüklendi.`);
      setDosyalar([]);
      setAciklama("");
      if (giris.current) giris.current.value = "";
      qc.invalidateQueries();
      sonra?.();
    }
  };
  return (
    <div className="space-y-3 rounded-lg border border-dashed border-tas-300 bg-tas-50/60 p-3">
      <div className={cn("grid gap-3", elle ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {elle && (
          <Alan etiket="Teslimat ya da lot no" aciklama="Mal kabul numarası (MK-…) ya da hammadde lot numarası (RM-…).">
            <input className={cn(girdi, "font-mono")} value={kayitNo} onChange={(e) => setKayitNo(e.target.value)} placeholder="MK-2612-0001" />
          </Alan>
        )}
        <Alan etiket="Belge türü">
          <select className={girdi} value={tur} onChange={(e) => setTur(e.target.value)}>
            {Object.entries(BELGE_TURU).map(([k, ad]) => (
              <option key={k} value={k}>{ad}</option>
            ))}
          </select>
        </Alan>
        <Alan etiket="Açıklama (isteğe bağlı)">
          <input className={girdi} value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
        </Alan>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={giris} type="file" multiple className="hidden" onChange={(e) => setDosyalar(Array.from(e.target.files || []))} />
        <Button type="button" variant="outline" onClick={() => giris.current?.click()} className="gap-1.5">
          <Paperclip className="h-4 w-4" /> Dosya seç
        </Button>
        <span className="min-w-0 flex-1 truncate text-xs text-tas-500">
          {dosyalar.length ? dosyalar.map((f) => `${f.name} (${boyutYaz(f.size)})`).join(", ") : "Her biçim olur (PDF, fotoğraf, Excel…), en fazla 20 MB."}
        </span>
        <Button type="button" onClick={yukle} disabled={!dosyalar.length || yukleniyor || (elle && kayitNo.trim().length < 6)} className="gap-1.5 bg-unity hover:bg-unity-koyu">
          {yukleniyor ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Yükle
        </Button>
      </div>
    </div>
  );
}

// Hammadde lotunun teslimati, paletleri ve belgeleri (mal kabul kaydi ayrintisinda ve Depo Gorunumu'nde)
type LotBilgisi = {
  lotNo: string;
  teslimat: { no: string; tedarikci: string; irsaliyeNo: string | null; faturaNo: string | null; gelisTarihi: string } | null;
  paletler: { barkod: string; sira: number; paketSayisi: number; miktar: number; raf: string | null }[];
  belgeler: Belge[];
};
export function LotBelgeBolumu({ lotNo, baslik }: { lotNo: string; baslik?: ReactNode }) {
  const o = useOturum();
  const q = useQuery({ queryKey: ["depo", "lot", lotNo], queryFn: () => api<LotBilgisi>(`/depo/lot/${encodeURIComponent(lotNo)}`) });
  const [yukle, setYukle] = useState(false);
  const d = q.data;
  return (
    <section className="rounded-xl border border-tas-200 p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-display text-lg font-bold text-murekkep">
          <Paperclip className="h-4 w-4 text-unity" /> {baslik || "Teslimat ve belgeler"}
        </h3>
        {rolVar(o, "DEPO", "KALITE") && (
          <button type="button" onClick={() => setYukle(!yukle)} className="rounded-md border border-tas-200 px-2.5 py-1 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity">
            Belge ekle
          </button>
        )}
      </div>
      {!d ? (
        <Loader2 className="mx-auto my-3 h-4 w-4 animate-spin text-tas-400" />
      ) : (
        <div className="space-y-3 text-sm">
          {d.teslimat ? (
            <div className="rounded-lg bg-tas-50 px-3 py-2 text-xs text-tas-600">
              Teslimat <b className="font-mono text-murekkep">{d.teslimat.no}</b> · {tr(d.teslimat.tedarikci)} · irsaliye {d.teslimat.irsaliyeNo || "—"} · fatura{" "}
              {d.teslimat.faturaNo || "—"}
            </div>
          ) : (
            <p className="text-xs text-tas-400">Bu lot teslimat kaydı olmadan girilmiş (eski kayıt). Belgeyi doğrudan lota ekleyebilirsiniz.</p>
          )}
          {d.paletler.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {d.paletler.map((p) => (
                <span key={p.barkod} className="flex items-center gap-2 rounded-md bg-tas-100 py-1 pl-2 pr-1 text-[11px] text-tas-600">
                  <span>
                    <b className="font-mono text-murekkep">{p.barkod}</b> · {p.paketSayisi} paket · {p.raf || "—"}
                  </span>
                  <EtiketDugmesi satir kodlar={[p.barkod]} yazi="Etiket" baslik={`${p.barkod} palet etiketi`} />
                </span>
              ))}
            </div>
          )}
          {yukle && <BelgeYukleme hedef={d.teslimat ? { teslimatNo: d.teslimat.no } : { lotNo }} sonra={() => setYukle(false)} />}
          {yukle && d.teslimat && (
            <p className="-mt-1 text-[11px] text-tas-400">Belge teslimata eklenir; teslimattaki bütün hammaddelerde görünür. Yalnız bu lota ait sertifika için Depo → Belgeler'de lot numarasını yazın.</p>
          )}
          <BelgeSatirlari belgeler={d.belgeler} bos="Bu hammaddeye ait belge yok." />
        </div>
      )}
    </section>
  );
}

// Depo Gorunumu'nde atac isaretine basinca acilan pencere
export function LotBelgePenceresi({ lotNo, kapat }: { lotNo: string; kapat: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto p-0">
        <PencereBasligi ust="Hammadde lotu" baslik={lotNo} mono />
        <div className="px-6 pb-6">
          <LotBelgeBolumu lotNo={lotNo} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Depo -> Belgeler sekmesi: butun belgeler, arama ve tur filtresi
export function DepoBelgeleri() {
  const o = useOturum();
  const [ara, setAra] = useState("");
  const [tur, setTur] = useState("");
  const [yukle, setYukle] = useState(false);
  const q = useQuery({
    queryKey: ["depo", "belgeler", ara.trim(), tur],
    queryFn: () => api<Belge[]>(`/depo/belgeler?${new URLSearchParams({ ...(ara.trim() ? { ara: ara.trim() } : {}), ...(tur ? { tur } : {}) })}`),
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tas-400" />
          <input className={cn(girdi, "pl-9")} value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Tedarikçi, irsaliye, fatura, lot, dosya adı" />
        </div>
        <select className={cn(girdi, "w-56")} value={tur} onChange={(e) => setTur(e.target.value)}>
          <option value="">Bütün türler</option>
          {Object.entries(BELGE_TURU).map(([k, ad]) => (
            <option key={k} value={k}>{ad}</option>
          ))}
        </select>
        {rolVar(o, "DEPO", "KALITE") && (
          <Button onClick={() => setYukle(!yukle)} className="ml-auto gap-1.5 bg-unity hover:bg-unity-koyu">
            <Upload className="h-4 w-4" /> Belge yükle
          </Button>
        )}
      </div>
      {yukle && <BelgeYukleme sonra={() => setYukle(false)} />}
      <div className="overflow-x-auto rounded-xl border border-tas-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-tas-200 bg-tas-50 text-left text-[11px] uppercase tracking-wider text-tas-500">
              <th className="px-3 py-2.5 font-semibold">Belge</th>
              <th className="px-3 py-2.5 font-semibold">Tür</th>
              <th className="px-3 py-2.5 font-semibold">Teslimat / lot</th>
              <th className="px-3 py-2.5 font-semibold">Tedarikçi</th>
              <th className="px-3 py-2.5 font-semibold">Yükleyen</th>
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-tas-100">
            {q.isLoading && (
              <tr>
                <td colSpan={6} className="py-6 text-center"><Loader2 className="mx-auto h-4 w-4 animate-spin text-tas-400" /></td>
              </tr>
            )}
            {q.data?.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-sm text-tas-400">Belge yok. Mal kabulde ya da buradan yüklenir.</td>
              </tr>
            )}
            {q.data?.map((b) => (
              <tr key={b.id} className="align-top">
                <td className="px-3 py-2">
                  <button type="button" onClick={() => belgeyiAc(b)} className="max-w-[280px] truncate text-left font-semibold text-murekkep underline decoration-tas-300 underline-offset-4 hover:text-unity" title={b.dosyaAdi}>
                    {b.dosyaAdi}
                  </button>
                  <div className="text-[11px] text-tas-400">{boyutYaz(b.boyut)}{b.aciklama ? ` · ${tr(b.aciklama)}` : ""}</div>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs">{BELGE_TURU[b.tur] || b.tur}</td>
                <td className="whitespace-nowrap px-3 py-2 text-xs">
                  {b.teslimatNo ? (
                    <>
                      <div className="font-mono font-semibold">{b.teslimatNo}</div>
                      <div className="text-tas-500">irsaliye {b.irsaliyeNo || "—"} · fatura {b.faturaNo || "—"}</div>
                      {b.teslimatLotlari && <div className="font-mono text-[11px] text-tas-400">{b.teslimatLotlari}</div>}
                    </>
                  ) : (
                    <div className="font-mono font-semibold">{b.lotNo}</div>
                  )}
                </td>
                <td className="px-3 py-2 text-xs">{tr(b.tedarikci) || "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-tas-500">{tr(b.yukleyenAd)}<div>{tarihSaat(b.yuklemeZamani)}</div></td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <button type="button" onClick={() => belgeyiAc(b, true)} title="İndir" className="rounded p-1 text-tas-500 hover:bg-tas-100 hover:text-unity">
                    <Download className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-tas-400">Belgeler silinmez; yanlış yüklenen belge mal kabul kaydından gerekçeyle iptal edilir. Dosyalar her gece veritabanıyla birlikte yedeklenir.</p>
    </div>
  );
}
