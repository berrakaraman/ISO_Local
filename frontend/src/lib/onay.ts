// Form onay akisi: durum adlari, kayit turleri ve ortak sorgular.
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export type OnayDurum = "BEKLIYOR" | "ASKIDA" | "ONAYLANDI" | "REDDEDILDI";
export type OnayTuru = "HAMMADDE" | "IS_EMRI" | "URETIM_LOT" | "KARANTINA" | "KALITE" | "SEVKIYAT" | "URETIM_OZETI";

// Satirda gosterilen onay ozeti
export type OnayOzet = {
  id: string;
  durum: OnayDurum;
  atananId: string;
  atananAd: string | null;
  kararVerenAd?: string | null;
  kararZamani?: string | null;
  kararNotu?: string | null;
};

// /api/onaylar cevabi
export type Onay = {
  id: string;
  kayitTuru: OnayTuru;
  kayitNo: string;
  atanan: string;
  atananAd: string | null;
  durum: OnayDurum;
  kararVerenAd: string | null;
  kararZamani: string | null;
  kararNotu: string | null;
  olusturanAd: string | null;
  olusturmaZamani: string;
};

export type Kisi = { id: string; adSoyad: string; roller: string[] };

// Kullanicinin formlarindaki adlarla ayni
export const ONAY_ADI: Record<OnayDurum, string> = {
  BEKLIYOR: "Bekliyor",
  ASKIDA: "Askıda",
  ONAYLANDI: "Onaylandı",
  REDDEDILDI: "Reddedildi",
};

// Kayit turu -> ekran adi ve sayfasi (Paket 2: form kodlari ekranda gosterilmez; eski adresler yeni sekmeye yonlenir)
export const ONAY_FORMU: Record<OnayTuru, { kod: string; ad: string; slug: string }> = {
  HAMMADDE: { kod: "F-01", ad: "Mal kabul", slug: "hammadde" },
  IS_EMRI: { kod: "F-02", ad: "İş emri", slug: "uretim-emri" },
  URETIM_LOT: { kod: "F-03", ad: "Top", slug: "uretim-lot" },
  KARANTINA: { kod: "F-04", ad: "Karantina", slug: "karantina-red" },
  KALITE: { kod: "F-05", ad: "Son kontrol", slug: "kalite-kontrol" },
  SEVKIYAT: { kod: "F-06", ad: "Sevkiyat", slug: "sevkiyat" },
  URETIM_OZETI: { kod: "YP", ad: "Üretim özeti", slug: "yonetim-paneli" },
};

// Hammaddede onay karari giris kontrolunu de uygular; dugmelerde bunu da yaziyoruz
export const KARAR_ACIKLAMASI: Partial<Record<OnayTuru, Partial<Record<OnayDurum, string>>>> = {
  HAMMADDE: { ONAYLANDI: "Kabul: üretimde kullanılabilir", ASKIDA: "Karantinaya alınır, kullanılamaz", REDDEDILDI: "Ret: tedarikçiye iade" },
};

// Bu tur kaydi kimler onaylayabilir (backend'deki ONAYLAYABILIR ile ayni)
export const ONAYLAYAN_ROL: Partial<Record<OnayTuru, string>> = {
  HAMMADDE: "KALITE",
  KARANTINA: "KALITE",
  KALITE: "KALITE",
};

// Onaya atanabilecek kisiler. Kisinin kendisi listede gelmez (kendi kaydini onaylayamaz).
// tur verilirse yalnizca o kayit turunu onaylama yetkisi olanlar gelir (ornek: IS_EMRI -> kalite / yonetim).
export function useKisiler(rol?: string, tur?: OnayTuru) {
  const q = tur ? `?tur=${tur}` : rol ? `?rol=${rol}` : "";
  return useQuery({
    queryKey: ["onaylar", "kisiler", tur || rol || "hepsi"],
    queryFn: () => api<Kisi[]>(`/onaylar/kisiler${q}`),
    staleTime: 60_000,
  });
}
