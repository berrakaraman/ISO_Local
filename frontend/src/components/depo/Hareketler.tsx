// Depo -> Hareketler: is emri hazirligi, hattan iade, rafa yerlestirme, yeniden kesim, dogrudan hurda, etiket yeniden basma.
// (Eski "Depo Islemleri" sayfasi; 18 Aralik 2026'dan beri Depo sayfasinin bir sekmesi.)
// Her islemde once okutulan barkodun durumu gosterilir; kurallar backend'de denetlenir
// (onaysiz malzeme cekilemez, karantinadaki parca rafa konamaz, sevk edilmis parca hurdaya ayrilamaz...).
// "Depodan cekis" artik "Is emri hazirligi"dir (components/depo/Hazirlik.tsx): depo, sefin actigi is icin
// hammaddeyi hazirlayip kenara koyar; operator okutup makineye yukler.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ScanBarcode } from "lucide-react";
import { Alan, BarkodLink, EtiketListesi, girdi } from "@/components/iso/FormParcalari";
import { IslemFormu, nokta, sayiMi, useIslem } from "@/components/iso/Islem";
import { api } from "@/lib/api";
import { useTanimlar } from "@/lib/tanimlar";
import { rolVar, useOturum } from "@/lib/oturum";
import { BIRIM_TIPI, durumAdi, sayi, tr } from "@/lib/sozluk";
import { barkodAyikla } from "@/components/izle/BarkodArama";
import { cn } from "@/lib/utils";
import { EtiketPaneli } from "@/components/barkod/EtiketBasici";
import { Button } from "@/components/ui/button";
import { Hazirlik } from "./Hazirlik";

export type HareketSekme = "hazirlik" | "iade" | "yerlestir" | "bol" | "hurda" | "etiket";

export function hareketSekmeleri(o: ReturnType<typeof useOturum>): { k: HareketSekme; ad: string }[] {
  return [
    ...(rolVar(o, "DEPO", "SEF") ? [{ k: "hazirlik" as const, ad: "İş emri hazırlığı" }] : []),
    ...(rolVar(o, "DEPO", "OPERATOR", "SEF") ? [{ k: "iade" as const, ad: "Hattan iade" }] : []),
    ...(rolVar(o, "DEPO", "SEF", "KALITE") ? [{ k: "yerlestir" as const, ad: "Rafa yerleştir" }] : []),
    ...(rolVar(o, "OPERATOR", "SEF", "DEPO") ? [{ k: "bol" as const, ad: "Yeniden kesim" }] : []),
    ...(rolVar(o, "KALITE", "SEF") ? [{ k: "hurda" as const, ad: "Doğrudan hurda" }] : []),
    { k: "etiket", ad: "Etiket bas" },
  ];
}

export function DepoHareketleri({ sekme, sec }: { sekme?: HareketSekme; sec: (k: HareketSekme) => void }) {
  const o = useOturum();
  const sekmeler = hareketSekmeleri(o);
  const aktif = sekmeler.find((x) => x.k === sekme)?.k ?? sekmeler[0]?.k;
  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-1.5">
        {sekmeler.map((x) => (
          <button
            key={x.k}
            type="button"
            onClick={() => sec(x.k)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition",
              aktif === x.k ? "border-murekkep bg-murekkep text-white" : "border-tas-200 bg-white text-tas-600 hover:border-tas-400 hover:text-murekkep",
            )}
          >
            {x.ad}
          </button>
        ))}
      </div>
      {aktif === "hazirlik" && <Hazirlik />}
      <div className="max-w-4xl">
        {aktif === "iade" && <Iade />}
        {aktif === "yerlestir" && <Yerlestir />}
        {aktif === "bol" && <Bol />}
        {aktif === "hurda" && <Hurda />}
        {aktif === "etiket" && <EtiketBas />}
      </div>
    </div>
  );
}

// Okutulan barkodun ne oldugunu gosterir
export function BarkodGirisi({ deger, onChange, ipucu }: { deger: string; onChange: (v: string) => void; ipucu?: string }) {
  const b = barkodAyikla(deger);
  const q = useQuery({
    queryKey: ["barkod", b],
    queryFn: () => api<any>(`/barkod/${encodeURIComponent(b)}`),
    enabled: b.length >= 6,
    retry: false,
  });
  const x = q.data?.birim;
  return (
    <Alan etiket="Barkod" ipucu={ipucu}>
      <div className="relative">
        <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-tas-400" />
        <input className={cn(girdi, "h-11 pl-11 font-mono")} autoFocus value={deger} onChange={(e) => onChange(e.target.value)} placeholder="Okutun ya da yazın" spellCheck={false} />
      </div>
      {b.length >= 6 && (
        <div className="mt-1.5 text-xs">
          {q.isError &&
            (/-P\d+$/.test(b) ? (
              <span className="text-tas-600">Palet barkodu: paletteki paketler birlikte taşınır.</span>
            ) : (
              <span className="text-unity">Barkod bulunamadı.</span>
            ))}
          {x && (
            <span className="text-tas-600">
              <BarkodLink barkod={x.barkod} /> · {BIRIM_TIPI[x.tip]?.ad || x.tip} · {tr(x.malzemeKod || x.urunKod)} ·{" "}
              <b className={cn(x.bloke && "text-unity")}>{x.bloke ? "BLOKE · " : ""}{durumAdi(x.durum)}</b> · {sayi(x.miktar)} {x.olcuBirimi} · yer: {x.yer || "—"}
              {x.bagliIsEmri && <> · makinede ({x.bagliIsEmri})</>}
            </span>
          )}
        </div>
      )}
    </Alan>
  );
}

function Iade() {
  const t = useTanimlar();
  const [v, setV] = useState({ barkod: "", kalanMiktar: "", depoYeri: "" });
  const m = useIslem(
    () => api<any>("/hammadde/iade", { govde: { barkod: barkodAyikla(v.barkod), kalanMiktar: v.kalanMiktar ? nokta(v.kalanMiktar) : undefined, depoYeri: v.depoYeri || undefined } }),
    { basari: (c) => `${c.barkod} depoya alındı (${sayi(c.miktar)} ${c.olcuBirimi})`, sonra: () => setV({ barkod: "", kalanMiktar: "", depoYeri: v.depoYeri }) },
  );
  return (
    <IslemFormu
      baslik="Hattan depoya iade"
      aciklama="İş emrine bağlı olmayan, hattaki ambalaj tartılıp depoya alınır. Tartımda eksik çıkan miktar hurda (iade eksiği) olarak yazılır. İş emrine bağlı ambalaj, iş bitirilirken iade edilir."
      dugme="İade al"
      devreDisi={!v.barkod || (!!v.kalanMiktar && !sayiMi(v.kalanMiktar))}
      bekliyor={m.isPending}
      onGonder={() => m.mutate()}
    >
      <BarkodGirisi deger={v.barkod} onChange={(barkod) => setV({ ...v, barkod })} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Alan etiket="Tartılan kalan miktar (boş = değişmedi)">
          <input className={girdi} inputMode="decimal" value={v.kalanMiktar} onChange={(e) => setV({ ...v, kalanMiktar: e.target.value })} />
        </Alan>
        <Alan etiket="Depo yeri">
          <select className={girdi} value={v.depoYeri} onChange={(e) => setV({ ...v, depoYeri: e.target.value })}>
            <option value="">Belirtilmedi</option>
            {t.data?.["depo-yerleri"].filter((y) => y.tip === "RAF").map((y) => (
              <option key={y.kod} value={y.kod}>
                {y.kod} {y.ad ? `— ${tr(y.ad)}` : ""}
              </option>
            ))}
          </select>
        </Alan>
      </div>
    </IslemFormu>
  );
}

function Yerlestir() {
  const t = useTanimlar();
  const [v, setV] = useState({ barkod: "", yerKodu: "" });
  const m = useIslem(() => api<any>(`/birimler/${encodeURIComponent(barkodAyikla(v.barkod))}/yerlestir`, { govde: { yerKodu: v.yerKodu } }), {
    basari: (c) => (c.palet ? `${c.palet}: ${c.tasinan.length} paket → ${c.yer}` : `${c.barkod} → ${c.yer}`),
    sonra: () => setV({ ...v, barkod: "" }),
  });
  return (
    <IslemFormu
      baslik="Rafa / alana yerleştir"
      aciklama="Karantinadaki ya da karar bekleyen malzeme rafa konamaz (karantina alanına konur); şahit numune yalnızca numune dolabına konur."
      dugme="Yerleştir"
      devreDisi={!v.barkod || !v.yerKodu}
      bekliyor={m.isPending}
      onGonder={() => m.mutate()}
    >
      <BarkodGirisi deger={v.barkod} onChange={(barkod) => setV({ ...v, barkod })} ipucu="Paket ya da palet barkodu. Palet (…-P1) okutulursa içindeki bütün paketler birlikte taşınır." />
      <Alan etiket="Yer">
        <select className={girdi} value={v.yerKodu} onChange={(e) => setV({ ...v, yerKodu: e.target.value })}>
          <option value="">Seçiniz</option>
          {t.data?.["depo-yerleri"].map((y) => (
            <option key={y.kod} value={y.kod}>
              {y.kod} · {y.tip} {y.ad ? `— ${tr(y.ad)}` : ""}
            </option>
          ))}
        </select>
      </Alan>
    </IslemFormu>
  );
}

function Bol() {
  const [v, setV] = useState({ barkod: "", parcalar: "" });
  const [etiketler, setEtiketler] = useState<string[]>([]);
  const parcalar = v.parcalar.split(/[;\s]+/).filter(Boolean).map((x) => Number(nokta(x)));
  const gecerli = parcalar.length >= 2 && parcalar.every((x) => Number.isFinite(x) && x > 0);
  const toplam = Math.round(parcalar.reduce((a, x) => a + (Number.isFinite(x) ? x : 0), 0) * 1000) / 1000;
  const b = barkodAyikla(v.barkod);
  const bilgi = useQuery({ queryKey: ["barkod", b], queryFn: () => api<any>(`/barkod/${encodeURIComponent(b)}`), enabled: b.length >= 6, retry: false });
  const mevcut = bilgi.data?.birim?.miktar as number | undefined;
  const m = useIslem(() => api<any>(`/lotlar/birim/${encodeURIComponent(b)}/bol`, { govde: { parcalar } }), {
    basari: (c) => `${c.eski} ${c.yeniler.length} parçaya bölündü`,
    sonra: (c) => {
      setEtiketler(c.yeniler.map((x: any) => x.barkod));
      setV({ barkod: "", parcalar: "" });
    },
  });
  return (
    <div className="space-y-4">
      <IslemFormu
        baslik="Yeniden kesim (bölme)"
        aciklama="Serbest ya da depodaki makara yeni boylara kesilir. Her parçaya aynı lot altında yeni barkod verilir; artan boy kesim firesi olarak hurdaya yazılır."
        dugme="Kes ve etiket bas"
        devreDisi={!b || !gecerli || (mevcut !== undefined && toplam > mevcut)}
        bekliyor={m.isPending}
        onGonder={() => m.mutate()}
      >
        <BarkodGirisi deger={v.barkod} onChange={(barkod) => setV({ ...v, barkod })} />
        <Alan etiket="Parça boyları (boşluk ya da ; ile)" ipucu="Örnek: 50 50 ya da 20;29,5">
          <input className={girdi} value={v.parcalar} onChange={(e) => setV({ ...v, parcalar: e.target.value })} placeholder="50 50" />
        </Alan>
        {gecerli && mevcut !== undefined && (
          <div className={cn("rounded-lg px-3 py-2 text-sm", toplam > mevcut ? "bg-sorun-acik text-unity-koyu" : "bg-tas-50 text-tas-600")}>
            {parcalar.length} parça · toplam {sayi(toplam, 3)} · mevcut {sayi(mevcut, 3)} →{" "}
            {toplam > mevcut ? <b>toplam mevcut boydan fazla</b> : <>fire {sayi(Math.round((mevcut - toplam) * 1000) / 1000, 3)}</>}
          </div>
        )}
      </IslemFormu>
      {etiketler.length > 0 && <EtiketListesi barkodlar={etiketler} />}
    </div>
  );
}

function Hurda() {
  const [v, setV] = useState({ barkod: "", miktar: "", neden: "" });
  const m = useIslem(
    () => api<any>("/kalite/hurda", { govde: { barkod: barkodAyikla(v.barkod), miktar: v.miktar ? nokta(v.miktar) : undefined, neden: v.neden } }),
    { basari: (c) => `${c.barkod}: ${sayi(c.hurda)} hurdaya yazıldı, kalan ${sayi(c.kalan)}`, sonra: () => setV({ barkod: "", miktar: "", neden: "" }) },
  );
  return (
    <IslemFormu
      baslik="Doğrudan hurda"
      aciklama="Hammadde ya da mamulün bir kısmı veya tamamı hurdaya ayrılır. Sevk edilmiş, sevkiyata ayrılmış ya da makineye bağlı birim hurdaya ayrılamaz."
      dugme="Hurdaya yaz"
      devreDisi={!v.barkod || v.neden.trim().length < 3 || (!!v.miktar && !sayiMi(v.miktar))}
      bekliyor={m.isPending}
      onGonder={() => m.mutate()}
    >
      <BarkodGirisi deger={v.barkod} onChange={(barkod) => setV({ ...v, barkod })} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Alan etiket="Miktar (boş = tamamı)">
          <input className={girdi} inputMode="decimal" value={v.miktar} onChange={(e) => setV({ ...v, miktar: e.target.value })} />
        </Alan>
        <Alan etiket="Neden">
          <input className={girdi} value={v.neden} onChange={(e) => setV({ ...v, neden: e.target.value })} placeholder="Uç kısmı ezik" />
        </Alan>
      </div>
    </IslemFormu>
  );
}

// Etiket bas (18 Aralik 2026): sistemdeki HER etiket burada basilir. Okutulan / yazilan numaranin ne oldugu
// kendiliginden bulunur: ambalaj, palet, top, parca, karantina, numune, raf, makine, is emri, sevkiyat, olcum aleti.
// Parca / ambalaj etiketi daha once basildiysa neden sorulur ve kopya kaydedilir. Kullanilamaz parcanin durum
// etiketi (BLOKE / RET / KARANTINA / HURDA) da buradan basilir.
function EtiketBas() {
  const [yazi, setYazi] = useState("");
  const [kod, setKod] = useState<string | null>(null);
  const goster = () => {
    const k = barkodAyikla(yazi);
    if (k) setKod(k);
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          goster();
        }}
        className="space-y-3 rounded-xl border border-tas-200 bg-white p-5"
      >
        <div className="font-display text-lg font-bold text-murekkep">Etiket bas</div>
        <p className="text-sm text-tas-500">
          Barkodu okutun ya da numarayı yazın. Ambalaj, palet, top, parça, raf, makine, iş emri, sevkiyat ve ölçüm aletinin etiketi buradan basılır.
        </p>
        <div className="relative">
          <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-tas-400" />
          <input
            className={cn(girdi, "h-11 pl-11 font-mono")}
            autoFocus
            value={yazi}
            onChange={(e) => setYazi(e.target.value)}
            placeholder="Örnek: RM-2612-0005-01, YR-D1-R01, OR05"
            spellCheck={false}
          />
        </div>
        <Button type="submit" disabled={!barkodAyikla(yazi)} className="w-full gap-2 bg-murekkep font-semibold hover:bg-unity">
          Etiketi göster
        </Button>
      </form>
      <div className="rounded-xl border border-tas-200 bg-white p-5">
        {kod ? (
          <EtiketPaneli key={kod} kodlar={[kod]} bitti={() => setYazi("")} />
        ) : (
          <p className="py-10 text-center text-sm text-tas-400">Okutulan etiket burada, basılacağı haliyle görünür.</p>
        )}
      </div>
    </div>
  );
}
