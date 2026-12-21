// F-04 Karantina / Red: uretimde ayrilan parcalar (karantina etiketi basilir) ve kalitenin kararlari.
// Karar: Olumlu / Sartli kabul -> parca yeni FG numarasiyla kullanilabilir olur; Yeniden isleme; Hurda.
// Parcalara ayir: "5 m'nin 2 m'si olumlu, 3 m'si hurda" -> her parca KR-...-01, -02 alt numarasi alir, kendi kararini alir.
// Karari degistir: verilen karar geri alinir (kayit silinmez), parca tekrar "karar bekliyor" olur, yeni karar verilir.
// Yeni etiketler karar aninda "basildi" sayilmaz: bu ekrandan ya da Uretim Emri'nden basilinca kaydedilir.
// Sorumlu/Onay sutunlari formun kendi kararini gosterir: karar kalitenindir.
// Metraj olcumu tolerans disi cikan TOP da burada listelenir; karar: tekrar olc ve kes / sartli kabul / hurda.
import { createFileRoute, redirect, useSearch } from "@tanstack/react-router";
import { eskiAdres } from "@/lib/menu";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EtiketBasDugmesi, useIlkBaski } from "@/components/barkod/EtiketBasma";
import { CornerDownRight, Gavel, Loader2, Plus, RotateCcw, ShieldAlert, Split, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/iso/PageHeader";
import { EtiketDugmesi } from "@/components/barkod/EtiketBasici";
import { KayitTablosu, type KayitSatiri } from "@/components/iso/KayitTablosu";
import { AkisDugmesi, Alan, BilgiKutulari, Bolum, DurumRozeti, EtiketListesi, KimNeYapti, PencereBasligi, SatirDugmesi, girdi } from "@/components/iso/FormParcalari";
import { EtiketOnizleme } from "@/components/barkod/Etiket";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { getTable } from "@/lib/iso-data";
import { api, hataMesaji } from "@/lib/api";
import { rolVar, useOturum } from "@/lib/oturum";
import { useTanimlar } from "@/lib/tanimlar";
import { durumAdi, sayi, tarihSaat, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";

// Eski adres: yeni alan sayfasinin sekmesine yonlenir (lib/menu.ts ESKI_ADRES)
export const Route = createFileRoute("/_panel/karantina-red")({
  beforeLoad: ({ search }) => {
    throw redirect(eskiAdres("/tablo/karantina-red", search));
  },
  component: KarantinaRed,
});

type KR = {
  barkod: string; tip: "KR" | "FG_LOT"; ilkMiktar: number; miktar: number; olcuBirimi: string; durum: string; bloke?: boolean;
  ek: { hataKodu?: string; hataAciklama?: string; not?: string; karantina?: { neden?: string }; karantinaKarari?: { karar?: string } };
  olusturmaZamani: string; urunKod: string | null; lotNo: string | null; isEmriNo: string | null; makineKod: string | null;
  kaydedenAd: string | null; kaydedenSicil: string | null;
  kararZamani: string | null; kararNotu: string | null; kararVerenAd: string | null;
  geriAlmaZamani?: string | null; geriAlmaGerekcesi?: string | null; geriAlanAd?: string | null;
  yeniBarkod: string | null; yeniDurum?: string | null; yeniEtiketKopya?: number;
  kaynakBarkod?: string | null; altParcalar?: string | null;
  etiketKopya?: number; etiketZamani?: string | null; etiketKisi?: string | null;
};

const BEKLEYEN = ["KARAR_BEKLIYOR", "YENIDEN_ISLEME"];
// Karar bekliyor mu? Parca icin KARAR_BEKLIYOR/YENIDEN_ISLEME, top icin KARANTINA
const bekliyorMu = (k?: KR) => !!k && (k.tip === "FG_LOT" ? k.durum === "KARANTINA" : BEKLEYEN.includes(k.durum));
// Karar verilmis mi (geri alinabilecek bir karar var mi)? Kesin cevabi sunucu verir (geri-alma kontrolu).
const kararVerildiMi = (k?: KR) =>
  !!k &&
  (k.tip === "FG_LOT"
    ? (k.durum === "KESIM_BEKLIYOR" && !!k.ek?.karantinaKarari) || k.durum === "HURDA"
    : ["OLUMLU", "SARTLI_KABUL", "HURDA", "YENIDEN_ISLEME", "BOLUNDU"].includes(k.durum));
const miktarOf = (k: KR) => (k.tip === "FG_LOT" && k.durum === "KARANTINA" ? k.miktar : k.ilkMiktar);
const ONAY_GIBI: Record<string, ["yesil" | "turuncu" | "kirmizi" | "gri", string]> = {
  KARAR_BEKLIYOR: ["gri", "Bekliyor"],
  KARANTINA: ["gri", "Bekliyor · top"],
  KESIM_BEKLIYOR: ["yesil", "Onaylandı · kesime döndü"],
  KESILDI: ["yesil", "Onaylandı · kesildi"],
  YENIDEN_ISLEME: ["turuncu", "Askıda · yeniden işleme"],
  OLUMLU: ["yesil", "Onaylandı · olumlu"],
  SARTLI_KABUL: ["yesil", "Onaylandı · şartlı"],
  HURDA: ["kirmizi", "Reddedildi · hurda"],
  BOLUNDU: ["yesil", "Parçalara ayrıldı"],
  IPTAL: ["gri", "İptal · bölme geri alındı"],
};
const kararAdi = (k: KR) => (k.tip === "KR" && k.durum === "BOLUNDU" ? "Parçalara ayrıldı" : durumAdi(k.durum));

export function KarantinaRed() {
  const table = getTable("karantina-red")!;
  const oturum = useOturum();
  const kalite = rolVar(oturum, "KALITE");
  const ayirabilir = rolVar(oturum, "OPERATOR", "SEF", "KALITE");
  const arama = useSearch({ strict: false }) as { ac?: string };
  const [secili, setSecili] = useState<{ no: string; karar?: boolean; degistir?: boolean } | null>(arama.ac ? { no: arama.ac } : null);
  const [yeni, setYeni] = useState(false);
  useEffect(() => {
    if (arama.ac) setSecili({ no: arama.ac });
  }, [arama.ac]);

  const liste = useQuery({ queryKey: ["karantinalar"], queryFn: () => api<KR[]>("/kalite/karantinalar"), refetchInterval: 20_000 });
  const bul = (no: string) => liste.data?.find((x) => x.barkod === no);

  const satirlar: KayitSatiri[] = useMemo(
    () =>
      (liste.data || []).map((k) => ({
        anahtar: k.barkod,
        veri: {
          "Kayıt Tarihi": k.olusturmaZamani,
          "Ürün Kodu": k.urunKod,
          "Lot No": k.lotNo || "Top bitmedi",
          Makine: k.makineKod,
          "Sepet/Ayrım": k.tip === "FG_LOT" ? "Top (metraj)" : k.kaynakBarkod ? `↳ ${k.kaynakBarkod} parçası` : tr(k.ek?.not) || "Karantina alanı",
          "Hata Kodu": k.tip === "FG_LOT" ? "METRAJ" : k.ek?.hataKodu,
          "Hata Açıklaması": k.tip === "FG_LOT" ? tr(k.ek?.karantina?.neden) || "Metraj ölçümü tolerans dışı" : tr(k.ek?.hataAciklama),
          Miktar: miktarOf(k),
          Birim: k.olcuBirimi,
          Karar: kararAdi(k),
          "Karar Veren": tr(k.kararVerenAd),
          "Karar Tarihi": k.kararZamani,
          "Etiket No": k.barkod,
          "Yeni Etiket No": k.yeniBarkod || k.altParcalar,
        },
        baglantilar: { "Etiket No": k.barkod, ...(k.yeniBarkod ? { "Yeni Etiket No": k.yeniBarkod } : {}), ...(k.lotNo ? { "Lot No": k.lotNo } : {}) },
        akis: k.barkod,
        barkodlar: [k.yeniBarkod, ...(k.altParcalar ? k.altParcalar.split(", ") : [])].filter(Boolean) as string[],
        kaydeden: { ad: k.kaydedenAd, zaman: k.olusturmaZamani },
        // Alt parcalar ana kaydin metresinden gelir: genel toplamda ikinci kez sayilmaz
        toplamaDahilDegil: !!k.kaynakBarkod,
        iptal: k.durum === "IPTAL" ? { ad: k.geriAlanAd, zaman: k.geriAlmaZamani, gerekce: "Bölme geri alındı" } : null,
      })),
    [liste.data],
  );

  return (
    <div className="animate-belir">
      <PageHeader title={table.title} description={table.description} />
      <div className="p-8">
        <KayitTablosu
          table={table}
          satirlar={satirlar}
          onayTuru="KARANTINA"
          yukleniyor={liste.isLoading}
          hata={liste.isError ? hataMesaji(liste.error, "Liste yüklenemedi.") : null}
          onSatir={(s) => setSecili({ no: s.anahtar })}
          sorumluHucre={() => <span className="text-tas-500">Kalite</span>}
          onayHucre={(s) => {
            const k = bul(s.anahtar)!;
            const [renk, yazi] = ONAY_GIBI[k.durum] || ["gri", durumAdi(k.durum)];
            const alt = k.kararVerenAd
              ? `${tr(k.kararVerenAd)} · ${tarihSaat(k.kararZamani)}`
              : k.geriAlanAd
                ? `Karar geri alındı · ${tr(k.geriAlanAd)} · ${tarihSaat(k.geriAlmaZamani)}`
                : undefined;
            return <DurumRozeti renk={renk} alt={alt}>{yazi}</DurumRozeti>;
          }}
          bendeMi={(s) => kalite && bekliyorMu(bul(s.anahtar))}
          ekIslem={(s) => {
            const k = bul(s.anahtar)!;
            return (
              <>
                {/* Karantina etiketi: yalnizca karar bekleyen parcaya (el terminalinden gelenler "basilmadi" baslar) */}
                {k.tip === "KR" && bekliyorMu(k) && !k.etiketKopya && <EtiketBasDugmesi barkod={k.barkod} d={k} />}
                {/* Olumlu / sartli karardan cikan yeni parcanin etiketi henuz basilmadi */}
                {k.yeniBarkod && !k.yeniEtiketKopya && <EtiketBasDugmesi barkod={k.yeniBarkod} d={{ etiketKopya: 0 }} yazi="Yeni etiketi bas" />}
                {kalite && bekliyorMu(k) && (
                  <SatirDugmesi vurgu onClick={() => setSecili({ no: s.anahtar, karar: true })}>
                    <Gavel className="h-3.5 w-3.5" /> Karar ver
                  </SatirDugmesi>
                )}
                {kalite && kararVerildiMi(k) && (
                  <SatirDugmesi onClick={() => setSecili({ no: s.anahtar, degistir: true })} title="Verilen kararı geri alıp yeniden karar ver">
                    <RotateCcw className="h-3.5 w-3.5" /> Kararı değiştir
                  </SatirDugmesi>
                )}
              </>
            );
          }}
          araclar={
            ayirabilir && (
              <Button onClick={() => setYeni(true)} className="h-10 gap-2 bg-unity px-4 font-semibold hover:bg-unity-koyu">
                <Plus className="h-4 w-4" /> Yeni Kayıt
              </Button>
            )
          }
        />
        <ParcaKarantinasi kalite={kalite} />
      </div>
      {yeni && <YeniKarantina kapat={() => setYeni(false)} />}
      {secili && (
        <KarantinaAyrinti
          key={secili.no}
          kr={bul(secili.no)}
          no={secili.no}
          kararAcik={!!secili.karar}
          degistirAcik={!!secili.degistir}
          ac={(no) => setSecili({ no })}
          kapat={() => setSecili(null)}
        />
      )}
    </div>
  );
}

function YeniKarantina({ kapat }: { kapat: () => void }) {
  const qc = useQueryClient();
  const t = useTanimlar();
  const ie = useQuery({ queryKey: ["is-emirleri", "calisan"], queryFn: () => api<{ no: string; urunKod: string; makineKod: string; olcuBirimi: string }[]>("/is-emirleri?durum=URETIMDE,ILK_PARCA_BEKLIYOR,OLCUM_BEKLIYOR,DURAKLATILDI") });
  const [f, setF] = useState({ isEmri: "", hataKodu: "", miktar: "", not: "" });
  const [sonuc, setSonuc] = useState<string | null>(null);
  const secili = ie.data?.find((x) => x.no === f.isEmri);
  const m = useMutation({
    mutationFn: () => api<any>(`/is-emirleri/${f.isEmri}/karantina`, { govde: { hataKodu: f.hataKodu, miktar: f.miktar.replace(",", "."), not: f.not || undefined } }),
    onSuccess: (c) => {
      toast.success(`${c.karantina.barkod} karantina etiketi hazır.`);
      setSonuc(c.karantina.barkod);
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaydedilemedi.")),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto p-0">
        <PencereBasligi ust="Kalite · Karantina" baslik={sonuc ? `${sonuc} ayrıldı` : "Karantinaya ayır"} aciklama="Üretimde olan bir iş emrinden ayrılan parça. Etiketi basıp parçaya yapıştırın." />
        <div className="space-y-4 px-6 pb-6">
          {sonuc ? (
            <>
              <EtiketListesi barkodlar={[sonuc]} />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => { setSonuc(null); setF({ ...f, miktar: "", not: "" }); }}>
                  Bir tane daha
                </Button>
                <Button onClick={kapat}>Tamam</Button>
              </div>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                m.mutate();
              }}
              className="grid gap-4 sm:grid-cols-2"
            >
              <Alan etiket="Üretimdeki iş emri" genis ipucu={!ie.data?.length && !ie.isLoading ? "Şu an üretimde iş emri yok." : undefined}>
                <select className={girdi} value={f.isEmri} onChange={(e) => setF({ ...f, isEmri: e.target.value })}>
                  <option value="">Seçiniz</option>
                  {ie.data?.map((x) => (
                    <option key={x.no} value={x.no}>
                      {x.no} — {x.urunKod} · {x.makineKod}
                    </option>
                  ))}
                </select>
              </Alan>
              <Alan etiket="Hata kodu">
                <select className={girdi} value={f.hataKodu} onChange={(e) => setF({ ...f, hataKodu: e.target.value })}>
                  <option value="">Seçiniz</option>
                  {t.data?.["hata-kodlari"].map((h) => (
                    <option key={h.kod} value={h.kod}>
                      {h.kod} — {tr(h.aciklama)}
                    </option>
                  ))}
                </select>
              </Alan>
              <Alan etiket={`Miktar (${secili?.olcuBirimi || "m"})`}>
                <input className={girdi} inputMode="decimal" value={f.miktar} onChange={(e) => setF({ ...f, miktar: e.target.value })} />
              </Alan>
              <Alan etiket="Sepet / not (isteğe bağlı)" genis>
                <input className={girdi} value={f.not} onChange={(e) => setF({ ...f, not: e.target.value })} placeholder="Sarı sepet, tel koptu…" />
              </Alan>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" onClick={kapat}>
                  Vazgeç
                </Button>
                <Button type="submit" disabled={!f.isEmri || !f.hataKodu || !(Number(f.miktar.replace(",", ".")) > 0) || m.isPending} className="bg-unity font-semibold hover:bg-unity-koyu">
                  {m.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />} Ayır ve etiket bas
                </Button>
              </div>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

type ParcaSatiri = { miktar: string; karar: string; not: string };
type GeriAlmaKontrol = {
  mumkun: boolean; neden?: string; barkod: string; tip: "KR" | "FG_LOT"; eskiKarar: string; miktar?: number;
  yeniBarkod?: string; yer?: string | null; etkilenen: { barkod: string; tip: string; miktar: number; etiketBasildi: boolean; yer?: string | null }[];
};
const KARAR_SECENEK: [string, string][] = [
  ["", "Karar sonra (karantinada kalsın)"],
  ["OLUMLU", "Olumlu"],
  ["SARTLI_KABUL", "Şartlı kabul"],
  ["YENIDEN_ISLEME", "Yeniden işleme"],
  ["HURDA", "Hurda"],
];
const sayiOku = (x: string) => Number(String(x).replace(",", "."));
const yerAdi = (y?: string | null) => (y ? y.replace(/^DEPO:/, "").replace(/^KARANTINA:?/, "karantina alanı ").trim() : "");

function KarantinaAyrinti({ kr, no, kararAcik, degistirAcik, ac, kapat }: {
  kr?: KR; no: string; kararAcik: boolean; degistirAcik: boolean; ac: (no: string) => void; kapat: () => void;
}) {
  const oturum = useOturum();
  const qc = useQueryClient();
  const [mod, setMod] = useState<"tek" | "bol">("tek");
  const [karar, setKarar] = useState<string>("");
  const [not, setNot] = useState("");
  const [parcalar, setParcalar] = useState<ParcaSatiri[]>([{ miktar: "", karar: "", not: "" }, { miktar: "", karar: "", not: "" }]);
  const [basilacak, setBasilacak] = useState<string[]>([]);
  const [geriAl, setGeriAl] = useState(degistirAcik);
  const [gerekce, setGerekce] = useState("");
  const [sokulecek, setSokulecek] = useState<string[]>([]);
  const ilkBaski = useIlkBaski();
  const bekliyor = bekliyorMu(kr);
  const top = kr?.tip === "FG_LOT";
  const kalite = rolVar(oturum, "KALITE");
  const topBitmedi = !!kr && kr.tip === "KR" && !kr.lotNo; // olumlu / sartli kabul top bitince verilir
  const toplam = Math.round(parcalar.reduce((a, p) => a + (sayiOku(p.miktar) || 0), 0) * 1000) / 1000;
  const hedef = kr ? Number(kr.miktar) : 0;

  const bitti = (yeniler: string[], mesaj: string) => {
    toast.success(mesaj);
    setBasilacak(yeniler);
    setKarar("");
    setNot("");
    setParcalar([{ miktar: "", karar: "", not: "" }, { miktar: "", karar: "", not: "" }]);
    setMod("tek");
    qc.invalidateQueries();
  };
  const tek = useMutation({
    mutationFn: () => api<any>(`/kalite/karantina/${no}/karar`, { govde: { karar, not: not || undefined } }),
    onSuccess: (c) => bitti(c.yeniBirim ? [c.yeniBirim.barkod] : [], `${no}: ${durumAdi(c.karar)}${c.yeniBirim ? ` → yeni etiket ${c.yeniBirim.barkod}` : ""}`),
    onError: (e) => toast.error(hataMesaji(e, "Karar kaydedilemedi.")),
  });
  const bol = useMutation({
    mutationFn: () =>
      api<any>(`/kalite/karantina/${no}/bol`, {
        govde: { not: not || undefined, parcalar: parcalar.map((p) => ({ miktar: sayiOku(p.miktar), karar: p.karar || undefined, not: p.not || undefined })) },
      }),
    onSuccess: (c) => {
      // Basilacak etiketler: olumlu / sartli parcanin yeni FG etiketi, karantinada kalan parcanin yeni KR etiketi. Hurdaya etiket gerekmez.
      const yeniler = c.parcalar.flatMap((p: any) => (p.yeniBirim ? [p.yeniBirim.barkod] : !p.karar || p.karar === "YENIDEN_ISLEME" ? [p.barkod] : []));
      bitti(yeniler, `${no} ${c.parcalar.length} parçaya ayrıldı: ${c.parcalar.map((p: any) => p.barkod).join(", ")}`);
    },
    onError: (e) => toast.error(hataMesaji(e, "Parçalara ayrılamadı.")),
  });
  const kontrol = useQuery({
    queryKey: ["karantina-geri-alma", no, kr?.durum],
    queryFn: () => api<GeriAlmaKontrol>(`/kalite/karantina/${no}/geri-alma`),
    enabled: geriAl && kalite && kararVerildiMi(kr),
  });
  const geri = useMutation({
    mutationFn: () => api<any>(`/kalite/karantina/${no}/geri-al`, { govde: { gerekce: gerekce.trim() } }),
    onSuccess: (c) => {
      toast.success(`${no}: karar geri alındı. Şimdi yeni kararı verin.`);
      setSokulecek(c.iptalEdilen || []);
      setGeriAl(false);
      setGerekce("");
      setBasilacak([]);
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(hataMesaji(e, "Karar geri alınamadı.")),
  });

  const secenekler: [string, string, string, string][] = top ? [
    ["OLUMLU", "Tekrar ölç ve kes", "Ölçüm hatası; top kesime döner, metraj yeniden ölçülür", "border-uygun bg-uygun-acik text-uygun"],
    ["SARTLI_KABUL", "Şartlı kabul", "Ölçü dışı ama kabul; kesimde ölçüm kaydedilir, kesim durmaz", "border-uygun bg-uygun-acik text-uygun"],
    ["HURDA", "Hurda", "Topun kalan metrajının tamamı hurdaya düşer", "border-unity bg-sorun-acik text-unity-koyu"],
  ] : [
    ["OLUMLU", "Olumlu", "Parça kullanılabilir; yeni barkodla etiketlenir", "border-uygun bg-uygun-acik text-uygun"],
    ["SARTLI_KABUL", "Şartlı kabul", "Kullanılabilir, şartı not edilir ve etikete yazılır", "border-uygun bg-uygun-acik text-uygun"],
    ...(kr?.durum === "KARAR_BEKLIYOR" ? ([["YENIDEN_ISLEME", "Yeniden işleme", "Düzeltilip tekrar değerlendirilir", "border-dikkat bg-dikkat-acik text-dikkat"]] as [string, string, string, string][]) : []),
    ["HURDA", "Hurda", "Kullanılamaz; fire olarak düşer", "border-unity bg-sorun-acik text-unity-koyu"],
  ];
  const kilitli = (k: string) => topBitmedi && (k === "OLUMLU" || k === "SARTLI_KABUL");
  const notZorunlu = karar === "SARTLI_KABUL" || karar === "HURDA";
  const parcaHatasi = (() => {
    if (parcalar.length < 2) return "En az 2 parça girin.";
    if (parcalar.some((p) => !(sayiOku(p.miktar) > 0))) return "Her parçanın miktarı sıfırdan büyük olmalı.";
    if (Math.abs(toplam - hedef) > 0.0005) return `Parçaların toplamı ${sayi(toplam)} ${kr?.olcuBirimi}; ${sayi(hedef)} ${kr?.olcuBirimi} olmalı.`;
    if (parcalar.some((p) => kilitli(p.karar))) return "Top bitmeden olumlu / şartlı kabul verilemez.";
    if (parcalar.some((p) => (p.karar === "HURDA" || p.karar === "SARTLI_KABUL") && !p.not.trim() && !not.trim())) return "Hurda ve şartlı kabul için gerekçe yazın.";
    return null;
  })();
  const parcaDegistir = (i: number, alan: keyof ParcaSatiri, deger: string) => setParcalar(parcalar.map((p, j) => (j === i ? { ...p, [alan]: deger } : p)));

  // Geri almanin parcaya / etikete etkisi, sade cumlelerle
  const etkiCumleleri = (g: GeriAlmaKontrol): string[] => {
    const b = kr?.olcuBirimi || "m";
    if (g.tip === "FG_LOT") {
      return g.eskiKarar === "HURDA"
        ? [`Hurdaya yazılan ${sayi(g.miktar)} ${b} geri alınır; hurda kaydı silinmez, yanına eksi kayıt eklenir.`, "Top tekrar karantinaya döner; karar verilmeden kesilemez."]
        : ["Top tekrar karantinaya döner; yeni karar verilmeden kesilemez."];
    }
    if (g.eskiKarar === "HURDA") return [`Hurdaya yazılan ${sayi(g.miktar)} ${b} geri alınır; hurda kaydı silinmez, yanına eksi kayıt eklenir.`, "Parça fiziksel olarak duruyorsa karantina alanına geri getirin."];
    if (g.eskiKarar === "YENIDEN_ISLEME") return ["Parça yeniden \"karar bekliyor\" olur."];
    if (g.eskiKarar === "BOLUNDU") {
      const basilan = g.etkilenen.filter((x) => x.etiketBasildi).map((x) => x.barkod);
      return [
        `Alt parçalar iptal edilir: ${g.etkilenen.map((x) => `${x.barkod} (${sayi(x.miktar)} ${b})`).join(", ")}. Numaraları bir daha kullanılmaz.`,
        `${sayi(g.miktar)} ${b} ana kayda (${no}) döner.`,
        ...(basilan.length ? [`Basılmış alt parça etiketlerini sökün: ${basilan.join(", ")}.`] : []),
      ];
    }
    const e = g.etkilenen[0];
    return [
      `Yeni parça ${e.barkod} (${sayi(e.miktar)} ${b}) iptal edilir; numara bir daha kullanılmaz.`,
      e.etiketBasildi ? `${e.barkod} etiketini parçadan sökün. Parçanın üzerindeki ${no} karantina etiketi yeniden geçerli olur.` : `${e.barkod} etiketi henüz basılmamış.`,
      ...(e.yer && e.yer.startsWith("DEPO") ? [`Parça rafta (${yerAdi(e.yer)}): karantina alanına geri getirin.`] : []),
      `${sayi(e.miktar)} ${b} tekrar ${no} üzerinde karar bekler.`,
    ];
  };

  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-h-[94vh] max-w-5xl overflow-y-auto p-0" onOpenAutoFocus={(e) => e.preventDefault()}>
        <PencereBasligi
          ust={top ? "Karantinadaki top" : kr?.kaynakBarkod ? "Karantina alt parçası" : "Karantina parçası"}
          baslik={no}
          mono
          ustuCizili={kr?.durum === "IPTAL"}
          aciklama={kr ? `${top ? tr(kr.ek?.karantina?.neden) || "Metraj ölçümü tolerans dışı" : `${kr.ek?.hataKodu} ${tr(kr.ek?.hataAciklama)}`} · iş emri ${kr.isEmriNo} · ${kr.makineKod}` : ""}
        >
          {kr && <DurumRozeti renk={(ONAY_GIBI[kr.durum] || ["gri"])[0]}>{kararAdi(kr)}</DurumRozeti>}
          <AkisDugmesi barkod={no} />
        </PencereBasligi>
        {kr && (
          <div className="grid gap-6 px-6 pb-6 lg:grid-cols-[1.3fr_1fr]">
            <div className="space-y-5">
              {sokulecek.length > 0 && (
                <div className="flex gap-2 rounded-xl border-2 border-dikkat bg-dikkat-acik/60 p-4 text-sm text-murekkep">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-dikkat" />
                  <div className="space-y-2">
                    <div>
                      <b>İptal edilen etiket{sokulecek.length > 1 ? "ler" : ""}: {sokulecek.join(", ")}.</b> Basıldıysa parçadan sökün; bu barkodlar artık geçersiz.
                      {!top && ` Parçanın geçerli etiketi ${no}.`}
                    </div>
                    {!top && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-tas-600">Karantina etiketi kayıp ya da üstü kapanmışsa:</span>
                        <EtiketBasDugmesi barkod={no} d={{ etiketKopya: kr.etiketKopya }} />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {bekliyor && kalite && (
                <div className={cn("space-y-4 rounded-xl border-2 bg-white p-4", kararAcik || sokulecek.length ? "border-murekkep/80" : "border-tas-200")}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-display text-lg font-bold text-murekkep">Kalite kararı</div>
                    {!top && (
                      <div className="flex rounded-lg bg-tas-100 p-0.5 text-xs font-semibold">
                        {([["tek", "Tamamına tek karar"], ["bol", "Parçalara ayır"]] as const).map(([m, e]) => (
                          <button key={m} type="button" onClick={() => setMod(m)} className={cn("rounded-md px-3 py-1.5 transition", mod === m ? "bg-white text-murekkep shadow-sm" : "text-tas-500 hover:text-murekkep")}>
                            {m === "bol" && <Split className="mr-1 inline h-3.5 w-3.5" />}
                            {e}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {topBitmedi && (
                    <p className="rounded-lg bg-tas-100 px-3 py-2 text-xs text-tas-600">
                      Bu parçanın topu henüz bitmedi. <b>Olumlu</b> ve <b>şartlı kabul</b> top bitince açılır (parça topun lot numarasını alır). Hurda ve yeniden işleme şimdi verilebilir.
                    </p>
                  )}

                  {mod === "tek" ? (
                    <>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {secenekler.map(([k, e, a, s]) => (
                          <button
                            key={k}
                            type="button"
                            disabled={kilitli(k)}
                            onClick={() => setKarar(k)}
                            title={kilitli(k) ? "Top bitince açılır" : undefined}
                            className={cn("rounded-lg border-2 px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40", karar === k ? s : "border-tas-200 text-tas-600 hover:border-tas-300")}
                          >
                            <div className="text-sm font-semibold">{e}</div>
                            <div className="text-[11px] opacity-80">{kilitli(k) ? "Top bitince açılır" : a}</div>
                          </button>
                        ))}
                      </div>
                      <Alan etiket={notZorunlu ? "Gerekçe (zorunlu)" : "Not (isteğe bağlı)"}>
                        <input className={girdi} value={not} onChange={(e) => setNot(e.target.value)} />
                      </Alan>
                      <Button onClick={() => tek.mutate()} disabled={!karar || kilitli(karar) || (notZorunlu && !not.trim()) || tek.isPending} className="bg-unity font-semibold hover:bg-unity-koyu">
                        {tek.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gavel className="h-4 w-4" />} Kararı kaydet
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="text-xs text-tas-500">
                        {sayi(hedef)} {kr.olcuBirimi} parçayı fiziksel olarak ayırın, her parçanın miktarını ve kararını yazın. Her parça {no}-01, -02… alt numarasını alır.
                        Karantinada kalan parçaya yeni karantina etiketi, olumlu parçaya yeni ürün etiketi basılır; hurdaya etiket gerekmez.
                      </p>
                      <div className="space-y-2">
                        {parcalar.map((p, i) => (
                          <div key={i} className="grid grid-cols-[2.2rem_6rem_1fr_1fr_2rem] items-center gap-2">
                            <span className="text-xs font-semibold text-tas-400">-{String(i + 1).padStart(2, "0")}</span>
                            <input className={girdi} inputMode="decimal" placeholder={kr.olcuBirimi} value={p.miktar} onChange={(e) => parcaDegistir(i, "miktar", e.target.value)} aria-label={`${i + 1}. parça miktarı`} />
                            <select className={girdi} value={p.karar} onChange={(e) => parcaDegistir(i, "karar", e.target.value)} aria-label={`${i + 1}. parça kararı`}>
                              {KARAR_SECENEK.map(([k, e]) => (
                                <option key={k} value={k} disabled={kilitli(k)}>
                                  {e}{kilitli(k) ? " (top bitince)" : ""}
                                </option>
                              ))}
                            </select>
                            <input className={girdi} placeholder={p.karar === "HURDA" || p.karar === "SARTLI_KABUL" ? "Gerekçe" : "Not"} value={p.not} onChange={(e) => parcaDegistir(i, "not", e.target.value)} />
                            <button type="button" disabled={parcalar.length <= 2} onClick={() => setParcalar(parcalar.filter((_, j) => j !== i))} className="flex h-8 w-8 items-center justify-center rounded-md text-tas-400 hover:bg-unity-acik hover:text-unity disabled:opacity-30" aria-label="Parçayı sil">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button type="button" disabled={parcalar.length >= 20} onClick={() => setParcalar([...parcalar, { miktar: "", karar: "", not: "" }])} className="text-sm font-semibold text-unity hover:underline disabled:opacity-40">
                          + Parça ekle
                        </button>
                        <span className={cn("sayi text-sm font-semibold", Math.abs(toplam - hedef) <= 0.0005 ? "text-uygun" : "text-unity")}>
                          Toplam {sayi(toplam)} / {sayi(hedef)} {kr.olcuBirimi}
                        </span>
                      </div>
                      <Alan etiket="Ortak gerekçe (satırda yazılmadıysa kullanılır)">
                        <input className={girdi} value={not} onChange={(e) => setNot(e.target.value)} />
                      </Alan>
                      {parcaHatasi && <p className="text-xs text-unity">{parcaHatasi}</p>}
                      <Button onClick={() => bol.mutate()} disabled={!!parcaHatasi || bol.isPending} className="bg-unity font-semibold hover:bg-unity-koyu">
                        {bol.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Split className="h-4 w-4" />} Parçalara ayır ve kaydet
                      </Button>
                    </>
                  )}
                </div>
              )}

              {basilacak.length > 0 && (
                <BasilacakEtiketler barkodlar={basilacak} basildi={(b) => ilkBaski.mutate(b)} />
              )}

              {kalite && kararVerildiMi(kr) && !geriAl && (
                <Button variant="outline" onClick={() => setGeriAl(true)} className="gap-2">
                  <RotateCcw className="h-4 w-4" /> Kararı değiştir
                </Button>
              )}
              {kalite && kararVerildiMi(kr) && geriAl && (
                <div className="space-y-3 rounded-xl border-2 border-dikkat bg-white p-4">
                  <div className="font-display text-lg font-bold text-murekkep">Kararı geri al</div>
                  {kontrol.isLoading && <Loader2 className="h-5 w-5 animate-spin text-tas-400" />}
                  {kontrol.isError && <p className="text-sm text-unity">{hataMesaji(kontrol.error, "Kontrol edilemedi.")}</p>}
                  {kontrol.data && !kontrol.data.mumkun && (
                    <p className="rounded-lg bg-sorun-acik px-3 py-2 text-sm text-unity-koyu">
                      <b>Geri alınamaz.</b> {tr(kontrol.data.neden)}
                    </p>
                  )}
                  {kontrol.data?.mumkun && (
                    <>
                      <p className="text-sm text-tas-600">
                        Şu anki karar: <b className="text-murekkep">{kontrol.data.eskiKarar === "BOLUNDU" ? "Parçalara ayrıldı" : durumAdi(kontrol.data.eskiKarar)}</b>. Geri alınınca:
                      </p>
                      <ul className="list-disc space-y-1 pl-5 text-sm text-tas-700">
                        {etkiCumleleri(kontrol.data).map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                      <p className="text-xs text-tas-500">Hiçbir kayıt silinmez; geri alma, kimin yaptığı ve gerekçesiyle geçmişe yazılır. Sonra yeni kararı verirsiniz.</p>
                      <Alan etiket="Gerekçe (zorunlu)">
                        <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} placeholder="Yanlış karar verildi, tekrar ölçüldü…" autoFocus />
                      </Alan>
                    </>
                  )}
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => setGeriAl(false)}>
                      Vazgeç
                    </Button>
                    {kontrol.data?.mumkun && (
                      <Button onClick={() => geri.mutate()} disabled={gerekce.trim().length < 3 || geri.isPending} className="bg-dikkat font-semibold text-white hover:bg-dikkat/90">
                        {geri.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Kararı geri al
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <BilgiKutulari
                kutular={[
                  ["Miktar", `${sayi(miktarOf(kr))} ${kr.olcuBirimi}`],
                  ["Ayıran", tr(kr.kaydedenAd) || "—"],
                  ["Lot", kr.lotNo || "—"],
                  ["Karar", kararAdi(kr)],
                ]}
              />
              {(kr.kaynakBarkod || kr.altParcalar || kr.yeniBarkod) && (
                <div className="space-y-2 rounded-lg border border-tas-200 px-4 py-3 text-sm">
                  {kr.kaynakBarkod && (
                    <div className="flex items-center gap-2 text-tas-600">
                      <CornerDownRight className="h-4 w-4 text-tas-400" /> Bölündüğü kayıt:
                      <button type="button" onClick={() => ac(kr.kaynakBarkod!)} className="font-mono font-semibold text-murekkep hover:text-unity">
                        {kr.kaynakBarkod}
                      </button>
                    </div>
                  )}
                  {kr.altParcalar && (
                    <div className="flex flex-wrap items-center gap-2 text-tas-600">
                      Alt parçalar:
                      {kr.altParcalar.split(", ").map((b) => (
                        <button key={b} type="button" onClick={() => ac(b)} className="rounded-md border border-tas-200 px-2 py-0.5 font-mono text-xs font-semibold text-murekkep hover:border-unity hover:text-unity">
                          {b}
                        </button>
                      ))}
                    </div>
                  )}
                  {kr.yeniBarkod && (
                    <div className="flex flex-wrap items-center gap-2 text-tas-600">
                      Yeni parça: <span className="font-mono font-semibold text-murekkep">{kr.yeniBarkod}</span>
                      <span className="text-xs">· {durumAdi(kr.yeniDurum)} · etiket {kr.yeniEtiketKopya ? "basıldı" : "basılmadı"}</span>
                      <EtiketBasDugmesi barkod={kr.yeniBarkod} d={{ etiketKopya: kr.yeniEtiketKopya }} yazi="Yeni etiketi bas" />
                    </div>
                  )}
                </div>
              )}
              {kr.kararVerenAd && (
                <div className="rounded-lg bg-tas-50 px-4 py-3 text-sm text-tas-600">
                  <b className="text-murekkep">{tr(kr.kararVerenAd)}</b> · {tarihSaat(kr.kararZamani)} · {kararAdi(kr)}
                  {kr.kararNotu && <div>“{tr(kr.kararNotu)}”</div>}
                </div>
              )}
              {!kr.kararVerenAd && kr.geriAlanAd && (
                <div className="rounded-lg bg-dikkat-acik/50 px-4 py-3 text-sm text-tas-600">
                  Önceki karar geri alındı: <b className="text-murekkep">{tr(kr.geriAlanAd)}</b> · {tarihSaat(kr.geriAlmaZamani)}
                  {kr.geriAlmaGerekcesi && <div>“{tr(kr.geriAlmaGerekcesi)}”</div>}
                </div>
              )}
              <Bolum baslik={top ? "Top etiketi" : "Karantina etiketi"}>
                <EtiketOnizleme barkod={no} />
              </Bolum>
            </div>
            <div className="space-y-5">
              <KimNeYapti tur="KARANTINA" no={no} />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Karar sonrasi basilacak yeni etiketler. Yazdir penceresi acilinca ilk baski kaydedilir (karar aninda "basildi" sayilmaz).
function BasilacakEtiketler({ barkodlar, basildi }: { barkodlar: string[]; basildi: (barkod: string) => void }) {
  const [secili, setSecili] = useState(barkodlar[0]);
  const gosterilen = barkodlar.includes(secili) ? secili : barkodlar[0];
  return (
    <div className="space-y-3 rounded-xl border border-uygun/30 bg-uygun-acik/50 p-4">
      <div className="text-sm font-semibold text-uygun">
        Yeni etiket{barkodlar.length > 1 ? "ler" : ""}: basıp parçalara yapıştırın (eski karantina etiketinin üstüne). Basılmayan etiket listede "Etiket basılmadı" olarak kalır.
      </div>
      {barkodlar.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {barkodlar.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setSecili(b)}
              className={cn("rounded-md border px-2.5 py-1 font-mono text-xs font-semibold transition", gosterilen === b ? "border-murekkep bg-murekkep text-white" : "border-tas-200 bg-white text-tas-600 hover:border-unity hover:text-unity")}
            >
              {b}
            </button>
          ))}
        </div>
      )}
      <EtiketOnizleme key={gosterilen} barkod={gosterilen} basildi={() => basildi(gosterilen)} />
    </div>
  );
}

// Son kontrolde karantinaya alinan ya da musteriden iade gelen mamul parcalar. Karar son kontrolde: serbest ya da ret (hurda).
type ParcaKr = {
  barkod: string; miktar: number; olcuBirimi: string; bloke: boolean; lotNo: string; urunKod: string;
  kaynak: string | null; aciklama: string | null; sikayetNo: string | null; musteri: string | null; guncellemeZamani: string;
};
function ParcaKarantinasi({ kalite }: { kalite: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["kalite", "bekleyenler"], queryFn: () => api<{ parcaKarantina: ParcaKr[] }>("/kalite/bekleyenler"), refetchInterval: 20_000 });
  const [karar, setKarar] = useState<{ barkod: string; karar: "SERBEST" | "RET"; not: string } | null>(null);
  const m = useMutation({
    mutationFn: () => api("/kalite/son-kontrol", { govde: { barkodlar: [karar!.barkod], karar: karar!.karar, not: karar!.not || undefined } }),
    onSuccess: () => {
      toast.success(karar!.karar === "SERBEST" ? `${karar!.barkod} serbest bırakıldı` : `${karar!.barkod} reddedildi, metresi hurdaya yazıldı`);
      setKarar(null);
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(hataMesaji(e, "Karar kaydedilemedi.")),
  });
  const liste = q.data?.parcaKarantina || [];
  if (!liste.length) return null;
  return (
    <Bolum baslik={<><ShieldAlert className="h-4 w-4 text-unity" /> Karantinadaki mamul parçalar (son kontrol / müşteri iadesi)</>} className="mt-6 bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-tas-200 text-left text-[11px] uppercase tracking-wider text-tas-400">
            <th className="px-2 py-2">Parça</th><th className="px-2 py-2">Lot</th><th className="px-2 py-2 text-right">Miktar</th>
            <th className="px-2 py-2">Kaynak</th><th className="px-2 py-2">Not</th><th className="px-2 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-tas-100">
          {liste.map((r) => (
            <tr key={r.barkod} className="align-top">
              <td className="px-2 py-2 font-mono text-xs font-semibold">{r.barkod}{r.bloke && <span className="ml-1 text-unity">BLOKE</span>}</td>
              <td className="px-2 py-2 font-mono text-xs">{r.lotNo}</td>
              <td className="sayi px-2 py-2 text-right">{sayi(r.miktar)} {r.olcuBirimi}</td>
              <td className="px-2 py-2 text-xs">{r.kaynak === "MUSTERI_IADESI" ? `Müşteri iadesi · ${tr(r.musteri)} · ${r.sikayetNo}` : "Son kontrol"}</td>
              <td className="px-2 py-2 text-xs text-tas-500">{tr(r.aciklama)}</td>
              <td className="px-2 py-2">
                {kalite &&
                  (karar?.barkod === r.barkod ? (
                    <div className="flex min-w-[320px] gap-2">
                      <input className={girdi} autoFocus placeholder={karar.karar === "RET" ? "Ret nedeni (zorunlu)" : "Not"} value={karar.not} onChange={(e) => setKarar({ ...karar, not: e.target.value })} />
                      <Button size="sm" disabled={m.isPending || (karar.karar === "RET" && karar.not.trim().length < 3)} onClick={() => m.mutate()}>
                        {karar.karar === "SERBEST" ? "Serbest" : "Reddet"}
                      </Button>
                    </div>
                  ) : (
                    <div className="flex gap-1.5">
                      <EtiketDugmesi satir durum kodlar={[r.barkod]} yazi="Etiket" baslik={`${r.barkod} karantina etiketi`} />
                      <SatirDugmesi onClick={() => setKarar({ barkod: r.barkod, karar: "SERBEST", not: "" })} title={r.bloke ? "Bloke parça serbest bırakılamaz" : undefined}>Serbest</SatirDugmesi>
                      <SatirDugmesi vurgu onClick={() => setKarar({ barkod: r.barkod, karar: "RET", not: "" })}>Reddet</SatirDugmesi>
                    </div>
                  ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Bolum>
  );
}
