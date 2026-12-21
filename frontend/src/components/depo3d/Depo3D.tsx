// Depo Gorunumu sayfasinin 3D plani: depoSahne.ts'i React'e baglar (kamera dugmeleri, etiketler, otomatik tur, tam ekran).
// Sayfa bu dosyayi lazy() ile yukler; three.js yalnizca Depo Gorunumu acilinca iner, diger sayfalar etkilenmez.
import { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, RotateCw, Tag } from "lucide-react";
import { cn } from "@/lib/utils";
import { depoSahnesiKur, type DepoKamera, type DepoSahnesi, type SahneParca } from "./depoSahne";

const KAMERALAR: [DepoKamera, string][] = [
  ["genel", "Genel"],
  ["ustten", "Üstten"],
  ["giris", "Mal kabul kapısından"],
  ["koridor", "Raf koridoru"],
];

const dugme =
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#141519]/75 px-3 py-1.5 text-xs font-semibold text-[#e9edf2] backdrop-blur transition hover:bg-[#282a30]/90";
const aktif = "border-[#ff7b80] bg-unity text-white hover:bg-unity-koyu";

export default function Depo3D({
  parcalar,
  tanimliRaflar,
  secili,
  onSec,
  vurgu,
}: {
  parcalar: SahneParca[];
  tanimliRaflar: string[];
  secili: string | null;
  onSec: (id: string | null) => void;
  vurgu: string[];
}) {
  const cerceve = useRef<HTMLDivElement>(null);
  const kap = useRef<HTMLDivElement>(null);
  const sahne = useRef<DepoSahnesi | null>(null);
  const onSecRef = useRef(onSec);
  onSecRef.current = onSec;
  const son = useRef({ parcalar, tanimliRaflar, secili, vurgu });
  son.current = { parcalar, tanimliRaflar, secili, vurgu };

  const [hata, setHata] = useState<string | null>(null);
  const [kamera, setKamera] = useState<DepoKamera>("genel");
  const [etiket, setEtiket] = useState(true);
  const [tur, setTur] = useState(false);
  const [tam, setTam] = useState(false);

  // Sahne bir kez kurulur, sayfadan cikinca tamamen yok edilir
  useEffect(() => {
    if (!kap.current) return;
    let s: DepoSahnesi;
    try {
      s = depoSahnesiKur(kap.current, { secince: (id) => onSecRef.current(id) });
    } catch {
      setHata("Bu tarayıcıda 3D çizim açılamadı (WebGL kapalı olabilir). Aşağıdaki listeler yine de çalışır.");
      return;
    }
    sahne.current = s;
    s.veriGuncelle(son.current.parcalar, son.current.tanimliRaflar);
    s.vurgula(son.current.vurgu);
    if (son.current.secili) s.sec(son.current.secili);
    return () => {
      s.yokEt();
      sahne.current = null;
    };
  }, []);

  useEffect(() => {
    sahne.current?.veriGuncelle(parcalar, tanimliRaflar);
  }, [parcalar, tanimliRaflar]);
  useEffect(() => {
    sahne.current?.sec(secili);
  }, [secili]);
  useEffect(() => {
    sahne.current?.vurgula(vurgu);
  }, [vurgu]);
  useEffect(() => {
    const f = () => setTam(document.fullscreenElement === cerceve.current);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);

  const tamEkran = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else cerceve.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <div
      ref={cerceve}
      className={cn(
        "relative overflow-hidden border border-gece-2 bg-[#0e0f12]",
        tam ? "h-screen w-screen" : "h-[calc(100vh-320px)] min-h-[500px] rounded-xl shadow-[0_18px_40px_rgba(21,19,20,0.18)]",
      )}
    >
      <div ref={kap} className="h-full w-full" />
      {hata && <div className="absolute inset-0 grid place-items-center px-8 text-center text-sm text-white/70">{hata}</div>}

      <div className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-152px)] items-center gap-1.5 overflow-x-auto [scrollbar-width:none] sm:max-w-[calc(100%-330px)] sm:flex-wrap sm:overflow-visible">
        <span className="mr-1 hidden font-display text-[11px] font-bold uppercase tracking-[0.16em] text-white/50 sm:inline">Kamera</span>
        {KAMERALAR.map(([k, ad]) => (
          <button
            key={k}
            type="button"
            className={cn(dugme, kamera === k && aktif)}
            onClick={() => {
              setKamera(k);
              sahne.current?.kamera(k);
            }}
          >
            {ad}
          </button>
        ))}
      </div>

      <div className="absolute right-3 top-3 z-10 flex gap-1.5">
        <button
          type="button"
          title="Raf ve alan etiketleri"
          className={cn(dugme, etiket && aktif)}
          onClick={() => {
            sahne.current?.etiketler(!etiket);
            setEtiket(!etiket);
          }}
        >
          <Tag className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Etiketler</span>
        </button>
        <button
          type="button"
          title="Deponun etrafında yavaşça dön"
          className={cn(dugme, tur && aktif)}
          onClick={() => {
            sahne.current?.otomatikTur(!tur);
            setTur(!tur);
          }}
        >
          <RotateCw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Otomatik tur</span>
        </button>
        <button type="button" title="Tam ekran" className={dugme} onClick={tamEkran}>
          {tam ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{tam ? "Küçült" : "Tam ekran"}</span>
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3.5 z-10 font-display text-[13px] font-bold italic tracking-[0.12em] text-white/50">
        <span className="text-unity">/</span> UNITY · DEPO · ÖRNEK YERLEŞİM
      </div>
      <div className="pointer-events-none absolute bottom-3 right-3.5 z-10 hidden text-[11px] text-white/55 md:block">
        Sürükle: döndür · Sağ tık / iki parmak: kaydır · Tekerlek: yakınlaş · Tıkla: rafın içindekiler
      </div>
    </div>
  );
}
