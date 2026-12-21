// F-02 Uretim Emri: sef is emrini acar ve onaya gonderir. Onaylanan is emri uretime alinir.
// Uretimin tum adimlari bu sayfadan yapilir (makine basi ekrani gelene kadar):
// hammadde okutma -> ilk parca -> karantinaya ayirma -> top (makara) bitirme -> isi bitirme (miktar dengesi).
// Urun is emrinde secilir: her urun her makinede uretilebilir (17 Aralik 2026). Urun karti (recete, kontrol plani) eksikse
// is emri acilmaz. Baslamamis is emrinin makinesi / urunu degisirse onay sifirlanir.
// Makara kurali (makine cinsi): makara bitince is "Olcum bekliyor" olur ve kaliteye paslanir; yeni makaranin
// basindan olcum uygun cikmadan sonraki makara kapatilamaz. Makineden cikanin adi (Top / Makara / Bobin) makineden gelir.
// Kayit silinmez; yalnizca baslamamis is emri gerekceyle iptal edilir.
import { createFileRoute, redirect, useSearch } from "@tanstack/react-router";
import { eskiAdres } from "@/lib/menu";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, AlertTriangle, Ban, CheckCircle2, ChevronDown, CornerDownRight, Flag, Pause, Play, Plus, Loader2, ScanBarcode, ShieldAlert, Ruler, XCircle } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/iso/PageHeader";
import { EtiketDugmesi } from "@/components/barkod/EtiketBasici";
import { KayitTablosu, type KayitSatiri } from "@/components/iso/KayitTablosu";
import { OnayIslemleri } from "@/components/iso/OnayIslemleri";
import { OnayRozeti } from "@/components/iso/StatusBadge";
import { IptalPenceresi } from "@/components/iso/IptalPenceresi";
import {
  AkisDugmesi, Alan, BarkodLink, BilgiKutulari, Bolum, EtiketListesi, KimNeYapti, KisiSecimi, PencereBasligi, Yukleniyor, girdi, onayOzeti,
} from "@/components/iso/FormParcalari";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { getTable } from "@/lib/iso-data";
import { useTanimlar } from "@/lib/tanimlar";
import { api, hataMesaji } from "@/lib/api";
import { rolVar, useOturum } from "@/lib/oturum";
import { useKisiler, type OnayDurum } from "@/lib/onay";
import { OLCUM_KURALI, cogul, durumAdi, sayi, tarihSaat, tr } from "@/lib/sozluk";
import { useAletler } from "@/lib/kys";
import { barkodAyikla } from "@/components/izle/BarkodArama";
import { cn } from "@/lib/utils";
import { EtiketBasDugmesi, EtiketRozeti, type EtiketDurumu } from "@/components/barkod/EtiketBasma";
import { SoruIsareti } from "@/components/iso/Ipucu";
import { FireAlani, ReceteTablosu, ayniRecete, gramlar, receteHatasi, sayiOku, yaz, type ReceteSatiri } from "@/components/recete/ReceteDuzenleyici";

// Eski adres: yeni alan sayfasinin sekmesine yonlenir (lib/menu.ts ESKI_ADRES)
export const Route = createFileRoute("/_panel/uretim-emri")({
  beforeLoad: ({ search }) => {
    throw redirect(eskiAdres("/tablo/uretim-emri", search));
  },
  component: UretimEmri,
});

type IsEmriSatiri = {
  no: string; durum: string; hedefMiktar: number; planlananTarih: string | null; siparisNo: string | null; aciklama: string | null;
  baslangic: string | null; bitis: string | null; olusturmaZamani: string;
  urunKod: string; urunAd: string; olcuBirimi: string; makineKod: string; ciktiAdi: string | null; musteri: string | null;
  uretilen: number; karantina: number; olusturanAd: string | null;
  topSayisi: number; krSayisi: number; bekleyenEtiket: number;
  iptalEdenAd: string | null; iptalZamani: string | null; iptalGerekcesi: string | null;
  onayId: string | null; onayDurum: OnayDurum | null; onayAtananId: string | null; onayAtananAd: string | null;
  onayKararZamani: string | null; onayKararNotu: string | null; onayKararVerenAd: string | null;
};

const DURUM_RENGI: Record<string, string> = {
  PLANLANDI: "bg-tas-100 text-tas-600",
  ILK_PARCA_BEKLIYOR: "bg-dikkat-acik text-dikkat",
  URETIMDE: "bg-uygun-acik text-uygun",
  OLCUM_BEKLIYOR: "bg-murekkep text-white",
  DURAKLATILDI: "bg-dikkat-acik text-dikkat",
  TAMAMLANDI: "bg-murekkep text-white",
  TAMAMLANDI_FARK: "bg-sorun-acik text-unity-koyu",
  IPTAL: "bg-tas-200 text-tas-500",
};

function IsEmriDurumu({ durum }: { durum: string }) {
  return <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", DURUM_RENGI[durum])}>{durumAdi(durum)}</span>;
}

export function UretimEmri() {
  const table = getTable("uretim-emri")!;
  const oturum = useOturum();
  const sef = rolVar(oturum, "SEF");
  const arama = useSearch({ strict: false }) as { ac?: string };
  const [yeni, setYeni] = useState(false);
  const [secili, setSecili] = useState<string | null>(arama.ac || null);
  const [iptalNo, setIptalNo] = useState<string | null>(null);
  // Satirin altinda acik olan is emirleri (makara / karantina listesi ve etiket basma)
  const [acik, setAcik] = useState<Set<string>>(new Set());
  const ac = (no: string) =>
    setAcik((x) => {
      const y = new Set(x);
      if (y.has(no)) y.delete(no);
      else y.add(no);
      return y;
    });
  useEffect(() => {
    if (arama.ac) setSecili(arama.ac);
  }, [arama.ac]);

  const liste = useQuery({ queryKey: ["is-emirleri"], queryFn: () => api<IsEmriSatiri[]>("/is-emirleri"), refetchInterval: 10_000 });

  const satirlar: KayitSatiri[] = useMemo(
    () =>
      (liste.data || []).map((r) => ({
        anahtar: r.no,
        veri: {
          "Üretim Emri No": r.no,
          "Sipariş No": r.siparisNo,
          "Müşteri/Proje": tr(r.musteri),
          "Ürün Kodu": r.urunKod,
          "Ürün Adı": tr(r.urunAd),
          "Planlanan Miktar": r.hedefMiktar,
          Üretilen: r.uretilen,
          Karantina: r.karantina,
          Birim: r.olcuBirimi,
          "Planlanan Makine": r.makineKod,
          "Planlanan Tarih": r.planlananTarih,
          Durum: durumAdi(r.durum),
        },
        akis: r.uretilen > 0 ? r.no : undefined,
        kaydeden: { ad: r.olusturanAd, zaman: r.olusturmaZamani },
        onay: onayOzeti(r),
        iptal: r.durum === "IPTAL" ? { ad: r.iptalEdenAd, zaman: r.iptalZamani, gerekce: r.iptalGerekcesi } : null,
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
          onayTuru="IS_EMRI"
          yukleniyor={liste.isLoading}
          hata={liste.isError ? hataMesaji(liste.error, "Liste yüklenemedi.") : null}
          onSatir={(s) => setSecili(s.anahtar)}
          onIptal={sef ? (s) => setIptalNo(s.anahtar) : undefined}
          iptalEdilebilir={(s) => liste.data?.find((x) => x.no === s.anahtar)?.durum === "PLANLANDI"}
          ekIslem={(s) => {
            const r = liste.data?.find((x) => x.no === s.anahtar);
            return r ? <CiktiDugmesi r={r} acik={acik.has(r.no)} ac={() => ac(r.no)} /> : null;
          }}
          altSatir={(s) => (acik.has(s.anahtar) ? <IsEmriCiktilari no={s.anahtar} ciktiAdi={liste.data?.find((x) => x.no === s.anahtar)?.ciktiAdi} /> : null)}
          araclar={
            sef && (
              <Button onClick={() => setYeni(true)} className="h-10 gap-2 bg-unity px-4 font-semibold hover:bg-unity-koyu">
                <Plus className="h-4 w-4" /> Yeni Kayıt
              </Button>
            )
          }
        />
      </div>
      {yeni && <YeniIsEmri kapat={() => setYeni(false)} acildi={(no) => setSecili(no)} />}
      {secili && <IsEmriAyrinti no={secili} satir={liste.data?.find((x) => x.no === secili)} kapat={() => setSecili(null)} iptalEt={sef ? setIptalNo : undefined} />}
      {iptalNo && <IptalPenceresi kayitNo={iptalNo} yol={`/is-emirleri/${iptalNo}/iptal`} acik kapat={() => setIptalNo(null)} />}
    </div>
  );
}

// Satirdaki dugme: "Makara 2 · Karantina 1" (+ basilmamis etiket sayisi). Tiklayinca satirin alti acilir.
function CiktiDugmesi({ r, acik, ac }: { r: IsEmriSatiri; acik: boolean; ac: () => void }) {
  if (!r.topSayisi && !r.krSayisi) return null;
  const ad = r.ciktiAdi || "Makara";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        ac();
      }}
      title={`${ad} ve karantinaları göster, etiket bas`}
      className={cn(
        "flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-semibold transition",
        acik ? "border-murekkep bg-murekkep text-white" : "border-tas-200 text-tas-600 hover:border-unity hover:text-unity",
      )}
    >
      {ad} {r.topSayisi} · KR {r.krSayisi}
      {r.bekleyenEtiket > 0 && (
        <span className="rounded-full bg-unity px-1.5 py-px text-[10px] font-bold text-white" title="Etiketi basılmamış">
          {r.bekleyenEtiket} etiket
        </span>
      )}
      <ChevronDown className={cn("h-3.5 w-3.5 transition", acik && "rotate-180")} />
    </button>
  );
}

type Cikti = EtiketDurumu & {
  barkod: string; tip: "FG_LOT" | "KR" | "FG"; ilkMiktar: number; olcuBirimi: string; durum: string; olusturmaZamani: string;
  hataKodu: string | null; hataAciklama: string | null; kaydedenAd: string | null;
  kaynakBarkod?: string | null; sartliKabul?: boolean | null;
};

const KR_BEKLEYEN = ["KARAR_BEKLIYOR", "YENIDEN_ISLEME"];
const KR_KARAR: Record<string, string> = {
  KARAR_BEKLIYOR: "karar bekliyor",
  YENIDEN_ISLEME: "yeniden işlemede",
  OLUMLU: "olumlu",
  SARTLI_KABUL: "şartlı kabul",
  HURDA: "hurda",
  BOLUNDU: "parçalara ayrıldı",
};

// Satirin altinda: is emrinin makaralari, karantina parcalari ve karantina kararindan cikan yeni parcalar;
// etiket durumu ve "Etiket bas". Karantinanin alt parcalari ve yeni parcasi kendi karantina satirinin altinda girintili durur.
// Kural: karantina etiketi yalnizca karar bekleyen parcaya basilir; karar verilince gecerli etiket yeni parcanindir.
function IsEmriCiktilari({ no, ciktiAdi }: { no: string; ciktiAdi?: string | null }) {
  const q = useQuery({ queryKey: ["is-emirleri", no, "ciktilar"], queryFn: () => api<Cikti[]>(`/is-emirleri/${encodeURIComponent(no)}/ciktilar`), refetchInterval: 10_000 });
  if (q.isLoading) return <Loader2 className="my-2 h-4 w-4 animate-spin text-tas-400" />;
  if (q.isError) return <p className="text-sm text-unity">{hataMesaji(q.error, "Liste yüklenemedi.")}</p>;
  const liste = q.data || [];
  if (!liste.length) return <p className="text-sm text-tas-400">Bu iş emrinde henüz {(ciktiAdi || "makara").toLocaleLowerCase("tr")} ya da karantina yok.</p>;
  const barkodlar = new Set(liste.map((c) => c.barkod));
  const kok = liste.filter((c) => !c.kaynakBarkod || !barkodlar.has(c.kaynakBarkod));
  const altlari = (b: string) => liste.filter((c) => c.kaynakBarkod === b).sort((x, y) => (x.tip === y.tip ? x.barkod.localeCompare(y.barkod) : x.tip === "KR" ? -1 : 1));
  const satirlar: { c: Cikti; girinti: number }[] = [];
  const ekle = (c: Cikti, girinti: number) => {
    satirlar.push({ c, girinti });
    if (girinti < 5) altlari(c.barkod).forEach((x) => ekle(x, girinti + 1));
  };
  kok.forEach((c) => ekle(c, 0));
  return (
    <div className="overflow-hidden rounded-lg border border-tas-200 bg-white" onClick={(e) => e.stopPropagation()}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-tas-200 bg-tas-50 text-left text-[10px] font-bold uppercase tracking-wider text-tas-500">
            <th className="px-3 py-2">Barkod</th>
            <th className="px-3 py-2">Tür</th>
            <th className="px-3 py-2 text-right">Miktar</th>
            <th className="px-3 py-2">Kaydeden</th>
            <th className="px-3 py-2">Etiket</th>
            <th className="px-3 py-2 text-right" />
          </tr>
        </thead>
        <tbody className="divide-y divide-tas-100">
          {satirlar.map(({ c, girinti }) => {
            const iptal = c.durum === "IPTAL";
            const krKararli = c.tip === "KR" && !KR_BEKLEYEN.includes(c.durum);
            return (
              <tr key={c.barkod} className={cn(iptal && "text-tas-400")}>
                <td className="whitespace-nowrap px-3 py-2" style={{ paddingLeft: 12 + girinti * 18 }}>
                  <span className={cn("inline-flex items-center gap-1", iptal && "line-through")}>
                    {girinti > 0 && <CornerDownRight className="h-3 w-3 text-tas-400" />}
                    <BarkodLink barkod={c.barkod} />
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-tas-600">
                  {c.tip === "FG_LOT" ? ciktiAdi || "Makara" : c.tip === "KR" ? (c.kaynakBarkod ? "Karantina alt parçası" : "Karantina") : "Yeni parça (karantinadan)"}
                  {c.hataKodu && c.tip === "KR" && !c.kaynakBarkod && <span className="ml-1 text-tas-400">· {c.hataKodu}{c.hataAciklama ? ` ${tr(c.hataAciklama)}` : ""}</span>}
                  {c.tip === "KR" && <span className={cn("ml-1 font-semibold", KR_BEKLEYEN.includes(c.durum) ? "text-dikkat" : "text-tas-500")}>· {KR_KARAR[c.durum] || durumAdi(c.durum)}</span>}
                  {c.tip === "FG" && c.sartliKabul && !iptal && <span className="ml-1 font-semibold text-dikkat">· şartlı</span>}
                  {iptal && <span className="ml-1 font-semibold text-unity">· iptal (karar geri alındı)</span>}
                </td>
                <td className="sayi whitespace-nowrap px-3 py-2 text-right">
                  {sayi(c.ilkMiktar)} {c.olcuBirimi}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-tas-500">
                  {tr(c.kaydedenAd) || "—"} · {tarihSaat(c.olusturmaZamani)}
                </td>
                <td className="px-3 py-2">
                  {iptal ? (
                    <span className="text-[11px] font-semibold text-unity">Geçersiz: basıldıysa parçadan sökün</span>
                  ) : krKararli ? (
                    <span className="text-[11px] text-tas-400">Karar verildi: karantina etiketi basılmaz</span>
                  ) : (
                    <EtiketRozeti d={c} />
                  )}
                </td>
                <td className="px-3 py-1.5">
                  <div className="flex justify-end">{!iptal && !krKararli && <EtiketBasDugmesi barkod={c.barkod} d={c} />}</div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------------

// ---- Is emrinin recetesi (17 Aralik 2026, Paket B) ----
// Is emri acilirken urunun gecerli recetesi kopyalanir. Sef bu is icin degistirebilir: hammadde ekle / cikar,
// gram degistir, fire payi. Standarttan farkliysa "bu ise ozel recete" olur ve gerekce zorunludur.
type ReceteDeger = { satirlar: ReceteSatiri[]; fire: string | null; gerekce: string };
type Standart = { satirlar: ReceteSatiri[]; fire: string | null; surumNo: number | null };

function standartRecete(t: ReturnType<typeof useTanimlar>["data"], urunId: string): Standart {
  const r = (t?.receteler || []).filter((x) => x.urunId === urunId).sort((a, b) => a.sira - b.sira);
  return {
    satirlar: r.map((x) => ({ malzemeId: x.malzemeId, deger: yaz(x.gramMetre) })),
    fire: r[0]?.fireYuzde ? yaz(r[0].fireYuzde) : null,
    surumNo: r[0]?.surumNo ?? null,
  };
}
const fireSayi = (f: string | null) => (f === null || f.trim() === "" ? null : sayiOku(f));
const gramListesi = (s: ReceteSatiri[]) => gramlar(s, "GRAM", "").map((g, i) => ({ malzemeId: s[i].malzemeId, gram: g }));
function receteFarkli(d: ReceteDeger, std: Standart) {
  return !ayniRecete(gramListesi(d.satirlar), gramListesi(std.satirlar), fireSayi(d.fire), fireSayi(std.fire));
}
function receteSorunu(d: ReceteDeger, ozel: boolean) {
  return receteHatasi(d.satirlar, "GRAM", "", d.fire) || (ozel && d.gerekce.trim().length < 5 ? "Bu işe özel reçetenin gerekçesini yazın (en az 5 karakter)." : null);
}
function receteGovdesi(d: ReceteDeger) {
  return {
    kalemler: d.satirlar.map((x) => ({ malzemeId: x.malzemeId, gramMetre: sayiOku(x.deger) })),
    fireYuzde: fireSayi(d.fire),
    gerekce: d.gerekce.trim() || undefined,
  };
}

function ReceteSecimi({ std, d, setD, birim, miktar, malzemeler, baslik }: {
  std: Standart;
  d: ReceteDeger;
  setD: (d: ReceteDeger) => void;
  birim: string;
  miktar: number;
  malzemeler: { id: string; kod: string; ad: string; aktif?: boolean }[];
  baslik?: string;
}) {
  const [acik, setAcik] = useState(false);
  const ozel = receteFarkli(d, std);
  const sorun = receteSorunu(d, ozel);
  const duzenle = acik || ozel;
  return (
    <div className={cn("space-y-3 rounded-lg border p-3", ozel ? "border-dikkat/40 bg-dikkat-acik/30" : "border-tas-200 bg-tas-50/60")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm">
          <b className="text-murekkep">{baslik || "Reçete ve hammadde ihtiyacı"}</b>
          {ozel ? (
            <span className="rounded-full bg-dikkat-acik px-2 py-0.5 text-[11px] font-semibold text-dikkat">Bu işe özel</span>
          ) : (
            <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-tas-600 ring-1 ring-tas-200">Standart · Rev {std.surumNo}</span>
          )}
          <SoruIsareti metin="Ürünün geçerli reçetesi bu işe kopyalanır. Gerekirse yalnızca bu iş için değiştirebilirsiniz (hammadde ekle/çıkar, gram, fire payı); ürünün reçetesi değişmez. Bobin okutma kontrolü ve miktar dengesi bu işin reçetesiyle yapılır." />
        </div>
        <div className="flex gap-1.5">
          {ozel && (
            <button type="button" onClick={() => setD({ satirlar: std.satirlar, fire: std.fire, gerekce: "" })} className="rounded-md px-2.5 py-1 text-xs font-semibold text-tas-600 hover:bg-white">
              Standarda dön
            </button>
          )}
          {!duzenle && (
            <button type="button" onClick={() => setAcik(true)} className="rounded-md border border-tas-200 bg-white px-2.5 py-1 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity">
              Bu iş için değiştir
            </button>
          )}
        </div>
      </div>
      <ReceteTablosu
        satirlar={d.satirlar}
        setSatirlar={(s) => setD({ ...d, satirlar: s })}
        malzemeler={malzemeler}
        mod="GRAM"
        toplamGram=""
        birim={birim}
        miktar={miktar > 0 ? miktar : undefined}
        fire={d.fire}
        salt={!duzenle}
      />
      {duzenle ? (
        <FireAlani fire={d.fire} setFire={(f) => setD({ ...d, fire: f })} />
      ) : (
        d.fire && <p className="text-xs text-tas-500">Fire payı %{sayi(sayiOku(d.fire), 2)}: ihtiyaç bu oranda fazla hesaplandı.</p>
      )}
      {ozel && (
        <Alan etiket="Neden bu işe özel?" aciklama="Örnek: müşteri daha kalın et istedi, deneme üretimi. Adınız ve saat ile kayda geçer.">
          <input className={girdi} value={d.gerekce} onChange={(e) => setD({ ...d, gerekce: e.target.value })} />
        </Alan>
      )}
      {sorun && <p className="text-xs text-unity">{sorun}</p>}
    </div>
  );
}

function YeniIsEmri({ kapat, acildi }: { kapat: () => void; acildi: (no: string) => void }) {
  const qc = useQueryClient();
  const t = useTanimlar();
  const kisiler = useKisiler(undefined, "IS_EMRI");
  const [f, setF] = useState({ makineId: "", urunId: "", hedefMiktar: "", planlananTarih: new Date().toISOString().slice(0, 10), musteriId: "", siparisNo: "", aciklama: "", atananId: "" });
  // Her urun her makinede uretilebilir: urun burada secilir (makineye bagli degil)
  const makineler = t.data?.makineler || [];
  const makine = makineler.find((x) => x.id === f.makineId);
  const cins = t.data?.["makine-cinsleri"].find((x) => x.id === makine?.cinsiId);
  const urun = t.data?.urunler.find((u) => u.id === f.urunId);
  // Urunun gecerli recetesi is emrine kopyalanir; sef bu is icin degistirebilir (gerekceli "ozel recete")
  const hedefSayi = Number(f.hedefMiktar.replace(",", ".")) || 0;
  const std = standartRecete(t.data, f.urunId);
  const [rc, setRc] = useState<ReceteDeger>({ satirlar: [], fire: null, gerekce: "" });
  useEffect(() => {
    setRc({ satirlar: std.satirlar, fire: std.fire, gerekce: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.urunId, t.data]);
  const ozel = !!std.satirlar.length && receteFarkli(rc, std);
  const receteEksik = !!f.urunId && (!std.satirlar.length || !!receteSorunu(rc, ozel));
  const m = useMutation({
    mutationFn: () =>
      api<{ isEmri: { no: string }; hammaddeIhtiyaci: { kod: string; ad: string; ihtiyacKg: number }[]; recete: { ozel: boolean } }>("/is-emirleri", {
        govde: {
          ...f, hedefMiktar: f.hedefMiktar.replace(",", "."), musteriId: f.musteriId || undefined, siparisNo: f.siparisNo || undefined, aciklama: f.aciklama || undefined,
          recete: ozel ? receteGovdesi(rc) : undefined,
        },
      }),
    onSuccess: (c) => {
      const ihtiyac = c.hammaddeIhtiyaci.map((x) => `${x.kod} ${sayi(x.ihtiyacKg)} kg`).join(", ");
      toast.success(`${c.isEmri.no} açıldı, onaya ve depo hazırlığına gönderildi.${c.recete?.ozel ? " Bu işe özel reçeteyle." : ""}${ihtiyac ? ` Hammadde ihtiyacı: ${ihtiyac}` : ""}`);
      qc.invalidateQueries();
      kapat();
      acildi(c.isEmri.no);
    },
    onError: (e) => toast.error(hataMesaji(e, "İş emri açılamadı.")),
  });
  // Depo Paket 1: bu is icin depoda yeterli onayli hammadde var mi? (kural aciksa yoksa is emri acilmaz)
  const stokGovde = f.urunId && hedefSayi > 0 && !receteEksik ? { urunId: f.urunId, hedefMiktar: hedefSayi, recete: ozel ? receteGovdesi(rc) : undefined } : null;
  const stok = useQuery({
    queryKey: ["depo", "stok-kontrol", JSON.stringify(stokGovde)],
    queryFn: () => api<StokCevabi>("/depo/stok-kontrol", { govde: stokGovde }),
    enabled: !!stokGovde,
  });
  const stokYok = !!stok.data && stok.data.ayarAcik && !stok.data.yeterli;
  const eksik = !f.makineId || !f.urunId || !(Number(f.hedefMiktar.replace(",", ".")) > 0) || !f.atananId || receteEksik || stokYok || (!!stokGovde && stok.isLoading);
  return (
    <Dialog open onOpenChange={(o) => !o && !m.isPending && kapat()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto p-0">
        <PencereBasligi ust="Üretim · İş emri" baslik="Yeni iş emri" aciklama="İş emri onaylandıktan sonra üretime alınabilir." />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!eksik) m.mutate();
          }}
          className="grid gap-4 px-6 pb-6 sm:grid-cols-2"
        >
          <Alan etiket="Makine" aciklama="İşin yapılacağı makine. Proses ölçümünün ne zaman ve kim tarafından yapılacağı makinenin cinsinden gelir.">
            <select className={girdi} value={f.makineId} onChange={(e) => setF({ ...f, makineId: e.target.value })}>
              <option value="">Seçiniz</option>
              {makineler.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.kod} — {tr(x.ad)}
                </option>
              ))}
            </select>
          </Alan>
          <Alan
            etiket="Ürün"
            aciklama="Bu işte üretilecek ürün. Her ürün her makinede üretilebilir. Ürünün reçetesi ve kontrol planı (ilk parça, metraj; makine cinsi istiyorsa proses) tanımlı değilse iş emri açılmaz."
          >
            <select className={girdi} value={f.urunId} onChange={(e) => setF({ ...f, urunId: e.target.value })}>
              <option value="">Seçiniz</option>
              {t.data?.urunler.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.kod} — {tr(x.ad)}
                </option>
              ))}
            </select>
          </Alan>
          {makine && cins && (
            <p className="-mt-2 text-[11px] text-tas-500 sm:col-span-2">
              {makine.kod}: {tr(cins.ad)} · proses ölçümü: {OLCUM_KURALI.find((x) => x[0] === cins.olcumKurali)?.[1] || "—"}
            </p>
          )}
          <Alan etiket={`Planlanan miktar (${urun?.olcuBirimi || "m"})`}>
            <input className={girdi} inputMode="decimal" value={f.hedefMiktar} onChange={(e) => setF({ ...f, hedefMiktar: e.target.value })} />
          </Alan>
          {urun && std.satirlar.length > 0 && (
            <div className="sm:col-span-2">
              <ReceteSecimi std={std} d={rc} setD={setRc} birim={urun.olcuBirimi || "m"} miktar={hedefSayi} malzemeler={t.data?.malzemeler || []} />
            </div>
          )}
          {urun && !std.satirlar.length && (
            <p className="rounded-lg bg-sorun-acik px-3 py-2 text-xs text-unity-koyu sm:col-span-2">
              {urun.kod} ürününün reçetesi yok; iş emri açılamaz. Önce Tanımlar → Reçeteler'den ekleyin.
            </p>
          )}
          {stokGovde && <StokDurumu q={stok} />}
          <Alan etiket="Planlanan tarih">
            <input className={girdi} type="date" value={f.planlananTarih} onChange={(e) => setF({ ...f, planlananTarih: e.target.value })} />
          </Alan>
          <Alan etiket="Müşteri / proje (isteğe bağlı)">
            <select className={girdi} value={f.musteriId} onChange={(e) => setF({ ...f, musteriId: e.target.value })}>
              <option value="">Stok için</option>
              {t.data?.musteriler.map((x) => (
                <option key={x.id} value={x.id}>
                  {tr(x.unvan)}
                </option>
              ))}
            </select>
          </Alan>
          <Alan etiket="Sipariş no (isteğe bağlı)">
            <input className={girdi} value={f.siparisNo} onChange={(e) => setF({ ...f, siparisNo: e.target.value })} />
          </Alan>
          <Alan etiket="Açıklama (isteğe bağlı)" genis>
            <input className={girdi} value={f.aciklama} onChange={(e) => setF({ ...f, aciklama: e.target.value })} />
          </Alan>
          <div className="border-t border-tas-200 pt-4 sm:col-span-2">
            <KisiSecimi etiket="İş emrini onaylayacak sorumlu" kisiler={kisiler.data} deger={f.atananId} onChange={(v) => setF({ ...f, atananId: v })} />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={kapat}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={eksik || m.isPending} className="bg-unity font-semibold hover:bg-unity-koyu">
              {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Kaydet ve onaya gönder
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Depo Paket 1: is emri acilirken depo stogu. Kullanilabilir = depoda, kalitenin kabul ettigi, bloke olmayan,
// baska bir ise ayrilmamis hammadde. Yetmiyorsa (kural acikken) is emri acilmaz.
type StokCevabi = {
  ayarAcik: boolean;
  yeterli: boolean;
  satirlar: { malzemeId: string; kod: string; ad: string; ihtiyacKg: number; depoda: number; ayrilan: number; kullanilabilir: number; eksik: number; yeterli: boolean }[];
};
function StokDurumu({ q }: { q: { data?: StokCevabi; isLoading: boolean; isError: boolean } }) {
  if (q.isLoading) return <p className="text-xs text-tas-400 sm:col-span-2">Depo stoğu kontrol ediliyor…</p>;
  if (!q.data) return null;
  const d = q.data;
  return (
    <div className={cn("rounded-lg border p-3 sm:col-span-2", d.yeterli ? "border-uygun/30 bg-uygun-acik/40" : "border-unity/30 bg-sorun-acik")}>
      <div className={cn("mb-2 flex items-center gap-1.5 text-sm font-semibold", d.yeterli ? "text-uygun" : "text-unity-koyu")}>
        {d.yeterli ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
        {d.yeterli ? "Depoda yeterli onaylı hammadde var" : d.ayarAcik ? "Depoda yeterli onaylı hammadde yok: iş emri açılamaz" : "Depoda yeterli onaylı hammadde yok (kural kapalı, açılabilir)"}
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-wider text-tas-500">
            <th className="py-1 font-semibold">Hammadde</th>
            <th className="py-1 text-right font-semibold">Gerekli</th>
            <th className="py-1 text-right font-semibold">Depoda</th>
            <th className="py-1 text-right font-semibold">Başka işlere ayrılan</th>
            <th className="py-1 text-right font-semibold">Kullanılabilir</th>
          </tr>
        </thead>
        <tbody>
          {d.satirlar.map((x) => (
            <tr key={x.malzemeId} className={cn(!x.yeterli && "font-semibold text-unity-koyu")}>
              <td className="py-1">{x.kod}</td>
              <td className="sayi py-1 text-right">{sayi(x.ihtiyacKg)} kg</td>
              <td className="sayi py-1 text-right">{sayi(x.depoda)} kg</td>
              <td className="sayi py-1 text-right">{x.ayrilan ? `${sayi(x.ayrilan)} kg` : "—"}</td>
              <td className="sayi py-1 text-right">{sayi(x.kullanilabilir)} kg{!x.yeterli ? ` (${sayi(x.eksik)} kg eksik)` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1.5 text-[11px] text-tas-500">Onay bekleyen, karantinadaki ve makinedeki hammadde sayılmaz. İş emri açılınca depo hazırlığına düşer.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------
// Is emri ayrintisi + uretim islemleri
// ---------------------------------------------------------------------------------
type Ayrinti = {
  isEmri: { no: string; durum: string; hedefMiktar: number; urunId: string; urunKod: string; urunAd: string; urunBirimi: string; makineKod: string; baslangic: string | null; bitis: string | null; denge: any };
  // Bu isin recetesi (acilista kopyalanan ya da sefin girdigi ozel recete)
  recete: { malzemeId: string; kod: string; ad: string; gramMetre: number; sira: number }[];
  receteBilgi: { surumNo: number | null; ozel: boolean; gerekce: string | null; fireYuzde: number | null; ihtiyac: { malzemeId: string; kod: string; netKg: number; ihtiyacKg: number }[] };
  makine: { kod: string; ad: string; cinsAd: string; ciktiAdi: string; parcaAdi: string; olcumKurali: string; olcumHerMakara: number; olcumAraligiDk: number | null; olcumUyariDk: number; olcumuYapan: string };
  prosesDurumu: {
    planVar: boolean; kural: string; aralikDk: number | null; herMakara: number; uyariDk: number; sonOlcum: string | null; gecenDk: number | null;
    gecikti: boolean; duzeltmeBekliyor: boolean; olcumsuzMakara: number; makaraOlcumuGerekli: boolean;
    beklemeBaslangic: string | null; bekleyenDk: number | null; beklemeGecikti: boolean;
  };
  sayaclar: { uretilen: number; karantina: number; karantinaSayisi: number; topSayisi: number };
  baglamalar: { id: number; barkod: string; lotNo: string; malzemeKod: string; baglamaMiktari: number; guncelMiktar: number; olcuBirimi: string; baglamaZamani: string; cikarmaZamani: string | null; tuketilen: number | null }[];
  toplar: { barkod: string; ilkMiktar: number; durum: string; ek: any; olusturmaZamani: string }[];
  karantinalar: { barkod: string; ilkMiktar: number; olcuBirimi: string; durum: string; ek: any; olusturmaZamani: string }[];
  olcumler: { id: number; asama: string; karakteristik: string; deger: number; sonuc: string; denemeNo: number; zaman: string; altSinir: number | null; ustSinir: number | null; olcuBirimi: string | null; kullaniciId: string | null }[];
  karakteristikler: { id: string; asama: string; ad: string; nominal: number | null; altSinir: number | null; ustSinir: number | null; olcuBirimi: string | null }[];
};

// Is emri ayrintisinda recete: bu isin kendi recetesi. Baslamamis iste sef degistirebilir (onay varsa sifirlanir).
function IsEmriReceteBolumu({ no, d, degistirebilir, onayli }: { no: string; d: Ayrinti; degistirebilir: boolean; onayli: boolean }) {
  const [ac, setAc] = useState(false);
  const rb = d.receteBilgi;
  const b = d.isEmri.urunBirimi || "m";
  const satirlar = d.recete.map((r) => ({ malzemeId: r.malzemeId, deger: yaz(r.gramMetre) }));
  const malzemeler = d.recete.map((r) => ({ id: r.malzemeId, kod: r.kod, ad: r.ad }));
  return (
    <Bolum
      baslik={
        <>
          Reçete
          {rb.ozel ? (
            <span className="rounded-full bg-dikkat-acik px-2 py-0.5 text-[11px] font-semibold text-dikkat">Bu işe özel</span>
          ) : rb.surumNo ? (
            <span className="rounded-full bg-tas-100 px-2 py-0.5 text-[11px] font-semibold text-tas-600">Rev {rb.surumNo}</span>
          ) : null}
          <SoruIsareti metin="Bu işin reçetesi: iş emri açılırken ürünün reçetesinden kopyalandı (ya da şef bu işe özel girdi). Ürünün reçetesi sonradan değişse de bu iş bu reçeteyle hesaplanır." />
        </>
      }
      sag={
        degistirebilir && (
          <button onClick={() => setAc(true)} className="rounded-md border border-tas-200 px-2.5 py-1 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity">
            Değiştir
          </button>
        )
      }
    >
      {d.recete.length ? (
        <div className="space-y-2">
          <ReceteTablosu satirlar={satirlar} malzemeler={malzemeler} mod="GRAM" toplamGram="" birim={b} miktar={Number(d.isEmri.hedefMiktar)} fire={rb.fireYuzde ? String(rb.fireYuzde) : null} salt />
          {rb.fireYuzde ? <p className="text-xs text-tas-500">Fire payı %{sayi(rb.fireYuzde, 2)} ihtiyaca eklendi (dengeyi etkilemez).</p> : null}
          {rb.ozel && rb.gerekce && <p className="text-xs text-dikkat">Neden özel: “{tr(rb.gerekce)}”</p>}
        </div>
      ) : (
        <p className="text-sm text-tas-400">Bu iş emrinde reçete yok (eski kayıt).</p>
      )}
      {ac && <IsEmriReceteDegistir no={no} d={d} onayli={onayli} kapat={() => setAc(false)} />}
    </Bolum>
  );
}

function IsEmriReceteDegistir({ no, d, onayli, kapat }: { no: string; d: Ayrinti; onayli: boolean; kapat: () => void }) {
  const qc = useQueryClient();
  const t = useTanimlar();
  const std = standartRecete(t.data, d.isEmri.urunId);
  const [rc, setRc] = useState<ReceteDeger>(() => ({
    satirlar: d.recete.map((r) => ({ malzemeId: r.malzemeId, deger: yaz(r.gramMetre) })),
    fire: d.receteBilgi.fireYuzde ? yaz(d.receteBilgi.fireYuzde) : null,
    gerekce: d.receteBilgi.gerekce || "",
  }));
  const ozel = !!std.satirlar.length && receteFarkli(rc, std);
  const sorun = !std.satirlar.length ? "Ürünün geçerli reçetesi yok." : receteSorunu(rc, ozel);
  // Bu iste olan ama artik pasif / listede olmayan hammadde de secenekte kalsin
  const malzemeler = [...(t.data?.malzemeler || []), ...d.recete.filter((r) => !(t.data?.malzemeler || []).some((m) => m.id === r.malzemeId)).map((r) => ({ id: r.malzemeId, kod: r.kod, ad: r.ad, aktif: false }))];
  const m = useMutation({
    mutationFn: () => api<{ onaySifirlandi: boolean }>(`/is-emirleri/${encodeURIComponent(no)}`, { yontem: "PATCH", govde: { recete: receteGovdesi(rc) } }),
    onSuccess: (c) => {
      toast.success(`${no} reçetesi değişti.${c.onaySifirlandi ? " Onay sıfırlandı; iş emri yeniden onaya gitti." : ""}`);
      qc.invalidateQueries();
      kapat();
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaydedilemedi.")),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !m.isPending && kapat()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto p-0">
        <PencereBasligi
          ust="Üretim · İş emri"
          baslik={`${no} reçetesi`}
          mono
          aciklama={`Yalnızca bu işin reçetesi değişir; ürünün reçetesi (Tanımlar) değişmez.${onayli ? " İş emri onaylı: kaydedince onay sıfırlanır, yeniden onay gerekir." : ""}`}
        />
        <div className="space-y-4 px-6 pb-6">
          <ReceteSecimi std={std} d={rc} setD={setRc} birim={d.isEmri.urunBirimi || "m"} miktar={Number(d.isEmri.hedefMiktar)} malzemeler={malzemeler} baslik="Bu işin reçetesi" />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={kapat}>
              Vazgeç
            </Button>
            <Button onClick={() => m.mutate()} disabled={!!sorun || m.isPending} className="bg-unity hover:bg-unity-koyu">
              {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Kaydet
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Islem = "bagla" | "ilk" | "proses" | "karantina" | "top" | "duraklat" | "bitir" | "fark" | null;

function IsEmriAyrinti({ no, satir, kapat, iptalEt }: { no: string; satir?: IsEmriSatiri; kapat: () => void; iptalEt?: (no: string) => void }) {
  const oturum = useOturum();
  const qc = useQueryClient();
  const a = useQuery({ queryKey: ["is-emirleri", no], queryFn: () => api<Ayrinti>(`/is-emirleri/${encodeURIComponent(no)}`), refetchInterval: 15_000 });
  const [islem, setIslem] = useState<Islem>(null);
  const [etiketler, setEtiketler] = useState<string[]>([]);
  const yenile = () => qc.invalidateQueries();

  const uretici = rolVar(oturum, "OPERATOR", "SEF");
  const kalite = rolVar(oturum, "KALITE");
  const sef = rolVar(oturum, "SEF");
  const d = a.data;
  // Ilk parca ve makara olcumunu kim yapar: makine cinsinde belirlenir (yalnizca kalite / kalite veya operator)
  const olcumYetkili = kalite || (uretici && d?.makine?.olcumuYapan === "IKISI");
  const ilkParcaYetkili = kalite || (rolVar(oturum, "OPERATOR") && d?.makine?.olcumuYapan === "IKISI");
  const ad = d?.makine?.ciktiAdi || satir?.ciktiAdi || "Top";
  const adK = ad.toLocaleLowerCase("tr");
  const durum = d?.isEmri.durum || satir?.durum || "";
  const onay = satir ? onayOzeti(satir) : null;
  const onayBekliyor = !!onay && onay.durum !== "ONAYLANDI";

  const basla = useMutation({
    mutationFn: () => api(`/is-emirleri/${no}/baslat`, { govde: {} }),
    onSuccess: (c: any) => {
      if (c?.durum === "URETIMDE") {
        toast.success(`${no} devam ediyor.`);
        setIslem(null);
      } else if (c?.durum === "OLCUM_BEKLIYOR") {
        toast.info(`${no}: yeni ${adK} ölçümü bekleniyor. İş kaliteye paslandı; ölçüm uygun çıkınca üretim sürer.`);
        setIslem(null);
      } else {
        toast.success(`${no} başlatıldı. Hammaddeleri okutun; kalite ilk parça onayını verecek.`);
        setIslem("bagla");
      }
      yenile();
    },
    onError: (e) => toast.error(hataMesaji(e, "Başlatılamadı.")),
  });

  const dugme = (k: Islem, etiket: string, Ikon: typeof Play, goster: boolean, vurgu = false) =>
    goster && (
      <Button
        key={k}
        variant="outline"
        onClick={() => setIslem(islem === k ? null : k)}
        className={cn("gap-1.5", islem === k && "border-murekkep bg-murekkep text-white hover:bg-murekkep hover:text-white", vurgu && islem !== k && "border-unity text-unity")}
      >
        <Ikon className="h-4 w-4" /> {etiket}
      </Button>
    );

  const calisiyor = ["ILK_PARCA_BEKLIYOR", "URETIMDE", "OLCUM_BEKLIYOR", "DURAKLATILDI"].includes(durum);

  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-h-[94vh] max-w-6xl overflow-y-auto p-0" onOpenAutoFocus={(e) => e.preventDefault()}>
        <PencereBasligi
          ust="Üretim · İş emri"
          baslik={no}
          mono
          ustuCizili={durum === "IPTAL"}
          aciklama={d ? `${d.isEmri.urunKod} ${tr(d.isEmri.urunAd)} · ${d.isEmri.makineKod} · hedef ${sayi(d.isEmri.hedefMiktar)} ${d.isEmri.urunBirimi}` : "Yükleniyor…"}
        >
          {durum && <IsEmriDurumu durum={durum} />}
          {(d?.sayaclar.topSayisi ?? 0) > 0 && <AkisDugmesi barkod={no} />}
          {durum && durum !== "IPTAL" && <EtiketDugmesi kodlar={[no]} yazi="İş emri etiketi" baslik={`${no} iş emri etiketi`} />}
          {durum === "PLANLANDI" && uretici && (
            <Button onClick={() => basla.mutate()} disabled={basla.isPending || onayBekliyor} className="gap-1.5 bg-uygun hover:bg-uygun/90" title={onayBekliyor ? "Önce iş emri onaylanmalı" : undefined}>
              {basla.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Üretime başla
            </Button>
          )}
          {durum === "DURAKLATILDI" && uretici && (
            <Button onClick={() => basla.mutate()} disabled={basla.isPending} className="gap-1.5 bg-uygun hover:bg-uygun/90">
              <Play className="h-4 w-4" /> Devam et
            </Button>
          )}
          {calisiyor && dugme("bagla", "Hammadde okut", ScanBarcode, uretici)}
          {durum === "ILK_PARCA_BEKLIYOR" && dugme("ilk", "İlk parça kontrolü", Ruler, ilkParcaYetkili, true)}
          {durum === "OLCUM_BEKLIYOR" && dugme("proses", `Yeni ${adK} ölçümü`, Ruler, olcumYetkili, true)}
          {durum === "URETIMDE" && d?.prosesDurumu.planVar && dugme("proses", "Proses ölçümü", Activity, uretici || kalite, !!(d?.prosesDurumu.gecikti || d?.prosesDurumu.duzeltmeBekliyor))}
          {calisiyor && dugme("karantina", "Karantinaya ayır", ShieldAlert, rolVar(oturum, "OPERATOR", "SEF", "KALITE"))}
          {durum === "URETIMDE" && dugme("top", `${ad} bitti`, Flag, uretici, true)}
          {["URETIMDE", "ILK_PARCA_BEKLIYOR", "OLCUM_BEKLIYOR"].includes(durum) && dugme("duraklat", "Duraklat", Pause, uretici)}
          {["URETIMDE", "OLCUM_BEKLIYOR", "DURAKLATILDI"].includes(durum) && dugme("bitir", "İşi bitir", CheckCircle2, uretici)}
          {durum === "TAMAMLANDI_FARK" && dugme("fark", "Farkı açıkla", AlertTriangle, sef, true)}
          {durum === "PLANLANDI" && iptalEt && (
            <Button variant="outline" onClick={() => iptalEt(no)} className="gap-1.5 text-unity">
              <Ban className="h-4 w-4" /> İptal et
            </Button>
          )}
        </PencereBasligi>

        {!d ? (
          <Yukleniyor />
        ) : (
          <div className="grid gap-6 px-6 pb-6 lg:grid-cols-[1.35fr_1fr]">
            <div className="space-y-5">
              {durum === "PLANLANDI" && onayBekliyor && (
                <div className="rounded-lg border border-dikkat/30 bg-dikkat-acik px-4 py-3 text-sm text-dikkat">
                  Bu iş emri {tr(onay?.atananAd)} tarafından onaylanmadan üretime alınamaz.
                </div>
              )}
              {durum === "IPTAL" && satir && (
                <div className="rounded-lg border border-murekkep/15 bg-tas-100 px-4 py-3 text-sm text-tas-600">
                  <b className="text-murekkep">İptal edildi — kayıt silinmedi.</b> {tr(satir.iptalEdenAd)} · {tarihSaat(satir.iptalZamani)} · {tr(satir.iptalGerekcesi)}
                </div>
              )}

              {durum === "ILK_PARCA_BEKLIYOR" && (
                <div className="rounded-lg border border-dikkat/30 bg-dikkat-acik px-4 py-3 text-sm text-dikkat">
                  İlk parça onayı bekleniyor. Hammaddeleri okutun; kalite ilk parçayı ölçüp onaylayınca üretim başlar.
                </div>
              )}
              {durum === "OLCUM_BEKLIYOR" && (
                <div className={cn("rounded-lg border px-4 py-3 text-sm", d.prosesDurumu.beklemeGecikti ? "border-unity/40 bg-sorun-acik text-unity-koyu" : "border-murekkep/20 bg-tas-100 text-murekkep")}>
                  <b>{ad} değişti: yeni {adK} ölçümü bekleniyor.</b>{" "}
                  {d.makine.olcumuYapan === "KALITE" ? `İş kaliteye paslandı; kalite yeni ${adK} başından ölçüm alacak.` : `Kalite ya da operatör yeni ${adK} başından ölçüm alacak.`}{" "}
                  Ölçüm uygun çıkmadan bir sonraki {adK} kapatılamaz.
                  {d.prosesDurumu.bekleyenDk !== null && (
                    <span className="mt-1 block text-xs">
                      {sayi(d.prosesDurumu.bekleyenDk, 0)} dakikadır bekliyor{d.prosesDurumu.beklemeGecikti ? ` — ${d.prosesDurumu.uyariDk} dk sınırı aşıldı!` : d.prosesDurumu.uyariDk ? ` (uyarı ${d.prosesDurumu.uyariDk} dk'da)` : ""}.
                    </span>
                  )}
                </div>
              )}
              {durum === "URETIMDE" && d.prosesDurumu.duzeltmeBekliyor && (
                <div className="rounded-lg border border-unity/30 bg-sorun-acik px-4 py-3 text-sm text-unity-koyu">
                  Son proses ölçümü uygun değildi. Ayarı düzeltip yeni bir proses ölçümü yapın; uygun çıkmadan {adK} bitirilemez.
                </div>
              )}
              {durum === "URETIMDE" && d.prosesDurumu.gecikti && (
                <div className="rounded-lg border border-unity/30 bg-sorun-acik px-4 py-3 text-sm text-unity-koyu">
                  Periyodik proses ölçümü gecikti: son uygun ölçüm {sayi(d.prosesDurumu.gecenDk, 0)} dk önce (aralık {d.prosesDurumu.aralikDk} dk). Ölçüm yapılmadan {adK} bitirilemez.
                </div>
              )}
              {durum === "DURAKLATILDI" && (
                <div className="rounded-lg border border-dikkat/30 bg-dikkat-acik px-4 py-3 text-sm text-dikkat">
                  İş duraklatıldı. Devam etmek için sağ üstteki <b>Devam et</b>. Arıza ya da bakım olduysa Kalite → KYS → Bakım / arıza'ya kaydedin.
                </div>
              )}
              {islem && (
                <IslemPaneli
                  key={islem}
                  islem={islem}
                  no={no}
                  d={d}
                  bitti={(yeniEtiketler) => {
                    if (yeniEtiketler?.length) setEtiketler(yeniEtiketler);
                    if (islem !== "bagla" && islem !== "karantina") setIslem(null);
                    yenile();
                  }}
                />
              )}
              {etiketler.length > 0 && <EtiketListesi barkodlar={etiketler} key={etiketler.join()} />}

              <BilgiKutulari
                kutular={[
                  ["Hedef", `${sayi(d.isEmri.hedefMiktar)} ${d.isEmri.urunBirimi}`],
                  [`Üretilen (${adK})`, `${sayi(d.sayaclar.uretilen)} ${d.isEmri.urunBirimi}`],
                  ["Karantina", `${sayi(d.sayaclar.karantina)} ${d.isEmri.urunBirimi}`],
                  [`${ad} sayısı`, String(d.sayaclar.topSayisi)],
                ]}
              />
              {d.isEmri.denge && <Denge denge={d.isEmri.denge} />}

              <Bolum baslik="Makineye takılan hammaddeler">
                {d.baglamalar.length ? (
                  <table className="w-full text-sm">
                    <tbody className="divide-y divide-tas-100">
                      {d.baglamalar.map((g) => (
                        <tr key={g.id}>
                          <td className="py-2">
                            <BarkodLink barkod={g.barkod} />
                            <span className="ml-2 text-xs text-tas-400">{g.malzemeKod}</span>
                          </td>
                          <td className="sayi py-2 text-right">
                            {sayi(g.baglamaMiktari)} {g.olcuBirimi}
                          </td>
                          <td className="py-2 pl-3 text-xs text-tas-500">
                            {g.cikarmaZamani ? `tüketilen ${sayi(g.tuketilen)} ${g.olcuBirimi}` : <span className="font-semibold text-uygun">makinede</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-sm text-tas-400">Henüz hammadde okutulmadı.</p>
                )}
              </Bolum>

              <div className="grid gap-5 md:grid-cols-2">
                <Bolum baslik={`${cogul(ad)} (üretim lotları)`}>
                  {d.toplar.length ? (
                    <ul className="space-y-2 text-sm">
                      {d.toplar.map((t) => {
                        // Bu makaranin olcumleri: makaranin baslangici ile kapanisi arasi
                        const bas = t.ek?.baslangic ? new Date(t.ek.baslangic).getTime() : -Infinity;
                        const son = new Date(t.olusturmaZamani).getTime();
                        const o = d.olcumler.filter((x) => (x.asama === "PROSES" || x.asama === "ILK_PARCA") && new Date(x.zaman).getTime() >= bas && new Date(x.zaman).getTime() <= son);
                        const sonSet = o.length ? o.filter((x) => x.zaman === o[o.length - 1].zaman) : [];
                        return (
                          <li key={t.barkod}>
                            <div className="flex items-center justify-between gap-2">
                              <BarkodLink barkod={t.barkod} />
                              <span className="sayi">{sayi(t.ilkMiktar)} {d.isEmri.urunBirimi}</span>
                              <span className="text-xs text-tas-500">{durumAdi(t.durum)}</span>
                            </div>
                            <div className={cn("text-[11px]", !o.length ? "text-tas-400" : sonSet.every((x) => x.sonuc === "UYGUN") ? "text-uygun" : "text-unity")}>
                              {o.length
                                ? `Ölçüm: ${sonSet.map((x) => `${tr(x.karakteristik)} ${sayi(x.deger, 3)}${x.sonuc === "UYGUN" ? " ✓" : " ✗"}`).join(", ")}${o.some((x) => x.sonuc !== "UYGUN") ? ` · ${new Set(o.filter((x) => x.sonuc !== "UYGUN").map((x) => x.zaman)).size} sınır dışı ölçüm` : ""}`
                                : "Bu sırada ölçüm yapılmadı"}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-sm text-tas-400">Henüz {adK} bitirilmedi.</p>
                  )}
                </Bolum>
                <Bolum baslik="Karantinaya ayrılanlar">
                  {d.karantinalar.length ? (
                    <ul className="space-y-1.5 text-sm">
                      {d.karantinalar.map((k) => (
                        <li key={k.barkod} className="flex items-center justify-between gap-2">
                          <BarkodLink barkod={k.barkod} />
                          <span className="sayi">{sayi(k.ilkMiktar)} {k.olcuBirimi}</span>
                          <span className="truncate text-xs text-tas-500">{k.ek?.hataKodu}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-tas-400">Karantina yok.</p>
                  )}
                </Bolum>
              </div>

              {d.olcumler.some((o) => o.asama === "ILK_PARCA" || o.asama === "PROSES") && (
                <Bolum baslik="İlk parça ve proses ölçümleri">
                  <table className="w-full text-sm">
                    <tbody className="divide-y divide-tas-100">
                      {d.olcumler
                        .filter((o) => o.asama === "ILK_PARCA" || o.asama === "PROSES")
                        .map((o) => (
                          <tr key={o.id}>
                            <td className="py-1.5 text-xs text-tas-400">
                              {o.asama === "PROSES" ? "Proses" : "İlk parça"} {o.denemeNo}. · {tarihSaat(o.zaman)}
                            </td>
                            <td className="py-1.5">{tr(o.karakteristik)}</td>
                            <td className="sayi py-1.5 text-right">
                              {sayi(o.deger, 3)} {o.olcuBirimi}
                            </td>
                            <td className="py-1.5 pl-3 text-xs text-tas-400">
                              {o.altSinir ?? "–"} … {o.ustSinir ?? "–"}
                            </td>
                            <td className="py-1.5 pl-3">
                              {o.sonuc === "UYGUN" ? <CheckCircle2 className="h-4 w-4 text-uygun" /> : <XCircle className="h-4 w-4 text-unity" />}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </Bolum>
              )}
            </div>

            <div className="space-y-5">
              <IsEmriReceteBolumu no={no} d={d} degistirebilir={durum === "PLANLANDI" && sef} onayli={onay?.durum === "ONAYLANDI"} />
              <Bolum baslik="İş emri onayı">
                {onay ? (
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-tas-500">Sorumlu</span>
                      <b>{tr(onay.atananAd)}</b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-tas-500">Durum</span>
                      <OnayRozeti durum={onay.durum} />
                    </div>
                    {onay.kararVerenAd && (
                      <div className="rounded-lg bg-tas-50 px-3 py-2 text-xs text-tas-600">
                        <b className="text-murekkep">{tr(onay.kararVerenAd)}</b> · {tarihSaat(onay.kararZamani)}
                        {onay.kararNotu && <div>“{tr(onay.kararNotu)}”</div>}
                      </div>
                    )}
                    {durum !== "IPTAL" && <OnayIslemleri onay={onay} tur="IS_EMRI" kayitNo={no} />}
                  </div>
                ) : (
                  <p className="text-sm text-tas-400">Onaya gönderilmemiş (eski kayıt).</p>
                )}
              </Bolum>
              <KimNeYapti tur="IS_EMRI" no={no} />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Denge({ denge }: { denge: any }) {
  return (
    <div className={cn("rounded-xl border p-4", denge.toleransAsildi ? "border-unity/30 bg-sorun-acik/40" : "border-uygun/30 bg-uygun-acik/40")}>
      <div className="mb-2 font-display text-lg font-bold text-murekkep">Miktar dengesi</div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        <div>
          <div className="text-[11px] uppercase text-tas-400">Beklenen</div>
          <b className="sayi">{sayi(denge.beklenenMetraj)} m</b>
        </div>
        <div>
          <div className="text-[11px] uppercase text-tas-400">Üretilen + karantina</div>
          <b className="sayi">{sayi(denge.uretilenToplam)} m</b>
        </div>
        <div>
          <div className="text-[11px] uppercase text-tas-400">Fark</div>
          <b className="sayi">
            {sayi(denge.fark)} m (%{sayi(denge.farkYuzde)})
          </b>
        </div>
        <div>
          <div className="text-[11px] uppercase text-tas-400">Tolerans</div>
          <b>%{sayi(denge.toleransYuzde)}</b>
        </div>
      </div>
      {denge.kalemler?.map((k: any) => (
        <div key={k.malzeme} className={cn("mt-1 text-xs", k.eksik ? "font-semibold text-unity" : "text-tas-500")}>
          {k.malzeme}: {sayi(k.tuketilenKg, 3)} kg tüketildi, {k.gramMetre} g/m → {sayi(k.beklenenMetraj)} m
          {k.gerekenKg !== undefined && <> · üretilen için gereken {sayi(k.gerekenKg, 3)} kg</>}
          {k.eksik && " · bu malzeme hiç kullanılmadı!"}
        </div>
      ))}
      {denge.hedefMiktar !== undefined && (
        <div className="mt-2 text-sm text-tas-600">
          Hedef {sayi(denge.hedefMiktar)} m · gerçekleşen {sayi(denge.uretilenToplam)} m (%{sayi(denge.hedefGerceklesmeYuzde)}) · hedef farkı {sayi(denge.hedefFarki)} m
        </div>
      )}
      {denge.farkAciklamasi && <div className="mt-2 text-sm text-tas-600">Açıklama: {tr(denge.farkAciklamasi)}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------------
// Uretim islemleri (her biri ayri kucuk form)
// ---------------------------------------------------------------------------------
function IslemPaneli({ islem, no, d, bitti }: { islem: Exclude<Islem, null>; no: string; d: Ayrinti; bitti: (etiketler?: string[]) => void }) {
  const t = useTanimlar();
  const birim = d.isEmri.urunBirimi;
  const ad = d.makine?.ciktiAdi || "Top";
  const adK = ad.toLocaleLowerCase("tr");
  const makaraOlcumu = islem === "proses" && d.isEmri.durum === "OLCUM_BEKLIYOR";
  const [v, setV] = useState<Record<string, string>>({});
  const [ilkSonuc, setIlkSonuc] = useState<any>(null);
  const okutRef = useRef<HTMLInputElement>(null);
  const kars = d.karakteristikler.filter((k) => k.asama === (islem === "proses" ? "PROSES" : "ILK_PARCA"));
  const aletler = useAletler();
  const gecerliAletler = (aletler.data || []).filter((a) => a.kalibrasyonDurumu === "GECERLI" || a.kalibrasyonDurumu === "YAKLASIYOR");
  const acikBaglamalar = d.baglamalar.filter((g) => !g.cikarmaZamani);

  const m = useMutation({
    mutationFn: async () => {
      switch (islem) {
        case "bagla":
          return api(`/is-emirleri/${no}/bagla`, { govde: { barkod: barkodAyikla(v.barkod || "") } });
        case "ilk":
        case "proses":
          return api(`/is-emirleri/${no}/${islem === "ilk" ? "ilk-parca" : "proses-olcum"}`, {
            govde: { olcumler: kars.map((k) => ({ karakteristikId: k.id, deger: (v[k.id] || "").replace(",", ".") })), aletKod: v.aletKod || undefined },
          });
        case "karantina":
          return api(`/is-emirleri/${no}/karantina`, { govde: { hataKodu: v.hataKodu, miktar: (v.miktar || "").replace(",", "."), not: v.not || undefined } });
        case "top":
          return api(`/is-emirleri/${no}/top-bitir`, { govde: { metraj: (v.metraj || "").replace(",", "."), agirlik: v.agirlik ? v.agirlik.replace(",", ".") : undefined } });
        case "duraklat":
          return api(`/is-emirleri/${no}/duraklat`, { govde: { gerekce: v.gerekce || undefined } });
        case "bitir":
          return api(`/is-emirleri/${no}/bitir`, {
            govde: { iadeler: acikBaglamalar.map((g) => ({ barkod: g.barkod, kalanMiktar: (v[`k_${g.barkod}`] || "0").replace(",", ".") })), aciklama: v.aciklama || undefined },
          });
        case "fark":
          return api(`/is-emirleri/${no}/fark-aciklamasi`, { govde: { aciklama: v.aciklama } });
      }
    },
    onSuccess: (c: any) => {
      if (islem === "bagla") {
        toast.success(`${c.barkod} makineye takıldı (${sayi(c.miktar)} ${c.olcuBirimi}).`);
        setV({});
        setTimeout(() => okutRef.current?.focus(), 0);
        return bitti();
      }
      if (islem === "ilk") {
        setIlkSonuc(c);
        if (c.onaylandi) toast.success("İlk parça onaylandı. Üretim başladı.");
        else toast.error("İlk parça uygun değil. Ayarı düzeltip tekrar ölçün.");
        return bitti();
      }
      if (islem === "proses") {
        setIlkSonuc(c);
        if (c.uygun) toast.success(c.makaraOlcumu ? `Yeni ${adK} ölçümü uygun. Üretim devam ediyor.` : "Proses ölçümü uygun. Üretim devam ediyor.");
        else toast.error(`Tolerans dışı! İş emri durduruldu. Şüpheli kısmı karantinaya ayırın, ayarı düzeltip Devam et deyin; yeniden ölçülecek.`);
        return bitti();
      }
      if (islem === "duraklat") {
        toast.success("İş duraklatıldı.");
        return bitti();
      }
      if (islem === "karantina") {
        toast.success(`${c.karantina.barkod} karantina etiketi hazır. İş emrinin karantina toplamı: ${sayi(c.sayaclar.karantina)} ${birim}`);
        setV({});
        return bitti([c.karantina.barkod]);
      }
      if (islem === "top") {
        toast.success(`${c.lot.no} kapatıldı (${sayi(c.top.ilkMiktar)} ${birim}), etiketi hazır.`);
        if (c.olcumBekleniyor) toast.info(`Yeni ${adK} takılınca kalite ölçecek. İş kaliteye paslandı; ölçüm uygun çıkmadan sonraki ${adK} kapatılamaz.`);
        if (c.uyari) toast.warning(c.uyari);
        return bitti([c.top.barkod]);
      }
      if (islem === "bitir") {
        toast[c.durum === "TAMAMLANDI" ? "success" : "warning"](
          c.durum === "TAMAMLANDI" ? "İş emri tamamlandı. Miktar dengesi tutuyor." : `İş emri bitti; fark %${sayi(c.denge.farkYuzde)}. Şefin farkı açıklaması gerekiyor.`,
        );
        return bitti();
      }
      toast.success("Kaydedildi.");
      bitti();
    },
    onError: (e) => {
      toast.error(hataMesaji(e, "İşlem yapılamadı."));
      if (islem === "bagla") {
        setV({});
        setTimeout(() => okutRef.current?.focus(), 0);
      }
    },
  });

  const gonder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!m.isPending) m.mutate();
  };
  const kaydetDugmesi = (etiket: string, devreDisi = false) => (
    <Button type="submit" disabled={devreDisi || m.isPending} className="bg-unity font-semibold hover:bg-unity-koyu">
      {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
      {etiket}
    </Button>
  );
  const sayiGir = (k: string, ph?: string, autoFocus = false) => (
    <input className={girdi} inputMode="decimal" autoFocus={autoFocus} value={v[k] || ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder={ph} />
  );

  return (
    <form onSubmit={gonder} className="space-y-4 rounded-xl border-2 border-murekkep/80 bg-white p-4">
      {islem === "bagla" && (
        <>
          <div className="font-display text-lg font-bold text-murekkep">Hammadde okut</div>
          <p className="text-sm text-tas-500">Makineye takılan bobin / çuvalın barkodunu okutun. Okuyucu Enter gönderince kaydedilir; sıradakini okutabilirsiniz.</p>
          <div className="relative">
            <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-tas-400" />
            <input
              ref={okutRef}
              autoFocus
              className={cn(girdi, "h-12 pl-11 font-mono text-base")}
              value={v.barkod || ""}
              onChange={(e) => setV({ barkod: e.target.value })}
              placeholder="RM-2610-0001-01"
              spellCheck={false}
              autoComplete="off"
            />
          </div>
          <p className="text-[11px] text-tas-400">Kalitenin kabul etmediği, bloke ya da reçete dışı malzeme sistem tarafından reddedilir.</p>
        </>
      )}

      {(islem === "ilk" || islem === "proses") && (
        <>
          <div className="font-display text-lg font-bold text-murekkep">{islem === "ilk" ? "İlk parça kontrolü" : makaraOlcumu ? `Yeni ${adK} ölçümü` : "Proses ölçümü"}</div>
          {makaraOlcumu && <p className="text-sm text-tas-500">Yeni {adK} takıldı: başından ölçüm alın. Uygunsa üretim sürer; bir değer bile tolerans dışıysa iş durur, ayar düzeltilince yeniden ölçülür. Sorun yalnızca bu {adK} için geçerlidir.</p>}
          {islem === "proses" && !makaraOlcumu && <p className="text-sm text-tas-500">Bir değer bile tolerans dışıysa iş emri otomatik durur. Ayarı düzeltip Devam et deyin; {adK} bitirmeden önce uygun bir proses ölçümü gerekir.</p>}
          {!kars.length && <p className="text-sm text-unity">Bu ürün için kontrol planında {islem === "ilk" ? "ilk parça" : "proses"} maddesi yok. Tanımlar → Kontrol planı.</p>}
          <Alan etiket="Ölçüm aleti" ipucu="Yalnızca kalibrasyonu geçerli aletler listelenir">
            <select className={girdi} value={v.aletKod || ""} onChange={(e) => setV({ ...v, aletKod: e.target.value })}>
              <option value="">Seçilmedi</option>
              {gecerliAletler.map((a) => (
                <option key={a.kod} value={a.kod}>
                  {a.kod} — {tr(a.ad)} (kal. {a.sonrakiKalibrasyon})
                </option>
              ))}
            </select>
          </Alan>
          <div className="grid gap-3 sm:grid-cols-2">
            {kars.map((k, i) => (
              <Alan key={k.id} etiket={`${tr(k.ad)} (${k.altSinir ?? "–"} … ${k.ustSinir ?? "–"} ${k.olcuBirimi || ""})`}>
                {sayiGir(k.id, k.nominal !== null ? String(k.nominal) : undefined, i === 0)}
              </Alan>
            ))}
          </div>
          {ilkSonuc && (
            <div className={cn("rounded-lg px-3 py-2 text-sm", (ilkSonuc.onaylandi ?? ilkSonuc.uygun) ? "bg-uygun-acik text-uygun" : "bg-sorun-acik text-unity-koyu")}>
              {ilkSonuc.deneme}. ölçüm: {(ilkSonuc.onaylandi ?? ilkSonuc.uygun) ? (islem === "ilk" ? "uygun, üretim başladı" : ilkSonuc.makaraOlcumu ? "uygun, üretim sürüyor" : "uygun") : islem === "ilk" ? "uygun değil" : "tolerans dışı, iş emri durdu"} —{" "}
              {ilkSonuc.sonuclar.map((s: any) => `${s.karakteristik} ${s.deger}${s.uygun ? " ✓" : " ✗"}`).join(", ")}
            </div>
          )}
          {kaydetDugmesi("Ölçümleri kaydet", !kars.length || kars.some((k) => !v[k.id]))}
        </>
      )}

      {islem === "karantina" && (
        <>
          <div className="font-display text-lg font-bold text-murekkep">Karantinaya ayır</div>
          <p className="text-sm text-tas-500">Ayrılan parçaya karantina etiketi basılır ve yapıştırılır. Miktar iş emrinin toplamından düşer.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Alan etiket="Hata kodu">
              <select className={girdi} value={v.hataKodu || ""} onChange={(e) => setV({ ...v, hataKodu: e.target.value })}>
                <option value="">Seçiniz</option>
                {t.data?.["hata-kodlari"].map((h) => (
                  <option key={h.kod} value={h.kod}>
                    {h.kod} — {tr(h.aciklama)}
                  </option>
                ))}
              </select>
            </Alan>
            <Alan etiket={`Miktar (${birim})`}>{sayiGir("miktar", "10")}</Alan>
            <Alan etiket="Not (isteğe bağlı)">
              <input className={girdi} value={v.not || ""} onChange={(e) => setV({ ...v, not: e.target.value })} />
            </Alan>
          </div>
          {kaydetDugmesi("Ayır ve karantina etiketi bas", !v.hataKodu || !(Number((v.miktar || "").replace(",", ".")) > 0))}
        </>
      )}

      {islem === "top" && (
        <>
          <div className="font-display text-lg font-bold text-murekkep">{ad} bitti</div>
          <p className="text-sm text-tas-500">
            Dolan {adK} bir üretim lotu olur ve etiketlenir. Bu sırada ayrılan karantina parçaları lota bağlanır.
            {(d.prosesDurumu.kural === "MAKARA" || d.prosesDurumu.kural === "IKISI") && d.prosesDurumu.planVar && d.prosesDurumu.olcumsuzMakara + 1 >= d.prosesDurumu.herMakara && (
              <> Kaydedince iş kaliteye paslanır: yeni {adK} ölçülmeden sonraki {adK} kapatılamaz.</>
            )}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Alan etiket={`Metraj (${birim})`}>{sayiGir("metraj", "1000", true)}</Alan>
            <Alan etiket="Ağırlık kg (isteğe bağlı)" ipucu="Girilirse reçeteye göre metrajla karşılaştırılır">
              {sayiGir("agirlik")}
            </Alan>
          </div>
          {kaydetDugmesi(`${ad} bitti, etiket bas`, !(Number((v.metraj || "").replace(",", ".")) > 0))}
        </>
      )}

      {islem === "duraklat" && (
        <>
          <div className="font-display text-lg font-bold text-murekkep">Duraklat</div>
          <p className="text-sm text-tas-500">İş durur; Devam et ile kaldığı yerden sürer (ilk parça yeniden istenmez; bekleyen {adK} ölçümü varsa yine istenir). Arıza ya da bakım olduysa Kalite → KYS → Bakım / arıza'ya kaydedin.</p>
          <Alan etiket="Açıklama (isteğe bağlı)">
            <input className={girdi} autoFocus value={v.gerekce || ""} onChange={(e) => setV({ ...v, gerekce: e.target.value })} placeholder="Mola, malzeme bekleniyor, arıza…" />
          </Alan>
          {kaydetDugmesi("Duraklat")}
        </>
      )}

      {islem === "bitir" && (
        <>
          <div className="font-display text-lg font-bold text-murekkep">İşi bitir</div>
          <p className="text-sm text-tas-500">Makinede kalan hammaddeleri tartın. Kalan miktar depoya iade edilir, gerisi tüketilmiş sayılır ve miktar dengesi hesaplanır.</p>
          {acikBaglamalar.map((g) => (
            <div key={g.barkod} className="grid items-end gap-3 sm:grid-cols-[1fr_180px]">
              <div className="text-sm">
                <BarkodLink barkod={g.barkod} /> <span className="text-xs text-tas-400">takılan {sayi(g.baglamaMiktari)} {g.olcuBirimi}</span>
              </div>
              <Alan etiket={`Kalan (${g.olcuBirimi})`}>{sayiGir(`k_${g.barkod}`, "0")}</Alan>
            </div>
          ))}
          <Alan etiket="Açıklama (isteğe bağlı)">
            <input className={girdi} value={v.aciklama || ""} onChange={(e) => setV({ ...v, aciklama: e.target.value })} />
          </Alan>
          {kaydetDugmesi("İşi bitir ve dengeyi hesapla")}
        </>
      )}

      {islem === "fark" && (
        <>
          <div className="font-display text-lg font-bold text-murekkep">Farkı açıkla</div>
          <p className="text-sm text-tas-500">Hammadde ile üretilen arasındaki fark toleransı aştı. Nedenini yazın; açıklama kayda geçer ve iş emri kapanır.</p>
          <Textarea rows={3} autoFocus value={v.aciklama || ""} onChange={(e) => setV({ ...v, aciklama: e.target.value })} />
          {kaydetDugmesi("Açıklamayı kaydet", (v.aciklama || "").trim().length < 5)}
        </>
      )}
    </form>
  );
}
