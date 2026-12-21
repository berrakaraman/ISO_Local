// Kalite (Paket 2): karantina, son kontrol, geri cagirma ve KYS kayitlari tek sayfada.
// Kalitenin bekleyen isleri "Bugun" sayfasindadir (burada ayrica sekme yok).
import { createFileRoute } from "@tanstack/react-router";
import { AlanSayfasi } from "@/components/iso/AlanSayfasi";
import { KarantinaRed } from "./_panel.karantina-red";
import { KaliteKontrol } from "./_panel.kalite-kontrol";
import { GeriCagirma } from "./_panel.geri-cagirma";
import { Kys } from "./_panel.kys";

export const Route = createFileRoute("/_panel/kalite")({ component: Kalite });

function Kalite() {
  return (
    <AlanSayfasi
      yol="/kalite"
      baslik="Kalite"
      aciklama="Karantina kararları, ölçüm ve son kontrol kayıtları, geri çağırma ve kalite sistemi kayıtları."
      icerikler={[
        { k: "karantina", icerik: () => <KarantinaRed /> },
        { k: "son-kontrol", icerik: () => <KaliteKontrol /> },
        { k: "geri-cagirma", icerik: () => <GeriCagirma /> },
        { k: "kys", icerik: () => <Kys /> },
      ]}
    />
  );
}
