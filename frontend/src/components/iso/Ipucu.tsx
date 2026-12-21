// Uzerine gelince (ya da dokununca / klavyeyle odaklaninca) acilan aciklama balonu.
// Aciklamalar sayfada surekli durmaz; isteyen "?" isaretinin ya da altı noktali yazinin uzerine gelir.
// Balon sayfanin en ustune (body) cizilir: tablo / pencere kenarinda kesilmez.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CircleHelp } from "lucide-react";
import { cn } from "@/lib/utils";

type Konum = { x: number; y: number; alta: boolean };

export function Ipucu({ metin, children, className }: { metin?: ReactNode; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [konum, setKonum] = useState<Konum | null>(null);
  const ac = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const alta = r.top < 140; // ustte yer yoksa alta ac
    setKonum({ x: Math.min(Math.max(r.left + r.width / 2, 170), window.innerWidth - 170), y: alta ? r.bottom + 8 : r.top - 8, alta });
  };
  const kapat = () => setKonum(null);
  // Kaydirinca balon yerinde asili kalmasin
  useEffect(() => {
    if (!konum) return;
    window.addEventListener("scroll", kapat, true);
    return () => window.removeEventListener("scroll", kapat, true);
  }, [konum]);
  if (!metin) return <>{children}</>;
  return (
    <span
      ref={ref}
      tabIndex={0}
      onMouseEnter={ac}
      onMouseLeave={kapat}
      onFocus={ac}
      onBlur={kapat}
      onClick={(e) => {
        // Dokunmatik ekran: dokununca ac / kapat (etiket icindeyse kutuya odaklanmasin)
        e.preventDefault();
        e.stopPropagation();
        konum ? kapat() : ac();
      }}
      className={cn("inline-flex cursor-help items-center outline-none", className)}
    >
      {children}
      {konum &&
        createPortal(
          <span
            role="tooltip"
            style={{ left: konum.x, top: konum.y, transform: `translate(-50%, ${konum.alta ? "0" : "-100%"})` }}
            className="pointer-events-none fixed z-[100] w-max max-w-[320px] whitespace-normal rounded-lg bg-murekkep px-3 py-2 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-white shadow-lg"
          >
            {metin}
          </span>,
          document.body,
        )}
    </span>
  );
}

// Basligin / etiketin yaninda kucuk "?" isareti; uzerine gelince aciklama
export function SoruIsareti({ metin, className }: { metin?: ReactNode; className?: string }) {
  if (!metin) return null;
  return (
    <Ipucu metin={metin} className={cn("ml-1 align-middle", className)}>
      <CircleHelp className="h-3.5 w-3.5 text-tas-400 transition hover:text-unity" aria-label="Açıklama" />
    </Ipucu>
  );
}

// Altı noktali yazi: degerin anlami uzerine gelince gorunur (ornek: "Süreye göre")
export function AciklamaliYazi({ metin, children }: { metin?: ReactNode; children: ReactNode }) {
  if (!metin) return <>{children}</>;
  return (
    <Ipucu metin={metin}>
      <span className="underline decoration-tas-300 decoration-dotted underline-offset-4">{children}</span>
    </Ipucu>
  );
}
