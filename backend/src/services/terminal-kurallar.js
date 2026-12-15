// =====================================================================================
// EL TERMINALI KURALLARI - tek yer.
// Terminalin ekraninda ne gorunecegi ve bizim verimizin terminal diline nasil cevrilecegi
// BURADA belirlenir. Bir karari degistirmek icin yalnizca bu dosya degisir; terminal
// yazilimina ve diger dosyalara dokunmak gerekmez. Degisiklikten sonra sozlesme testi:
//   docker compose exec -T api node scripts/terminal-sozlesme-testi.js
// Terminalin bekledigi sabit bicim (alan adlari, durum kodlari) Akin'in deneme_sunucusu.py
// dosyasindadir; bu dosyadaki DEGERLER degisir, ALAN ADLARI degismez.
// =====================================================================================

// ---- A. Is emri kimligi ----
// Terminale giden "id" alani ve adreslerdeki {id}: is emri numarasi (IE-2612-0005).
// Kisa, okunur ve firma icinde tek. (Alternatif: veritabani uuid'si - uzun oldugu icin secilmedi.)

// ---- B. Durum eslemesi: bizim durum -> terminalin tanidigi durum_kod + ekranda gorunen yazi ----
// Terminal 5 durum kodu tanir: planlandi, uretimde, duraklatildi, tamamlandi, iptal.
// Bizde fazladan olan durumlar terminalde "uretimde" gibi davranir (uretim dugmeleri acik kalir),
// ama ekrandaki yazi gercek durumu soyler.
const DURUM = {
  PLANLANDI: { kod: "planlandi", metin: "PLANLANDI" },
  ILK_PARCA_BEKLIYOR: { kod: "uretimde", metin: "İLK PARÇA BEKLİYOR" },
  URETIMDE: { kod: "uretimde", metin: "ÜRETİMDE" },
  OLCUM_BEKLIYOR: { kod: "uretimde", metin: "ÖLÇÜM BEKLİYOR" },
  DURAKLATILDI: { kod: "duraklatildi", metin: "DURAKLATILDI" },
  TAMAMLANDI: { kod: "tamamlandi", metin: "TAMAMLANDI" },
  TAMAMLANDI_FARK: { kod: "tamamlandi", metin: "TAMAMLANDI" },
  IPTAL: { kod: "iptal", metin: "İPTAL" },
};
// Terminalin "aktif" listesinde gorunen durumlar
const AKTIF_DURUMLAR = ["PLANLANDI", "ILK_PARCA_BEKLIYOR", "URETIMDE", "OLCUM_BEKLIYOR", "DURAKLATILDI"];

// Is emri modu: bizde her is emrine sef makine atar (makine zorunlu), havuz yok.
// Ileride "operatorun sectigi is" gelirse burasi "operator_secimli" / havuz: true olur.
const IS_EMRI_MODU = "sef_planli";
const HAVUZ = false;

// ---- C. Akis adimlari (sirasi onemli) ----
// Adimin durumu kayitli degildir; is emrinin o anki halinden hesaplanir (services/terminal-veri.js):
//   makine    : is baslamissa ya da makineye bobin bagliysa tamam
//   hammadde  : recetedeki her malzemeden en az bir bobin bagliysa tamam (beklenen = malzeme sayisi)
//   ilk_parca : kalite ilk parcayi onaylayinca tamam (yalnizca bilgi, terminalden okutulmaz)
// Bir adimi cikarmak icin listeden silmek yeter; yeni adim eklemek icin terminal-veri.js'de hesabi da yazilir.
const AKIS = [
  { kod: "makine", ad: "Makine doğrulama", talimat: "Makine etiketini okutun" },
  { kod: "hammadde", ad: "Hammadde besleme", talimat: "Hammadde bobin barkodunu okutun" },
  { kod: "ilk_parca", ad: "İlk parça onayı", talimat: "Kalite onayını bekleyin" },
];

// ---- D. Secenek listeleri (terminal ekrani: en cok 8 secenek, secenek adi en cok 26 karakter) ----
const SECENEK_EN_COK = 8;
const SECENEK_AD_EN_COK = 26;
// Durus nedenleri: veritabanindaki durus.neden degerleriyle ayni kodlar (siralama ekrandaki siradir)
const DURUS_NEDENLERI = [
  { kod: "ARIZA", ad: "Arıza" },
  { kod: "MALZEME_BEKLEME", ad: "Malzeme bekleniyor" },
  { kod: "AYAR_DEGISIMI", ad: "Ayar / kalıp değişimi" },
  { kod: "MOLA", ad: "Mola" },
  { kod: "KALITE", ad: "Kalite kontrol" },
  { kod: "PERSONEL", ad: "Personel" },
  { kod: "PLANLI_BAKIM", ad: "Planlı bakım" },
  { kod: "DIGER", ad: "Diğer" },
];
// Hata nedenleri: Tanimlar -> Hata kodlari'ndaki aktif kodlar, koda gore sirali, ilk SECENEK_EN_COK tanesi.

// ---- E. Bildirimler ----
// Sistemde henuz bildirim modulu yok. Simdilik son BILDIRIM_GUN gunde acilan ve hala aktif olan
// is emirleri bildirim olarak gosterilir. Bildirim modulu eklenince yalnizca
// services/terminal-veri.js icindeki bildirimKaynagi() degisir; terminale giden bicim ayni kalir.
const BILDIRIM_GUN = 3;

// ---- Serbest okutma: barkod bilgisi ekraninda birim durumlarinin yazisi ----
const BIRIM_DURUM_METNI = {
  KONTROL_BEKLIYOR: "KONTROL BEKLİYOR",
  KABUL: "KABUL",
  KARANTINA: "KARANTİNA",
  RET: "RET",
  TUKENDI: "TÜKENDİ",
  KESIM_BEKLIYOR: "KESİM BEKLİYOR",
  KESILDI: "KESİLDİ",
  KALITE_BEKLIYOR: "KALİTE BEKLİYOR",
  SERBEST: "SERBEST",
  DEPODA: "DEPODA",
  SIPARISE_AYRILDI: "SİPARİŞE AYRILDI",
  SEVK_EDILDI: "SEVK EDİLDİ",
  KARAR_BEKLIYOR: "KARAR BEKLİYOR", // karantina (KR)
  OLUMLU: "OLUMLU",
  YENIDEN_ISLEME: "YENİDEN İŞLEMEDE",
  HURDA: "HURDA",
  SARTLI_KABUL: "ŞARTLI KABUL",
  ARSIVDE: "ARŞİVDE", // sahit numune (NM)
  IMHA_EDILDI: "İMHA EDİLDİ",
  IPTAL: "İPTAL",
};

// ---- Henuz acilmamis yazma islemleri (3. asamada acilacak) ----
// Terminal bu islemleri isterse anlasilir bir mesaj gorur; kayit yazilmaz.
// Okutma: 200 + {"sonuc":"UYARI"}  (terminal kuyruga almaz). Durum / islem: 409 hata.
const HENUZ_ACIK_DEGIL = { baslik: "HENÜZ AÇIK DEĞİL", satirlar: ["Bu işlem terminalde henüz yok", "Web ekranından yapın"] };

// ---- Sayfalama (terminal listeleri) ----
const SAYFA_ADET = 5;
const SAYFA_ADET_EN_COK = 20;

module.exports = {
  DURUM,
  AKTIF_DURUMLAR,
  IS_EMRI_MODU,
  HAVUZ,
  AKIS,
  SECENEK_EN_COK,
  SECENEK_AD_EN_COK,
  DURUS_NEDENLERI,
  BILDIRIM_GUN,
  SAYFA_ADET,
  SAYFA_ADET_EN_COK,
  BIRIM_DURUM_METNI,
  HENUZ_ACIK_DEGIL,
};
