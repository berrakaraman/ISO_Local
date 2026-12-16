// Tanimlar: makine cinsi, makine, malzeme, tedarikci, musteri, urun, recete, kontrol plani, hata kodu, depo yeri, kullanici.
// Makine karti merkezdir: cinsi (olcum kurali), urettigi urun, makineden cikanin ve kesilen parcanin adi buradan secilir;
// is emri ve uretim ekranlari bu bilgileri buradan alir, bir daha sormaz.
// HICBIR TANIM SILINMEZ. Yonetici "Pasife al" der: secim listelerinden duser, eski kayitlarda gorunmeye devam eder.
// Her degisiklik kim/ne zaman/gerekce ile degisiklik izine yazilir. Degistirme yetkisi yalnizca yoneticide.
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, IdCard, KeyRound, Loader2, Lock, Pencil, Plus, Printer, RefreshCw, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/iso/PageHeader";
import { Alan, Bolum, PencereBasligi, girdi } from "@/components/iso/FormParcalari";
import { useTanimlar } from "@/lib/tanimlar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api, hataMesaji } from "@/lib/api";
import { ROL_ADLARI, rolVar, useOturum, type Rol } from "@/lib/oturum";
import { OLCUM_KURALI, OLCUMU_YAPAN, sayi, tarihSaat, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";
import { Terminaller } from "@/components/tanimlar/Terminaller";
import { personelKartlariniYazdir, type PersonelKarti } from "@/components/barkod/etiketBaski";

export const Route = createFileRoute("/_panel/tanimlar")({ component: TanimlarSayfasi });

type AlanTanimi = {
  ad: string; // API alan adi
  etiket: string;
  tip?: "metin" | "kod" | "sayi" | "secim" | "baglanti";
  secenekler?: [string, string][];
  baglanti?: string; // baglanti listesi: "urunler" | "malzemeler" | "makine-cinsleri"
  zorunlu?: boolean;
  ipucu?: string;
  kilitli?: boolean; // duzenlerken degismez (barkod/kod butunlugu)
};
type Tur = { id: string; ad: string; tekil: string; alanlar: AlanTanimi[]; aktifYok?: boolean; aciklama?: string };

const ASAMA: [string, string][] = [["ILK_PARCA", "İlk parça"], ["PROSES", "Proses"], ["METRAJ", "Metraj"], ["SON_KONTROL", "Son kontrol"]];

const TURLER: Tur[] = [
  { id: "makine-cinsleri", ad: "Makine cinsleri", tekil: "makine cinsi",
    aciklama: "Örgü, ekstrüder, bobinoz… Proses ölçümünün ne zaman ve kim tarafından yapılacağı cinse göre belirlenir.", alanlar: [
    { ad: "kod", etiket: "Kod", tip: "kod", zorunlu: true, kilitli: true },
    { ad: "ad", etiket: "Ad", zorunlu: true },
    { ad: "olcumKurali", etiket: "Proses ölçümü ne zaman", tip: "secim", secenekler: OLCUM_KURALI, zorunlu: true,
      ipucu: "Makara değişiminde: makara dolup yenisi takılınca iş kaliteye paslanır; ölçüm uygun çıkmadan sonraki makara kapatılamaz." },
    { ad: "olcumHerMakara", etiket: "Kaç makarada bir", tip: "sayi", ipucu: "Boş bırakılırsa 1 (her makarada)" },
    { ad: "olcumAraligiDk", etiket: "En geç kaç dakikada bir", tip: "sayi", ipucu: "Süreye göre ve İkisi birden için zorunlu" },
    { ad: "olcumUyariDk", etiket: "Ölçüm bekleme uyarısı (dk)", tip: "sayi", ipucu: "Kalite bu süre içinde ölçmezse kırmızı uyarı. Boş: 15, 0: uyarı yok" },
    { ad: "olcumuYapan", etiket: "İlk parça ve makara ölçümünü kim yapar", tip: "secim", secenekler: OLCUMU_YAPAN, zorunlu: true },
  ] },
  { id: "makineler", ad: "Makineler", tekil: "makine",
    aciklama: "Makine kartı: cinsi, ürettiği ürün ve adlandırma. İş emrinde ürün seçilmez, buradan gelir.", alanlar: [
    { ad: "kod", etiket: "Kod", tip: "kod", zorunlu: true, kilitli: true },
    { ad: "ad", etiket: "Ad", zorunlu: true },
    { ad: "cinsiId", etiket: "Cinsi", tip: "baglanti", baglanti: "makine-cinsleri", zorunlu: true, ipucu: "Ölçüm kuralı cinsten gelir (Tanımlar → Makine cinsleri)" },
    { ad: "urunId", etiket: "Ürettiği ürün", tip: "baglanti", baglanti: "urunler", ipucu: "Üretim yapmayan makinede boş kalabilir. Makinede iş varken değiştirilemez." },
    { ad: "ciktiAdi", etiket: "Makineden çıkanın adı", ipucu: "Top, Makara, Bobin… Boş: Top" },
    { ad: "parcaAdi", etiket: "Kesilen parçanın adı", ipucu: "Makara, Kangal, Paket… Boş: Makara" },
    { ad: "planX", etiket: "Plan X (0-100)", tip: "sayi" },
    { ad: "planY", etiket: "Plan Y (0-100)", tip: "sayi" },
  ] },
  { id: "malzemeler", ad: "Hammaddeler", tekil: "hammadde", alanlar: [
    { ad: "kod", etiket: "Kod", tip: "kod", zorunlu: true, kilitli: true },
    { ad: "ad", etiket: "Ad", zorunlu: true },
    { ad: "olcuBirimi", etiket: "Birim", tip: "secim", secenekler: [["kg", "kg"], ["m", "m"], ["adet", "adet"]] },
  ] },
  { id: "tedarikciler", ad: "Tedarikçiler", tekil: "tedarikçi", alanlar: [
    { ad: "unvan", etiket: "Unvan", zorunlu: true },
    { ad: "onayDurumu", etiket: "Onay durumu", tip: "secim", secenekler: [["ONAYLI", "Onaylı"], ["SARTLI", "Şartlı"], ["ASKIDA", "Askıda (kabul yapılamaz)"]], zorunlu: true },
  ] },
  { id: "musteriler", ad: "Müşteriler", tekil: "müşteri", alanlar: [
    { ad: "unvan", etiket: "Unvan", zorunlu: true },
    { ad: "crmRef", etiket: "CRM kodu" },
  ] },
  { id: "urunler", ad: "Ürünler", tekil: "ürün", alanlar: [
    { ad: "kod", etiket: "Kod", tip: "kod", zorunlu: true, kilitli: true },
    { ad: "ad", etiket: "Ad", zorunlu: true },
    { ad: "olcuBirimi", etiket: "Birim", tip: "secim", secenekler: [["m", "m"], ["kg", "kg"], ["adet", "adet"]] },
    { ad: "kesimBoyu", etiket: "Kesim boyu (m)", tip: "sayi" },
    { ad: "numuneBoyu", etiket: "Numune boyu (m)", tip: "sayi" },
  ] },
  { id: "receteler", ad: "Reçeteler", tekil: "reçete", aktifYok: true,
    aciklama: "Ürünün metresinde hangi hammaddeden kaç gram var. Miktar dengesi buna göre hesaplanır.", alanlar: [
    { ad: "urunId", etiket: "Ürün", tip: "baglanti", baglanti: "urunler", zorunlu: true, kilitli: true },
    { ad: "malzemeId", etiket: "Hammadde", tip: "baglanti", baglanti: "malzemeler", zorunlu: true, kilitli: true },
    { ad: "gramMetre", etiket: "Gram / metre", tip: "sayi", zorunlu: true },
  ] },
  { id: "karakteristikler", ad: "Kontrol planı", tekil: "kontrol maddesi",
    aciklama: "İlk parça, periyodik proses, metraj ve son kontrolde ölçülen değerler ve sınırları.", alanlar: [
    { ad: "urunId", etiket: "Ürün", tip: "baglanti", baglanti: "urunler", zorunlu: true, kilitli: true },
    { ad: "asama", etiket: "Aşama", tip: "secim", secenekler: ASAMA, zorunlu: true },
    { ad: "ad", etiket: "Ölçülen", zorunlu: true },
    { ad: "nominal", etiket: "Nominal", tip: "sayi" },
    { ad: "altSinir", etiket: "Alt sınır", tip: "sayi" },
    { ad: "ustSinir", etiket: "Üst sınır", tip: "sayi" },
    { ad: "olcuBirimi", etiket: "Birim" },
    { ad: "sira", etiket: "Sıra", tip: "sayi" },
  ] },
  { id: "hata-kodlari", ad: "Hata kodları", tekil: "hata kodu", alanlar: [
    { ad: "kod", etiket: "Kod", tip: "kod", zorunlu: true, kilitli: true },
    { ad: "aciklama", etiket: "Açıklama", zorunlu: true },
  ] },
  { id: "depo-yerleri", ad: "Depo yerleri", tekil: "depo yeri", alanlar: [
    { ad: "kod", etiket: "Kod", tip: "kod", zorunlu: true, kilitli: true },
    { ad: "ad", etiket: "Ad" },
    { ad: "tip", etiket: "Tip", tip: "secim", secenekler: [["RAF", "Raf"], ["KARANTINA", "Karantina"], ["NUMUNE", "Numune"], ["SEVK", "Sevk"]], zorunlu: true },
  ] },
];

type Satir = Record<string, any> & { id: string; aktif?: boolean };

function TanimlarSayfasi() {
  const oturum = useOturum();
  const yonetici = rolVar(oturum, "ADMIN");
  const sef = rolVar(oturum, "SEF");
  const [secili, setSecili] = useState("makine-cinsleri");

  const sekmeler = [
    ...TURLER.map((t) => ({ id: t.id, ad: t.ad })),
    ...(yonetici ? [{ id: "kullanicilar", ad: "Kullanıcılar" }, { id: "terminaller", ad: "Terminaller" }, { id: "firma", ad: "Firma ayarları" }] : []),
    // Uretim sefi terminal sekmesinde yalnizca "Sorunlu okutmalar"i gorur
    ...(!yonetici && sef ? [{ id: "terminaller", ad: "Terminal okutmaları" }] : []),
  ];

  return (
    <div className="animate-belir">
      <PageHeader
        eyebrow="Ayarlar"
        title="Tanımlar"
        description="Formlardaki seçim listeleri. Hiçbir tanım silinmez: kullanılmayan tanım pasife alınır, eski kayıtlarda görünmeye devam eder."
      />
      <div className="grid gap-6 p-8 lg:grid-cols-[220px_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col">
          {sekmeler.map((s) => (
            <button
              key={s.id}
              onClick={() => setSecili(s.id)}
              className={cn(
                "relative whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm transition",
                secili === s.id ? "bg-murekkep font-semibold text-white" : "text-tas-600 hover:bg-tas-100 hover:text-murekkep",
              )}
            >
              {secili === s.id && <span className="egik absolute -left-1 top-1/2 h-5 w-[3px] -translate-y-1/2 bg-unity" />}
              {s.ad}
            </button>
          ))}
        </nav>
        <div className="min-w-0">
          {!yonetici && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-tas-200 bg-white px-4 py-2.5 text-sm text-tas-500">
              <Lock className="h-4 w-4" /> Tanımları yalnızca yönetici değiştirebilir. Siz yalnızca görüntüleyebilirsiniz.
            </div>
          )}
          {secili === "kullanicilar" ? (
            <Kullanicilar />
          ) : secili === "terminaller" ? (
            <Terminaller yonetici={yonetici} />
          ) : secili === "firma" ? (
            <FirmaAyarlari />
          ) : (
            <TanimTablosu key={secili} tur={TURLER.find((t) => t.id === secili)!} yonetici={yonetici} />
          )}
        </div>
      </div>
    </div>
  );
}

function useListe(id: string) {
  return useQuery({ queryKey: ["tanimlar", id, "hepsi"], queryFn: () => api<Satir[]>(`/tanimlar/${id}?hepsi=1`) });
}

function TanimTablosu({ tur, yonetici }: { tur: Tur; yonetici: boolean }) {
  const liste = useListe(tur.id);
  const urunler = useListe("urunler");
  const malzemeler = useListe("malzemeler");
  const cinsler = useListe("makine-cinsleri");
  const listeler: Record<string, Satir[] | undefined> = { urunler: urunler.data, malzemeler: malzemeler.data, "makine-cinsleri": cinsler.data };
  const [q, setQ] = useState("");
  const [duzenle, setDuzenle] = useState<Satir | "yeni" | null>(null);
  const [pasif, setPasif] = useState<Satir | null>(null);

  const ad = (baglanti: string, id: string) => {
    const l = listeler[baglanti];
    const x = l?.find((y) => y.id === id);
    return x ? `${x.kod} ${tr(x.ad)}` : "—";
  };
  const goster = (a: AlanTanimi, r: Satir) => {
    const v = r[a.ad];
    if (v === null || v === undefined || v === "") return "—";
    if (a.tip === "baglanti") return ad(a.baglanti!, v);
    if (a.tip === "secim") return a.secenekler?.find((s) => s[0] === String(v))?.[1] ?? v;
    if (a.tip === "sayi") return sayi(v, 4);
    return tr(String(v));
  };

  const satirlar = useMemo(() => {
    const ql = q.trim().toLocaleLowerCase("tr");
    return (liste.data || [])
      .filter((r) => !ql || tur.alanlar.map((a) => goster(a, r)).join(" ").toLocaleLowerCase("tr").includes(ql))
      .sort((a, b) => Number(b.aktif !== false) - Number(a.aktif !== false));
  }, [liste.data, q, urunler.data, malzemeler.data, cinsler.data]);

  const pasifSayisi = (liste.data || []).filter((r) => r.aktif === false).length;

  return (
    <div className="overflow-hidden rounded-xl border border-tas-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-tas-200 p-4">
        <div>
          <h2 className="font-display text-2xl font-bold italic text-murekkep">{tur.ad}</h2>
          <p className="text-xs text-tas-400">
            {tur.aciklama || `${(liste.data || []).length - pasifSayisi} aktif${pasifSayisi ? ` · ${pasifSayisi} pasif` : ""}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tas-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ara…" className={cn(girdi, "w-56 pl-9")} />
          </div>
          {yonetici && (
            <Button onClick={() => setDuzenle("yeni")} className="h-10 gap-2 bg-unity font-semibold hover:bg-unity-koyu">
              <Plus className="h-4 w-4" /> Yeni {tur.tekil}
            </Button>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-tas-200 bg-tas-50 text-left text-[11px] font-bold uppercase tracking-wider text-tas-500">
              {tur.alanlar.map((a) => (
                <th key={a.ad} className={cn("whitespace-nowrap px-4 py-3", a.tip === "sayi" && "text-right")}>
                  {a.etiket}
                </th>
              ))}
              {!tur.aktifYok && <th className="px-4 py-3">Durum</th>}
              {yonetici && <th className="px-4 py-3 text-right">İşlem</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-tas-100">
            {liste.isLoading && (
              <tr>
                <td colSpan={9} className="py-8 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-tas-400" />
                </td>
              </tr>
            )}
            {satirlar.map((r) => {
              const p = r.aktif === false;
              return (
                <tr key={r.id} className={cn("hover:bg-tas-50", p && "text-tas-400")}>
                  {tur.alanlar.map((a) => (
                    <td
                      key={a.ad}
                      className={cn(
                        "whitespace-nowrap px-4 py-3",
                        a.tip === "kod" && "font-mono text-xs font-semibold",
                        a.tip === "sayi" && "sayi text-right",
                        p ? "line-through decoration-tas-300" : "text-murekkep",
                      )}
                    >
                      {goster(a, r)}
                    </td>
                  ))}
                  {!tur.aktifYok && (
                    <td className="px-4 py-3">
                      {p ? (
                        <span className="rounded-full bg-tas-200 px-2.5 py-0.5 text-xs font-semibold text-tas-600">Pasif</span>
                      ) : (
                        <span className="rounded-full bg-uygun-acik px-2.5 py-0.5 text-xs font-semibold text-uygun">Aktif</span>
                      )}
                    </td>
                  )}
                  {yonetici && (
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1.5">
                        {!p && (
                          <button onClick={() => setDuzenle(r)} className="flex h-8 items-center gap-1 rounded-md border border-tas-200 px-2.5 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity">
                            <Pencil className="h-3.5 w-3.5" /> Düzenle
                          </button>
                        )}
                        {!tur.aktifYok && (
                          <button
                            onClick={() => setPasif(r)}
                            className={cn(
                              "flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-semibold",
                              p ? "border border-uygun/40 text-uygun hover:bg-uygun-acik" : "text-tas-500 hover:bg-unity-acik hover:text-unity",
                            )}
                          >
                            {p ? <RotateCcw className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                            {p ? "Tekrar aktif et" : "Pasife al"}
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
            {!liste.isLoading && !satirlar.length && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-sm text-tas-400">
                  Kayıt yok.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {duzenle && <TanimPenceresi tur={tur} satir={duzenle === "yeni" ? null : duzenle} kapat={() => setDuzenle(null)} listeler={listeler} />}
      {pasif && (
        <PasifPenceresi
          baslik={`${tur.alanlar.map((a) => goster(a, pasif)).slice(0, 2).join(" · ")}`}
          aktifEt={pasif.aktif === false}
          yol={`/tanimlar/${tur.id}/${pasif.id}`}
          kapat={() => setPasif(null)}
        />
      )}
    </div>
  );
}

function TanimPenceresi({ tur, satir, kapat, listeler }: {
  tur: Tur;
  satir: Satir | null;
  kapat: () => void;
  listeler: Record<string, Satir[] | undefined>;
}) {
  const qc = useQueryClient();
  const [v, setV] = useState<Record<string, string>>(() =>
    Object.fromEntries(tur.alanlar.map((a) => [a.ad, satir?.[a.ad] === null || satir?.[a.ad] === undefined ? "" : String(satir[a.ad])])),
  );
  const [gerekce, setGerekce] = useState("");
  const kaydet = useMutation({
    mutationFn: () => {
      const govde: Record<string, any> = {};
      for (const a of tur.alanlar) {
        if (satir && a.kilitli) continue;
        const x = v[a.ad].trim();
        if (satir && x === (satir[a.ad] === null || satir[a.ad] === undefined ? "" : String(satir[a.ad]))) continue;
        govde[a.ad] = x === "" ? null : a.tip === "kod" ? x.toUpperCase() : x;
      }
      if (satir) {
        if (!Object.keys(govde).length) throw new Error("Değişiklik yok");
        return api(`/tanimlar/${tur.id}/${satir.id}`, { yontem: "PATCH", govde: { ...govde, gerekce: gerekce.trim() || undefined } });
      }
      return api(`/tanimlar/${tur.id}`, { govde });
    },
    onSuccess: () => {
      toast.success(satir ? "Değişiklik kaydedildi." : "Eklendi.");
      qc.invalidateQueries({ queryKey: ["tanimlar"] });
      kapat();
    },
    onError: (e: any) => toast.error(e?.message === "Değişiklik yok" ? "Değişiklik yok." : hataMesaji(e, "Kaydedilemedi.")),
  });
  const eksik = tur.alanlar.some((a) => a.zorunlu && !v[a.ad].trim());

  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-w-xl p-0">
        <PencereBasligi
          ust={`Tanımlar · ${tur.ad}`}
          baslik={satir ? `${tur.tekil[0].toLocaleUpperCase("tr")}${tur.tekil.slice(1)} düzenle` : `Yeni ${tur.tekil}`}
          aciklama={satir ? "Kod alanları değiştirilemez; barkodlar ve eski kayıtlar bu koda bağlıdır." : undefined}
        />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!eksik) kaydet.mutate();
          }}
          className="grid gap-4 px-6 pb-6 sm:grid-cols-2"
        >
          {tur.alanlar.map((a) => {
            const kilitli = !!satir && a.kilitli;
            const ortak = { value: v[a.ad], disabled: kilitli, onChange: (e: any) => setV({ ...v, [a.ad]: e.target.value }), className: girdi };
            return (
              <Alan key={a.ad} etiket={`${a.etiket}${a.zorunlu ? "" : " (isteğe bağlı)"}`} ipucu={a.tip === "kod" && !kilitli ? "Büyük harf, rakam ve tire; Türkçe karakter yok" : a.ipucu}>
                {a.tip === "secim" ? (
                  <select {...ortak}>
                    <option value="">Seçiniz</option>
                    {a.secenekler!.map(([k, e]) => (
                      <option key={k} value={k}>
                        {e}
                      </option>
                    ))}
                  </select>
                ) : a.tip === "baglanti" ? (
                  <select {...ortak}>
                    <option value="">Seçiniz</option>
                    {listeler[a.baglanti!]
                      ?.filter((x) => x.aktif !== false || x.id === v[a.ad])
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.kod} — {tr(x.ad)}
                        </option>
                      ))}
                  </select>
                ) : (
                  <input {...ortak} inputMode={a.tip === "sayi" ? "decimal" : undefined} style={a.tip === "kod" ? { textTransform: "uppercase" } : undefined} />
                )}
              </Alan>
            );
          })}
          {satir && (
            <Alan etiket="Değişiklik gerekçesi (isteğe bağlı)" genis>
              <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} />
            </Alan>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={kapat}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={eksik || kaydet.isPending} className="bg-unity hover:bg-unity-koyu">
              {kaydet.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Kaydet
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Pasife al / tekrar aktif et. Gerekce zorunlu (pasife alirken), degisiklik izine yazilir.
function PasifPenceresi({ baslik, aktifEt, yol, kapat }: { baslik: string; aktifEt: boolean; yol: string; kapat: () => void }) {
  const qc = useQueryClient();
  const [gerekce, setGerekce] = useState("");
  const m = useMutation({
    mutationFn: () => api(yol, { yontem: "PATCH", govde: { aktif: aktifEt, gerekce: gerekce.trim() } }),
    onSuccess: () => {
      toast.success(aktifEt ? "Tekrar aktif edildi." : "Pasife alındı. Silinmedi; eski kayıtlarda görünmeye devam eder.");
      qc.invalidateQueries({ queryKey: ["tanimlar"] });
      qc.invalidateQueries({ queryKey: ["onaylar"] });
      kapat();
    },
    onError: (e) => toast.error(hataMesaji(e, "Yapılamadı.")),
  });
  const yeterli = aktifEt || gerekce.trim().length >= 5;
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-w-lg p-0">
        <PencereBasligi
          ust="Tanımlar"
          baslik={aktifEt ? "Tekrar aktif edilsin mi?" : "Pasife alınsın mı?"}
          aciklama={
            aktifEt
              ? `${tr(baslik)} yeniden seçim listelerinde görünecek.`
              : `${tr(baslik)} silinmez. Yeni kayıtlarda seçilemez, eski kayıtlarda görünmeye devam eder. Adınız, saat ve gerekçe kayda geçer.`
          }
        />
        <div className="space-y-4 px-6 pb-6">
          <Textarea rows={3} autoFocus value={gerekce} onChange={(e) => setGerekce(e.target.value)} placeholder={aktifEt ? "Gerekçe (isteğe bağlı)" : "Gerekçe (zorunlu, en az 5 karakter)"} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={kapat}>
              Vazgeç
            </Button>
            <Button onClick={() => m.mutate()} disabled={!yeterli || m.isPending} className={aktifEt ? "bg-uygun hover:bg-uygun/90" : "bg-unity hover:bg-unity-koyu"}>
              {m.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : aktifEt ? <RotateCcw className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
              {aktifEt ? "Aktif et" : "Pasife al"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------
// Kullanicilar (yalnizca yonetici): ekle, rol degistir, sifre sifirla, pasife al
// ---------------------------------------------------------------------------------
type Kullanici = {
  id: string;
  kullaniciAdi: string | null;
  adSoyad: string;
  sicilNo: string | null;
  roller: Rol[];
  aktif: boolean;
  sonGiris: string | null;
  kartKodu: string | null;
  kartZamani: string | null;
  pinVar: boolean;
};
const ROLLER: Rol[] = ["ADMIN", "YONETIM", "KALITE", "SEF", "DEPO", "OPERATOR", "DENETCI"];

function Kullanicilar() {
  const oturum = useOturum();
  const liste = useQuery({ queryKey: ["tanimlar", "kullanicilar"], queryFn: () => api<Kullanici[]>("/tanimlar/kullanicilar") });
  const [duzenle, setDuzenle] = useState<Kullanici | "yeni" | null>(null);
  const [pasif, setPasif] = useState<Kullanici | null>(null);
  const [yenile, setYenile] = useState<Kullanici | null>(null);
  const qc = useQueryClient();
  const satirlar = [...(liste.data || [])].sort((a, b) => Number(b.aktif) - Number(a.aktif));
  const firma = oturum?.kullanici.firma?.unvan;
  const kartlar = (ks: Kullanici[]): PersonelKarti[] =>
    ks
      .filter((k) => k.kartKodu && k.sicilNo)
      .map((k) => ({ kod: k.kartKodu!, adSoyad: tr(k.adSoyad), sicilNo: k.sicilNo!, yetkiler: k.roller.map((r) => ROL_ADLARI[r] || r).join(", "), firma }));
  const bas = (ks: Kullanici[]) => {
    try {
      personelKartlariniYazdir(kartlar(ks));
    } catch (e) {
      toast.error(hataMesaji(e, "Yazdırılamadı."));
    }
  };
  // Tek kisi: kart yoksa once olusturulur, sonra basilir
  const kartBas = useMutation({
    mutationFn: async (k: Kullanici) => (k.kartKodu ? k : await api<Kullanici>(`/tanimlar/kullanicilar/${k.id}/kart`, { govde: {} })),
    onSuccess: (k) => {
      qc.invalidateQueries({ queryKey: ["tanimlar", "kullanicilar"] });
      bas([k]);
    },
    onError: (e) => toast.error(hataMesaji(e, "Kart oluşturulamadı.")),
  });
  // Toplu: karti olmayanlara kart olusturulur (mevcut kartlar degismez), aktif ve sicilli herkes basilir
  const tumKartlar = useMutation({
    mutationFn: () => api<Kullanici[]>("/tanimlar/kullanicilar/kartlar", { govde: {} }),
    onSuccess: (ks) => {
      qc.invalidateQueries({ queryKey: ["tanimlar", "kullanicilar"] });
      if (!ks.length) return toast.error("Sicil numarası olan aktif kullanıcı yok.");
      toast.success(`${ks.length} kart yazdırmaya hazır. Her kart ayrı etikete basılır.`);
      bas(ks);
    },
    onError: (e) => toast.error(hataMesaji(e, "Kartlar hazırlanamadı.")),
  });

  return (
    <div className="overflow-hidden rounded-xl border border-tas-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-tas-200 p-4">
        <div>
          <h2 className="font-display text-2xl font-bold italic text-murekkep">Kullanıcılar</h2>
          <p className="text-xs text-tas-400">
            Web'e kullanıcı adı ve şifreyle, terminale personel kartıyla girilir. İşten ayrılan kişi pasife alınır; geçmiş kayıtlarda adı kalır.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => tumKartlar.mutate()} disabled={tumKartlar.isPending} className="h-10 gap-2 font-semibold">
            {tumKartlar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />} Tüm kartları bas
          </Button>
          <Button onClick={() => setDuzenle("yeni")} className="h-10 gap-2 bg-unity font-semibold hover:bg-unity-koyu">
            <Plus className="h-4 w-4" /> Yeni kullanıcı
          </Button>
        </div>
      </div>
      <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-tas-200 bg-tas-50 text-left text-[11px] font-bold uppercase tracking-wider text-tas-500">
            <th className="px-4 py-3">Ad soyad</th>
            <th className="px-4 py-3">Kullanıcı adı</th>
            <th className="px-4 py-3">Sicil / personel kartı</th>
            <th className="px-4 py-3">Yetkiler</th>
            <th className="px-4 py-3">Son giriş</th>
            <th className="px-4 py-3">Durum</th>
            <th className="px-4 py-3 text-right">İşlem</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-tas-100">
          {satirlar.map((k) => (
            <tr key={k.id} className={cn("hover:bg-tas-50", !k.aktif && "text-tas-400")}>
              <td className={cn("px-4 py-3 font-semibold", k.aktif ? "text-murekkep" : "line-through")}>{tr(k.adSoyad)}</td>
              <td className="px-4 py-3 font-mono text-xs">{k.kullaniciAdi || "—"}</td>
              <td className="px-4 py-3 text-xs">
                {!k.sicilNo ? (
                  <span className="text-tas-400">Sicil yok</span>
                ) : (
                  <>
                    <div className="font-mono text-murekkep">{k.sicilNo}</div>
                    {k.kartKodu ? (
                      <div className="whitespace-nowrap font-mono text-[11px] text-uygun" title={`Kart: ${tarihSaat(k.kartZamani)}`}>
                        {k.kartKodu}
                      </div>
                    ) : (
                      <div className="whitespace-nowrap text-[11px] text-tas-400">Kart basılmadı</div>
                    )}
                  </>
                )}
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1">
                  {k.roller.map((r) => (
                    <span key={r} className="rounded bg-tas-100 px-1.5 py-0.5 text-[11px] font-semibold text-tas-600">
                      {ROL_ADLARI[r] || r}
                    </span>
                  ))}
                </div>
              </td>
              <td className="px-4 py-3 text-xs text-tas-500">{tarihSaat(k.sonGiris) || "—"}</td>
              <td className="px-4 py-3">
                {k.aktif ? (
                  <span className="rounded-full bg-uygun-acik px-2.5 py-0.5 text-xs font-semibold text-uygun">Aktif</span>
                ) : (
                  <span className="rounded-full bg-tas-200 px-2.5 py-0.5 text-xs font-semibold text-tas-600">Pasif</span>
                )}
              </td>
              <td className="px-4 py-2">
                <div className="flex justify-end gap-1.5 whitespace-nowrap">
                  {k.aktif && k.sicilNo && (
                    <button
                      onClick={() => kartBas.mutate(k)}
                      disabled={kartBas.isPending}
                      title={k.kartKodu ? "Personel kartını yeniden bas (kart kodu değişmez)" : "Kart oluştur ve bas"}
                      className="flex h-8 items-center gap-1 rounded-md border border-tas-200 px-2.5 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity"
                    >
                      <IdCard className="h-3.5 w-3.5" /> Kart bas
                    </button>
                  )}
                  {k.aktif && k.kartKodu && (
                    <button
                      onClick={() => setYenile(k)}
                      title="Kart kayboldu / çalındı: yeni kod ver, eski kart geçersiz olsun"
                      className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold text-tas-500 hover:bg-unity-acik hover:text-unity"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Yenile
                    </button>
                  )}
                  {k.aktif && (
                    <button onClick={() => setDuzenle(k)} className="flex h-8 items-center gap-1 rounded-md border border-tas-200 px-2.5 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity">
                      <Pencil className="h-3.5 w-3.5" /> Düzenle
                    </button>
                  )}
                  {k.id !== oturum?.kullanici.id && (
                    <button
                      onClick={() => setPasif(k)}
                      className={cn(
                        "flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-semibold",
                        !k.aktif ? "border border-uygun/40 text-uygun hover:bg-uygun-acik" : "text-tas-500 hover:bg-unity-acik hover:text-unity",
                      )}
                    >
                      {!k.aktif ? <RotateCcw className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                      {!k.aktif ? "Tekrar aktif et" : "Pasife al"}
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {duzenle && <KullaniciPenceresi k={duzenle === "yeni" ? null : duzenle} kapat={() => setDuzenle(null)} />}
      {pasif && <PasifPenceresi baslik={pasif.adSoyad} aktifEt={!pasif.aktif} yol={`/tanimlar/kullanicilar/${pasif.id}`} kapat={() => setPasif(null)} />}
      {yenile && <KartYenilePenceresi k={yenile} kapat={() => setYenile(null)} bas={(k) => bas([k])} />}
    </div>
  );
}

// Kart kayboldu / calindi: yeni kod verilir, eski kart o an gecersiz olur, yeni kart basilir
function KartYenilePenceresi({ k, kapat, bas }: { k: Kullanici; kapat: () => void; bas: (k: Kullanici) => void }) {
  const qc = useQueryClient();
  const [gerekce, setGerekce] = useState("");
  const m = useMutation({
    mutationFn: () => api<Kullanici>(`/tanimlar/kullanicilar/${k.id}/kart`, { govde: { gerekce: gerekce.trim() } }),
    onSuccess: (yeni) => {
      toast.success(`Yeni kart: ${yeni.kartKodu}. Eski kart artık geçersiz.`);
      qc.invalidateQueries({ queryKey: ["tanimlar", "kullanicilar"] });
      kapat();
      bas(yeni);
    },
    onError: (e) => toast.error(hataMesaji(e, "Kart yenilenemedi.")),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-w-md p-0">
        <PencereBasligi ust="Tanımlar · Kullanıcılar" baslik={`${tr(k.adSoyad)} · kartı yenile`} />
        <div className="space-y-4 px-6 pb-6">
          <p className="text-sm text-tas-600">
            <span className="font-mono">{k.kartKodu}</span> kodlu kart <b>o an geçersiz</b> olur; el terminalinde artık tanınmaz. Yeni kart kodu
            üretilir ve yazdırma penceresi açılır.
          </p>
          <Alan etiket="Gerekçe" ipucu="Örnek: kart kayboldu, kart yıprandı">
            <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} autoFocus />
          </Alan>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={kapat}>
              Vazgeç
            </Button>
            <Button onClick={() => m.mutate()} disabled={gerekce.trim().length < 3 || m.isPending} className="bg-unity hover:bg-unity-koyu">
              {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Yenile ve bas
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function KullaniciPenceresi({ k, kapat }: { k: Kullanici | null; kapat: () => void }) {
  const qc = useQueryClient();
  const [adSoyad, setAdSoyad] = useState(k?.adSoyad || "");
  const [kullaniciAdi, setKullaniciAdi] = useState(k?.kullaniciAdi || "");
  const [sifre, setSifre] = useState("");
  const [sicilNo, setSicilNo] = useState(k?.sicilNo || "");
  const [pin, setPin] = useState("");
  const [roller, setRoller] = useState<Rol[]>(k?.roller || []);
  const sicilDegisti = sicilNo.trim() !== (k?.sicilNo || "");
  const m = useMutation({
    mutationFn: () =>
      k
        ? api(`/tanimlar/kullanicilar/${k.id}`, {
            yontem: "PATCH",
            govde: { adSoyad: adSoyad.trim(), roller, ...(sifre ? { sifre } : {}), ...(sicilDegisti ? { sicilNo: sicilNo.trim() } : {}), ...(pin ? { pin } : {}) },
          })
        : api("/tanimlar/kullanicilar", {
            govde: {
              adSoyad: adSoyad.trim(),
              kullaniciAdi: kullaniciAdi.trim().toLowerCase() || undefined,
              sifre: sifre || undefined,
              sicilNo: sicilNo.trim() || undefined,
              pin: pin || undefined,
              roller,
            },
          }),
    onSuccess: () => {
      toast.success(k ? "Kullanıcı güncellendi." : "Kullanıcı eklendi.");
      qc.invalidateQueries({ queryKey: ["tanimlar"] });
      qc.invalidateQueries({ queryKey: ["onaylar"] });
      kapat();
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaydedilemedi.")),
  });
  const pinGecerli = !pin || /^\d{4,8}$/.test(pin);
  const webGirisi = !!kullaniciAdi.trim() && sifre.length >= 8;
  const kartGirisi = !!sicilNo.trim() && /^\d{4,8}$/.test(pin);
  const pinGerekli = !!sicilNo.trim() && sicilDegisti && !k?.pinVar && !pin;
  const eksik =
    !adSoyad.trim() ||
    !roller.length ||
    (!k && !webGirisi && !kartGirisi) ||
    (!k && !!kullaniciAdi.trim() && sifre.length < 8) ||
    (!!sifre && sifre.length < 8) ||
    !pinGecerli ||
    pinGerekli;
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-w-xl p-0">
        <PencereBasligi ust="Tanımlar · Kullanıcılar" baslik={k ? tr(k.adSoyad) : "Yeni kullanıcı"} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!eksik) m.mutate();
          }}
          className="grid gap-4 px-6 pb-6 sm:grid-cols-2"
        >
          <Alan etiket="Ad soyad">
            <input className={girdi} value={adSoyad} onChange={(e) => setAdSoyad(e.target.value)} />
          </Alan>
          <Alan etiket="Kullanıcı adı" ipucu={k ? "Değiştirilemez" : "Küçük harf, boşluksuz"}>
            <input className={girdi} value={kullaniciAdi} disabled={!!k} onChange={(e) => setKullaniciAdi(e.target.value)} autoComplete="off" />
          </Alan>
          <Alan etiket={k ? "Yeni şifre (değiştirmek için)" : "Şifre"} ipucu="En az 8 karakter" genis>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tas-400" />
              <input className={cn(girdi, "pl-9")} type="text" value={sifre} onChange={(e) => setSifre(e.target.value)} autoComplete="new-password" />
            </div>
          </Alan>
          <Alan etiket="Sicil no" ipucu={k?.kartKodu && sicilDegisti ? "Sicil değişirse mevcut kart geçersiz olur, yeni kart basılmalı" : "Personel kartında yazar"}>
            <input className={cn(girdi, "font-mono")} value={sicilNo} onChange={(e) => setSicilNo(e.target.value.replace(/\s/g, ""))} autoComplete="off" />
          </Alan>
          <Alan etiket={k?.pinVar ? "Yeni PIN (değiştirmek için)" : "PIN"} ipucu="4-8 rakam · kartla girişte kullanılır">
            <input
              className={cn(girdi, "font-mono", !pinGecerli && "border-unity")}
              value={pin}
              inputMode="numeric"
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              autoComplete="off"
            />
          </Alan>
          {!k && (
            <p className="-mt-2 text-[11px] text-tas-400 sm:col-span-2">
              Web'e girecek kişiye kullanıcı adı ve şifre, yalnızca el terminali kullanacak kişiye sicil no ve PIN verin. İkisi birden de olabilir.
            </p>
          )}
          <div className="sm:col-span-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-tas-500">Yetkiler</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {ROLLER.map((r) => {
                const var_ = roller.includes(r);
                return (
                  <button
                    type="button"
                    key={r}
                    onClick={() => setRoller(var_ ? roller.filter((x) => x !== r) : [...roller, r])}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-sm transition",
                      var_ ? "border-murekkep bg-murekkep font-semibold text-white" : "border-tas-200 text-tas-600 hover:border-unity",
                    )}
                  >
                    {ROL_ADLARI[r]}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-tas-400">Yönetici her şeyi yapabilir. Denetçi yalnızca okur.</p>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={kapat}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={eksik || m.isPending} className="bg-unity hover:bg-unity-koyu">
              {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Kaydet
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Firma ayarlari: onay zorunluluklari, toleranslar, vardiyalar (KPI planli sure), KPI hedefleri
const AYAR_SAYI: [string, string, string][] = [
  ["dengeToleransiYuzde", "İş emri miktar dengesi toleransı (%)", "Aşılırsa iş emri 'fark açıklaması bekliyor' olur"],
  ["kesimToleransiYuzde", "Kesim ölçüm toleransı (%)", "Parçalar topu bu kadar aşabilir (ölçüm farkı)"],
  ["numuneSaklamaYil", "Şahit numune saklama (yıl)", "İmha tarihi = alınma + bu süre"],
];
const AYAR_BOOL: [string, string][] = [
  ["isEmriOnayZorunlu", "Onaylanmamış iş emri başlatılamaz"],
  ["sevkiyatOnayZorunlu", "Onaylanmamış sevkiyat sevk edilemez"],
  ["numuneZorunlu", "Şahit numune alınmadan top kesilemez"],
  ["olcumAletiZorunlu", "Her ölçümde kalibrasyonu geçerli alet seçilmeli"],
];
const KPI_AD: [string, string][] = [
  ["ilkParcaIlkSeferde", "İlk parça ilk seferde ≥ %"],
  ["fireOrani", "Fire oranı ≤ %"],
  ["karantinaOrani", "Karantina oranı ≤ %"],
  ["zamanindaTamamlama", "Zamanında tamamlama ≥ %"],
  ["musteriIadePpm", "Müşteri iadesi ≤ ppm"],
  ["kullanilabilirlik", "Makine kullanılabilirliği ≥ %"],
];

function FirmaAyarlari() {
  const t = useTanimlar();
  const ayar = (t.data as any)?.firma?.ayarlar;
  if (!ayar) return <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-tas-400" />;
  return <FirmaAyarFormu ayar={ayar} key={JSON.stringify(ayar)} />;
}

function FirmaAyarFormu({ ayar }: { ayar: Record<string, any> }) {
  const qc = useQueryClient();
  const [v, setV] = useState<Record<string, any>>(() => ({
    ...Object.fromEntries(AYAR_SAYI.map(([k]) => [k, ayar[k] === undefined ? "" : String(ayar[k])])),
    ...Object.fromEntries(AYAR_BOOL.map(([k]) => [k, !!ayar[k]])),
  }));
  const [vardiyalar, setVardiyalar] = useState<{ ad: string; bas: string; bit: string }[]>(ayar.vardiyalar || [{ ad: "1. vardiya", bas: "08:00", bit: "16:00" }]);
  const [kpi, setKpi] = useState<Record<string, string>>(() => Object.fromEntries(KPI_AD.map(([k]) => [k, ayar.kpiHedefleri?.[k] === undefined ? "" : String(ayar.kpiHedefleri[k])])));
  const [gerekce, setGerekce] = useState("");
  const dk = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const toplamDk = vardiyalar.reduce((a, x) => a + (/^\d\d:\d\d$/.test(x.bas) && /^\d\d:\d\d$/.test(x.bit) ? (dk(x.bit) - dk(x.bas) + 1440) % 1440 || 1440 : 0), 0);
  const kaydet = useMutation({
    mutationFn: () => {
      const govde: Record<string, any> = { gerekce: gerekce || undefined, vardiyalar };
      for (const [k] of AYAR_SAYI) if (v[k] !== "") govde[k] = String(v[k]).replace(",", ".");
      for (const [k] of AYAR_BOOL) govde[k] = v[k];
      govde.kpiHedefleri = Object.fromEntries(Object.entries(kpi).filter(([, x]) => x !== "").map(([k, x]) => [k, String(x).replace(",", ".")]));
      return api("/tanimlar/firma/ayarlar", { yontem: "PATCH", govde });
    },
    onSuccess: () => {
      toast.success("Firma ayarları kaydedildi.");
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaydedilemedi.")),
  });
  return (
    <div className="space-y-5">
      <p className="rounded-lg border border-tas-200 bg-tas-50 px-4 py-2.5 text-xs text-tas-600">
        Proses ölçümünün ne zaman yapılacağı (makara değişiminde / süreye göre) ve ilk parça ile makara ölçümünü kimin yapacağı artık
        <b className="text-murekkep"> Tanımlar → Makine cinsleri</b>'nde, her makine cinsi için ayrı ayrı belirlenir.
      </p>
      <Bolum baslik="Kurallar">
        <div className="space-y-2">
          {AYAR_BOOL.map(([k, ad]) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!v[k]} onChange={(e) => setV({ ...v, [k]: e.target.checked })} /> {ad}
            </label>
          ))}
        </div>
      </Bolum>
      <Bolum baslik="Toleranslar ve süreler">
        <div className="grid gap-3 sm:grid-cols-2">
          {AYAR_SAYI.map(([k, ad, ipucu]) => (
            <Alan key={k} etiket={ad} ipucu={ipucu}>
              <input className={girdi} inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
            </Alan>
          ))}
        </div>
      </Bolum>
      <Bolum baslik="Vardiyalar" sag={<span className={cn("text-xs", toplamDk > 1440 ? "text-unity" : "text-tas-500")}>günlük planlı süre {sayi(toplamDk)} dk</span>}>
        <p className="mb-2 text-xs text-tas-500">Makine kullanılabilirliği (KPI) bu süreye göre hesaplanır. Gece vardiyası ertesi güne taşabilir (22:00–06:00). Vardiyalar çakışamaz.</p>
        <div className="space-y-2">
          {vardiyalar.map((x, i) => (
            <div key={i} className="grid grid-cols-[1fr_110px_110px_32px] gap-2">
              <input className={girdi} value={x.ad} onChange={(e) => setVardiyalar(vardiyalar.map((y, j) => (j === i ? { ...y, ad: e.target.value } : y)))} />
              <input className={girdi} value={x.bas} placeholder="08:00" onChange={(e) => setVardiyalar(vardiyalar.map((y, j) => (j === i ? { ...y, bas: e.target.value } : y)))} />
              <input className={girdi} value={x.bit} placeholder="16:00" onChange={(e) => setVardiyalar(vardiyalar.map((y, j) => (j === i ? { ...y, bit: e.target.value } : y)))} />
              <button type="button" className="text-tas-400 hover:text-unity" disabled={vardiyalar.length === 1} onClick={() => setVardiyalar(vardiyalar.filter((_, j) => j !== i))}>
                <Ban className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button type="button" className="text-xs font-semibold text-unity" onClick={() => setVardiyalar([...vardiyalar, { ad: `${vardiyalar.length + 1}. vardiya`, bas: "", bit: "" }])}>
            + Vardiya ekle
          </button>
        </div>
      </Bolum>
      <Bolum baslik="KPI hedefleri">
        <div className="grid gap-3 sm:grid-cols-3">
          {KPI_AD.map(([k, ad]) => (
            <Alan key={k} etiket={ad}>
              <input className={girdi} inputMode="decimal" value={kpi[k]} onChange={(e) => setKpi({ ...kpi, [k]: e.target.value })} />
            </Alan>
          ))}
        </div>
      </Bolum>
      <div className="flex items-end gap-3">
        <Alan etiket="Değişiklik gerekçesi (isteğe bağlı)">
          <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} />
        </Alan>
        <Button onClick={() => kaydet.mutate()} disabled={kaydet.isPending || toplamDk > 1440} className="bg-unity font-semibold hover:bg-unity-koyu">
          {kaydet.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Ayarları kaydet
        </Button>
      </div>
    </div>
  );
}
