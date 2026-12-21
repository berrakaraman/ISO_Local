// Raporlar (Paket 2): performans gostergeleri ve uretim ozeti. Kayit girilmez, yalnizca okunur.
import { createFileRoute } from "@tanstack/react-router";
import { AlanSayfasi } from "@/components/iso/AlanSayfasi";
import { KpiPaneli } from "./_panel.kpi";
import { UretimOzeti } from "./_panel.yonetim-paneli";

export const Route = createFileRoute("/_panel/raporlar")({ component: Raporlar });

function Raporlar() {
  return (
    <AlanSayfasi
      yol="/raporlar"
      baslik="Raporlar"
      aciklama="Kalite hedefleri ve üretimin dökümü. Her sayı kayıtlardan hesaplanır."
      icerikler={[
        { k: "performans", icerik: () => <KpiPaneli /> },
        { k: "uretim-ozeti", icerik: () => <UretimOzeti /> },
      ]}
    />
  );
}
