// Alan sayfasi (Paket 2): menudeki her is alani tek sayfadir, icinde sekmeler (Depo, Uretim, Kalite, Raporlar, Ayarlar).
// Secili sekme adrese yazilir (/uretim?sekme=is-emirleri): baglanti paylasilabilir, geri tusu calisir.
// Sekmenin icindeki eski sayfa kendi buyuk basligini cizmez (SekmeIcinde); yalnizca basligin yanindaki
// araclari (tarih secimi gibi) ince bir satirda gosterir. Ikinci seviye sekmeler hap (pill) gorunumune gecer.
import type { ReactNode } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { PageHeader } from "@/components/iso/PageHeader";
import { alanSekmeleri } from "@/lib/menu";
import { useOturum } from "@/lib/oturum";
import { cn } from "@/lib/utils";
import { SekmeBaglami } from "./sekmeBaglami";

export type AlanIcerigi = {
  k: string;
  icerik: () => ReactNode;
  sayi?: number; // sekme adinin yaninda bekleyen is sayisi
  dolgu?: boolean; // icerik kendi kenar boslugunu vermiyorsa (yeni bilesenler) true
};

export function AlanSayfasi({
  yol,
  baslik,
  aciklama,
  icerikler,
}: {
  yol: string;
  baslik: string;
  aciklama: string;
  icerikler: AlanIcerigi[];
}) {
  const o = useOturum();
  const nav = useNavigate();
  const s = useSearch({ strict: false }) as { sekme?: string };
  const sekmeler = alanSekmeleri(o?.kullanici.roller || [], yol)
    .map((x) => ({ ...x, ...icerikler.find((i) => i.k === x.k)! }))
    .filter((x) => x.icerik);
  const aktif = sekmeler.find((x) => x.k === s.sekme) ?? sekmeler[0];

  return (
    <div>
      <PageHeader eyebrow={baslik} title={baslik} description={aciklama} />
      {sekmeler.length > 1 && (
        <div className="px-8 pt-5">
          <div className="flex flex-wrap gap-1 border-b border-tas-200">
            {sekmeler.map((x) => (
              <button
                key={x.k}
                type="button"
                onClick={() => nav({ to: yol as any, search: { sekme: x.k } as any })}
                className={cn(
                  "-mb-px flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold transition",
                  aktif?.k === x.k ? "border-unity text-murekkep" : "border-transparent text-tas-500 hover:text-murekkep",
                )}
              >
                {x.ad}
                {!!x.sayi && <span className="rounded-full bg-unity px-1.5 text-[10px] font-bold text-white">{x.sayi}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      {aktif && (
        <SekmeBaglami.Provider value={true}>
          <div key={aktif.k} className={cn("animate-belir", aktif.dolgu && "p-8 pt-6")}>
            {aktif.icerik()}
          </div>
        </SekmeBaglami.Provider>
      )}
    </div>
  );
}
