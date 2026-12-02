// Makineler: fabrika yerlesim plani. Her makinede o an calisan is emri ve URUN gorunur (durum rengiyle).
// Makineye sistemden hukmedilmez; durum is emrinden gelir (uretimde / ilk parca bekliyor / olcum bekliyor / duraklatildi / bos).
// Makine karti: cinsi ve olcum kurali, urettigi urun (sef "Urunu degistir" ile degistirir), su anki is,
// bakim / ariza kayitlari (elle girilen), son is emirleri, son 7 gun kullanilabilirlik.
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/iso/PageHeader";
import { Alan, BilgiKutulari, Bolum, PencereBasligi, Yukleniyor, girdi } from "@/components/iso/FormParcalari";
import { Tablo } from "@/components/iso/Islem";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api, hataMesaji } from "@/lib/api";
import { rolVar, useOturum } from "@/lib/oturum";
import { useTanimlar } from "@/lib/tanimlar";
import { OLCUM_KURALI, OLCUMU_YAPAN, durumAdi, sayi, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_panel/makineler")({ component: Makineler });

type MakineOzet = {
  id: string; kod: string; ad: string; tip: string; cinsAd: string; ciktiAdi: string; planX: number | null; planY: number | null;
  makineUrunKod: string | null; makineUrunAd: string | null;
  isEmriNo: string | null; isEmriDurumu: string | null; hedefMiktar: number | null; urunKod: string | null; urunAd: string | null;
  uretilen: number; bugunKarantina: number; durum: "CALISIYOR" | "ILK_PARCA" | "OLCUM" | "DURUYOR" | "BOS";
  olcumBekleyenDk: number | null; olcumGecikti: boolean;
};

const RENK: Record<MakineOzet["durum"], string> = {
  CALISIYOR: "bg-uygun text-white",
  ILK_PARCA: "bg-dikkat text-white",
  OLCUM: "bg-murekkep text-white",
  DURUYOR: "bg-dikkat-acik text-dikkat border border-dikkat/40",
  BOS: "bg-white text-tas-500 border border-tas-300",
};
const DURUM_ADI: Record<MakineOzet["durum"], string> = {
  CALISIYOR: "Üretimde", ILK_PARCA: "İlk parça bekliyor", OLCUM: "Ölçüm bekliyor (yeni makara)", DURUYOR: "Duraklatıldı", BOS: "Boş",
};

function Makineler() {
  const liste = useQuery({ queryKey: ["panel", "makineler"], queryFn: () => api<MakineOzet[]>("/panel/makineler"), refetchInterval: 20_000 });
  const [secili, setSecili] = useState<string | null>(null);
  const yerlesik = (liste.data || []).filter((m) => m.planX !== null && m.planY !== null);
  const yersiz = (liste.data || []).filter((m) => m.planX === null || m.planY === null);
  return (
    <div>
      <PageHeader eyebrow="Üretim" title="Makineler" description="Yerleşim planı: her makinede o an çalışan iş emri ve ürün. Ekran 20 saniyede bir yenilenir." />
      <div className="space-y-6 p-8">
        <div className="flex flex-wrap gap-3 text-xs">
          {(Object.keys(RENK) as MakineOzet["durum"][]).map((d) => (
            <span key={d} className="flex items-center gap-1.5">
              <span className={cn("inline-block h-3 w-5 rounded", RENK[d])} /> {DURUM_ADI[d]} ({(liste.data || []).filter((m) => m.durum === d).length})
            </span>
          ))}
        </div>
        {!liste.data ? (
          <Yukleniyor />
        ) : (
          <div className="relative h-[420px] overflow-hidden rounded-xl border border-tas-200 bg-[linear-gradient(0deg,transparent_24px,#eceae6_25px),linear-gradient(90deg,transparent_24px,#eceae6_25px)] bg-[size:25px_25px]">
            {yerlesik.map((m) => (
              <button
                key={m.kod}
                type="button"
                onClick={() => setSecili(m.kod)}
                title={`${m.kod} · ${m.cinsAd} · ${DURUM_ADI[m.durum]}${m.isEmriNo ? ` · ${m.isEmriNo} · ${m.urunKod}` : m.makineUrunKod ? ` · ${m.makineUrunKod}` : ""}${m.durum === "OLCUM" && m.olcumBekleyenDk !== null ? ` · ${sayi(m.olcumBekleyenDk, 0)} dk` : ""}`}
                style={{ left: `${m.planX}%`, top: `${m.planY}%` }}
                className={cn(
                  "absolute flex h-[70px] w-[8%] min-w-[76px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-md px-1 text-xs font-bold leading-tight shadow-sm transition hover:scale-105",
                  RENK[m.durum],
                  m.olcumGecikti && "animate-pulse bg-unity ring-2 ring-unity ring-offset-1",
                  secili === m.kod && "ring-2 ring-murekkep ring-offset-2",
                )}
              >
                <span className="font-mono">{m.kod}</span>
                {m.isEmriNo ? (
                  <>
                    <span className="max-w-full truncate text-[10px] font-semibold">{m.urunKod}</span>
                    {m.durum === "OLCUM" ? (
                      <span className="text-[10px] font-medium opacity-90">ölçüm {m.olcumBekleyenDk !== null ? `${sayi(m.olcumBekleyenDk, 0)} dk` : "bekliyor"}</span>
                    ) : (
                      <span className="text-[10px] font-medium opacity-80">{sayi(m.uretilen, 0)}/{sayi(m.hedefMiktar, 0)}</span>
                    )}
                  </>
                ) : (
                  <span className="max-w-full truncate text-[10px] font-medium opacity-80">{m.makineUrunKod ? `boş · ${m.makineUrunKod}` : "boş"}</span>
                )}
              </button>
            ))}
          </div>
        )}
        {(liste.data || []).some((m) => m.olcumGecikti) && (
          <div className="rounded-lg border border-unity/30 bg-sorun-acik px-4 py-3 text-sm text-unity-koyu">
            <b>Ölçüm gecikiyor:</b>{" "}
            {(liste.data || []).filter((m) => m.olcumGecikti).map((m) => `${m.kod} (${sayi(m.olcumBekleyenDk, 0)} dk)`).join(", ")}. Yeni{" "}
            makaranın ölçümü yapılmadan bir sonraki makara kapatılamaz. Kalite → bekleyen işler.
          </div>
        )}
        {yersiz.length > 0 && (
          <p className="text-xs text-tas-500">
            Planda yeri olmayan makineler: {yersiz.map((m) => <button key={m.kod} className="mx-1 font-mono underline" onClick={() => setSecili(m.kod)}>{m.kod}</button>)} (Tanımlar → Makineler'de Plan X / Plan Y girin, 0–100).
          </p>
        )}
        {secili && <MakineKarti kod={secili} />}
      </div>
    </div>
  );
}

function MakineKarti({ kod }: { kod: string }) {
  const oturum = useOturum();
  const degistirebilir = rolVar(oturum, "SEF");
  const [urunDegistir, setUrunDegistir] = useState(false);
  const k = useQuery({ queryKey: ["panel", "makine", kod], queryFn: () => api<any>(`/panel/makineler/${kod}`), refetchInterval: 20_000 });
  if (!k.data) return <Yukleniyor />;
  const d = k.data;
  const s7 = d.son7Gun;
  const m = d.makine;
  const kural = OLCUM_KURALI.find((x) => x[0] === m.olcumKurali)?.[1] || m.olcumKurali;
  const kuralAyrinti = [
    m.olcumKurali === "MAKARA" || m.olcumKurali === "IKISI" ? (m.olcumHerMakara > 1 ? `${m.olcumHerMakara} ${tr(m.ciktiAdi).toLocaleLowerCase("tr")} değişiminde bir` : `her ${tr(m.ciktiAdi).toLocaleLowerCase("tr")} değişiminde`) : null,
    m.olcumKurali === "SURE" || m.olcumKurali === "IKISI" ? `en geç ${m.olcumAraligiDk} dk'da bir` : null,
    m.olcumKurali !== "YOK" ? `ölçen: ${(OLCUMU_YAPAN.find((x) => x[0] === m.olcumuYapan)?.[1] || "").toLocaleLowerCase("tr")}` : null,
    m.olcumKurali !== "YOK" && m.olcumUyariDk > 0 ? `${m.olcumUyariDk} dk'da ölçülmezse uyarı` : null,
  ].filter(Boolean);
  return (
    <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <div className="space-y-5">
        <Bolum baslik={<><span className="font-mono">{m.kod}</span> · {tr(m.ad)}</>} sag={<span className="text-xs text-tas-500">{tr(m.cinsAd)}</span>}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-tas-200 bg-tas-50 px-4 py-3 text-sm">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-tas-400">Ürettiği ürün</div>
              <b className="text-murekkep">{m.urunKod ? `${m.urunKod} ${tr(m.urunAd)}` : "Ürün atanmamış (iş emri açılamaz)"}</b>
              <div className="mt-1 text-xs text-tas-500">
                Makineden çıkan: <b>{tr(m.ciktiAdi)}</b> · kesilen parça: <b>{tr(m.parcaAdi)}</b> · proses ölçümü: <b>{kural}</b>
                {kuralAyrinti.length > 0 && <> ({kuralAyrinti.join(", ")})</>}
              </div>
            </div>
            {degistirebilir && (
              <Button variant="outline" size="sm" onClick={() => setUrunDegistir(true)} className="gap-1.5" disabled={!!d.isEmri} title={d.isEmri ? "Makinede iş varken ürün değiştirilemez" : undefined}>
                <Pencil className="h-3.5 w-3.5" /> Ürünü değiştir
              </Button>
            )}
          </div>
          <BilgiKutulari
            kutular={[
              ["Şu anki iş", d.isEmri ? <Link to={"/tablo/uretim-emri" as any} search={{ ac: d.isEmri.no } as any} className="hover:text-unity">{`${d.isEmri.no} (${durumAdi(d.isEmri.durum)})`}</Link> : "—"],
              ["İşin ürünü", d.isEmri ? `${d.isEmri.urunKod} ${tr(d.isEmri.urunAd)}` : "—"],
              ["Üretilen / hedef", d.isEmri ? `${sayi(d.isEmri.uretilen, 0)} / ${sayi(d.isEmri.hedefMiktar, 0)}` : "—"],
              ["7 gün kullanılabilirlik", s7.deger === null ? "–" : `%${sayi(s7.deger)}`],
            ]}
          />
          <p className="mt-3 text-[11px] text-tas-400">
            Son 7 gün: planlı {sayi(s7.planliDk, 0)} dk − planlı bakım {sayi(s7.planliDurusDk, 0)} dk − arıza {sayi(s7.plansizDurusDk, 0)} dk (bakım / arıza kayıtlarından).
            Cins, adlar ve ölçüm kuralı Tanımlar → Makineler / Makine cinsleri'nden değişir.
          </p>
        </Bolum>
        <Bolum baslik="Bakım ve arıza kayıtları">
          <Tablo<any> satirlar={d.bakimlar} anahtar={(r) => r.id} bos="Kayıt yok. KYS Kayıtları → Bakım / arıza'dan girilir." sutunlar={[
            { baslik: "Tarih", hucre: (r) => r.tarih },
            { baslik: "Tür", hucre: (r) => (r.tur === "ARIZA" ? "Arıza" : "Planlı bakım") },
            { baslik: "Arıza / yapılan", hucre: (r) => <>{r.ariza && <div className="font-semibold">{tr(r.ariza)}</div>}<div>{tr(r.yapilan)}</div></> },
            { baslik: "Duruş", sag: true, hucre: (r) => `${sayi(r.durusDk, 0)} dk` },
          ]} />
        </Bolum>
      </div>
      <Bolum baslik="Son iş emirleri">
        <Tablo<any> satirlar={d.isEmirleri} anahtar={(r) => r.no} sutunlar={[
          { baslik: "No", hucre: (r) => <span className="font-mono text-xs">{r.no}</span> },
          { baslik: "Ürün", hucre: (r) => r.urunKod },
          { baslik: "Hedef", sag: true, hucre: (r) => sayi(r.hedefMiktar, 0) },
          { baslik: "Durum", hucre: (r) => durumAdi(r.durum) },
        ]} />
      </Bolum>
      {urunDegistir && <UrunDegistir makine={m} kapat={() => setUrunDegistir(false)} />}
    </div>
  );
}

// Makinenin urununu degistir (sef / yonetici). Acilmis is emirleri kendi urunleriyle kalir.
function UrunDegistir({ makine, kapat }: { makine: any; kapat: () => void }) {
  const qc = useQueryClient();
  const t = useTanimlar();
  const [urunId, setUrunId] = useState("");
  const [gerekce, setGerekce] = useState("");
  const m = useMutation({
    mutationFn: () => api<any>(`/tanimlar/makineler/${makine.kod}/urun`, { govde: { urunId, gerekce: gerekce.trim() } }),
    onSuccess: (c) => {
      toast.success(`${c.kod} artık ${c.yeniUrun} üretiyor.`);
      if (c.eskiUrunlePlanlanan?.length) toast.warning(`Planlanmış ${c.eskiUrunlePlanlanan.join(", ")} eski ürünle (${c.eskiUrun}) duruyor. Gerekirse iptal edip yeniden açın.`);
      qc.invalidateQueries();
      kapat();
    },
    onError: (e) => toast.error(hataMesaji(e, "Ürün değiştirilemedi.")),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !m.isPending && kapat()}>
      <DialogContent className="max-w-lg p-0">
        <PencereBasligi ust={`Makineler · ${makine.kod}`} baslik="Ürünü değiştir" aciklama="İş emirleri bu makinenin ürününü kullanır. Açılmış iş emirleri kendi ürünleriyle kalır; değişiklik kayda geçer." />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (urunId && gerekce.trim().length >= 5) m.mutate();
          }}
          className="space-y-4 px-6 pb-6"
        >
          <Alan etiket="Yeni ürün">
            <select className={girdi} value={urunId} onChange={(e) => setUrunId(e.target.value)}>
              <option value="">Seçiniz</option>
              {t.data?.urunler.filter((u) => u.id !== makine.urunId).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.kod} — {tr(u.ad)}
                </option>
              ))}
            </select>
          </Alan>
          <Alan etiket="Gerekçe" ipucu="En az 5 karakter; değişiklik izine yazılır">
            <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} placeholder="Ör. Spiral siparişi için" />
          </Alan>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={kapat}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={!urunId || gerekce.trim().length < 5 || m.isPending} className="bg-unity font-semibold hover:bg-unity-koyu">
              {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Kaydet
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
