// Uretim (Paket 2): makineler, is emirleri, toplar ve kesim tek sayfada.
// Sekmeler eski sayfalardir: Makineler (/makineler), Uretim Emri (/tablo/uretim-emri), Uretim Lot (/tablo/uretim-lot).
import { createFileRoute } from "@tanstack/react-router";
import { AlanSayfasi } from "@/components/iso/AlanSayfasi";
import { Makineler } from "./_panel.makineler";
import { UretimEmri } from "./_panel.uretim-emri";
import { UretimLot } from "./_panel.uretim-lot";

export const Route = createFileRoute("/_panel/uretim")({ component: Uretim });

function Uretim() {
  return (
    <AlanSayfasi
      yol="/uretim"
      baslik="Üretim"
      aciklama="Makinelerin durumu, iş emirleri, makineden çıkan toplar ve kesim."
      icerikler={[
        { k: "makineler", icerik: () => <Makineler /> },
        { k: "is-emirleri", icerik: () => <UretimEmri /> },
        { k: "toplar", icerik: () => <UretimLot /> },
      ]}
    />
  );
}
