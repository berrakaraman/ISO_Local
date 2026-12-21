// Depo -> Gorunum (18 Aralik 2026): deponun 3D plani ve durumu. Hangi parca hangi rafta, ne bekliyor?
// Kural: kalite onaylamadan hammadde rafta gorunmez; "Mal kabul alani"nda bekler (depocunun sectigi raf "hedef raf").
// Kalite kabul edince o rafta gorunur. Karantina / ret karari verilen malzeme karantina alaninda gorunur; hala
// raftaysa "tasinmali" uyarisi cikar. Sayfa yalnizca GOSTERIR: hareketler Mal kabul ve Hareketler sekmelerinden yapilir.
// Plan ORNEKtir: components/depo3d/depoYerlesim.ts (gercek plan gelince yalnizca o dosya degisir).
import { Link } from "@tanstack/react-router";
import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Info, Paperclip, Search, X } from "lucide-react";
import { BarkodLink, BilgiKutulari, Bolum, DurumRozeti, Yukleniyor, girdi } from "@/components/iso/FormParcalari";
import { Tablo } from "@/components/iso/Islem";
import { api } from "@/lib/api";
import { rolVar, useOturum } from "@/lib/oturum";
import { BIRIM_TIPI, durumAdi, sayi, tarihSaat, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";
import { SoruIsareti } from "@/components/iso/Ipucu";
import { EtiketDugmesi } from "@/components/barkod/EtiketBasici";
import { ALANLAR, DEPO_RENK, ORNEK_PLAN, RAFLAR, alanBul } from "@/components/depo3d/depoYerlesim";

// 3D sahne (three.js) ayri parca olarak yalnizca bu sayfada yuklenir
const Depo3D = lazy(() => import("@/components/depo3d/Depo3D"));

type Parca = {
  barkod: string; tip: string; durum: string; bloke: boolean; miktar: number; ilkMiktar: number; olcuBirimi: string; yer: string | null;
  lotNo: string | null; tedarikciLot: string | null; tedarikci: string | null; malzemeKod: string | null; malzemeAd: string | null;
  urunKod: string | null; urunAd: string | null; girisZamani: string; guncellemeZamani: string; sevkiyatNo: string | null;
  paletBarkod: string | null; teslimatNo: string | null; belgeSayisi: number;
  bolge: "RAF" | "KABUL_ALANI" | "YERSIZ" | "KARANTINA" | "NUMUNE" | "SEVK"; rafKod: string | null; hedefRaf: string | null; tasinmali: boolean;
};
type Bekleyen = {
  lotNo: string; olusturmaZamani: string; tedarikciLot: string | null; malzemeKod: string; malzemeAd: string; olcuBirimi: string;
  tedarikci: string | null; olusturanAd: string | null; atananAd: string | null; onayDurum: string | null; ambalaj: number; miktar: number; hedefRaf: string | null;
};
type Toplam = { birim: string; miktar: number };
type DepoDurumu = {
  yerler: { kod: string; ad: string | null; tip: string }[];
  birimler: Parca[];
  bekleyenler: Bekleyen[];
  hatta: { olcuBirimi: string; ambalaj: number; miktar: number }[];
  ozet: {
    rafSayisi: number; doluRaf: number; raftaHammaddeAmbalaj: number; raftaHammadde: Toplam[]; raftaUrunParca: number; raftaUrun: Toplam[];
    bekleyenLot: number; bekleyenAmbalaj: number; karantinaAdet: number; tasinmali: number; bloke: number; yersiz: number; numune: number; sevkAlani: number;
  };
  malzemeStogu: { malzemeKod: string; malzemeAd: string; olcuBirimi: string; kullanilabilir: number; bekleyen: number; kullanilamaz: number; ambalaj: number }[];
  zaman: string;
};

const toplamYaz = (t: Toplam[]) => (t.length ? t.map((x) => `${sayi(x.miktar)} ${x.birim}`).join(" + ") : "0");
const yerAdi = (id: string | null) => {
  if (!id) return "—";
  const a = alanBul(id);
  return a ? a.ad : id;
};
const kucuk = (s: string) => s.toLocaleLowerCase("tr");

export function DepoGorunumu({ belgeAc }: { belgeAc?: (lotNo: string) => void }) {
  const o = useOturum();
  const kaliteci = rolVar(o, "KALITE");
  const q = useQuery({ queryKey: ["depo", "durum"], queryFn: () => api<DepoDurumu>("/depo/durum"), refetchInterval: 20_000 });
  const [secili, setSecili] = useState<string | null>(null);
  const [ara, setAra] = useState("");
  const d = q.data;

  const tanimliRaflar = useMemo(() => (d?.yerler || []).filter((y) => y.tip === "RAF").map((y) => y.kod), [d?.yerler]);
  const plandaOlmayanRaflar = tanimliRaflar.filter((k) => !RAFLAR.some((r) => r.kod === k));
  const yerId = (p: Parca) => (p.bolge === "RAF" && p.rafKod ? p.rafKod : p.bolge);

  // Arama: barkod, lot, malzeme / urun, tedarikci. Bulunanlar 3D'de isaretlenir.
  const aranan = kucuk(ara.trim());
  const eslesen = useMemo(() => {
    if (aranan.length < 2) return null;
    return (d?.birimler || []).filter((p) =>
      kucuk([p.barkod, p.lotNo, p.malzemeKod, p.malzemeAd, p.urunKod, p.urunAd, p.tedarikci, p.tedarikciLot, p.paletBarkod, p.teslimatNo].filter(Boolean).join(" ")).includes(aranan),
    );
  }, [d?.birimler, aranan]);
  const vurgu = useMemo(() => (eslesen || []).map((p) => p.barkod), [eslesen]);

  const tabloSatirlari = useMemo(() => {
    let x = eslesen ?? d?.birimler ?? [];
    if (secili) x = x.filter((p) => yerId(p) === secili);
    // Yere gore: raflar, mal kabul, yeri belirsiz, karantina, numune, sevk
    const sira = ["RAF", "KABUL_ALANI", "YERSIZ", "KARANTINA", "NUMUNE", "SEVK"];
    return [...x].sort((a, b) => sira.indexOf(a.bolge) - sira.indexOf(b.bolge) || String(a.rafKod || "").localeCompare(String(b.rafKod || "")) || a.barkod.localeCompare(b.barkod));
  }, [eslesen, d?.birimler, secili]);
  const [hepsi, setHepsi] = useState(false);
  const SINIR = 40;

  const tasinmalilar = (d?.birimler || []).filter((p) => p.tasinmali);
  const yersizler = (d?.birimler || []).filter((p) => p.bolge === "YERSIZ");
  const plansiz = (d?.birimler || []).filter((p) => p.bolge === "RAF" && p.rafKod && plandaOlmayanRaflar.includes(p.rafKod));
  // Secilen rafin ya da alanin (karantina, numune, sevk) tanimli depo yerleri: etiketleri buradan da basilir
  const seciliYerKodlari = !secili
    ? []
    : tanimliRaflar.includes(secili)
      ? [secili]
      : (d?.yerler || []).filter((y) => y.tip === secili).map((y) => y.kod);
  const seciliAd = secili ? (RAFLAR.some((r) => r.kod === secili) || tanimliRaflar.includes(secili) ? secili : yerAdi(secili)) : null;

  return (
    <div>
      <div className="space-y-6">
        {ORNEK_PLAN && (
          <p className="flex items-center gap-1.5 text-xs text-dikkat">
            <Info className="h-3.5 w-3.5" /> Örnek depo yerleşimi
            <SoruIsareti metin="Gerçek depo planı gelince raflar ve alanlar gerçek yerlerine taşınacak; kayıtlar ve kurallar değişmez. Planda olup sistemde tanımlı olmayan raflar gri görünür (Ayarlar → Tanımlar → Depo yerleri)." />
          </p>
        )}

        {!d ? (
          <Yukleniyor />
        ) : (
          <>
            <BilgiKutulari
              kutular={[
                ["Raftaki hammadde", `${toplamYaz(d.ozet.raftaHammadde)}`],
                ["Raftaki ürün", `${toplamYaz(d.ozet.raftaUrun)}`],
                ["Giriş kontrolü bekleyen", `${d.ozet.bekleyenLot} lot · ${d.ozet.bekleyenAmbalaj} amb.`],
                ["Karantina alanında", `${d.ozet.karantinaAdet} parça`],
                ["Dolu raf", `${d.ozet.doluRaf} / ${d.ozet.rafSayisi}`],
                ["Yeri belirsiz", `${d.ozet.yersiz} parça`],
                ["Hatta (makinede)", d.hatta.length ? d.hatta.map((x) => `${sayi(x.miktar)} ${x.olcuBirimi}`).join(" + ") : "0"],
                ["Taşınması gereken", <span className={cn(d.ozet.tasinmali && "text-unity")}>{d.ozet.tasinmali} parça</span>],
              ]}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-tas-600">
                {ALANLAR.map((a) => (
                  <span key={a.id} className="flex items-center gap-1.5">
                    <span className="inline-block h-3 w-5 rounded" style={{ background: a.renk }} /> {a.ad}
                  </span>
                ))}
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-3 w-5 rounded" style={{ background: DEPO_RENK.tanimsiz }} /> Tanımsız raf (örnek)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rotate-45 bg-unity" /> Bloke
                </span>
              </div>
              <div className="relative w-full max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tas-400" />
                <input className={cn(girdi, "pl-9 pr-8")} value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Barkod, lot, palet, malzeme, tedarikçi" spellCheck={false} />
                {ara && (
                  <button type="button" onClick={() => setAra("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-tas-400 hover:text-unity" aria-label="Aramayı temizle">
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
            {eslesen && (
              <p className="-mt-3 text-xs text-tas-500">
                “{ara}” için {eslesen.length} parça bulundu{eslesen.length ? `: ${[...new Set(eslesen.map((p) => yerAdi(yerId(p))))].join(", ")}` : ""}. 3D'de beyaz okla işaretlendi.
              </p>
            )}

            <Suspense fallback={<div className="grid h-[calc(100vh-320px)] min-h-[500px] place-items-center rounded-xl bg-[#0e0f12] text-sm text-white/60">3D depo yükleniyor…</div>}>
              <Depo3D parcalar={d.birimler} tanimliRaflar={tanimliRaflar} secili={secili} onSec={setSecili} vurgu={vurgu} />
            </Suspense>

            {(tasinmalilar.length > 0 || yersizler.length > 0 || plansiz.length > 0) && (
              <div className="space-y-2">
                {(tasinmalilar.length > 0 || yersizler.length > 0) && (
                  <Uyari sari>
                    <b>{tasinmalilar.length + yersizler.length} parça yerine konmayı bekliyor</b>
                    <SoruIsareti
                      metin={
                        <>
                          {tasinmalilar.length > 0 && <>Karantina alanına taşınacak ({tasinmalilar.length}): kullanılamaz kararı aldı ama kayıtta hâlâ rafta. </>}
                          {yersizler.length > 0 && <>Yeri belirsiz ({yersizler.length}): raf seçilmeden kabul edilmiş ya da iade edilmiş.</>}
                        </>
                      }
                    />
                    {" · "}
                    <Link to={"/depo" as any} search={{ sekme: "hareketler", islem: "yerlestir" } as any} className="font-semibold underline">Hareketler → Rafa yerleştir</Link>
                    {" "}(listesi Bugün sayfasında)
                  </Uyari>
                )}
                {plansiz.length > 0 && (
                  <Uyari sari>
                    <b>Planda yeri olmayan raf:</b> {[...new Set(plansiz.map((p) => p.rafKod))].join(", ")} sistemde tanımlı ama örnek planda yok. İçindekiler aşağıdaki listede görünür.
                  </Uyari>
                )}
              </div>
            )}

            <div className="grid gap-6 xl:grid-cols-2">
                <Bolum baslik="Giriş kontrolü bekleyenler" sag={<span className="text-xs text-tas-500">Rafta henüz görünmez</span>}>
                  <Tablo<Bekleyen>
                    satirlar={d.bekleyenler}
                    anahtar={(r) => r.lotNo}
                    bos="Kalite onayı bekleyen hammadde yok."
                    sutunlar={[
                      {
                        baslik: "Lot",
                        hucre: (r) => (
                          <div>
                            <Link to={"/depo" as any} search={{ sekme: "mal-kabul", ac: r.lotNo } as any} className="font-mono text-xs font-semibold underline decoration-tas-300 underline-offset-4 hover:text-unity">
                              {r.lotNo}
                            </Link>
                            <div className="text-[11px] text-tas-500">{r.malzemeKod} · {tr(r.tedarikci)}</div>
                          </div>
                        ),
                      },
                      { baslik: "Miktar", sag: true, hucre: (r) => <>{sayi(r.miktar)} {r.olcuBirimi}<div className="text-[11px] text-tas-500">{r.ambalaj} ambalaj</div></> },
                      { baslik: "Hedef raf", hucre: (r) => <span className="font-mono text-xs">{r.hedefRaf || "—"}</span> },
                      { baslik: "Kalite", hucre: (r) => <><div className="text-xs">{tr(r.atananAd) || "—"}</div><div className="text-[11px] text-tas-500">{tarihSaat(r.olusturmaZamani)}</div></> },
                      {
                        baslik: "",
                        hucre: (r) => (
                          <Link
                            to={"/depo" as any}
                            search={{ sekme: "mal-kabul", ac: r.lotNo } as any}
                            className={cn("whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold", kaliteci ? "bg-unity text-white hover:bg-unity-koyu" : "border border-tas-200 text-tas-600 hover:border-unity hover:text-unity")}
                          >
                            {kaliteci ? "Kontrol et" : "Aç"}
                          </Link>
                        ),
                      },
                    ]}
                  />
                </Bolum>

                <Bolum baslik="Hammadde stoğu (depoda)">
                  <Tablo<DepoDurumu["malzemeStogu"][number]>
                    satirlar={d.malzemeStogu}
                    anahtar={(r) => r.malzemeKod}
                    bos="Depoda hammadde yok."
                    sutunlar={[
                      { baslik: "Malzeme", hucre: (r) => <><div className="font-semibold">{r.malzemeKod}</div><div className="text-[11px] text-tas-500">{tr(r.malzemeAd)}</div></> },
                      { baslik: "Kullanılabilir", sag: true, hucre: (r) => <b className="text-uygun">{sayi(r.kullanilabilir)} {r.olcuBirimi}</b> },
                      { baslik: "Onay bekliyor", sag: true, hucre: (r) => (r.bekleyen ? <span className="text-dikkat">{sayi(r.bekleyen)} {r.olcuBirimi}</span> : "—") },
                      { baslik: "Kullanılamaz", sag: true, hucre: (r) => (r.kullanilamaz ? <span className="text-unity">{sayi(r.kullanilamaz)} {r.olcuBirimi}</span> : "—") },
                    ]}
                  />
                  <p className="mt-2 text-[11px] text-tas-400">
                    Kullanılabilir = rafta ve yeri belirsiz, kabul edilmiş, bloke olmayan. Hattaki (makineye çekilmiş) malzeme bu tabloda yok.
                  </p>
                </Bolum>
            </div>

            <Bolum
                baslik={seciliAd ? <>Seçili: <span className="font-mono">{seciliAd}</span></> : eslesen ? "Arama sonucu" : "Depodaki parçalar"}
                sag={
                  secili ? (
                    <span className="flex items-center gap-2">
                      {seciliYerKodlari.length > 0 && (
                        <EtiketDugmesi
                          satir
                          kodlar={seciliYerKodlari}
                          yazi={seciliYerKodlari.length > 1 ? "Yer etiketleri" : "Raf etiketi"}
                          baslik={`${seciliAd} etiketi`}
                        />
                      )}
                      <button type="button" onClick={() => setSecili(null)} className="rounded-md border border-tas-200 px-2.5 py-1 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity">
                        Tüm depo
                      </button>
                    </span>
                  ) : (
                    <span className="text-xs text-tas-500">{tabloSatirlari.length} parça · 3D'de rafa tıklayın</span>
                  )
                }
              >
                <Tablo<Parca>
                  satirlar={hepsi ? tabloSatirlari : tabloSatirlari.slice(0, SINIR)}
                  anahtar={(r) => r.barkod}
                  bos={secili ? "Bu yerde parça yok." : "Depoda parça yok."}
                  satirSinifi={(r) => (r.bloke || r.tasinmali ? "bg-sorun-acik/40" : undefined)}
                  sutunlar={[
                    { baslik: "Barkod", hucre: (r) => <BarkodLink barkod={r.barkod} className="whitespace-nowrap" /> },
                    {
                      baslik: "Ne",
                      hucre: (r) => (
                        <div className="whitespace-nowrap">
                          <span className="font-semibold text-murekkep">{r.malzemeKod || r.urunKod}</span>
                          <span className="ml-1.5 text-[11px] text-tas-500">{BIRIM_TIPI[r.tip]?.kisa || r.tip}</span>
                        </div>
                      ),
                    },
                    {
                      baslik: "Lot",
                      hucre: (r) => (
                        <div className="whitespace-nowrap font-mono text-xs">
                          {r.lotNo || "—"}
                          {r.belgeSayisi > 0 && r.lotNo && (
                            <button type="button" onClick={() => belgeAc?.(r.lotNo!)} title="Belgeler (fatura, irsaliye, sertifika)" className="ml-1.5 inline-flex items-center text-tas-500 hover:text-unity">
                              <Paperclip className="h-3.5 w-3.5" />
                              <span className="ml-0.5 font-sans text-[11px]">{r.belgeSayisi}</span>
                            </button>
                          )}
                          {r.paletBarkod && <div className="text-[10px] text-tas-400">palet {r.paletBarkod.replace(/^.*-(P\d+)$/, "$1")}</div>}
                        </div>
                      ),
                    },
                    { baslik: "Miktar", sag: true, hucre: (r) => <span className="whitespace-nowrap">{sayi(r.miktar)} {r.olcuBirimi}</span> },
                    {
                      baslik: "Durum",
                      hucre: (r) => (
                        <DurumRozeti
                          renk={r.bloke || ["KARANTINA", "RET", "KARAR_BEKLIYOR"].includes(r.durum) ? "kirmizi" : r.bolge === "KABUL_ALANI" ? "turuncu" : "yesil"}
                          alt={r.tasinmali ? "Taşınmalı" : undefined}
                        >
                          {r.bloke ? "Bloke · " : ""}
                          {durumAdi(r.durum)}
                        </DurumRozeti>
                      ),
                    },
                    {
                      baslik: "Yer",
                      hucre: (r) => (
                        <div className="whitespace-nowrap text-xs">
                          <div className="font-semibold">{r.bolge === "RAF" ? <span className="font-mono">{r.rafKod}</span> : yerAdi(r.bolge)}</div>
                          {r.bolge === "KABUL_ALANI" && <div className="text-tas-500">Onaydan sonra: {r.hedefRaf || "raf seçilmedi"}</div>}
                          {r.sevkiyatNo && <div className="font-mono text-tas-500">{r.sevkiyatNo}</div>}
                          {r.tasinmali && <div className="text-unity">Kayıtta: {(r.yer || "").replace(/^DEPO:?/, "") || "depo"}</div>}
                        </div>
                      ),
                    },
                    { baslik: "Giriş", hucre: (r) => <span className="whitespace-nowrap text-xs text-tas-500">{tarihSaat(r.girisZamani)}</span> },
                    { baslik: "Tedarikçi", hucre: (r) => <span className="whitespace-nowrap text-xs">{tr(r.tedarikci) || "—"}</span> },
                  ]}
                />
                {!hepsi && tabloSatirlari.length > SINIR && (
                  <button type="button" onClick={() => setHepsi(true)} className="mt-3 w-full rounded-lg border border-tas-200 py-2 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity">
                    Tümünü göster ({tabloSatirlari.length} parça)
                  </button>
                )}
              </Bolum>

            <p className="text-[11px] text-tas-400">Son güncelleme: {tarihSaat(d.zaman)}. Hareketler Mal kabul ve Hareketler sekmelerinden yapılır; bu ekran yalnızca gösterir.</p>
          </>
        )}
      </div>
    </div>
  );
}

function Uyari({ children, sari }: { children: ReactNode; sari?: boolean }) {
  return (
    <div className={cn("flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm", sari ? "border-dikkat/30 bg-dikkat-acik text-dikkat" : "border-unity/30 bg-sorun-acik text-unity-koyu")}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
