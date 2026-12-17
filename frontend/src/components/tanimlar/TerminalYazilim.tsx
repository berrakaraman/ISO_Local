// Tanimlar -> Terminaller -> Yazilim guncelleme (yalnizca yonetici).
// Ayni akis UNITRACK'teki master guncelleme sayfasiyla: 1) dosyayi rafa yukle, 2) yayina al, 3) terminaller kendisi alir.
// Sunucu paketin icine bakmaz; ESP yazilimi ile ekran dosyalarini terminal kendisi ayirir (Akin'in isi).
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, Loader2, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Alan, PencereBasligi, girdi } from "@/components/iso/FormParcalari";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api, ApiHatasi, hataMesaji } from "@/lib/api";
import { oturumKapat, oturumOku } from "@/lib/oturum";
import { tarihSaat, tr } from "@/lib/sozluk";
import { cn } from "@/lib/utils";

type Olay = {
  id?: string;
  zaman: string;
  sonuc: string;
  neden: string | null;
  parcalar: Record<string, string> | null;
  surum?: string | null;
  eskiSurum?: string | null;
  sureMs?: number | null;
  cihaz?: string;
  kullanici?: string | null;
};
type Paket = {
  id: string;
  surum: string;
  dosyaAdi: string;
  boyut: number;
  sha256: string;
  notlar: string | null;
  yuklemeZamani: string;
  yukleyen: string | null;
  yayinda: boolean;
};
type CihazDurum = {
  id: string;
  ad: string;
  yazilim: string | null;
  ekranYazilim: string | null;
  sonGorulme: string | null;
  acikOturum: number;
  durum: "YAYIN_YOK" | "HEDEF_DISI" | "GUNCEL" | "BEKLIYOR" | "KURULUYOR" | "ERTELENDI" | "BASARISIZ";
  surumUyusmadi: boolean;
  sonOlay: Olay | null;
};
type Veri = {
  paketler: Paket[];
  yayin: { yazilimId: string; surum: string; hedefTumu: boolean; hedefCihazlar: string[]; yayinlayan: string | null; guncelleme: string } | null;
  cihazlar: CihazDurum[];
  olaylar: Olay[];
  enBuyuk: number;
  kosullar: { oturumKapali: boolean; kuyrukBos: boolean; pilEnAz: number };
};

const ANAHTAR = ["tanimlar", "terminal", "yazilim"];

const DURUM: Record<CihazDurum["durum"], { ad: string; renk: string }> = {
  YAYIN_YOK: { ad: "Yayında paket yok", renk: "bg-tas-100 text-tas-500" },
  HEDEF_DISI: { ad: "Bu yayında değil", renk: "bg-tas-100 text-tas-500" },
  GUNCEL: { ad: "Güncel", renk: "bg-uygun-acik text-uygun" },
  BEKLIYOR: { ad: "Sırada (terminal soracak)", renk: "bg-dikkat-acik text-dikkat" },
  KURULUYOR: { ad: "Kuruluyor", renk: "bg-dikkat-acik text-dikkat" },
  ERTELENDI: { ad: "Ertelendi", renk: "bg-dikkat-acik text-dikkat" },
  BASARISIZ: { ad: "Kurulamadı", renk: "bg-unity-acik text-unity" },
};

const SONUC_ADI: Record<string, string> = {
  BASLADI: "İndirmeye başladı",
  TAMAM: "Kurdu, yeniden başlıyor",
  GERI_DONULDU: "Eski sürüme geri döndü",
  HATA: "Hata",
  ERTELENDI: "Terminal erteledi",
  YENIDEN_DENE: "Yönetici: yeniden dene",
};

export const boyutYaz = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(2).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

// Dosya, JSON olarak degil oldugu gibi (application/octet-stream) gonderilir; ilerleme cubugu icin XMLHttpRequest.
function paketYukle(dosya: File, surum: string, notlar: string, ilerleme: (yuzde: number) => void) {
  const token = oturumOku()?.token;
  const q = new URLSearchParams({ surum, dosyaAdi: dosya.name, ...(notlar ? { notlar } : {}) });
  return new Promise<Paket>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", `/api/tanimlar/terminal/yazilim?${q}`);
    x.setRequestHeader("Content-Type", "application/octet-stream");
    if (token) x.setRequestHeader("Authorization", `Bearer ${token}`);
    x.upload.onprogress = (e) => e.lengthComputable && ilerleme(Math.round((e.loaded / e.total) * 100));
    x.onload = () => {
      let veri: any = null;
      try {
        veri = JSON.parse(x.responseText);
      } catch {
        /* */
      }
      if (x.status >= 200 && x.status < 300) return resolve(veri);
      if (x.status === 401 && token) oturumKapat();
      const h = veri?.hata || {};
      reject(new ApiHatasi(x.status, h.kod || "HATA", h.mesaj || `Yüklenemedi (${x.status})`));
    };
    x.onerror = () => reject(new ApiHatasi(0, "AG_HATASI", "Sunucuya ulaşılamıyor"));
    x.send(dosya);
  });
}

export function TerminalYazilim() {
  const q = useQuery({ queryKey: ANAHTAR, queryFn: () => api<Veri>("/tanimlar/terminal/yazilim"), refetchInterval: 15_000 });
  return (
    <div className="overflow-hidden rounded-xl border border-tas-200 bg-white">
      <div className="border-b border-tas-200 p-4">
        <h2 className="font-display text-2xl font-bold italic text-murekkep">Yazılım güncelleme</h2>
        <p className="text-xs text-tas-400">
          Yeni terminal yazılımı buradan uzaktan dağıtılır. Paket tek dosyadır: içindeki cihaz yazılımını ve ekran dosyalarını terminal kendisi ayırıp
          kurar.
        </p>
      </div>
      {q.isLoading ? (
        <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-tas-400" />
      ) : q.isError || !q.data ? (
        <p className="p-4 text-sm text-unity">{hataMesaji(q.error, "Güncelleme bilgileri yüklenemedi.")}</p>
      ) : (
        <div className="grid gap-0 lg:grid-cols-[1fr_380px]">
          <div className="min-w-0 border-tas-200 lg:border-r">
            <CihazTablosu v={q.data} />
            <Olaylar olaylar={q.data.olaylar} />
          </div>
          <Adimlar v={q.data} />
        </div>
      )}
    </div>
  );
}

function CihazTablosu({ v }: { v: Veri }) {
  const qc = useQueryClient();
  const yeniden = useMutation({
    mutationFn: (id: string) => api<Veri>(`/tanimlar/terminal/yazilim/cihaz/${id}/yeniden-dene`, { govde: {} }),
    onSuccess: (d) => {
      qc.setQueryData(ANAHTAR, d);
      toast.success("Terminal bir sonraki sorusunda paketi yeniden alacak.");
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaydedilemedi.")),
  });
  if (!v.cihazlar.length) return <p className="px-4 py-8 text-center text-sm text-tas-400">Aktif terminal yok.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-tas-200 bg-tas-50 text-left text-[11px] font-bold uppercase tracking-wider text-tas-500">
            <th className="px-4 py-3">Terminal</th>
            <th className="px-4 py-3">Şu anki sürüm</th>
            <th className="px-4 py-3">Hedef</th>
            <th className="px-4 py-3">Durum</th>
            <th className="px-4 py-3 text-right">İşlem</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-tas-100">
          {v.cihazlar.map((c) => {
            const d = DURUM[c.durum];
            const hedefte = c.durum !== "YAYIN_YOK" && c.durum !== "HEDEF_DISI";
            return (
              <tr key={c.id} className="align-top hover:bg-tas-50">
                <td className="px-4 py-3">
                  <div className="font-mono font-semibold text-murekkep">{c.ad}</div>
                  {c.acikOturum > 0 && <div className="text-[11px] text-tas-400">Oturum açık: kurulumu bekletir</div>}
                </td>
                <td className="px-4 py-3 font-mono text-xs">
                  {c.yazilim || "—"}
                  {c.ekranYazilim && <div className="text-[11px] text-tas-400">Ekran {c.ekranYazilim}</div>}
                </td>
                <td className="px-4 py-3 font-mono text-xs">{hedefte ? v.yayin?.surum : "—"}</td>
                <td className="px-4 py-3 text-xs">
                  <span className={cn("rounded-full px-2.5 py-0.5 font-semibold", d.renk)}>{d.ad}</span>
                  {c.sonOlay && hedefte && c.durum !== "GUNCEL" && (
                    <div className="mt-1 text-[11px] text-tas-500">
                      {c.surumUyusmadi
                        ? `"Kurdum" dedi ama hâlâ ${c.yazilim || "eski sürüm"} bildiriyor`
                        : `${SONUC_ADI[c.sonOlay.sonuc] || c.sonOlay.sonuc} · ${tarihSaat(c.sonOlay.zaman)}`}
                      {c.sonOlay.neden && <div>{tr(c.sonOlay.neden)}</div>}
                      {c.sonOlay.parcalar && <Parcalar p={c.sonOlay.parcalar} />}
                    </div>
                  )}
                </td>
                <td className="px-4 py-2 text-right">
                  {c.durum === "BASARISIZ" && (
                    <button
                      onClick={() => yeniden.mutate(c.id)}
                      disabled={yeniden.isPending}
                      className="inline-flex h-8 whitespace-nowrap items-center gap-1 rounded-md border border-tas-200 px-2.5 text-xs font-semibold text-tas-600 hover:border-unity hover:text-unity"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Yeniden dene
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Parcalar({ p }: { p: Record<string, string> }) {
  return (
    <div className="mt-0.5 flex flex-wrap gap-1">
      {Object.entries(p).map(([k, s]) => (
        <span key={k} className="rounded bg-tas-100 px-1.5 py-px font-mono text-[10px] text-tas-600">
          {k}: {s}
        </span>
      ))}
    </div>
  );
}

function Olaylar({ olaylar }: { olaylar: Olay[] }) {
  const [acik, setAcik] = useState(true);
  return (
    <div className="border-t border-tas-200 px-4 py-3">
      <button onClick={() => setAcik((x) => !x)} className="flex items-center gap-1 text-xs font-semibold text-tas-500 hover:text-unity">
        <ChevronRight className={cn("h-3.5 w-3.5 transition", acik && "rotate-90")} /> Güncelleme geçmişi ({olaylar.length})
      </button>
      {acik &&
        (olaylar.length === 0 ? (
          <p className="mt-2 text-xs text-tas-400">Henüz kayıt yok.</p>
        ) : (
          <ul className="mt-2 divide-y divide-tas-100 text-xs">
            {olaylar.map((o) => (
              <li key={o.id} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
                <span className="w-28 shrink-0 text-tas-400">{tarihSaat(o.zaman)}</span>
                <span className="font-mono font-semibold text-murekkep">{o.cihaz}</span>
                <span className="font-mono text-tas-500">
                  {o.eskiSurum || "?"} → {o.surum || "?"}
                </span>
                <span className={cn("font-semibold", o.sonuc === "GERI_DONULDU" || o.sonuc === "HATA" ? "text-unity" : "text-murekkep")}>
                  {SONUC_ADI[o.sonuc] || o.sonuc}
                </span>
                {o.kullanici && <span className="text-tas-400">({tr(o.kullanici)})</span>}
                {o.sureMs ? <span className="text-tas-400">{Math.round(o.sureMs / 1000)} sn</span> : null}
                {o.neden && <span className="text-tas-500">· {tr(o.neden)}</span>}
                {o.parcalar && <Parcalar p={o.parcalar} />}
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function AdimNo({ n }: { n: number }) {
  return <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-murekkep text-sm font-bold text-white">{n}</span>;
}

function Adimlar({ v }: { v: Veri }) {
  const qc = useQueryClient();
  const [yayinla, setYayinla] = useState<Paket | null>(null);
  const [raf, setRaf] = useState(false);
  const kaldir = useMutation({
    mutationFn: () => api<Veri>("/tanimlar/terminal/yazilim/yayindan-kaldir", { govde: {} }),
    onSuccess: (d) => {
      qc.setQueryData(ANAHTAR, d);
      toast.success("Yayından kaldırıldı. Terminaller yeni paket görmez; kurulmuş olan yazılım değişmez.");
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaldırılamadı.")),
  });
  const [kaldirilacak, setKaldirilacak] = useState<Paket | null>(null);
  const raftanKaldir = useMutation({
    mutationFn: (p: Paket) => api<Veri>(`/tanimlar/terminal/yazilim/${p.id}/raftan-kaldir`, { govde: {} }),
    onSuccess: (d, p) => {
      qc.setQueryData(ANAHTAR, d);
      setKaldirilacak(null);
      toast.success(`${p.surum} raftan kaldırıldı.`);
    },
    onError: (e) => toast.error(hataMesaji(e, "Kaldırılamadı.")),
  });
  const yayindaki = v.paketler.find((p) => p.yayinda);
  const rafta = v.paketler.filter((p) => !p.yayinda);
  const hedefAdlari = v.yayin && !v.yayin.hedefTumu ? v.cihazlar.filter((c) => v.yayin!.hedefCihazlar.includes(c.id)).map((c) => c.ad) : [];
  return (
    <div className="space-y-5 bg-tas-50/60 p-4">
      <div className="flex gap-3">
        <AdimNo n={1} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-murekkep">Dosyayı yükle</div>
          <p className="mb-2 text-xs text-tas-500">Yüklenen paket önce rafta bekler, hiçbir terminal görmez.</p>
          <YuklemeFormu enBuyuk={v.enBuyuk} paketler={v.paketler} />
        </div>
      </div>

      <div className="flex gap-3">
        <AdimNo n={2} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-murekkep">Yayına al</div>
          <p className="mb-2 text-xs text-tas-500">Önce tek terminalde deneyin; sorun çıkmazsa tüm terminallere açın.</p>
          {yayindaki && v.yayin ? (
            <div className="rounded-lg border border-uygun/40 bg-white p-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-bold text-murekkep">{yayindaki.surum}</span>
                <span className="rounded-full bg-uygun-acik px-2 py-0.5 text-[11px] font-semibold text-uygun">yayında</span>
              </div>
              <div className="mt-1 text-xs text-tas-500">
                {yayindaki.dosyaAdi} · {boyutYaz(yayindaki.boyut)}
              </div>
              <div className="text-xs text-tas-500">
                {v.yayin.hedefTumu ? "Tüm terminaller" : `Yalnızca: ${hedefAdlari.join(", ") || "—"}`}
                {v.yayin.yayinlayan ? ` · ${tr(v.yayin.yayinlayan)}` : ""} · {tarihSaat(v.yayin.guncelleme)}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {!v.yayin.hedefTumu && (
                  <Button size="sm" onClick={() => setYayinla(yayindaki)} className="bg-murekkep hover:bg-unity">
                    Hedefi değiştir / herkese aç
                  </Button>
                )}
                <Button size="sm" variant="outline" disabled={kaldir.isPending} onClick={() => kaldir.mutate()}>
                  {kaldir.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Yayından kaldır
                </Button>
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-tas-300 bg-white px-3 py-2.5 text-xs text-tas-500">Yayında paket yok.</p>
          )}
          <button onClick={() => setRaf((x) => !x)} className="mt-2 flex items-center gap-1 text-xs font-semibold text-tas-500 hover:text-unity">
            <ChevronRight className={cn("h-3.5 w-3.5 transition", raf && "rotate-90")} /> Raftaki sürümler ({rafta.length})
          </button>
          {raf && (
            <ul className="mt-2 space-y-2">
              {rafta.length === 0 && <li className="text-xs text-tas-400">Rafta başka paket yok.</li>}
              {rafta.map((p) => (
                <li key={p.id} className="rounded-lg border border-tas-200 bg-white p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-murekkep">{p.surum}</span>
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => setKaldirilacak(p)} className="h-7 px-2.5 text-xs">
                        Raftan kaldır
                      </Button>
                      <Button size="sm" onClick={() => setYayinla(p)} className="h-7 bg-unity px-2.5 text-xs hover:bg-unity-koyu">
                        Yayına al
                      </Button>
                    </div>
                  </div>
                  {kaldirilacak?.id === p.id && (
                    <div className="mt-2 rounded-md border border-unity/30 bg-unity-acik p-2 text-murekkep">
                      <div>
                        {p.surum} raftan kaldırılsın mı? Dosyası sunucudan silinir, geçmiş kayıtları kalır. Aynı sürüm numarası doğru dosyayla yeniden
                        yüklenebilir.
                      </div>
                      <div className="mt-1.5 flex justify-end gap-1.5">
                        <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => setKaldirilacak(null)}>
                          Vazgeç
                        </Button>
                        <Button
                          size="sm"
                          className="h-7 bg-unity px-2.5 text-xs hover:bg-unity-koyu"
                          disabled={raftanKaldir.isPending}
                          onClick={() => raftanKaldir.mutate(p)}
                        >
                          {raftanKaldir.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Evet, kaldır
                        </Button>
                      </div>
                    </div>
                  )}
                  <div className="mt-0.5 text-tas-500">
                    {p.dosyaAdi} · {boyutYaz(p.boyut)} · {tarihSaat(p.yuklemeZamani)}
                    {p.yukleyen ? ` · ${tr(p.yukleyen)}` : ""}
                  </div>
                  {p.notlar && <div className="text-tas-600">{p.notlar}</div>}
                  <div className="truncate font-mono text-[10px] text-tas-400" title={p.sha256}>
                    sha256 {p.sha256}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="flex gap-3">
        <AdimNo n={3} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-murekkep">Terminal kendisi alır</div>
          <p className="text-xs text-tas-500">
            Terminal dakikada bir sunucuya sorar, yeni paketi görünce indirir ve kurar. Kurmadan önce şunları bekler:
          </p>
          <ul className="mt-1 list-disc pl-4 text-xs text-tas-500">
            {v.kosullar.oturumKapali && <li>kimse oturum açmamış olsun,</li>}
            {v.kosullar.kuyrukBos && <li>gönderilmemiş okutma kalmasın,</li>}
            <li>pil en az %{v.kosullar.pilEnAz} olsun.</li>
          </ul>
          <p className="mt-1 text-xs text-tas-500">
            Yeni yazılım açılmazsa terminal eski sürüme kendisi döner ve buraya "Kurulamadı" düşer; aynı paketi tekrar denemez. Sonuçlar soldaki
            tabloda görünür.
          </p>
        </div>
      </div>

      {yayinla && <YayinPenceresi paket={yayinla} v={v} kapat={() => setYayinla(null)} />}
    </div>
  );
}

function YuklemeFormu({ enBuyuk, paketler }: { enBuyuk: number; paketler: Paket[] }) {
  const qc = useQueryClient();
  const [surum, setSurum] = useState("");
  const [notlar, setNotlar] = useState("");
  const [dosya, setDosya] = useState<File | null>(null);
  const [yuzde, setYuzde] = useState<number | null>(null);
  const girdiRef = useRef<HTMLInputElement>(null);
  const m = useMutation({
    mutationFn: () => paketYukle(dosya!, surum.trim(), notlar.trim(), setYuzde),
    onSuccess: (p) => {
      toast.success(`${p.surum} rafa kondu. Yayına almak için 2. adım.`);
      setSurum("");
      setNotlar("");
      setDosya(null);
      if (girdiRef.current) girdiRef.current.value = "";
      qc.invalidateQueries({ queryKey: ANAHTAR });
    },
    onError: (e) => toast.error(hataMesaji(e, "Yüklenemedi.")),
    onSettled: () => setYuzde(null),
  });
  const surumGecerli = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$/.test(surum.trim());
  const buyuk = !!dosya && dosya.size > enBuyuk;
  // Ayni numara rafta varsa dosya hic gonderilmez (sunucu da reddeder)
  const rafta = surumGecerli && paketler.some((p) => p.surum === surum.trim());
  // Dosya adinda baska bir surum geciyorsa uyar (ornek: unity-et-1.5.1.utpk dosyasi 1.5.2 diye yukleniyor)
  const addakiSurum = dosya?.name.match(/\d+\.\d+\.\d+/)?.[0];
  const adUyusmuyor = !!addakiSurum && surumGecerli && addakiSurum !== surum.trim();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (dosya && surumGecerli && !buyuk && !rafta) m.mutate();
      }}
      className="space-y-2"
    >
      <input className={cn(girdi, "font-mono")} value={surum} onChange={(e) => setSurum(e.target.value)} placeholder="Sürüm numarası, örn. 1.5.0" />
      {rafta && <div className="text-[11px] text-unity">{surum.trim()} rafta zaten var. Önce "Raftaki sürümler"den kaldırın ya da başka numara verin.</div>}
      <input
        ref={girdiRef}
        type="file"
        onChange={(e) => setDosya(e.target.files?.[0] || null)}
        className="block w-full rounded-lg border border-tas-300 bg-white text-sm file:mr-3 file:h-10 file:border-0 file:bg-tas-100 file:px-3 file:font-semibold file:text-murekkep"
      />
      {dosya && <div className={cn("text-[11px]", buyuk ? "text-unity" : "text-tas-400")}>{boyutYaz(dosya.size)}{buyuk ? ` · en çok ${boyutYaz(enBuyuk)}` : ""}</div>}
      {adUyusmuyor && (
        <div className="flex gap-1.5 rounded-md border border-dikkat/30 bg-dikkat-acik px-2 py-1.5 text-[11px] text-murekkep">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-dikkat" /> Dosya adında {addakiSurum} geçiyor, sürüm olarak {surum.trim()} yazdınız. Terminal kurulumdan
          sonra dosyanın içindeki sürümü bildirir; ikisi aynı olmalı.
        </div>
      )}
      <input className={girdi} value={notlar} onChange={(e) => setNotlar(e.target.value)} placeholder="Not (isteğe bağlı): ne değişti?" maxLength={300} />
      <p className="text-[11px] text-tas-400">
        Sürüm, terminalin kurulumdan sonra bildireceği sürümle aynı olmalı. Rafta olan bir numara ikinci kez yüklenemez.
      </p>
      <Button type="submit" disabled={!dosya || !surumGecerli || buyuk || rafta || m.isPending} className="h-10 w-full gap-2 bg-unity font-semibold hover:bg-unity-koyu">
        {m.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        {m.isPending && yuzde !== null ? `Yükleniyor %${yuzde}` : "Yükle"}
      </Button>
    </form>
  );
}

function YayinPenceresi({ paket, v, kapat }: { paket: Paket; v: Veri; kapat: () => void }) {
  const qc = useQueryClient();
  const ayni = v.yayin?.yazilimId === paket.id;
  const [tumu, setTumu] = useState(ayni ? v.yayin!.hedefTumu : false);
  const [secili, setSecili] = useState<string[]>(
    ayni && v.yayin!.hedefCihazlar.length ? v.yayin!.hedefCihazlar : v.cihazlar.slice(0, 1).map((c) => c.id),
  );
  const [gerekce, setGerekce] = useState("");
  const m = useMutation({
    mutationFn: () =>
      api<Veri>(`/tanimlar/terminal/yazilim/${paket.id}/yayinla`, {
        govde: { hedefTumu: tumu, hedefCihazlar: tumu ? [] : secili, gerekce: gerekce.trim() || undefined },
      }),
    onSuccess: (d) => {
      qc.setQueryData(ANAHTAR, d);
      toast.success(`${paket.surum} yayında. Terminal en geç bir dakika içinde görür.`);
      kapat();
    },
    onError: (e) => toast.error(hataMesaji(e, "Yayına alınamadı.")),
  });
  const baskaYayinda = v.yayin && !ayni ? v.yayin.surum : null;
  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-w-md p-0">
        <PencereBasligi ust="Terminaller · Yazılım güncelleme" baslik={`${paket.surum} yayına al`} mono />
        <div className="space-y-4 px-6 pb-6">
          {baskaYayinda && (
            <p className="flex gap-2 rounded-lg border border-dikkat/30 bg-dikkat-acik px-3 py-2 text-xs text-murekkep">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dikkat" /> Şu an {baskaYayinda} yayında. Bu paket onun yerine geçer.
            </p>
          )}
          <div className="space-y-2">
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" className="mt-1" checked={!tumu} onChange={() => setTumu(false)} />
              <span>
                Yalnızca seçili terminaller <span className="text-[11px] text-tas-400">(önce deneme için)</span>
              </span>
            </label>
            {!tumu && (
              <div className="ml-6 space-y-1">
                {v.cihazlar.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={secili.includes(c.id)}
                      onChange={() => setSecili((x) => (x.includes(c.id) ? x.filter((y) => y !== c.id) : [...x, c.id]))}
                    />
                    <span className="font-mono font-semibold">{c.ad}</span>
                    <span className="font-mono text-[11px] text-tas-400">{c.yazilim || "sürüm bilinmiyor"}</span>
                  </label>
                ))}
              </div>
            )}
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" className="mt-1" checked={tumu} onChange={() => setTumu(true)} />
              <span>
                Tüm terminaller <span className="text-[11px] text-tas-400">(sonradan eklenenler dahil)</span>
              </span>
            </label>
          </div>
          <Alan etiket="Gerekçe (isteğe bağlı)">
            <input className={girdi} value={gerekce} onChange={(e) => setGerekce(e.target.value)} placeholder="Örnek: ET-01'de denendi, sorun yok" />
          </Alan>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={kapat}>
              Vazgeç
            </Button>
            <Button onClick={() => m.mutate()} disabled={(!tumu && secili.length === 0) || m.isPending} className="bg-unity hover:bg-unity-koyu">
              {m.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Yayına al
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
