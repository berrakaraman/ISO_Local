// Bugun (Paket 2, eski "Genel Bakis"): giristen sonra gelinen ilk sayfa.
// Ustte "Yapilacaklar": kullanicinin rolune gore bekleyen isleri, kart kart. Bos kart gosterilmez.
//   Herkes   : onayini bekleyen kayitlar
//   Kalite   : makara olcumu, ilk parca, karantina karari, son kontrol (eskiden Kalite Kontrol sayfasinin ustundeydi)
//   Depo     : uretime hazirlanacak isler, hattan geri alinacaklar, yerine konacak parcalar, sevk edilecekler
//   Sef      : fark aciklamasi bekleyen isler, duran isler
//   Operator : makinelerdeki isler, baslamaya hazir isler
// Altta fabrikanin ozeti (yonetim, kalite, sef), barkodla urun hikayesi ve son olaylar.
// Bu sayfa hicbir sey kaydetmez; her satir isin yapildigi ekrana goturur.
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { AlertOctagon, ArrowRight, CheckCircle2, ClipboardCheck, Factory, PackageSearch, ShieldAlert, Timer } from "lucide-react";
import { api, hataMesaji } from "@/lib/api";
import { rolVar, useOturum } from "@/lib/oturum";
import { Seritler } from "@/components/marka/Marka";
import { BarkodArama } from "@/components/izle/BarkodArama";
import { SoruIsareti } from "@/components/iso/Ipucu";
import { durumAdi, olayAdi, saat, sayi as sayiYaz, tarihSaat, tr } from "@/lib/sozluk";
import { ONAY_FORMU, ONAY_ADI, type Onay } from "@/lib/onay";
import { yeniAdres } from "@/lib/menu";
import { cn } from "@/lib/utils";

type SonOlay = { id: number; zaman: string; tip: string; barkod: string | null; isEmriNo: string | null; kullanici: string | null; aciklama: string | null };

export const Route = createFileRoute("/_panel/panel")({ component: Bugun });

type Ozet = {
  bugunUretilen: number;
  bugunKarantina: number;
  kararBekleyen: number;
  blokeBirim: number;
  blokeLot: number;
  kaliteBekleyen: number;
  hammaddeKontrolBekleyen: number;
  aktifIsEmri: number;
  olcumBekleyen: number;
  planlananIsEmri: number;
  farkAciklamasiBekleyen: number;
};
type KaliteBekleyen = {
  ilkParca: { no: string; urunKod: string; makineKod: string; baslangic: string }[];
  karantina: { barkod: string; tip: string; ilkMiktar: number; olcuBirimi: string; isEmriNo: string | null; makineKod: string | null; lotNo: string | null }[];
  sonKontrol: { lotNo: string; urunKod: string; parca: number; toplam: number }[];
  parcaKarantina: { barkod: string; miktar: number; olcuBirimi: string; lotNo: string; urunKod: string; kaynak: string | null; musteri: string | null }[];
  makaraOlcumu: { no: string; urunKod: string; makineKod: string; bekleyenDk: number | null; uyariDk: number; gecikti: boolean }[];
};
type HazirlikIsi = {
  no: string; durum: string; makineKod: string; urunKod: string; onayDurum: string | null; hazir: boolean;
  kalemler: { ihtiyac: number; teslim: number }[];
};
type Hazirlik = { isler: HazirlikIsi[]; iadeBekleyen: { barkod: string; miktar: number; olcuBirimi: string; isEmriNo: string; isEmriDurum: string }[] };
type DepoParca = { barkod: string; yer: string | null; bolge: string; tasinmali: boolean; malzemeKod: string | null; urunKod: string | null; miktar: number; olcuBirimi: string };
type Sevkiyat = { no: string; durum: string; musteri: string; birimSayisi: number; toplamMiktar: number; olcuBirimi: string | null; onayDurum: string | null };
type IsEmri = { no: string; durum: string; makineKod: string; urunKod: string; hedefMiktar: number; uretilen: number; olcuBirimi: string; onayDurum: string | null };

type Oge = { anahtar: string; ust: string; alt: string; git: { to: any; search: any }; acil?: boolean };
type Kart = { baslik: string; rol: string; aciklama?: string; ogeler: Oge[] };

const ACIK_DURUMLAR = "PLANLANDI,ILK_PARCA_BEKLIYOR,URETIMDE,OLCUM_BEKLIYOR,DURAKLATILDI,TAMAMLANDI_FARK";
const MAKINEDE = ["ILK_PARCA_BEKLIYOR", "URETIMDE", "OLCUM_BEKLIYOR", "DURAKLATILDI"];

function selamla() {
  const s = new Date().getHours();
  if (s < 6) return "İyi geceler";
  if (s < 12) return "Günaydın";
  if (s < 18) return "İyi günler";
  return "İyi akşamlar";
}

// Isin ne kadari depoda hazirlandi (Depo -> Hareketler -> Is emri hazirligi ile ayni hesap)
export function hazirlikYuzdesi(x: { kalemler: { ihtiyac: number; teslim: number }[] }) {
  const ihtiyac = x.kalemler.reduce((t, k) => t + k.ihtiyac, 0);
  const teslim = x.kalemler.reduce((t, k) => t + Math.min(k.teslim, k.ihtiyac), 0);
  return ihtiyac > 0 ? Math.min(100, (teslim / ihtiyac) * 100) : 100;
}

function Bugun() {
  const o = useOturum()!;
  const kalite = rolVar(o, "KALITE");
  const depo = rolVar(o, "DEPO");
  const sef = rolVar(o, "SEF");
  const operator = rolVar(o, "OPERATOR");
  const ozetGorur = rolVar(o, "YONETIM", "DENETCI", "KALITE", "SEF");

  const onaylar = useQuery({ queryKey: ["onaylar", "benim"], queryFn: () => api<Onay[]>("/onaylar?benim=1&durum=BEKLIYOR,ASKIDA"), refetchInterval: 30_000 });
  const kb = useQuery({ queryKey: ["kalite", "bekleyenler"], queryFn: () => api<KaliteBekleyen>("/kalite/bekleyenler"), refetchInterval: 20_000, enabled: kalite });
  const hz = useQuery({ queryKey: ["depo", "hazirlik"], queryFn: () => api<Hazirlik>("/depo/hazirlik"), refetchInterval: 30_000, enabled: depo || operator });
  const dd = useQuery({ queryKey: ["depo", "durum"], queryFn: () => api<{ birimler: DepoParca[] }>("/depo/durum"), refetchInterval: 30_000, enabled: depo });
  const sv = useQuery({ queryKey: ["sevkiyat", "hazirlaniyor"], queryFn: () => api<Sevkiyat[]>("/sevkiyat?durum=HAZIRLANIYOR"), refetchInterval: 30_000, enabled: depo });
  const ie = useQuery({ queryKey: ["is-emirleri", "acik"], queryFn: () => api<IsEmri[]>(`/is-emirleri?durum=${ACIK_DURUMLAR}`), refetchInterval: 20_000, enabled: sef || operator });
  const sorgular = [onaylar, kb, hz, dd, sv, ie];
  const yukleniyor = sorgular.some((q) => q.fetchStatus === "fetching" && q.isLoading);
  const hata = sorgular.find((q) => q.isError)?.error;

  const kartlar: Kart[] = [];
  const isEmriAc = (no: string) => yeniAdres("/tablo/uretim-emri", { ac: no });

  // Herkes: onayini bekleyen kayitlar
  kartlar.push({
    baslik: "Onayınızı bekleyenler",
    rol: "Size atanan",
    ogeler: (onaylar.data || []).map((x) => {
      const f = ONAY_FORMU[x.kayitTuru];
      return {
        anahtar: `${x.kayitTuru}-${x.kayitNo}`,
        ust: x.kayitNo,
        alt: `${f.ad} · ${tr(x.olusturanAd)} gönderdi · ${tarihSaat(x.olusturmaZamani)}${x.durum === "ASKIDA" ? ` · ${ONAY_ADI.ASKIDA}` : ""}`,
        git: yeniAdres(`/tablo/${f.slug}`, { ac: x.kayitNo }),
      };
    }),
  });

  if (kalite && kb.data) {
    const d = kb.data;
    kartlar.push({
      baslik: "Makara ölçümü",
      rol: "Kalite",
      aciklama: "Makara (top) değişti; yeni makaranın başından ölçüm bekleniyor. Ölçüm uygun çıkmadan sonraki makara kapatılamaz.",
      ogeler: d.makaraOlcumu.map((x) => ({
        anahtar: x.no,
        ust: `${x.makineKod} · ${x.no}`,
        alt: `${x.urunKod} · ${x.bekleyenDk !== null ? `${sayiYaz(x.bekleyenDk, 0)} dk'dır bekliyor` : "bekliyor"}${x.gecikti ? ` (sınır ${x.uyariDk} dk)` : ""}`,
        git: isEmriAc(x.no),
        acil: x.gecikti,
      })),
    });
    kartlar.push({
      baslik: "İlk parça kontrolü",
      rol: "Kalite",
      ogeler: d.ilkParca.map((x) => ({ anahtar: x.no, ust: `${x.makineKod} · ${x.no}`, alt: `${x.urunKod} · ${tarihSaat(x.baslangic)}'den beri`, git: isEmriAc(x.no) })),
    });
    kartlar.push({
      baslik: "Karantina kararı",
      rol: "Kalite",
      ogeler: [
        ...d.karantina.map((x) => ({
          anahtar: x.barkod,
          ust: x.barkod,
          alt: `${sayiYaz(x.ilkMiktar)} ${x.olcuBirimi}${x.makineKod ? ` · ${x.makineKod}` : ""}${x.isEmriNo ? ` · ${x.isEmriNo}` : ""}`,
          git: yeniAdres("/tablo/karantina-red", { ac: x.barkod }),
        })),
        ...d.parcaKarantina.map((x) => ({
          anahtar: x.barkod,
          ust: x.barkod,
          alt: `${sayiYaz(x.miktar)} ${x.olcuBirimi} · ${x.urunKod} · ${x.kaynak === "MUSTERI_IADESI" ? `müşteri iadesi${x.musteri ? ` (${tr(x.musteri)})` : ""}` : "son kontrolde ayrıldı"}`,
          git: yeniAdres("/tablo/karantina-red", { ac: x.barkod }),
        })),
      ],
    });
    kartlar.push({
      baslik: "Son kontrol",
      rol: "Kalite",
      aciklama: "Kesilen parçalar müşteriye gitmeden önce son kontrolü bekliyor.",
      ogeler: d.sonKontrol.map((x) => ({
        anahtar: x.lotNo,
        ust: x.lotNo,
        alt: `${x.urunKod} · ${x.parca} parça · ${sayiYaz(x.toplam)} m`,
        git: yeniAdres("/tablo/uretim-lot", { ac: x.lotNo }),
      })),
    });
  }

  if (depo) {
    kartlar.push({
      baslik: "Üretime hazırlanacak işler",
      rol: "Depo",
      aciklama: "Reçeteye göre gereken hammaddeyi raftan alın, okutup Hazırla deyin. Operatör hazırlanmayan malzemeyi makineye yükleyemez.",
      ogeler: (hz.data?.isler || [])
        .filter((x) => !x.hazir)
        .map((x) => ({
          anahtar: x.no,
          ust: `${x.makineKod} · ${x.no}`,
          alt: `${x.urunKod} · %${sayiYaz(hazirlikYuzdesi(x), 0)} hazır${x.onayDurum !== "ONAYLANDI" ? " · iş emri onay bekliyor" : ""}`,
          git: { to: "/depo", search: { sekme: "hareketler", islem: "hazirlik" } },
        })),
    });
    kartlar.push({
      baslik: "Hattan geri alınacaklar",
      rol: "Depo",
      aciklama: "İşi biten ya da iptal edilen bir iş için hazırlanmış ama kullanılmamış ambalajlar. Hattan iade ile depoya geri alın.",
      ogeler: (hz.data?.iadeBekleyen || []).map((x) => ({
        anahtar: x.barkod,
        ust: x.barkod,
        alt: `${sayiYaz(x.miktar)} ${x.olcuBirimi} · ${x.isEmriNo} (${durumAdi(x.isEmriDurum)})`,
        git: { to: "/depo", search: { sekme: "hareketler", islem: "iade" } },
      })),
    });
    const yerineKonacak = (dd.data?.birimler || []).filter((p) => p.tasinmali || p.bolge === "YERSIZ");
    kartlar.push({
      baslik: "Yerine konacak parçalar",
      rol: "Depo",
      aciklama: "Karantina kararı alıp hâlâ rafta görünenler karantina alanına; yeri belirsiz olanlar bir rafa konmalı. Rafa yerleştir'de önce parçayı, sonra yeri okutun.",
      ogeler: yerineKonacak.map((p) => ({
        anahtar: p.barkod,
        ust: p.barkod,
        alt: `${p.malzemeKod || p.urunKod || ""} · ${sayiYaz(p.miktar)} ${p.olcuBirimi} · ${p.tasinmali ? "karantina alanına taşınacak" : "yeri belirsiz"}`,
        git: { to: "/depo", search: { sekme: "hareketler", islem: "yerlestir" } },
        acil: p.tasinmali,
      })),
    });
    kartlar.push({
      baslik: "Sevk edilecekler",
      rol: "Depo",
      aciklama: "Kalitenin onayladığı sevkiyatlar. İrsaliye numarasını yazıp sevk edin.",
      ogeler: (sv.data || [])
        .filter((x) => x.onayDurum === "ONAYLANDI")
        .map((x) => ({
          anahtar: x.no,
          ust: x.no,
          alt: `${tr(x.musteri)} · ${x.birimSayisi} parça · ${sayiYaz(x.toplamMiktar)} ${x.olcuBirimi || ""}`,
          git: { to: "/tablo/sevkiyat", search: { ac: x.no } },
        })),
    });
  }

  if (sef) {
    const liste = ie.data || [];
    kartlar.push({
      baslik: "Fark açıklaması bekleyen işler",
      rol: "Üretim şefi",
      aciklama: "Harcanan hammadde reçeteden %3'ten fazla saptı. İş emrini açıp farkın nedenini yazın.",
      ogeler: liste.filter((x) => x.durum === "TAMAMLANDI_FARK").map((x) => ({ anahtar: x.no, ust: `${x.makineKod} · ${x.no}`, alt: x.urunKod, git: isEmriAc(x.no), acil: true })),
    });
    kartlar.push({
      baslik: "Duran işler",
      rol: "Üretim şefi",
      ogeler: liste.filter((x) => x.durum === "DURAKLATILDI").map((x) => ({ anahtar: x.no, ust: `${x.makineKod} · ${x.no}`, alt: `${x.urunKod} · ${sayiYaz(x.uretilen)} / ${sayiYaz(x.hedefMiktar)} ${x.olcuBirimi}`, git: isEmriAc(x.no) })),
    });
  }

  if (operator) {
    const liste = ie.data || [];
    const hazirlik = new Map((hz.data?.isler || []).map((x) => [x.no, x]));
    kartlar.push({
      baslik: "Makinelerdeki işler",
      rol: "Operatör",
      ogeler: liste
        .filter((x) => MAKINEDE.includes(x.durum))
        .map((x) => ({
          anahtar: x.no,
          ust: `${x.makineKod} · ${x.no}`,
          alt: `${durumAdi(x.durum)} · ${sayiYaz(x.uretilen)} / ${sayiYaz(x.hedefMiktar)} ${x.olcuBirimi}`,
          git: isEmriAc(x.no),
          acil: x.durum === "DURAKLATILDI",
        })),
    });
    kartlar.push({
      baslik: "Başlamaya hazır işler",
      rol: "Operatör",
      aciklama: "Onaylanmış, makineye alınmayı bekleyen işler. Hammaddeyi depo hazırlar; hazırlanmayan malzeme makineye yüklenemez.",
      ogeler: liste
        .filter((x) => x.durum === "PLANLANDI" && x.onayDurum === "ONAYLANDI")
        .map((x) => {
          const h = hazirlik.get(x.no);
          return {
            anahtar: x.no,
            ust: `${x.makineKod} · ${x.no}`,
            alt: `${x.urunKod} · ${sayiYaz(x.hedefMiktar)} ${x.olcuBirimi} · ${!h || h.hazir ? "depo hazırladı" : `depo hazırlıyor (%${sayiYaz(hazirlikYuzdesi(h), 0)})`}`,
            git: isEmriAc(x.no),
          };
        }),
    });
  }

  const dolu = kartlar.filter((k) => k.ogeler.length > 0);
  const toplam = dolu.reduce((t, k) => t + k.ogeler.length, 0);

  return (
    <div className="animate-belir">
      <header className="relative overflow-hidden border-b border-tas-200 bg-white px-8 pb-7 pt-9">
        <Seritler className="absolute -right-6 top-8 w-56" kalinliklar={[10, 5]} bosluk={5} />
        <p className="font-display text-sm font-semibold uppercase tracking-[0.18em] text-unity">Bugün</p>
        <h1 className="mt-1 font-display text-4xl font-bold tracking-tight text-murekkep">
          {selamla()}, {tr(o.kullanici.adSoyad).split(" ")[0]}
        </h1>
        <p className="mt-1.5 text-sm text-tas-500">
          {tr(o.kullanici.firma.unvan)} ·{" "}
          {new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        </p>
      </header>

      <div className="space-y-8 p-8">
        <section>
          <h2 className="mb-3 flex items-center gap-2 font-display text-2xl font-bold text-murekkep">
            Yapılacaklar
            {toplam > 0 && <span className="rounded-full bg-unity px-2 text-sm font-bold text-white">{toplam}</span>}
          </h2>
          {!!hata && <p className="mb-3 text-sm text-unity">{hataMesaji(hata, "Bekleyen işlerin bir kısmı yüklenemedi.")}</p>}
          {dolu.length > 0 ? (
            <div className="grid items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3">
              {dolu.map((k) => (
                <IsKarti key={`${k.rol}-${k.baslik}`} kart={k} />
              ))}
            </div>
          ) : yukleniyor ? (
            <div className="h-24 animate-pulse rounded-xl bg-tas-100" />
          ) : (
            <div className="flex items-center gap-3 rounded-xl border border-tas-200 bg-white px-5 py-6 text-sm text-tas-500">
              <CheckCircle2 className="h-5 w-5 text-uygun" /> Bekleyen işiniz yok.
            </div>
          )}
        </section>

        {ozetGorur && <FabrikaOzeti />}
        <SonOlaylar />
      </div>
    </div>
  );
}

function IsKarti({ kart }: { kart: Kart }) {
  const acil = kart.ogeler.some((x) => x.acil);
  return (
    <section className={cn("overflow-hidden rounded-xl border bg-white", acil ? "border-unity/50" : "border-tas-200")}>
      <div className="flex items-center justify-between gap-3 border-b border-tas-100 px-4 py-3">
        <h3 className="flex items-center gap-2 font-semibold text-murekkep">
          {kart.baslik}
          <span className="rounded-full bg-unity px-2 text-xs font-bold text-white">{kart.ogeler.length}</span>
          <SoruIsareti metin={kart.aciklama} />
        </h3>
        <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-tas-400">{kart.rol}</span>
      </div>
      <ul className="max-h-72 divide-y divide-tas-100 overflow-y-auto">
        {kart.ogeler.map((x) => (
          <li key={x.anahtar}>
            <Link to={x.git.to} search={x.git.search} className="group flex items-center gap-3 px-4 py-2.5 hover:bg-tas-50">
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-xs font-semibold text-murekkep">{x.ust}</span>
                <span className={cn("block truncate text-xs", x.acil ? "font-semibold text-unity" : "text-tas-500")}>{x.alt}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-tas-300 transition group-hover:translate-x-0.5 group-hover:text-unity" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Fabrikanin anlik ozeti (yonetim, kalite, sef). Kutuya tiklayinca ilgili ekran acilir.
function FabrikaOzeti() {
  const ozet = useQuery({ queryKey: ["panel", "ozet"], queryFn: () => api<Ozet>("/panel/ozet"), refetchInterval: 30_000 });
  const o = ozet.data;
  const sayi = (n?: number) => (n === undefined ? "–" : n.toLocaleString("tr-TR"));
  const kutular: { etiket: string; deger: string; birim?: string; alt?: string; ikon: typeof Factory; vurgu?: boolean; git: { to: any; search: any } }[] = [
    { etiket: "Bugün üretilen", deger: sayi(o?.bugunUretilen), birim: "m", ikon: Factory, git: yeniAdres("/tablo/uretim-lot") },
    { etiket: "Aktif iş emri", deger: sayi(o?.aktifIsEmri), alt: `${sayi(o?.planlananIsEmri)} planlandı · ${sayi(o?.olcumBekleyen)} makara ölçümü bekliyor`, ikon: Timer, vurgu: !!o?.olcumBekleyen, git: yeniAdres("/tablo/uretim-emri") },
    { etiket: "Kalite onayı bekleyen", deger: sayi(o?.kaliteBekleyen), ikon: ClipboardCheck, vurgu: !!o?.kaliteBekleyen, git: yeniAdres("/tablo/kalite-kontrol") },
    { etiket: "Karantina kararı bekleyen", deger: sayi(o?.kararBekleyen), ikon: ShieldAlert, vurgu: !!o?.kararBekleyen, git: yeniAdres("/tablo/karantina-red") },
    { etiket: "Hammadde kontrolü bekleyen", deger: sayi(o?.hammaddeKontrolBekleyen), ikon: PackageSearch, git: yeniAdres("/tablo/hammadde") },
    { etiket: "Blokeli birim", deger: sayi(o?.blokeBirim), alt: `${sayi(o?.blokeLot)} lot`, ikon: AlertOctagon, vurgu: !!o?.blokeBirim, git: yeniAdres("/geri-cagirma") },
  ];
  return (
    <section>
      <h2 className="mb-3 font-display text-2xl font-bold text-murekkep">Fabrikada durum</h2>
      {ozet.isError && <p className="mb-3 text-sm text-unity">{hataMesaji(ozet.error, "Özet yüklenemedi.")}</p>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {kutular.map(({ etiket, deger, birim, alt, ikon: Ikon, vurgu, git }) => (
          <Link key={etiket} to={git.to} search={git.search} className="relative overflow-hidden rounded-xl border border-tas-200 bg-white p-5 transition hover:border-tas-300 hover:shadow-sm">
            {vurgu && <span className="absolute left-0 top-0 h-full w-1 bg-unity" />}
            <div className="flex items-center justify-between text-sm text-tas-500">
              <span>{etiket}</span>
              <Ikon className={vurgu ? "h-4 w-4 text-unity" : "h-4 w-4 text-tas-400"} />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="sayi font-display text-4xl font-bold text-murekkep">
                {ozet.isLoading ? <span className="inline-block h-9 w-16 animate-pulse rounded bg-tas-100" /> : deger}
              </span>
              {birim && <span className="text-sm text-tas-400">{birim}</span>}
            </div>
            {alt && <div className="mt-1 text-xs text-tas-400">{alt}</div>}
          </Link>
        ))}
      </div>
    </section>
  );
}

function SonOlaylar(): ReactNode {
  const s = useQuery({ queryKey: ["panel", "olaylar", 12], queryFn: () => api<SonOlay[]>("/panel/olaylar?limit=12"), refetchInterval: 30_000 });
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_1.4fr]">
      <section className="rounded-xl border border-tas-200 bg-white p-5">
        <h2 className="font-display text-xl font-bold text-murekkep">Bir ürünün hikâyesine bakın</h2>
        <p className="mb-4 mt-1 text-sm text-tas-500">Barkodu okutun ya da yazın: nereden geldi, kim üretti, nereye gitti.</p>
        <BarkodArama />
      </section>
      <section className="rounded-xl border border-tas-200 bg-white">
        <h2 className="border-b border-tas-100 px-5 py-3 font-display text-xl font-bold text-murekkep">Son olaylar</h2>
        <ul className="divide-y divide-tas-100">
          {(s.data || []).map((o) => (
            <li key={o.id} className="flex items-center gap-3 px-5 py-2 text-sm">
              <span className="sayi w-16 shrink-0 font-mono text-[11px] text-tas-400">{saat(o.zaman)}</span>
              <span className="w-44 shrink-0 truncate font-semibold text-murekkep">{olayAdi(o.tip)}</span>
              {o.barkod ? (
                <Link to="/izle/$barkod" params={{ barkod: o.barkod }} className="font-mono text-xs font-semibold text-tas-600 hover:text-unity">
                  {o.barkod}
                </Link>
              ) : (
                <span className="font-mono text-xs text-tas-400">{o.isEmriNo}</span>
              )}
              <span className="ml-auto truncate text-xs text-tas-400">{tr(o.kullanici)}</span>
            </li>
          ))}
          {s.data && !s.data.length && <li className="px-5 py-6 text-sm text-tas-400">Henüz olay yok.</li>}
        </ul>
      </section>
    </div>
  );
}
