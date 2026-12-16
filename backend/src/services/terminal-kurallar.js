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
// Onay bekleyen is emri: terminalin durum_kod'u "planlandi" kalir (terminal 5 kod tanir), ekrandaki yazi
// onayin durumunu soyler. Is emri onayi zorunluysa (Firma ayarlari) onaysiz is baslatilamaz (web ile ayni kural).
const ONAY_METNI = {
  YOK: "ONAY BEKLİYOR", // onay kaydi hic yok ama onay zorunlu
  BEKLIYOR: "ONAY BEKLİYOR",
  ASKIDA: "ONAY ASKIDA",
  REDDEDILDI: "ONAY REDDEDİLDİ",
};

// Terminalin "aktif" listesinde gorunen durumlar
const AKTIF_DURUMLAR = ["PLANLANDI", "ILK_PARCA_BEKLIYOR", "URETIMDE", "OLCUM_BEKLIYOR", "DURAKLATILDI"];

// Is emri modu: bizde her is emrine sef makine atar (makine zorunlu), havuz yok.
// Ileride "operatorun sectigi is" gelirse burasi "operator_secimli" / havuz: true olur.
const IS_EMRI_MODU = "sef_planli";
const HAVUZ = false;

// ---- C. Akis adimlari (sirasi onemli) ----
// Adimin durumu kayitli degildir; is emrinin o anki halinden hesaplanir (services/terminal-veri.js):
//   makine    : makine etiketi bu is icin okutulduysa, is baslamissa ya da makineye bobin bagliysa tamam
//   hammadde  : recetedeki her malzemeden en az bir bobin bagliysa tamam (beklenen = malzeme sayisi)
//   ilk_parca : kalite ilk parcayi onaylayinca tamam (yalnizca bilgi, terminalden okutulmaz)
// "baslamadan": is henuz baslamamisken (PLANLANDI) adim aktifse ekranda gorunen talimat. Hammadde webdeki
// sirayla ayni: once makine okutulur, BASLAT'a basilir, sonra bobin baglanir.
// Bir adimi cikarmak icin listeden silmek yeter; yeni adim eklemek icin terminal-veri.js'de hesabi da yazilir.
const AKIS = [
  { kod: "makine", ad: "Makine doğrulama", talimat: "Makine etiketini okutun" },
  { kod: "hammadde", ad: "Hammadde besleme", talimat: "Hammadde bobin barkodunu okutun", baslamadan: "Önce BAŞLAT'a basın" },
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
// Terminal sunucuya ulasamayinca kendi yerlesik kodlarini gonderir (ARIZA, MALZEME, AYAR, MOLA, KALITE, DIGER).
// Bizde adi farkli olanlar burada eslenir; listede olmayan kod "Diğer (KOD)" olarak kaydedilir.
const DURUS_KOD_ESLEME = { MALZEME: "MALZEME_BEKLEME", AYAR: "AYAR_DEGISIMI" };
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

// ---- Malzeme ekrani (GET /is-emirleri/{id}/malzeme) ----
// Liste sirasi: makineye bagli bobinler, makinenin yanina (hatta) cekilmis bobinler, depodaki uygun bobinler
// (recetedeki malzemeden, kalite kabul etmis, bir ise bagli olmayan; en eski once). Terminal bu yazilari gosterir.
const MALZEME_DURUM = { bagli: "baglandi", hatta: "cekildi", depoda: "depoda" };
const MALZEME_DEPO_EN_COK = 20; // depodan en cok kac bobin listelenir

// ---- Hammadde adiminda bobin yerine baska bir barkod okutulunca ekranda ne yazar ----
const BARKOD_TURU = {
  FG_LOT: "makara barkodu",
  FG: "mamul barkodu",
  KR: "karantina barkodu",
  NM: "numune barkodu",
  IS_EMRI: "iş emri barkodu",
  MAKINE: "makine etiketi",
  RAF: "raf etiketi",
  PERSONEL: "personel kartı",
};

// ---- Hammadde okutmasinda kullanilamayan bobin: bobinin durumuna gore ekrandaki baslik ----
const BOBIN_RED_BASLIGI = {
  KONTROL_BEKLIYOR: "KALİTE ONAYI YOK",
  KARANTINA: "LOT KARANTİNADA",
  RET: "LOT REDDEDİLDİ",
  TUKENDI: "LOT TÜKENDİ",
};

// ---- Karantina hata kodu ----
// Terminal normalde hata kodlarini bizden alir (Tanimlar -> Hata kodlari). Sunucuya ulasamazsa kendi yerlesik
// kodlarini gonderir: OLCU, YUZEY, RENK, KOPMA, DIGER. Bizde karsiligi varsa buraya yazilir (ornek: OLCU: "H-01").
// Karsiligi olmayan kod "Diger" koduna (kod DIGER ya da aciklamasi "Diğer..." olan aktif kod) not ile kaydedilir;
// o da yoksa terminal "HATA KODU YOK" der, kayit yazilmaz.
const HATA_KOD_ESLEME = {};

// ---- Etiket: terminal yaziciya bagli degil. Makara / karantina etiketi kiosk'ta, Uretim Emri listesinde
// is emrinin satirindan basilir (etiket basilana kadar orada "Etiket basilmadi" gorunur).
const ETIKET_TALIMATI = "Etiketi kiosk'tan basın";

// ---- Is emri onay bildirimi: hangi kararlar terminale bildirim olarak duser ----
const ONAY_BILDIRIMI = { ONAYLANDI: "İŞ EMRİ ONAYLANDI", REDDEDILDI: "İŞ EMRİ REDDEDİLDİ" };

// ---- Isi bitirirken artan hammadde ----
// Terminal tek bir "artan_kg" gonderir. Makinede tek bobin bagliysa artan o bobine yazilir (depoya iade).
// Artan 0 ise bagli butun bobinler tukendi sayilir. Birden fazla bobin bagliyken artan > 0 ise hangi bobine
// ait oldugu bilinmedigi icin terminal "web'den bitirin" der (yanlis stok olmasin). Terminal bobin basina
// kalan sormayi destekleyince bu kural kalkar.

// ---- Henuz acilmamis yazma islemleri (5. asama: depo okutmalari) ----
// Terminal bu islemleri isterse anlasilir bir mesaj gorur; kayit yazilmaz.
// Okutma: 200 + {"sonuc":"UYARI"}  (terminal kuyruga almaz). Durum / islem: 409 hata.
const HENUZ_ACIK_DEGIL = { baslik: "HENÜZ AÇIK DEĞİL", satirlar: ["Bu işlem terminalde henüz yok", "Web ekranından yapın"] };

// ---- Sayfalama (terminal listeleri) ----
const SAYFA_ADET = 5;
const SAYFA_ADET_EN_COK = 20;

module.exports = {
  DURUM,
  ONAY_METNI,
  AKTIF_DURUMLAR,
  IS_EMRI_MODU,
  HAVUZ,
  AKIS,
  SECENEK_EN_COK,
  SECENEK_AD_EN_COK,
  DURUS_NEDENLERI,
  DURUS_KOD_ESLEME,
  BOBIN_RED_BASLIGI,
  MALZEME_DURUM,
  MALZEME_DEPO_EN_COK,
  BARKOD_TURU,
  BILDIRIM_GUN,
  SAYFA_ADET,
  SAYFA_ADET_EN_COK,
  BIRIM_DURUM_METNI,
  HENUZ_ACIK_DEGIL,
  HATA_KOD_ESLEME,
  ONAY_BILDIRIMI,
  ETIKET_TALIMATI,
};
