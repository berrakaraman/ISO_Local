// Ayarlar (Paket 2): tanimlar, kullanicilar, firma ayarlari ve yardim (surec akislari).
// Kullanicilar ve firma ayarlari eskiden Tanimlar'in icindeydi; icerikleri ayni, yalnizca kendi sekmelerine tasindi.
import { createFileRoute } from "@tanstack/react-router";
import { AlanSayfasi } from "@/components/iso/AlanSayfasi";
import { TanimlarSayfasi } from "./_panel.tanimlar";
import { Surec } from "./_panel.surec";

export const Route = createFileRoute("/_panel/ayarlar")({ component: Ayarlar });

function Ayarlar() {
  return (
    <AlanSayfasi
      yol="/ayarlar"
      baslik="Ayarlar"
      aciklama="Seçim listeleri, kullanıcılar, firma kuralları ve kim hangi adımı nasıl yapar."
      icerikler={[
        { k: "tanimlar", icerik: () => <TanimlarSayfasi /> },
        { k: "kullanicilar", icerik: () => <TanimlarSayfasi bolum="kullanicilar" /> },
        { k: "firma", icerik: () => <TanimlarSayfasi bolum="firma" /> },
        { k: "yardim", icerik: () => <Surec /> },
      ]}
    />
  );
}
