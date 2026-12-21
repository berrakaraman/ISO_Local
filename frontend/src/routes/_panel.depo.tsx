// Depo (Depo Paket 1, 18 Aralik 2026; Paket 2'de ortak alan sayfasina gecti): depoyla ilgili her sey tek sayfada, dort sekme.
//   Gorunum    : 3D depo, hangi parca nerede, onay bekleyenler, hammadde stogu (components/depo/Gorunum.tsx)
//   Mal kabul  : gelen teslimatlar (palet / paket), giris kontrolu onayi, etiketler (routes/_panel.hammadde.tsx)
//   Hareketler : is emri hazirligi, hattan iade, rafa yerlestir, yeniden kesim, hurda, etiket (components/depo/Hareketler.tsx)
//   Belgeler   : fatura, irsaliye, analiz sertifikasi (components/depo/Belgeler.tsx)
// Sekme adrese yazilir (/depo?sekme=mal-kabul): baglanti paylasilabilir, geri tusu calisir.
// Eski adresler (/tablo/hammadde, /depo-gorunumu) buraya yonlenir.
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlanSayfasi } from "@/components/iso/AlanSayfasi";
import { DepoGorunumu } from "@/components/depo/Gorunum";
import { DepoHareketleri, type HareketSekme } from "@/components/depo/Hareketler";
import { DepoBelgeleri, LotBelgePenceresi } from "@/components/depo/Belgeler";
import { MalKabulListesi } from "./_panel.hammadde";
import { api } from "@/lib/api";
import { rolVar, useOturum } from "@/lib/oturum";

export const Route = createFileRoute("/_panel/depo")({ component: Depo });

type Arama = { sekme?: string; ac?: string; islem?: HareketSekme };

function Depo() {
  const s = Route.useSearch() as Arama;
  const nav = useNavigate();
  const o = useOturum();
  const [belgeLot, setBelgeLot] = useState<string | null>(null);

  // Sekme adinin yaninda bekleyen is sayisi (yalnizca isi yapacak kisiye)
  const durum = useQuery({ queryKey: ["depo", "durum"], queryFn: () => api<any>("/depo/durum"), refetchInterval: 30_000, enabled: rolVar(o, "KALITE") });
  const hazirlik = useQuery({ queryKey: ["depo", "hazirlik"], queryFn: () => api<any>("/depo/hazirlik"), refetchInterval: 30_000, enabled: rolVar(o, "DEPO", "SEF") });

  return (
    <>
      <AlanSayfasi
        yol="/depo"
        baslik="Depo"
        aciklama="Gelen mal, raflar, üretime hazırlık ve belgeler tek yerde."
        icerikler={[
          { k: "gorunum", dolgu: true, icerik: () => <DepoGorunumu belgeAc={setBelgeLot} /> },
          { k: "mal-kabul", dolgu: true, sayi: durum.data?.ozet?.bekleyenLot, icerik: () => <MalKabulListesi ac={s.ac} /> },
          {
            k: "hareketler",
            dolgu: true,
            sayi: hazirlik.data?.isler?.filter((x: any) => !x.hazir).length,
            icerik: () => <DepoHareketleri sekme={s.islem} sec={(islem) => nav({ to: "/depo" as any, search: { sekme: "hareketler", islem } as any })} />,
          },
          { k: "belgeler", dolgu: true, icerik: () => <DepoBelgeleri /> },
        ]}
      />
      {belgeLot && <LotBelgePenceresi lotNo={belgeLot} kapat={() => setBelgeLot(null)} />}
    </>
  );
}
