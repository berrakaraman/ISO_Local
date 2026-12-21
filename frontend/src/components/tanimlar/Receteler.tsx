// Tanimlar -> Receteler (17 Aralik 2026, Paket B).
// Urun basina tek kart satiri: gecerli surum (Rev), hammaddeler, gram / birim, fire payi, kim / ne zaman.
// Her kayit YENI surum olur; eskisi silinmez (Gecmis). Acik is emirleri etkilenmez: her is emri acildigi andaki
// recetenin kopyasini tasir. Degistirme yalnizca yoneticide.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Loader2, Pencil, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Alan, PencereBasligi, girdi } from "@/components/iso/FormParcalari";
import { AciklamaliYazi, SoruIsareti } from "@/components/iso/Ipucu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api, hataMesaji } from "@/lib/api";
import { sayi, tarihSaat, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";
import { FireAlani, ReceteTablosu, gramlar, receteHatasi, sayiOku, yaz, type MalzemeSecenegi, type ReceteModu, type ReceteSatiri } from "@/components/recete/ReceteDuzenleyici";

type Kalem = { malzemeId: string; malzemeKod: string; malzemeAd: string; malzemeAktif: boolean; gramMetre: number; oranYuzde: number | null; sira: number };
type Surum = {
  id: string; surumNo: number; gecerli: boolean; fireYuzde: number | null; giris: ReceteModu; toplamGram: number | null;
  gerekce: string | null; olusturanAd: string | null; olusturmaZamani: string; isEmriSayisi: number; kalemler: Kalem[];
};
type Urun = { id: string; kod: string; ad: string; olcuBirimi: string; aktif: boolean };
type Satir = { urun: Urun; gecerli: Surum | null; surumSayisi: number };

const ACIKLAMA =
  "Ürünün 1 biriminde (metre, kg, adet) hangi hammaddeden kaç gram var. Bir ürün birden fazla hammaddeyle (farklı gramajlarda) üretilebilir. " +
  "Hammadde ihtiyacı ve iş emrinin miktar dengesi buna göre hesaplanır. Her kayıt yeni sürüm (Rev) olur, eskisi silinmez. " +
  "Açık iş emirleri etkilenmez: her iş emri açıldığı andaki reçeteyi taşır.";

const toplamGr = (k: Kalem[]) => k.reduce((a, x) => a + Number(x.gramMetre), 0);
const oran = (k: Kalem, k2: Kalem[]) => (toplamGr(k2) > 0 ? (Number(k.gramMetre) / toplamGr(k2)) * 100 : 0);

export function Receteler({ yonetici }: { yonetici: boolean }) {
  const liste = useQuery({ queryKey: ["tanimlar", "receteler", "liste"], queryFn: () => api<Satir[]>("/tanimlar/receteler") });
  const malzemeler = useQuery({ queryKey: ["tanimlar", "malzemeler", "hepsi"], queryFn: () => api<MalzemeSecenegi[]>("/tanimlar/malzemeler?hepsi=1") });
  const [q, setQ] = useState("");
  const [duzenle, setDuzenle] = useState<Satir | null>(null);
  const [gecmis, setGecmis] = useState<Urun | null>(null);

  const satirlar = useMemo(() => {
    const ql = q.trim().toLocaleLowerCase("tr");
    return (liste.data || [])
      .filter((s) => !ql || `${s.urun.kod} ${s.urun.ad} ${(s.gecerli?.kalemler || []).map((k) => `${k.malzemeKod} ${k.malzemeAd}`).join(" ")}`.toLocaleLowerCase("tr").includes(ql))
      .sort((a, b) => Number(b.urun.aktif) - Number(a.urun.aktif));
  }, [liste.data, q]);
  const recetesiz = (liste.data || []).filter((s) => s.urun.aktif && !s.gecerli).length;

  return (
    <div className="overflow-hidden rounded-xl border border-tas-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-tas-200 p-4">
        <div>
          <h2 className="font-display text-2xl font-bold italic text-murekkep">
            Reçeteler
            <SoruIsareti metin={ACIKLAMA} className="ml-2 [&_svg]:h-4 [&_svg]:w-4" />
          </h2>
          <p className="text-xs text-tas-400">
            {(liste.data || []).length} ürün{recetesiz ? ` · ${recetesiz} ürünün reçetesi yok` : ""}
          </p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tas-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ürün ya da hammadde ara…" className={cn(girdi, "w-64 pl-9")} />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-tas-200 bg-tas-50 text-left text-[11px] font-bold uppercase tracking-wider text-tas-500">
              <th className="whitespace-nowrap px-4 py-3">Ürün</th>
              <th className="whitespace-nowrap px-4 py-3">
                Hammaddeler
                <SoruIsareti metin="Ürünün 1 biriminde her hammaddeden kaç gram var ve toplamdaki payı (%)." />
              </th>
              <th className="whitespace-nowrap px-4 py-3 text-right">
                Toplam
                <SoruIsareti metin="1 birimdeki toplam gram. 1000 birim için gereken toplam kg ile aynı sayıdır (ör. 46 g/m → 1000 m için 46 kg)." />
              </th>
              <th className="whitespace-nowrap px-4 py-3 text-right">
                Fire payı
                <SoruIsareti metin="İsteğe bağlı. Varsa iş emrinde hammadde ihtiyacı bu oranda fazla hesaplanır. Miktar dengesini değiştirmez." />
              </th>
              <th className="whitespace-nowrap px-4 py-3">
                Sürüm
                <SoruIsareti metin="Geçerli reçete sürümü, kim ve ne zaman kaydetti. Eski sürümler Geçmiş'te durur." />
              </th>
              <th className="px-4 py-3 text-right">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-tas-100">
            {liste.isLoading && (
              <tr>
                <td colSpan={6} className="py-8 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-tas-400" />
                </td>
              </tr>
            )}
            {satirlar.map((s) => {
              const g = s.gecerli;
              const b = s.urun.olcuBirimi || "m";
              return (
                <tr key={s.urun.id} className={cn("align-top hover:bg-tas-50", !s.urun.aktif && "text-tas-400")}>
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="font-mono text-xs font-semibold text-murekkep">{s.urun.kod}</div>
                    <div className="text-xs text-tas-500">
                      {tr(s.urun.ad)}
                      {!s.urun.aktif && " (pasif)"}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {g ? (
                      <div className="flex flex-wrap gap-1.5">
                        {g.kalemler.map((k) => (
                          <AciklamaliYazi key={k.malzemeId} metin={`${k.malzemeKod} — ${tr(k.malzemeAd)}${k.malzemeAktif ? "" : " (pasif)"}`}>
                            <span className="whitespace-nowrap rounded-md bg-tas-100 px-2 py-0.5 text-xs">
                              <b className="font-mono">{k.malzemeKod}</b> {sayi(k.gramMetre, 4)} g/{b} <span className="text-tas-400">· %{sayi(oran(k, g.kalemler), 2)}</span>
                            </span>
                          </AciklamaliYazi>
                        ))}
                      </div>
                    ) : (
                      <span className="rounded-full bg-sorun-acik px-2.5 py-0.5 text-xs font-semibold text-unity-koyu">Reçete yok: iş emri açılamaz</span>
                    )}
                  </td>
                  <td className="sayi whitespace-nowrap px-4 py-3 text-right">{g ? `${sayi(toplamGr(g.kalemler), 4)} g/${b}` : "—"}</td>
                  <td className="sayi whitespace-nowrap px-4 py-3 text-right">{g?.fireYuzde ? `%${sayi(g.fireYuzde, 2)}` : "—"}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-tas-500">
                    {g ? (
                      <>
                        <b className="text-murekkep">Rev {g.surumNo}</b> · {tr(g.olusturanAd) || "aktarıldı"}
                        <div>{tarihSaat(g.olusturmaZamani)}</div>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex justify-end gap-1.5">
                      {yonetici && s.urun.aktif && (
                        <button
                          onClick={() => setDuzenle(s)}
                          className="flex h-8 items-center gap-1 whitespace-nowrap rounded-md border border-tas-200 px-2.5 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity"
                        >
                          {g ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />} {g ? "Değiştir" : "Reçete gir"}
                        </button>
                      )}
                      {s.surumSayisi > 0 && (
                        <button onClick={() => setGecmis(s.urun)} className="flex h-8 items-center gap-1 whitespace-nowrap rounded-md px-2.5 text-xs font-semibold text-tas-500 hover:bg-tas-100 hover:text-murekkep">
                          <History className="h-3.5 w-3.5" /> Geçmiş ({s.surumSayisi})
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!liste.isLoading && !satirlar.length && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-tas-400">
                  Kayıt yok.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {duzenle && <RecetePenceresi s={duzenle} malzemeler={malzemeler.data || []} kapat={() => setDuzenle(null)} />}
      {gecmis && <GecmisPenceresi urun={gecmis} kapat={() => setGecmis(null)} />}
    </div>
  );
}

function RecetePenceresi({ s, malzemeler, kapat }: { s: Satir; malzemeler: MalzemeSecenegi[]; kapat: () => void }) {
  const qc = useQueryClient();
  const g = s.gecerli;
  const b = s.urun.olcuBirimi || "m";
  const [mod, setMod] = useState<ReceteModu>(g?.giris || "GRAM");
  const [toplamGram, setToplamGram] = useState(g ? yaz(g.toplamGram ?? toplamGr(g.kalemler)) : "");
  const [satirlar, setSatirlar] = useState<ReceteSatiri[]>(() =>
    g
      ? g.kalemler.map((k) => ({ malzemeId: k.malzemeId, deger: yaz(g.giris === "YUZDE" && k.oranYuzde !== null ? k.oranYuzde : k.gramMetre) }))
      : [{ malzemeId: "", deger: "" }],
  );
  const [fire, setFire] = useState<string | null>(g?.fireYuzde ? yaz(g.fireYuzde) : null);
  const [gerekce, setGerekce] = useState("");

  // Mod degisince girilen degerler korunur: gram <-> yuzde cevrilir
  const modDegistir = (yeni: ReceteModu) => {
    if (yeni === mod) return;
    const gr = gramlar(satirlar, mod, toplamGram);
    const top = gr.reduce((a, x) => a + (Number.isFinite(x) ? x : 0), 0);
    if (yeni === "YUZDE") {
      setToplamGram(top > 0 ? yaz(Math.round(top * 10000) / 10000) : "");
      setSatirlar(satirlar.map((x, i) => ({ ...x, deger: Number.isFinite(gr[i]) && top > 0 ? yaz(Math.round((gr[i] / top) * 1000000) / 10000) : "" })));
    } else {
      setSatirlar(satirlar.map((x, i) => ({ ...x, deger: Number.isFinite(gr[i]) ? yaz(gr[i]) : "" })));
    }
    setMod(yeni);
  };

  const hataMetni = receteHatasi(satirlar, mod, toplamGram, fire) || (g && gerekce.trim().length < 3 ? "Değişikliğin gerekçesini yazın." : null);
  const m = useMutation({
    mutationFn: () =>
      api<{ surum: { surumNo: number }; acikIsEmirleri: string[] }>(`/tanimlar/receteler/${s.urun.id}`, {
        govde: {
          giris: mod,
          toplamGram: mod === "YUZDE" ? sayiOku(toplamGram) : undefined,
          kalemler: satirlar.map((x) => (mod === "YUZDE" ? { malzemeId: x.malzemeId, oranYuzde: sayiOku(x.deger) } : { malzemeId: x.malzemeId, gramMetre: sayiOku(x.deger) })),
          fireYuzde: fire === null || fire.trim() === "" ? null : sayiOku(fire),
          gerekce: gerekce.trim() || undefined,
        },
      }),
    onSuccess: (c) => {
      const acik = c.acikIsEmirleri.length ? ` Açık iş emirleri (${c.acikIsEmirleri.join(", ")}) eski reçeteyle devam eder.` : "";
      toast.success(`${s.urun.kod} reçetesi kaydedildi: Rev ${c.surum.surumNo}.${acik}`);
      qc.invalidateQueries({ queryKey: ["tanimlar"] });
      kapat();
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaydedilemedi.")),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !m.isPending && kapat()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto p-0">
        <PencereBasligi
          ust="Tanımlar · Reçeteler"
          baslik={`${s.urun.kod} reçetesi`}
          aciklama={
            g
              ? `Şu an geçerli: Rev ${g.surumNo}. Kaydedince Rev ${s.surumSayisi + 1} olur; eskisi silinmez. Açık iş emirleri etkilenmez, yeni iş emirleri bu reçeteyle açılır.`
              : "Bu ürünün ilk reçetesi (Rev 1). Reçete olmadan bu ürünle iş emri açılamaz."
          }
        />
        <div className="space-y-4 px-6 pb-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-tas-500">
              Nasıl gireceksiniz?
              <SoruIsareti metin="Gram: her hammaddenin 1 birimdeki gramını yazarsınız. Yüzde: toplam gramı ve her hammaddenin payını (%) yazarsınız; gramlar hesaplanır. Hesap her iki durumda da gramla yapılır." />
            </span>
            <div className="flex rounded-lg border border-tas-200 p-0.5">
              {(
                [
                  ["GRAM", `Gram / ${b}`],
                  ["YUZDE", "Yüzde (%)"],
                ] as const
              ).map(([k, e]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => modDegistir(k)}
                  className={cn("rounded-md px-3 py-1.5 text-sm font-semibold", mod === k ? "bg-murekkep text-white" : "text-tas-600 hover:bg-tas-100")}
                >
                  {e}
                </button>
              ))}
            </div>
            {mod === "YUZDE" && (
              <label className="flex items-center gap-2 text-sm text-murekkep">
                Toplam
                <input className={cn(girdi, "h-9 w-24 text-right")} inputMode="decimal" value={toplamGram} onChange={(e) => setToplamGram(e.target.value)} placeholder="19" />
                g / {b}
              </label>
            )}
          </div>
          <ReceteTablosu satirlar={satirlar} setSatirlar={setSatirlar} malzemeler={malzemeler} mod={mod} toplamGram={toplamGram} birim={b} />
          <FireAlani fire={fire} setFire={setFire} />
          {g && (
            <Alan etiket="Değişiklik gerekçesi" aciklama="Neden değişti? (ör. tedarikçi değişti, yeni karışım). Adınız ve saat ile değişiklik izine yazılır.">
              <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} />
            </Alan>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={cn("text-xs", hataMetni ? "text-unity" : "text-tas-400")}>{hataMetni || "Hazır."}</span>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={kapat}>
                Vazgeç
              </Button>
              <Button onClick={() => m.mutate()} disabled={!!hataMetni || m.isPending} className="bg-unity hover:bg-unity-koyu">
                {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {g ? `Kaydet (Rev ${s.surumSayisi + 1})` : "Kaydet (Rev 1)"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function GecmisPenceresi({ urun, kapat }: { urun: Urun; kapat: () => void }) {
  const q = useQuery({ queryKey: ["tanimlar", "receteler", urun.id], queryFn: () => api<{ surumler: Surum[] }>(`/tanimlar/receteler/${urun.id}`) });
  const b = urun.olcuBirimi || "m";
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto p-0">
        <PencereBasligi ust="Tanımlar · Reçeteler" baslik={`${urun.kod} reçete geçmişi`} aciklama="Hiçbir sürüm silinmez. Eski iş emirleri açıldıkları sürümle hesaplanır." />
        <div className="space-y-3 px-6 pb-6">
          {q.isLoading && <Loader2 className="mx-auto h-5 w-5 animate-spin text-tas-400" />}
          {q.data?.surumler.map((s) => (
            <div key={s.id} className={cn("rounded-lg border p-3", s.gecerli ? "border-uygun/40 bg-uygun-acik/40" : "border-tas-200")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <b className="font-display text-lg text-murekkep">Rev {s.surumNo}</b>
                  {s.gecerli ? (
                    <span className="rounded-full bg-uygun-acik px-2 py-0.5 text-[11px] font-semibold text-uygun">Geçerli</span>
                  ) : (
                    <span className="rounded-full bg-tas-200 px-2 py-0.5 text-[11px] font-semibold text-tas-600">Eski</span>
                  )}
                </div>
                <span className="text-xs text-tas-500">
                  {tr(s.olusturanAd) || "aktarıldı"} · {tarihSaat(s.olusturmaZamani)} · {s.isEmriSayisi} iş emri
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                {s.kalemler.map((k) => (
                  <span key={k.malzemeId} className="rounded-md bg-white px-2 py-0.5 ring-1 ring-tas-200">
                    <b className="font-mono">{k.malzemeKod}</b> {sayi(k.gramMetre, 4)} g/{b}
                    {k.oranYuzde !== null && <span className="text-tas-400"> · %{sayi(k.oranYuzde, 4)}</span>}
                  </span>
                ))}
                <span className="px-1 py-0.5 text-tas-500">
                  = {sayi(toplamGr(s.kalemler), 4)} g/{b}
                  {s.fireYuzde ? ` · fire %${sayi(s.fireYuzde, 2)}` : ""}
                </span>
              </div>
              {s.gerekce && <p className="mt-1.5 text-xs text-tas-500">“{tr(s.gerekce)}”</p>}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
