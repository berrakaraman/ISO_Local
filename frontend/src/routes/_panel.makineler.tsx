// Makineler: fabrikanin 3D plani (components/fabrika3d). Her makinede o an calisan is emri ve durum gorunur.
// Makineye sistemden hukmedilmez; durum is emrinden gelir (uretimde / ilk parca bekliyor / olcum bekliyor / duraklatildi / bos).
// Makinenin plandaki yeri kodundan bulunur (ORnn -> Orgu nn, MSnn -> İSn, MT01 -> MT): fabrika3d/yerlesim.ts.
// Makine karti: cinsi ve olcum kurali, su an uretilen urun (calisan isin urunu; urun makineye bagli degil,
// is emrinde secilir), bakim / ariza kayitlari (elle girilen), son is emirleri, son 7 gun kullanilabilirlik.
import { createFileRoute, Link, redirect, useSearch } from "@tanstack/react-router";
import { eskiAdres } from "@/lib/menu";
import { lazy, Suspense, useMemo, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/iso/PageHeader";
import { EtiketDugmesi } from "@/components/barkod/EtiketBasici";
import { BilgiKutulari, Bolum, Yukleniyor } from "@/components/iso/FormParcalari";
import { Tablo } from "@/components/iso/Islem";
import { api } from "@/lib/api";
import { OLCUM_KURALI, OLCUMU_YAPAN, durumAdi, sayi, tr } from "@/lib/sozluk";
import { DURUM_STIL, yerBul } from "@/components/fabrika3d/yerlesim";

// 3D sahne (three.js) ayri parca olarak yalnizca bu sayfada yuklenir
const Fabrika3D = lazy(() => import("@/components/fabrika3d/Fabrika3D"));

// Eski adres: yeni alan sayfasinin sekmesine yonlenir (lib/menu.ts ESKI_ADRES)
export const Route = createFileRoute("/_panel/makineler")({
  beforeLoad: ({ search }) => {
    throw redirect(eskiAdres("/makineler", search));
  },
  component: Makineler,
});

type MakineOzet = {
  id: string; kod: string; ad: string; tip: string; cinsAd: string; ciktiAdi: string; planX: number | null; planY: number | null;
  isEmriNo: string | null; isEmriDurumu: string | null; hedefMiktar: number | null; urunKod: string | null; urunAd: string | null;
  uretilen: number; bugunKarantina: number; durum: "CALISIYOR" | "ILK_PARCA" | "OLCUM" | "DURUYOR" | "BOS";
  olcumBekleyenDk: number | null; olcumGecikti: boolean;
};

const DURUMLAR: MakineOzet["durum"][] = ["CALISIYOR", "ILK_PARCA", "OLCUM", "DURUYOR", "BOS"];

export function Makineler() {
  const liste = useQuery({ queryKey: ["panel", "makineler"], queryFn: () => api<MakineOzet[]>("/panel/makineler"), refetchInterval: 20_000 });
  // ac: makine etiketindeki QR okutulunca (ya da baglantiyla) o makinenin karti acik gelir
  const arama = useSearch({ strict: false }) as { ac?: string };
  const [secili, setSecili] = useState<string | null>(arama.ac || null);
  useEffect(() => {
    if (arama.ac) setSecili(arama.ac);
  }, [arama.ac]);
  const yersiz = (liste.data || []).filter((m) => !yerBul(m.kod));
  // 3D sahneye giden veri (react-query ayni veriyi ayni nesneyle dondurdugu icin sahne bosuna yenilenmez)
  const sahneVerisi = useMemo(
    () =>
      (liste.data || []).map((m) => ({
        kod: m.kod, ad: m.ad, cinsAd: m.cinsAd,
        durum: m.olcumGecikti ? "OLCUM_GECIKTI" : m.durum,
        isEmriNo: m.isEmriNo, urunKod: m.urunKod, uretilen: m.uretilen, hedefMiktar: m.hedefMiktar,
        olcumBekleyenDk: m.olcumBekleyenDk,
      })),
    [liste.data],
  );
  return (
    <div>
      <PageHeader eyebrow="Üretim" title="Makineler" description="Fabrikanın canlı 3D planı: her makinede o an çalışan iş emri ve durumu. Ekran 20 saniyede bir yenilenir." />
      <div className="space-y-6 p-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          {DURUMLAR.map((d) => (
            <span key={d} className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-5 rounded" style={{ background: DURUM_STIL[d].renk }} /> {DURUM_STIL[d].ad} ({(liste.data || []).filter((m) => m.durum === d).length})
            </span>
          ))}
          {(liste.data || []).some((m) => m.olcumGecikti) && (
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-5 animate-pulse rounded" style={{ background: DURUM_STIL.OLCUM_GECIKTI.renk }} /> {DURUM_STIL.OLCUM_GECIKTI.ad} ({(liste.data || []).filter((m) => m.olcumGecikti).length})
            </span>
          )}
        </div>
        {!liste.data ? (
          <Yukleniyor />
        ) : (
          <Suspense fallback={<div className="grid h-[calc(100vh-280px)] min-h-[520px] place-items-center rounded-xl bg-[#0e0f12] text-sm text-white/60">3D plan yükleniyor…</div>}>
            <Fabrika3D makineler={sahneVerisi} secili={secili} onSec={setSecili} />
          </Suspense>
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
            3D planda yeri olmayan makineler: {yersiz.map((m) => <button key={m.kod} className="mx-1 font-mono underline" onClick={() => setSecili(m.kod)}>{m.kod}</button>)} (kartını açmak için tıklayın).
          </p>
        )}
        {secili && <MakineKarti kod={secili} />}
      </div>
    </div>
  );
}

function MakineKarti({ kod }: { kod: string }) {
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
        <Bolum
          baslik={<><span className="font-mono">{m.kod}</span> · {tr(m.ad)}</>}
          sag={
            <span className="flex items-center gap-3 text-xs text-tas-500">
              {tr(m.cinsAd)}
              <EtiketDugmesi satir kodlar={[m.kod]} yazi="Makine etiketi" baslik={`${m.kod} makine etiketi`} />
            </span>
          }
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-tas-200 bg-tas-50 px-4 py-3 text-sm">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-tas-400">Şu an üretilen</div>
              <b className="text-murekkep">{d.isEmri ? `${d.isEmri.urunKod} ${tr(d.isEmri.urunAd)}` : "Makinede iş yok"}</b>
              <div className="mt-1 text-xs text-tas-500">
                Makineden çıkan: <b>{tr(m.ciktiAdi)}</b> · kesilen parça: <b>{tr(m.parcaAdi)}</b> · proses ölçümü: <b>{kural}</b>
                {kuralAyrinti.length > 0 && <> ({kuralAyrinti.join(", ")})</>}
              </div>
            </div>
          </div>
          <BilgiKutulari
            kutular={[
              ["Şu anki iş", d.isEmri ? <Link to={"/tablo/uretim-emri" as any} search={{ ac: d.isEmri.no } as any} className="hover:text-unity">{`${d.isEmri.no} (${durumAdi(d.isEmri.durum)})`}</Link> : "—"],
              ["Bu işte karantina", d.isEmri ? `${sayi(d.isEmri.karantina)}` : "—"],
              ["Üretilen / hedef", d.isEmri ? `${sayi(d.isEmri.uretilen, 0)} / ${sayi(d.isEmri.hedefMiktar, 0)}` : "—"],
              ["7 gün kullanılabilirlik", s7.deger === null ? "–" : `%${sayi(s7.deger)}`],
            ]}
          />
          <p className="mt-3 text-[11px] text-tas-400">
            Son 7 gün: planlı {sayi(s7.planliDk, 0)} dk − planlı bakım {sayi(s7.planliDurusDk, 0)} dk − arıza {sayi(s7.plansizDurusDk, 0)} dk (bakım / arıza kayıtlarından).
            Cins, adlar ve ölçüm kuralı Tanımlar → Makineler / Makine cinsleri'nden değişir. Hangi ürünün üretileceği iş emrinde seçilir.
          </p>
        </Bolum>
        <Bolum baslik="Bakım ve arıza kayıtları">
          <Tablo<any> satirlar={d.bakimlar} anahtar={(r) => r.id} bos="Kayıt yok. Kalite → KYS → Bakım / arıza'dan girilir." sutunlar={[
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
    </div>
  );
}
