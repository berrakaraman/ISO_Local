// Tanimlar -> Terminaller (yalnizca yonetici): el terminali cihazlari, anahtarlari, rol eslesmesi, PIN ve
// makine dogrulama ayari, uzaktan yazilim guncelleme (TerminalYazilim.tsx), baglanti yokken okutulup reddedilen
// ("sorunlu") okutmalar.
// Terminal yazilimi yalnizca dort rol tanir (OPERATOR, DEPO, SEF, ADMIN). Bizim rollerimizin terminalde
// hangisini acacagi burada secilir; rol adlarimiz degisse de terminale dokunmak gerekmez.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Ban, Check, CheckCheck, Copy, Loader2, Plus, ScanBarcode, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Barkod128 } from "@/components/barkod/Etiket";
import { Alan, Bolum, PencereBasligi, girdi } from "@/components/iso/FormParcalari";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api, hataMesaji } from "@/lib/api";
import { ROL_ADLARI, type Rol } from "@/lib/oturum";
import { tarihSaat, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";
import { TerminalYazilim } from "./TerminalYazilim";

type Cihaz = {
  id: string;
  ad: string;
  anahtarOnek: string;
  cihazKimligi: string | null;
  yazilim: string | null;
  aktif: boolean;
  sonGorulme: string | null;
  olusturmaZamani: string;
  iptalZamani: string | null;
  acikOturum: string | null;
};
type Durum = {
  cihazlar: Cihaz[];
  roller: Rol[];
  terminalRolleri: string[];
  eslesme: Record<string, string[]>;
  pinZorunlu: boolean;
  makineZorunlu: boolean;
  varsayilan: boolean;
};
type Sorun = {
  id: string;
  olayZamani: string | null;
  kayitZamani: string;
  isEmriNo: string | null;
  barkod: string | null;
  baslik: string;
  satirlar: string[];
  goruldu: boolean;
  gorulmeZamani: string | null;
  cihaz: string | null;
  personel: string | null;
  goren: string | null;
};

const TERMINAL_ROL_ADI: Record<string, string> = {
  OPERATOR: "Üretim (operatör)",
  DEPO: "Depo",
  SEF: "Şef",
  ADMIN: "Yönetici",
};

const cevrimici = (s: string | null) => !!s && Date.now() - new Date(s).getTime() < 3 * 60 * 1000;

export function Terminaller({ yonetici = true }: { yonetici?: boolean }) {
  // Uretim sefi: yalnizca sorunlu okutmalar (cihaz anahtarlari ve yetkiler yoneticide)
  if (!yonetici) return <Sorunlar />;
  return <TerminalYonetimi />;
}

function TerminalYonetimi() {
  const durum = useQuery({ queryKey: ["tanimlar", "terminal"], queryFn: () => api<Durum>("/tanimlar/terminal"), refetchInterval: 30_000 });
  if (durum.isLoading) return <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-tas-400" />;
  if (durum.isError || !durum.data) return <p className="text-sm text-unity">{hataMesaji(durum.error, "Terminal bilgileri yüklenemedi.")}</p>;
  return (
    <div className="space-y-6">
      <Cihazlar cihazlar={durum.data.cihazlar} />
      <TerminalYazilim />
      <Sorunlar />
      <Yetkiler d={durum.data} key={JSON.stringify([durum.data.eslesme, durum.data.pinZorunlu, durum.data.makineZorunlu])} />
    </div>
  );
}

function Cihazlar({ cihazlar }: { cihazlar: Cihaz[] }) {
  const [yeni, setYeni] = useState(false);
  const [iptal, setIptal] = useState<Cihaz | null>(null);
  const [test, setTest] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl border border-tas-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-tas-200 p-4">
        <div>
          <h2 className="font-display text-2xl font-bold italic text-murekkep">El terminalleri</h2>
          <p className="text-xs text-tas-400">
            Her terminalin kendi anahtarı vardır. Terminal kaybolursa yalnızca onun anahtarı iptal edilir; diğerleri çalışmaya devam eder.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setTest(true)} className="h-10 gap-2 font-semibold">
            <ScanBarcode className="h-4 w-4" /> Test barkodları
          </Button>
          <Button onClick={() => setYeni(true)} className="h-10 gap-2 bg-unity font-semibold hover:bg-unity-koyu">
            <Plus className="h-4 w-4" /> Yeni terminal
          </Button>
        </div>
      </div>
      {cihazlar.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-tas-400">Henüz terminal eklenmedi.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-tas-200 bg-tas-50 text-left text-[11px] font-bold uppercase tracking-wider text-tas-500">
              <th className="px-4 py-3">Ad</th>
              <th className="px-4 py-3">Cihaz kimliği / yazılım</th>
              <th className="px-4 py-3">Son görülme</th>
              <th className="px-4 py-3">Açık oturum</th>
              <th className="px-4 py-3">Durum</th>
              <th className="px-4 py-3 text-right">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-tas-100">
            {cihazlar.map((c) => (
              <tr key={c.id} className={cn("hover:bg-tas-50", !c.aktif && "text-tas-400")}>
                <td className="px-4 py-3">
                  <div className={cn("font-mono font-semibold", c.aktif ? "text-murekkep" : "line-through")}>{c.ad}</div>
                  <div className="font-mono text-[11px] text-tas-400">{c.anahtarOnek}…</div>
                </td>
                <td className="px-4 py-3 font-mono text-xs">
                  {c.cihazKimligi || "—"}
                  {c.yazilim && <div className="text-[11px] text-tas-400">{c.yazilim}</div>}
                </td>
                <td className="px-4 py-3 text-xs">
                  {c.sonGorulme ? (
                    <span className="flex items-center gap-1.5">
                      <span className={cn("h-2 w-2 rounded-full", c.aktif && cevrimici(c.sonGorulme) ? "bg-uygun" : "bg-tas-300")} />
                      {tarihSaat(c.sonGorulme)}
                    </span>
                  ) : (
                    <span className="text-tas-400">Hiç bağlanmadı</span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs">{c.acikOturum ? tr(c.acikOturum) : "—"}</td>
                <td className="px-4 py-3">
                  {c.aktif ? (
                    <span className="rounded-full bg-uygun-acik px-2.5 py-0.5 text-xs font-semibold text-uygun">Aktif</span>
                  ) : (
                    <span className="rounded-full bg-tas-200 px-2.5 py-0.5 text-xs font-semibold text-tas-600">İptal · {tarihSaat(c.iptalZamani)}</span>
                  )}
                </td>
                <td className="px-4 py-2 text-right">
                  {c.aktif && (
                    <button onClick={() => setIptal(c)} className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-semibold text-tas-500 hover:bg-unity-acik hover:text-unity">
                      <Ban className="h-3.5 w-3.5" /> Anahtarı iptal et
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {yeni && <YeniTerminal kapat={() => setYeni(false)} />}
      {iptal && <IptalPenceresi cihaz={iptal} kapat={() => setIptal(null)} />}
      {test && <TestBarkodlari kapat={() => setTest(false)} />}
    </div>
  );
}

function Kopyala({ metin }: { metin: string }) {
  const [oldu, setOldu] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(metin);
          setOldu(true);
          setTimeout(() => setOldu(false), 1500);
        } catch {
          toast.error("Kopyalanamadı, elle seçip kopyalayın.");
        }
      }}
      className="flex shrink-0 items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] text-white hover:bg-white/20"
    >
      {oldu ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} {oldu ? "Kopyalandı" : "Kopyala"}
    </button>
  );
}

function YeniTerminal({ kapat }: { kapat: () => void }) {
  const qc = useQueryClient();
  const [ad, setAd] = useState("");
  const [sonuc, setSonuc] = useState<{ ad: string; anahtar: string } | null>(null);
  const m = useMutation({
    mutationFn: () => api<{ ad: string; anahtar: string }>("/tanimlar/terminal/cihazlar", { govde: { ad: ad.trim().toUpperCase() } }),
    onSuccess: (r) => {
      setSonuc(r);
      qc.invalidateQueries({ queryKey: ["tanimlar", "terminal"] });
    },
    onError: (e) => toast.error(hataMesaji(e, "Terminal eklenemedi.")),
  });
  const sunucu = `${location.protocol}//${location.host}`;
  const gecerli = /^[A-Za-z0-9-]{2,20}$/.test(ad.trim());
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-w-xl p-0">
        <PencereBasligi ust="Tanımlar · Terminaller" baslik={sonuc ? sonuc.ad : "Yeni terminal"} mono={!!sonuc} />
        {!sonuc ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (gecerli) m.mutate();
            }}
            className="space-y-4 px-6 pb-6"
          >
            <Alan etiket="Terminal adı" ipucu="Harf, rakam ve tire. Örnek: ET-01. Terminalin üstüne de bu ad yazılabilir.">
              <input className={cn(girdi, "font-mono uppercase")} value={ad} onChange={(e) => setAd(e.target.value)} placeholder="ET-01" autoFocus />
            </Alan>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={kapat}>
                Vazgeç
              </Button>
              <Button type="submit" disabled={!gecerli || m.isPending} className="bg-unity hover:bg-unity-koyu">
                {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Anahtar oluştur
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4 px-6 pb-6">
            <p className="rounded-lg border border-dikkat/30 bg-dikkat-acik px-3 py-2 text-xs text-murekkep">
              <b>Bu anahtar yalnızca şimdi gösterilir.</b> Pencereyi kapatınca bir daha görülemez; kaybolursa iptal edip yeni terminal ekleyin.
            </p>
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-tas-500">
                <Smartphone className="h-3.5 w-3.5" /> Terminalde yazılacak komutlar
              </div>
              {[`ayar erp ${sunucu}`, `ayar token ${sonuc.anahtar}`].map((satir) => (
                <div key={satir} className="mb-2 flex items-center gap-2 rounded-lg bg-gece px-3 py-2">
                  <code className="min-w-0 flex-1 break-all font-mono text-[12px] text-white/85">{satir}</code>
                  <Kopyala metin={satir} />
                </div>
              ))}
              <p className="text-[11px] text-tas-400">Komutlar Akın'ın "Sunucu Entegrasyon Şablonu"ndaki kabul testi adımlarıdır.</p>
            </div>
            <div className="flex justify-end">
              <Button onClick={kapat} className="bg-murekkep hover:bg-unity">
                Anahtarı kaydettim, kapat
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function IptalPenceresi({ cihaz, kapat }: { cihaz: Cihaz; kapat: () => void }) {
  const qc = useQueryClient();
  const [gerekce, setGerekce] = useState("");
  const m = useMutation({
    mutationFn: () => api(`/tanimlar/terminal/cihazlar/${cihaz.id}/iptal`, { govde: { gerekce: gerekce.trim() } }),
    onSuccess: () => {
      toast.success(`${cihaz.ad} anahtarı iptal edildi.`);
      qc.invalidateQueries({ queryKey: ["tanimlar", "terminal"] });
      kapat();
    },
    onError: (e) => toast.error(hataMesaji(e, "İptal edilemedi.")),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-w-md p-0">
        <PencereBasligi ust="Tanımlar · Terminaller" baslik={`${cihaz.ad} anahtarını iptal et`} />
        <div className="space-y-4 px-6 pb-6">
          <p className="text-sm text-tas-600">
            Terminal o andan itibaren sunucuya bağlanamaz, açık oturumu kapanır. Geri alınamaz: terminali yeniden kullanmak için yeni bir anahtar oluşturulur.
          </p>
          <Alan etiket="Gerekçe" ipucu="Örnek: cihaz kayboldu, cihaz değişti">
            <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} autoFocus />
          </Alan>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={kapat}>
              Vazgeç
            </Button>
            <Button onClick={() => m.mutate()} disabled={gerekce.trim().length < 3 || m.isPending} className="bg-unity hover:bg-unity-koyu">
              {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />} İptal et
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Yetkiler({ d }: { d: Durum }) {
  const qc = useQueryClient();
  const [eslesme, setEslesme] = useState<Record<string, string[]>>(() => Object.fromEntries(d.roller.map((r) => [r, d.eslesme[r] || []])));
  const [pin, setPin] = useState(d.pinZorunlu);
  const [makine, setMakine] = useState(d.makineZorunlu);
  const [gerekce, setGerekce] = useState("");
  const degisti =
    JSON.stringify(eslesme) !== JSON.stringify(Object.fromEntries(d.roller.map((r) => [r, d.eslesme[r] || []]))) || pin !== d.pinZorunlu || makine !== d.makineZorunlu;
  const kaydet = useMutation({
    mutationFn: () =>
      api("/tanimlar/terminal/ayar", { yontem: "PATCH", govde: { eslesme, pinZorunlu: pin, makineZorunlu: makine, gerekce: gerekce.trim() || undefined } }),
    onSuccess: () => {
      toast.success("Terminal ayarları kaydedildi. Yetkiler bir sonraki girişte, makine kuralı hemen geçerli olur.");
      setGerekce("");
      qc.invalidateQueries({ queryKey: ["tanimlar", "terminal"] });
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaydedilemedi.")),
  });
  const degistir = (rol: string, tr_: string) =>
    setEslesme((x) => {
      const liste = x[rol] || [];
      return { ...x, [rol]: liste.includes(tr_) ? liste.filter((y) => y !== tr_) : d.terminalRolleri.filter((y) => y === tr_ || liste.includes(y)) };
    });

  return (
    <Bolum
      baslik="Terminal yetkileri ve ayarlar"
      sag={d.varsayilan ? <span className="text-xs text-tas-400">Henüz kaydedilmedi, varsayılan eşleşme kullanılıyor</span> : undefined}
    >
      <p className="mb-3 text-xs text-tas-500">
        Terminal yazılımı yalnızca dört rol tanır. Her rolümüzün terminalde hangi menüleri açacağını buradan seçin. Rol eklerseniz ya da
        değiştirirseniz yalnızca bu tabloyu güncellemeniz yeterli; terminale dokunmak gerekmez. Hiçbiri seçili olmayan rol terminale giremez.
      </p>
      <div className="overflow-x-auto rounded-lg border border-tas-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-tas-200 bg-tas-50 text-left text-[11px] font-bold uppercase tracking-wider text-tas-500">
              <th className="px-4 py-2.5">Bizim rol</th>
              {d.terminalRolleri.map((t) => (
                <th key={t} className="px-3 py-2.5 text-center">
                  {TERMINAL_ROL_ADI[t] || t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-tas-100">
            {d.roller.map((r) => (
              <tr key={r} className="hover:bg-tas-50">
                <td className="px-4 py-2 font-semibold text-murekkep">{ROL_ADLARI[r] || r}</td>
                {d.terminalRolleri.map((t) => (
                  <td key={t} className="px-3 py-2 text-center">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--color-unity)]" checked={(eslesme[r] || []).includes(t)} onChange={() => degistir(r, t)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="mt-4 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5" checked={pin} onChange={(e) => setPin(e.target.checked)} />
        <span>
          Terminal girişinde kartla birlikte PIN sor
          <span className="block text-[11px] text-tas-400">
            Terminal yazılımı şu an yalnızca kart gönderiyor. PIN desteği eklenmeden bunu açarsanız kimse terminale giremez (Akın'a sorulacak).
          </span>
        </span>
      </label>
      <label className="mt-3 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5" checked={makine} onChange={(e) => setMakine(e.target.checked)} />
        <span>
          Terminalden başlatmadan önce makine etiketi okutulsun
          <span className="block text-[11px] text-tas-400">
            Açıkken operatör işi başlatmadan önce makinenin etiketini okutur; yanlış makine okutulursa terminal uyarır. Web ekranından başlatma
            bu ayardan etkilenmez.
          </span>
        </span>
      </label>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1">
          <Alan etiket="Değişiklik gerekçesi (isteğe bağlı)">
            <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} />
          </Alan>
        </div>
        <Button onClick={() => kaydet.mutate()} disabled={!degisti || kaydet.isPending} className="bg-unity font-semibold hover:bg-unity-koyu">
          {kaydet.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Kaydet
        </Button>
      </div>
    </Bolum>
  );
}

// Baglanti yokken okutulup sonradan gelen ve kurala uymayan okutmalar: kayit YAZILMADI, sef bakip gerekeni yapar.
function Sorunlar() {
  const qc = useQueryClient();
  const [tumu, setTumu] = useState(false);
  const q = useQuery({
    queryKey: ["tanimlar", "terminal", "sorunlar", tumu],
    queryFn: () => api<{ gorulmemis: number; kayitlar: Sorun[] }>(`/tanimlar/terminal/sorunlar${tumu ? "?tumu=1" : ""}`),
    refetchInterval: 60_000,
  });
  const gor = useMutation({
    mutationFn: (id: string) => api(`/tanimlar/terminal/sorunlar/${id}/goruldu`, { govde: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tanimlar", "terminal", "sorunlar"] }),
    onError: (e) => toast.error(hataMesaji(e, "İşaretlenemedi.")),
  });
  const kayitlar = q.data?.kayitlar || [];
  const sayi = q.data?.gorulmemis || 0;
  return (
    <Bolum
      baslik="Sorunlu okutmalar"
      sag={
        <button onClick={() => setTumu((x) => !x)} className="text-xs font-semibold text-tas-500 hover:text-unity">
          {tumu ? "Yalnızca görülmemişler" : "Görülenleri de göster"}
        </button>
      }
    >
      <p className="mb-3 text-xs text-tas-500">
        Terminal bağlantı yokken okutulan kayıtları saklar, bağlantı gelince gönderir. Sunucu kuralları o an yeniden kontrol eder; kurala uymayan
        okutma <b>kaydedilmez</b> ve buraya düşer (örneğin kalite onayı olmayan bobin). Kontrol edip gerekeni yaptıktan sonra "Gördüm" deyin.
      </p>
      {q.isLoading ? (
        <Loader2 className="mx-auto my-4 h-5 w-5 animate-spin text-tas-400" />
      ) : kayitlar.length === 0 ? (
        <p className="flex items-center gap-2 rounded-lg bg-uygun-acik px-3 py-2.5 text-sm text-uygun">
          <CheckCheck className="h-4 w-4" /> {tumu ? "Hiç sorunlu okutma olmadı." : "Bakılmayı bekleyen sorunlu okutma yok."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-tas-200">
          {!tumu && sayi > 0 && (
            <div className="flex items-center gap-2 border-b border-tas-200 bg-unity-acik px-4 py-2 text-xs font-semibold text-unity">
              <AlertTriangle className="h-3.5 w-3.5" /> {sayi} okutma bakılmayı bekliyor
            </div>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-tas-200 bg-tas-50 text-left text-[11px] font-bold uppercase tracking-wider text-tas-500">
                <th className="px-4 py-2.5">Okutulduğu an</th>
                <th className="px-4 py-2.5">İş emri / barkod</th>
                <th className="px-4 py-2.5">Sonuç</th>
                <th className="px-4 py-2.5">Kim / cihaz</th>
                <th className="px-4 py-2.5 text-right">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-tas-100">
              {kayitlar.map((s) => (
                <tr key={s.id} className={cn("align-top", s.goruldu && "text-tas-400")}>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                    {tarihSaat(s.olayZamani || s.kayitZamani)}
                    <div className="text-[11px] text-tas-400">Geldi: {tarihSaat(s.kayitZamani)}</div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    {s.isEmriNo || "—"}
                    <div className="text-[11px] text-tas-500">{s.barkod || ""}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    <div className="font-semibold text-unity">{s.baslik}</div>
                    {(s.satirlar || []).map((x, i) => (
                      <div key={i} className="text-[11px] text-tas-500">
                        {x}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {s.personel ? tr(s.personel) : "—"}
                    <div className="font-mono text-[11px] text-tas-400">{s.cihaz || ""}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    {s.goruldu ? (
                      <span className="text-[11px]">
                        Görüldü{s.goren ? ` · ${tr(s.goren)}` : ""}
                        <div>{tarihSaat(s.gorulmeZamani)}</div>
                      </span>
                    ) : (
                      <button
                        onClick={() => gor.mutate(s.id)}
                        disabled={gor.isPending}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-tas-200 px-2.5 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity"
                      >
                        <Check className="h-3.5 w-3.5" /> Gördüm
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Bolum>
  );
}

// Terminali denemek icin GERCEK verimizden barkodlar: ekrandan okutulabilir (parlakligi artirin).
type TestBarkod = { barkod: string; ad: string; roller?: string[]; yer?: string };
type TestVerisi = { personel: TestBarkod[]; makineler: TestBarkod[]; hammadde: TestBarkod[]; isEmirleri: TestBarkod[]; raflar: TestBarkod[] };

function TestBarkodlari({ kapat }: { kapat: () => void }) {
  const q = useQuery({ queryKey: ["tanimlar", "terminal", "test-barkodlari"], queryFn: () => api<TestVerisi>("/tanimlar/terminal/test-barkodlari") });
  const gruplar: [string, string, TestBarkod[]][] = q.data
    ? [
        ["Personel kartları", "Oturum açmak için okutun", q.data.personel],
        ["Makineler", "Makine doğrulama adımında okutun", q.data.makineler],
        ["Hammadde bobinleri", "Kabul edilmiş, kullanılabilir bobinler (önce hattakiler)", q.data.hammadde],
        ["Aktif iş emirleri", "", q.data.isEmirleri],
        ["Raflar", "", q.data.raflar],
      ]
    : [];
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto p-0">
        <PencereBasligi
          ust="Tanımlar · Terminaller"
          baslik="Test barkodları"
          aciklama="Sistemdeki gerçek kayıtların barkodları. Terminalle ekrandan okutabilirsiniz; okutmak bir şey değiştirmez, yalnızca terminalin cevabını görürsünüz."
        />
        <div className="space-y-6 px-6 pb-6">
          {q.isLoading && <Loader2 className="mx-auto my-6 h-5 w-5 animate-spin text-tas-400" />}
          {q.isError && <p className="text-sm text-unity">{hataMesaji(q.error, "Barkodlar yüklenemedi.")}</p>}
          <p className="rounded-lg border border-dikkat/30 bg-dikkat-acik px-3 py-2 text-xs text-murekkep">
            Personel kartı barkodu, o kişi adına terminale giriş demektir. Bu pencereyi yalnızca deneme sırasında açık tutun, ekran görüntüsünü paylaşmayın.
          </p>
          {gruplar.map(([baslik, aciklama, liste]) => (
            <section key={baslik}>
              <h3 className="font-display text-lg font-bold italic text-murekkep">{baslik}</h3>
              {aciklama && <p className="mb-2 text-xs text-tas-400">{aciklama}</p>}
              {liste.length === 0 ? (
                <p className="text-xs text-tas-400">Kayıt yok.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {liste.map((b) => (
                    <div key={b.barkod} className="rounded-lg border border-tas-200 bg-white p-3">
                      <Barkod128 deger={b.barkod} yukseklik={56} className="h-14 w-full" />
                      <div className="mt-1.5 font-mono text-sm font-semibold text-murekkep">{b.barkod}</div>
                      <div className="truncate text-xs text-tas-500">
                        {tr(b.ad)}
                        {b.roller?.length ? ` · ${b.roller.map((r) => TERMINAL_ROL_ADI[r] || r).join(", ")}` : ""}
                        {b.yer ? ` · ${b.yer.replace(/^DEPO:/, "").replace(/^HAT:/, "Hat ")}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
