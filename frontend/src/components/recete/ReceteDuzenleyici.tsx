// Recete satirlari: hammadde ekle / cikar, gram ya da yuzde ile gir, canli hesap (17 Aralik 2026, Paket B).
// Tanimlar -> Receteler, Yeni is emri ve is emri ayrintisi ayni parcayi kullanir.
//   GRAM : her satira "1 birimde kac gram" yazilir; oran (%) kendiliginden hesaplanir.
//   YUZDE: toplam gram / birim + her satirin yuzdesi yazilir; gram hesaplanir (yuzdeler toplami 100 olmali).
// Fire payi isteğe baglidir: yalnizca hammadde ihtiyacini buyutur, miktar dengesini degistirmez.
// Kesin hesap kayitta sunucuda yapilir; buradaki rakamlar on bilgidir.
import { Plus, X } from "lucide-react";
import { girdi } from "@/components/iso/FormParcalari";
import { SoruIsareti } from "@/components/iso/Ipucu";
import { sayi, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";

export type ReceteSatiri = { malzemeId: string; deger: string };
export type ReceteModu = "GRAM" | "YUZDE";
export type MalzemeSecenegi = { id: string; kod: string; ad: string; aktif?: boolean };

export const sayiOku = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || String(v).trim() === "") return NaN;
  return Number(String(v).replace(",", "."));
};
const yuvarla = (n: number, h = 4) => Math.round(n * 10 ** h) / 10 ** h;
// Sayiyi kutuya Turkce yazar (virgulle): 0.19 -> "0,19"
export const yaz = (n: number | string | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

// Satirlarin gram / birim karsiligi
export function gramlar(satirlar: ReceteSatiri[], mod: ReceteModu, toplamGram: string) {
  const top = sayiOku(toplamGram);
  return satirlar.map((s) => {
    const v = sayiOku(s.deger);
    if (!(v > 0)) return NaN;
    return mod === "YUZDE" ? (top > 0 ? yuvarla((top * v) / 100) : NaN) : yuvarla(v);
  });
}

// Formun dogru olup olmadigi: dogruysa null, degilse kisa aciklama
export function receteHatasi(satirlar: ReceteSatiri[], mod: ReceteModu, toplamGram: string, fire: string | null) {
  if (!satirlar.length) return "En az bir hammadde ekleyin.";
  if (satirlar.some((s) => !s.malzemeId)) return "Her satırda hammadde seçin.";
  if (new Set(satirlar.map((s) => s.malzemeId)).size !== satirlar.length) return "Aynı hammadde iki kez yazılmış.";
  if (mod === "YUZDE" && !(sayiOku(toplamGram) > 0)) return "Toplam gramı yazın (1 birimdeki toplam gram).";
  if (satirlar.some((s) => !(sayiOku(s.deger) > 0))) return mod === "YUZDE" ? "Her satıra 0'dan büyük bir yüzde yazın." : "Her satıra 0'dan büyük bir gram yazın.";
  if (mod === "YUZDE") {
    const t = yuvarla(satirlar.reduce((a, s) => a + sayiOku(s.deger), 0));
    if (Math.abs(t - 100) > 0.001) return `Yüzdelerin toplamı %${sayi(t, 3)}; %100 olmalı.`;
  }
  if (fire !== null) {
    const f = sayiOku(fire);
    if (!(f >= 0 && f < 100)) return "Fire payı 0 ile 100 arasında olmalı.";
  }
  return null;
}

export function ReceteTablosu({
  satirlar, setSatirlar, malzemeler, mod, toplamGram, birim, miktar, fire, salt,
}: {
  satirlar: ReceteSatiri[];
  setSatirlar?: (s: ReceteSatiri[]) => void;
  malzemeler: MalzemeSecenegi[];
  mod: ReceteModu;
  toplamGram: string;
  birim: string;
  miktar?: number; // verilirse "bu iş için" kg sutunu (fire payiyla)
  fire?: string | null;
  salt?: boolean;
}) {
  const g = gramlar(satirlar, mod, toplamGram);
  const toplam = g.reduce((a, x) => a + (Number.isFinite(x) ? x : 0), 0);
  const fireKat = 1 + (fire !== null && fire !== undefined && sayiOku(fire) > 0 ? sayiOku(fire) / 100 : 0);
  const yuzdeToplam = satirlar.reduce((a, s) => a + (sayiOku(s.deger) || 0), 0);
  const degistir = (i: number, d: Partial<ReceteSatiri>) => setSatirlar?.(satirlar.map((s, j) => (j === i ? { ...s, ...d } : s)));
  const kg = (gram: number) => (miktar ? (miktar * gram * fireKat) / 1000 : gram); // 1000 birim icin kg = gram
  const kgBaslik = miktar ? `Bu iş için (kg)${fireKat > 1 ? " fire dahil" : ""}` : `1000 ${birim} için (kg)`;
  return (
    <div className="overflow-x-auto rounded-lg border border-tas-200">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-tas-200 bg-tas-50 text-left text-[11px] font-bold uppercase tracking-wider text-tas-500">
            <th className="px-3 py-2">Hammadde</th>
            <th className="whitespace-nowrap px-3 py-2 text-right">
              {mod === "YUZDE" ? "Oran (%)" : `Gram / ${birim}`}
              <SoruIsareti metin={mod === "YUZDE" ? "Bu hammaddenin toplam içindeki payı. Yüzdelerin toplamı 100 olmalı." : `Ürünün 1 ${birim}'sinde bu hammaddeden kaç gram var.`} />
            </th>
            <th className="whitespace-nowrap px-3 py-2 text-right">{mod === "YUZDE" ? `Gram / ${birim}` : "Oran (%)"}</th>
            <th className="whitespace-nowrap px-3 py-2 text-right">
              {kgBaslik}
              <SoruIsareti
                metin={miktar ? `Planlanan miktar × gram ÷ 1000${fireKat > 1 ? " × (1 + fire payı)" : ""}.` : `1000 ${birim} üretmek için gereken kg (fire payı hariç).`}
              />
            </th>
            {!salt && <th className="w-8" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-tas-100">
          {satirlar.map((s, i) => {
            const m = malzemeler.find((x) => x.id === s.malzemeId);
            const ikinci = mod === "YUZDE" ? g[i] : toplam > 0 && Number.isFinite(g[i]) ? (g[i] / toplam) * 100 : NaN;
            return (
              <tr key={i}>
                <td className="px-3 py-1.5">
                  {salt ? (
                    <span>
                      <b className="font-mono text-xs">{m?.kod || "?"}</b> <span className="text-tas-500">{tr(m?.ad)}</span>
                    </span>
                  ) : (
                    <select className={cn(girdi, "h-9 min-w-[200px]")} value={s.malzemeId} onChange={(e) => degistir(i, { malzemeId: e.target.value })}>
                      <option value="">Hammadde seçin</option>
                      {malzemeler
                        .filter((x) => x.aktif !== false || x.id === s.malzemeId)
                        .map((x) => (
                          <option key={x.id} value={x.id} disabled={x.id !== s.malzemeId && satirlar.some((y) => y.malzemeId === x.id)}>
                            {x.kod} — {tr(x.ad)}
                            {x.aktif === false ? " (pasif)" : ""}
                          </option>
                        ))}
                    </select>
                  )}
                </td>
                <td className="px-3 py-1.5 text-right">
                  {salt ? (
                    <span className="sayi">{sayi(sayiOku(s.deger), 4)}</span>
                  ) : (
                    <input className={cn(girdi, "h-9 w-28 text-right")} inputMode="decimal" value={s.deger} onChange={(e) => degistir(i, { deger: e.target.value })} placeholder={mod === "YUZDE" ? "%" : "g"} />
                  )}
                </td>
                <td className="sayi whitespace-nowrap px-3 py-1.5 text-right text-tas-500">{Number.isFinite(ikinci) ? sayi(ikinci, mod === "YUZDE" ? 4 : 2) : "–"}</td>
                <td className="sayi whitespace-nowrap px-3 py-1.5 text-right">{Number.isFinite(g[i]) ? sayi(kg(g[i]), 2) : "–"}</td>
                {!salt && (
                  <td className="px-1 py-1.5">
                    <button type="button" title="Bu satırı çıkar" onClick={() => setSatirlar?.(satirlar.filter((_, j) => j !== i))} className="rounded p-1 text-tas-400 hover:bg-unity-acik hover:text-unity">
                      <X className="h-4 w-4" />
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-tas-200 bg-tas-50 text-xs font-semibold text-murekkep">
            <td className="px-3 py-2">
              {!salt && (
                <button
                  type="button"
                  onClick={() => setSatirlar?.([...satirlar, { malzemeId: "", deger: "" }])}
                  className="flex items-center gap-1 rounded-md border border-dashed border-tas-300 px-2.5 py-1 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity"
                >
                  <Plus className="h-3.5 w-3.5" /> Hammadde ekle
                </button>
              )}
              {salt && "Toplam"}
            </td>
            <td className={cn("sayi px-3 py-2 text-right", mod === "YUZDE" && Math.abs(yuzdeToplam - 100) > 0.001 && "text-unity")}>
              {mod === "YUZDE" ? `%${sayi(yuzdeToplam, 4)}` : `${sayi(toplam, 4)} g`}
            </td>
            <td className="sayi px-3 py-2 text-right text-tas-500">{mod === "YUZDE" ? `${sayi(toplam, 4)} g` : toplam > 0 ? "%100" : "–"}</td>
            <td className="sayi px-3 py-2 text-right">{sayi(kg(toplam), 2)}</td>
            {!salt && <td />}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// Fire payi: isteğe bagli; isaretlenmezse hesaba girmez
export function FireAlani({ fire, setFire }: { fire: string | null; setFire: (f: string | null) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-tas-200 px-3 py-2">
      <label className="flex cursor-pointer items-center gap-2 text-sm text-murekkep">
        <input type="checkbox" className="h-4 w-4 accent-unity" checked={fire !== null} onChange={(e) => setFire(e.target.checked ? "" : null)} />
        Fire payı eklensin
        <SoruIsareti metin="İsteğe bağlı. İşaretlerseniz hammadde ihtiyacı bu oranda fazla hesaplanır (ör. %3: 100 kg yerine 103 kg). Miktar dengesini (beklenen metre) değiştirmez." />
      </label>
      {fire !== null && (
        <span className="flex items-center gap-1 text-sm">
          %
          <input className={cn(girdi, "h-9 w-20 text-right")} inputMode="decimal" autoFocus value={fire} onChange={(e) => setFire(e.target.value)} placeholder="3" />
        </span>
      )}
    </div>
  );
}

// Iki recete ayni mi (gram, hammadde ve fire)
export function ayniRecete(a: { malzemeId: string; gram: number }[], b: { malzemeId: string; gram: number }[], fireA: number | null, fireB: number | null) {
  if ((fireA || 0) !== (fireB || 0) || a.length !== b.length) return false;
  return a.every((x) => b.some((y) => y.malzemeId === x.malzemeId && Math.abs(y.gram - x.gram) < 0.00005));
}
