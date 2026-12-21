// Is emri islemleri: baslat / devam, duraklat, hammadde (bobin) baglama, makara (top) kapatma,
// karantinaya ayirma, isi bitirme.
// Web (routes/isemri.routes.js) ve el terminali (routes/terminal.routes.js) AYNI fonksiyonlari cagirir;
// boylece iki tarafin kurali birbirinden ayrilamaz. Her fonksiyon bir islem (transaction) icinde cagrilir.
// ctx: { firmaId, kullaniciId, cihaz }  (degisiklik izine ve olay gunlugune yazilir)
const { bir } = require("../config/db");
const { hatalar } = require("../lib/hata");
const { BIRIM_DURUM: D, IS_EMRI_DURUM: S, OLAY } = require("../lib/sabitler");
const { olayYaz, izYaz } = require("./iz");
const { birimBul, birimGuncelle, blokeKontrol, firmaAyarlari } = require("./birim");
const { onayKontrol } = require("./onay");
const { makineKurali, makaraKurali, sureKurali } = require("./makine");
const d = require("../lib/dogrula");
const { barkodCoz } = require("../lib/barkod");
const { yuvarla, sifirMi } = require("../lib/miktar");
const { yeniNumara } = require("./numara");
const { etiketBas } = require("./etiket");
const { birimOlustur, bagla } = require("./birim");

async function isEmriBul(c, F, no, { kilit = true } = {}) {
  const ie = await bir(
    c,
    `SELECT ie.*, u.kod AS urun_kod, u.ad AS urun_ad, u.olcu_birimi AS urun_birimi, m.kod AS makine_kod,
            m.cikti_adi, m.parca_adi
       FROM is_emri ie JOIN urun u ON u.id = ie.urun_id JOIN makine m ON m.id = ie.makine_id
      WHERE ie.firma_id = $1 AND ie.no = $2 ${kilit ? "FOR UPDATE OF ie" : ""}`,
    [F, String(no).toUpperCase()],
  );
  if (!ie) throw hatalar.bulunamadi(`Is emri bulunamadi: ${no}`);
  return ie;
}

function durumBekle(ie, izinli, islem) {
  if (!izinli.includes(ie.durum)) {
    throw hatalar.engel(`${ie.no} ${islem} icin uygun durumda degil (durum: ${ie.durum})`, "YANLIS_DURUM");
  }
}

async function durumDegistir(c, ctx, ie, yeni, gerekce) {
  await c.query("UPDATE is_emri SET durum = $1 WHERE id = $2", [yeni, ie.id]);
  await izYaz(c, ctx, { tablo: "is_emri", kayitId: ie.id, islem: yeni === S.IPTAL ? "IPTAL" : "DURUM", degisiklikler: [{ alan: "durum", eski: ie.durum, yeni }], gerekce });
  await olayYaz(c, ctx, { tip: OLAY.IS_EMRI_DURUM, isEmriId: ie.id, aciklama: `${ie.durum} -> ${yeni}`, veri: { eski: ie.durum, yeni } });
}

// Proses olcumu durumu. Kural makine cinsinden gelir (Tanimlar -> Makine cinsleri):
//   SURE   : son uygun olcumden (ilk parca ya da proses) bu yana gecen sure araligi asarsa makara kapatilamaz
//   MAKARA : son uygun olcumden sonra kapatilan makara sayisi "kac makarada bir" degerine ulasinca
//            is "Olcum bekliyor" olur; yeni makaranin basindan olcum yapilmadan sonraki makara kapatilamaz
//   IKISI  : ikisi birden;  YOK: proses olcumu istenmez
async function prosesDurumu(c, ie) {
  const k = await makineKurali(c, ie.makine_id);
  const plan = await bir(c, "SELECT count(*) AS n FROM karakteristik WHERE urun_id = $1 AND asama = 'PROSES' AND aktif", [ie.urun_id]);
  const son = await bir(
    c,
    `SELECT max(zaman) AS t, round((extract(epoch FROM now() - max(zaman)) / 60)::numeric, 1) AS gecen
       FROM olcum WHERE is_emri_id = $1 AND asama IN ('ILK_PARCA','PROSES') AND sonuc = 'UYGUN'`,
    [ie.id],
  );
  // En son olcum seti (ayni anda kaydedilen satirlar) proses olcumu ve icinde uygun olmayan varsa:
  // ayar duzeltilip uygun bir proses olcumu yapilmadan makara kapatilamaz.
  const sonSet = await bir(
    c,
    `SELECT bool_or(sonuc = 'UYGUN_DEGIL') AS kotu, bool_and(asama = 'PROSES') AS proses FROM olcum
      WHERE is_emri_id = $1 AND asama IN ('ILK_PARCA','PROSES')
        AND zaman = (SELECT max(zaman) FROM olcum WHERE is_emri_id = $1 AND asama IN ('ILK_PARCA','PROSES'))`,
    [ie.id],
  );
  // Son uygun olcumden sonra kapatilan makaralar (bunlarin ardindan gelen makaranin olcumu yapilmadi)
  const olcumsuz = await bir(
    c,
    `SELECT count(*) AS n FROM birim
      WHERE is_emri_id = $1 AND tip = 'FG_LOT' AND durum <> 'IPTAL' AND ($2::timestamptz IS NULL OR olusturma_zamani > $2::timestamptz)`,
    [ie.id, son.t],
  );
  // "Olcum bekliyor" ne zamandan beri? (gecikme uyarisi icin)
  const bekleme = ie.durum === S.OLCUM_BEKLIYOR
    ? await bir(
        c,
        `SELECT max(zaman) AS t, round((extract(epoch FROM now() - max(zaman)) / 60)::numeric, 0) AS dk
           FROM olay WHERE is_emri_id = $1 AND tip = 'IS_EMRI_DURUM' AND veri->>'yeni' = 'OLCUM_BEKLIYOR'`,
        [ie.id],
      )
    : null;
  const planVar = plan.n > 0;
  const aralikDk = sureKurali(k.olcum_kurali) ? Number(k.olcum_araligi_dk) || 0 : 0;
  const herMakara = Number(k.olcum_her_makara) || 1;
  const bekleyenDk = bekleme && bekleme.t ? Number(bekleme.dk) : null;
  const uyariDk = Number(k.olcum_uyari_dk) || 0;
  return {
    planVar,
    kural: k.olcum_kurali,
    cinsAd: k.cins_ad,
    ciktiAdi: k.cikti_adi,
    olcumuYapan: k.olcumu_yapan,
    aralikDk: aralikDk || null,
    herMakara,
    uyariDk,
    sonOlcum: son.t,
    gecenDk: son.gecen,
    duzeltmeBekliyor: !!(sonSet && sonSet.proses && sonSet.kotu),
    gecikti: planVar && ie.durum === S.URETIMDE && aralikDk > 0 && son.t !== null && Number(son.gecen) > aralikDk,
    olcumsuzMakara: Number(olcumsuz.n),
    makaraOlcumuGerekli: planVar && makaraKurali(k.olcum_kurali) && Number(olcumsuz.n) >= herMakara,
    beklemeBaslangic: bekleme ? bekleme.t : null,
    bekleyenDk,
    beklemeGecikti: bekleyenDk !== null && uyariDk > 0 && bekleyenDk > uyariDk,
  };
}

// Baslat (PLANLANDI) ya da devam et (DURAKLATILDI)
async function isEmriBaslat(c, ctx, no) {
  const ie = await isEmriBul(c, ctx.firmaId, no);
  durumBekle(ie, [S.PLANLANDI, S.DURAKLATILDI], "baslatma");
  const ayar = await firmaAyarlari(c, ctx.firmaId);
  await onayKontrol(c, ctx.firmaId, "IS_EMRI", ie.no, { zorunlu: ayar.isEmriOnayZorunlu !== false, islem: "uretime baslanamaz" });
  const baska = await bir(
    c,
    `SELECT no FROM is_emri WHERE makine_id = $1 AND id <> $2 AND durum IN ('URETIMDE','ILK_PARCA_BEKLIYOR','OLCUM_BEKLIYOR')`,
    [ie.makine_id, ie.id],
  );
  if (baska) throw hatalar.engel(`${ie.makine_kod} makinesinde ${baska.no} zaten calisiyor`, "MAKINE_DOLU");
  // Ilk parca onayi yalnizca isin en basinda istenir. Bir kez onaylandiysa duraklatmadan donuste
  // dogrudan uretime gecilir (proses olcumu tolerans disiysa top, uygun proses olcumu olmadan kapanmaz).
  const ilkParcaVar = await bir(c, "SELECT 1 FROM olcum WHERE is_emri_id = $1 AND asama = 'ILK_PARCA' AND sonuc = 'UYGUN' LIMIT 1", [ie.id]);
  let yeni = ilkParcaVar ? S.URETIMDE : S.ILK_PARCA_BEKLIYOR;
  let gerekce;
  if (ilkParcaVar) {
    // Makara kurali: yeni makaranin olcumu yapilmadan ya da tolerans disi olcumden sonra
    // uretime donulmez; is tekrar kaliteye paslanir ("Olcum bekliyor").
    const pd = await prosesDurumu(c, ie);
    if (pd.planVar && makaraKurali(pd.kural) && (pd.makaraOlcumuGerekli || pd.duzeltmeBekliyor)) {
      yeni = S.OLCUM_BEKLIYOR;
      gerekce = pd.duzeltmeBekliyor ? "Ayar duzeltildi, yeniden olcum bekleniyor" : `Yeni ${pd.ciktiAdi} olcumu bekleniyor`;
    }
  }
  await durumDegistir(c, ctx, ie, yeni, gerekce);
  if (!ie.baslangic) {
    await c.query("UPDATE is_emri SET baslangic = now() WHERE id = $1", [ie.id]);
    await olayYaz(c, ctx, { tip: OLAY.IS_EMRI_BASLADI, isEmriId: ie.id, aciklama: ie.makine_kod });
  }
  return { no: ie.no, durum: yeni };
}

// Duraklat: is durur (mola, ariza, malzeme bekleme...). Durus suresi tutulmaz.
async function isEmriDuraklat(c, ctx, no, gerekce) {
  const ie = await isEmriBul(c, ctx.firmaId, no);
  durumBekle(ie, [S.URETIMDE, S.ILK_PARCA_BEKLIYOR, S.OLCUM_BEKLIYOR], "duraklatma");
  await durumDegistir(c, ctx, ie, S.DURAKLATILDI, gerekce);
  return { no: ie.no, durum: S.DURAKLATILDI };
}

// Hammadde / masura makineye takildi (bolum 7.1)
async function bobinBagla(c, ctx, no, barkod) {
  const F = ctx.firmaId;
  const ie = await isEmriBul(c, F, no);
  durumBekle(ie, [S.ILK_PARCA_BEKLIYOR, S.URETIMDE, S.OLCUM_BEKLIYOR, S.DURAKLATILDI], "hammadde baglama");
  const birim = await birimBul(c, F, barkod, { tipler: ["RM", "WIP"] });
  blokeKontrol(birim);
  if (birim.durum !== D.KABUL) {
    throw hatalar.engel(`${birim.barkod} onaylanmamis malzeme (durum: ${birim.durum}). Makineye takilamaz.`, "ONAYSIZ_MALZEME", {
      lotNo: birim.lot_no,
      durum: birim.durum,
    });
  }
  if (birim.miktar <= 0) throw hatalar.engel(`${birim.barkod} tukenmis`, "TUKENMIS");
  // Is emrinin kendi recetesi (acilista kopyalanan ya da ozel recete)
  const recete = await c.query("SELECT malzeme_id FROM is_emri_recete WHERE is_emri_id = $1 AND aktif", [ie.id]);
  if (recete.rows.length && !recete.rows.some((r) => r.malzeme_id === birim.malzeme_id)) {
    throw hatalar.engel(`${birim.barkod} bu is emrinin recetesinde olmayan bir malzeme`, "RECETE_DISI");
  }
  const aktif = await bir(
    c,
    `SELECT ie.no FROM is_emri_baglama g JOIN is_emri ie ON ie.id = g.is_emri_id WHERE g.birim_id = $1 AND g.cikarma_zamani IS NULL`,
    [birim.id],
  );
  if (aktif) throw hatalar.engel(`${birim.barkod} zaten ${aktif.no} is emrine bagli`, "ZATEN_BAGLI");

  // Depo Paket 1: depo is emri icin hazirlar (Depo -> Hareketler -> Is emri hazirligi), operator okutup yukler.
  // depoHazirlikZorunlu acikken yalnizca BU is icin hazirlanmis ambalaj yuklenebilir.
  const hazir = await bir(
    c,
    `SELECT h.id, h.is_emri_id, ie.no FROM is_emri_hazirlik h JOIN is_emri ie ON ie.id = h.is_emri_id
      WHERE h.birim_id = $1 AND h.durum = 'HAZIR' FOR UPDATE OF h`,
    [birim.id],
  );
  const ayar = await firmaAyarlari(c, F);
  if (ayar.depoHazirlikZorunlu) {
    if (!hazir) {
      throw hatalar.engel(
        `${birim.barkod} depo tarafindan ${ie.no} icin hazirlanmadi. Once depo hazirlamali (Depo -> Hareketler -> Is emri hazirligi).`,
        "DEPO_HAZIRLAMADI",
      );
    }
    if (hazir.is_emri_id !== ie.id) throw hatalar.engel(`${birim.barkod} ${hazir.no} is emri icin hazirlandi; bu ise yuklenemez.`, "BASKA_ISE_HAZIRLANDI", { isEmriNo: hazir.no });
  }
  if (hazir) {
    // Bu is icin hazirlandiysa "kullanildi"; baska is icin hazirlandiysa (kural kapaliyken) o hazirlik biter
    await c.query("UPDATE is_emri_hazirlik SET durum = $2, kapanma_zamani = now() WHERE id = $1", [hazir.id, hazir.is_emri_id === ie.id ? "KULLANILDI" : "IADE"]);
  }

  if (!String(birim.yer || "").startsWith("HAT:")) {
    // Depodan dogrudan okutuldu: cekis da kaydedilir
    await olayYaz(c, ctx, { tip: OLAY.CEKIS, birimId: birim.id, isEmriId: ie.id, miktar: birim.miktar, olcuBirimi: birim.olcu_birimi, aciklama: `Depo -> ${ie.makine_kod} (yuklemede)` });
  }
  await birimGuncelle(c, ctx, birim.id, { yer: `HAT:${ie.makine_kod}` });
  await c.query(
    `INSERT INTO is_emri_baglama (firma_id, is_emri_id, birim_id, baglama_miktari, kullanici_id) VALUES ($1,$2,$3,$4,$5)`,
    [F, ie.id, birim.id, birim.miktar, ctx.kullaniciId],
  );
  await olayYaz(c, ctx, { tip: OLAY.YUKLEME, birimId: birim.id, isEmriId: ie.id, miktar: birim.miktar, olcuBirimi: birim.olcu_birimi, aciklama: `${ie.makine_kod} / ${ie.no}` });
  return { barkod: birim.barkod, lotNo: birim.lot_no, miktar: birim.miktar, olcuBirimi: birim.olcu_birimi };
}

// Karantina toplamini ve uretilen metraji dondurur (kiosk sayaclari icin)
async function sayaclar(c, ieId) {
  const r = await bir(
    c,
    // Karantina: makine basinda ayrilan ilk kayitlar (parcalara bolunenlerin alt parcalari ikinci kez sayilmaz)
    `SELECT COALESCE(sum(ilk_miktar) FILTER (WHERE tip = 'FG_LOT'), 0) AS uretilen,
            COALESCE(sum(ilk_miktar) FILTER (WHERE tip = 'KR' AND kaynak_birim_id IS NULL), 0) AS karantina,
            count(*) FILTER (WHERE tip = 'KR' AND kaynak_birim_id IS NULL) AS karantina_sayisi,
            count(*) FILTER (WHERE tip = 'FG_LOT') AS top_sayisi
       FROM birim WHERE is_emri_id = $1 AND durum <> 'IPTAL'`,
    [ieId],
  );
  return r;
}

async function baglamaKapat(c, ctx, ie, g, kalan) {
  const birim = await bir(c, "SELECT * FROM birim WHERE id = $1 FOR UPDATE", [g.birim_id]);
  kalan = yuvarla(kalan);
  if (kalan > yuvarla(g.baglama_miktari)) throw hatalar.gecersiz(`${birim.barkod}: kalan miktar baglanan miktardan (${g.baglama_miktari}) fazla olamaz`);
  const tuketilen = yuvarla(g.baglama_miktari - kalan);
  await c.query("UPDATE is_emri_baglama SET cikarma_zamani = now(), tuketilen = $1 WHERE id = $2", [tuketilen, g.id]);
  await birimGuncelle(c, ctx, birim.id, {
    miktar: kalan,
    yer: !sifirMi(kalan) ? "DEPO" : birim.yer,
    durum: !sifirMi(kalan) ? birim.durum : D.TUKENDI,
  });
  if (tuketilen > 0) {
    await olayYaz(c, ctx, { tip: OLAY.TUKETIM, birimId: birim.id, isEmriId: ie.id, miktar: tuketilen, olcuBirimi: birim.olcu_birimi, aciklama: ie.no });
  }
  if (kalan > 0) {
    await olayYaz(c, ctx, { tip: OLAY.IADE, birimId: birim.id, isEmriId: ie.id, miktar: kalan, olcuBirimi: birim.olcu_birimi, aciklama: `${ie.makine_kod} -> depo` });
  }
  return { barkod: birim.barkod, tuketilen, kalan };
}

// Miktar dengesi (bolum 11)
// Is emrinin recetesindeki HER malzeme icin (fire payi dengeyi etkilemez; yalnizca ihtiyaci buyutur): bu kadar kg tuketildiyse en fazla kac metre uretilebilirdi?
//   beklenen_i = tuketilen_kg_i * 1000 / gram_metre_i   (hic tuketilmediyse 0)
// Urun tum malzemelere ihtiyac duydugu icin beklenen = en kucuk beklenen_i.
// Uretilen = top metrajlari + karantinaya ayrilanlar (karantina da makineden cikan urundur).
async function dengeHesapla(c, ie, toleransYuzde) {
  const tuketim = await c.query(
    `SELECT b.malzeme_id, m.kod, sum(g.tuketilen) AS kg
       FROM is_emri_baglama g JOIN birim b ON b.id = g.birim_id JOIN malzeme m ON m.id = b.malzeme_id
      WHERE g.is_emri_id = $1 GROUP BY b.malzeme_id, m.kod`,
    [ie.id],
  );
  const recete = await c.query(
    `SELECT r.malzeme_id, r.gram_metre, m.kod FROM is_emri_recete r JOIN malzeme m ON m.id = r.malzeme_id
      WHERE r.is_emri_id = $1 AND r.aktif ORDER BY m.kod`,
    [ie.id],
  );
  const sayac = await sayaclar(c, ie.id);
  const kalemler = recete.rows.map((r) => {
    const t = tuketim.rows.find((x) => x.malzeme_id === r.malzeme_id);
    const kg = yuvarla(t ? t.kg : 0);
    return {
      malzeme: r.kod,
      tuketilenKg: kg,
      gramMetre: r.gram_metre,
      gerekenKg: yuvarla(((sayac.uretilen + sayac.karantina) * r.gram_metre) / 1000),
      beklenenMetraj: yuvarla((kg * 1000) / r.gram_metre, 2),
      eksik: kg === 0,
    };
  });
  const beklenen = kalemler.length ? Math.min(...kalemler.map((k) => k.beklenenMetraj)) : null;
  const uretilenToplam = yuvarla(sayac.uretilen + sayac.karantina, 2);
  const fark = beklenen !== null ? yuvarla(beklenen - uretilenToplam, 2) : null;
  const farkYuzde = beklenen ? yuvarla((fark / beklenen) * 100, 2) : beklenen === 0 && uretilenToplam > 0 ? -100 : null;
  const hedef = Number(ie.hedef_miktar);
  return {
    kalemler,
    eksikMalzeme: kalemler.filter((k) => k.eksik).map((k) => k.malzeme),
    beklenenMetraj: beklenen,
    topMetraji: sayac.uretilen,
    karantina: sayac.karantina,
    uretilenToplam,
    fark,
    farkYuzde,
    toleransYuzde,
    toleransAsildi: farkYuzde !== null && Math.abs(farkYuzde) > toleransYuzde,
    hedefMiktar: hedef,
    hedefFarki: yuvarla(uretilenToplam - hedef, 2),
    hedefGerceklesmeYuzde: hedef > 0 ? yuvarla((uretilenToplam / hedef) * 100, 2) : null,
  };
}

// Karantinaya ayirma (bolum 7.3): hatali parca KR birimi olur, karar bekler
async function karantinaAyir(c, ctx, no, { hataKodu, miktar, not, etiketKaydi = true }) {
  const F = ctx.firmaId;
  const ie = await isEmriBul(c, F, no);
  durumBekle(ie, [S.URETIMDE, S.ILK_PARCA_BEKLIYOR, S.OLCUM_BEKLIYOR, S.DURAKLATILDI], "karantina kaydi");
  const hata = await bir(c, "SELECT * FROM hata_kodu WHERE firma_id = $1 AND kod = $2 AND aktif", [F, String(hataKodu || "").toUpperCase()]);
  if (!hata) throw hatalar.gecersiz("Hata kodu bulunamadi");
  const ayar = await firmaAyarlari(c, F);
  const barkod = await yeniNumara(c, F, "KR", ayar.saatDilimi);
  const kr = await birimOlustur(c, ctx, {
    barkod, tip: "KR", urunId: ie.urun_id, isEmriId: ie.id, makineId: ie.makine_id, miktar, olcuBirimi: ie.urun_birimi,
    durum: D.KARAR_BEKLIYOR, yer: "KARANTINA",
    ek: { hataKodu: hata.kod, hataAciklama: hata.aciklama, not: d.metin(not, "Not", { zorunlu: false, max: 1000 }) },
  });
  await olayYaz(c, ctx, {
    tip: OLAY.KARANTINAYA_AYIRMA, birimId: kr.id, isEmriId: ie.id, miktar, olcuBirimi: ie.urun_birimi,
    aciklama: `${hata.kod} ${hata.aciklama}`,
  });
  // etiketKaydi: false -> etiket henuz basilmadi (el terminali; kiosk'tan basilinca kaydedilir)
  const etiket = etiketKaydi ? await etiketBas(c, ctx, kr.id) : null;
  return { karantina: kr, etiket, sayaclar: await sayaclar(c, ie.id) };
}

// Makara / top kapatma (bolum 8.1): bitmis urun lotu (FG) olusur, bagli hammaddeler soy agacina baglanir
async function makaraKapat(c, ctx, no, { metraj, agirlik, etiketKaydi = true }) {
  const F = ctx.firmaId;
  const ie = await isEmriBul(c, F, no);
  if (ie.durum === S.ILK_PARCA_BEKLIYOR) throw hatalar.engel("Ilk parca onayi verilmeden top bitirilemez", "ILK_PARCA_YOK");
  durumBekle(ie, [S.URETIMDE], "top bitirme");
  const pd = await prosesDurumu(c, ie);
  if (pd.duzeltmeBekliyor) {
    throw hatalar.engel("Son proses olcumu uygun degildi. Ayari duzeltip uygun bir proses olcumu yapmadan top kapatilamaz.", "PROSES_UYGUN_DEGIL");
  }
  if (pd.gecikti) {
    throw hatalar.engel(
      `Periyodik proses olcumu gecikti (son uygun olcum ${pd.gecenDk} dk once, aralik ${pd.aralikDk} dk). Once proses olcumu yapin.`,
      "PROSES_OLCUM_GECIKTI",
    );
  }
  if (pd.makaraOlcumuGerekli) {
    throw hatalar.engel(`Yeni ${pd.ciktiAdi} olcumu yapilmadan ${pd.ciktiAdi} kapatilamaz. Kalitenin olcmesini bekleyin.`, "MAKARA_OLCUMU_BEKLIYOR");
  }
  // Bu topun baslangici: onceki topun bitisi ya da is emrinin baslangici
  const onceki = await bir(c, "SELECT max(olusturma_zamani) AS t FROM birim WHERE is_emri_id = $1 AND tip = 'FG_LOT'", [ie.id]);
  const baslangic = onceki.t || ie.baslangic;

  // Bu top uretilirken makinede hammadde olmali; su an bagli olanlar hala kullanilabilir olmali
  const kullanilan = await c.query(
    `SELECT g.birim_id, g.cikarma_zamani, b.barkod, b.durum, b.bloke FROM is_emri_baglama g JOIN birim b ON b.id = g.birim_id
      WHERE g.is_emri_id = $1 AND (g.cikarma_zamani IS NULL OR g.cikarma_zamani >= $2)`,
    [ie.id, baslangic],
  );
  if (!kullanilan.rows.length) throw hatalar.engel("Bu top icin makineye hic hammadde baglanmamis. Once hammadde okutun.", "HAMMADDE_YOK");
  const sorunlu = kullanilan.rows.filter((x) => !x.cikarma_zamani && (x.bloke || x.durum !== D.KABUL));
  if (sorunlu.length) {
    throw hatalar.engel(
      `Makinedeki hammadde artik kullanilamaz: ${sorunlu.map((x) => `${x.barkod} (${x.bloke ? "BLOKE" : x.durum})`).join(", ")}. Kalite kararini bekleyin ya da ambalaji cikarin.`,
      "HAMMADDE_ONAYSIZ",
    );
  }

  const ayar = await firmaAyarlari(c, F);
  const lotNo = await yeniNumara(c, F, "FG", ayar.saatDilimi);
  const lot = await bir(
    c,
    `INSERT INTO lot (firma_id, no, tip, urun_id, is_emri_id, durum, olusturan) VALUES ($1,$2,'FG',$3,$4,$5,$6) RETURNING *`,
    [F, lotNo, ie.urun_id, ie.id, D.KESIM_BEKLIYOR, ctx.kullaniciId],
  );
  const top = await birimOlustur(c, ctx, {
    barkod: lotNo, tip: "FG_LOT", lotId: lot.id, urunId: ie.urun_id, isEmriId: ie.id, makineId: ie.makine_id,
    miktar: metraj, olcuBirimi: ie.urun_birimi, durum: D.KESIM_BEKLIYOR, yer: `HAT:${ie.makine_kod}`,
    ek: { baslangic, agirlik },
  });

  // Bu top uretilirken bagli olan hammaddeler -> top (soy agaci)
  for (const r of kullanilan.rows) await bagla(c, ctx, r.birim_id, top.id, "TUKETILDI");

  // Bu topun uretimi sirasinda ayrilan karantina parcalari bu lota baglanir
  // (parcalara bolunmus karantinanin alt parcalari da ayni lota girer; soy agacinda top -> ana karantina kaydi baglanir)
  const kr = await c.query("SELECT id, kaynak_birim_id FROM birim WHERE is_emri_id = $1 AND tip = 'KR' AND lot_id IS NULL", [ie.id]);
  const krKok = kr.rows.filter((r) => !r.kaynak_birim_id);
  for (const r of kr.rows) {
    await c.query("UPDATE birim SET lot_id = $1 WHERE id = $2", [lot.id, r.id]);
    if (!r.kaynak_birim_id) await bagla(c, ctx, top.id, r.id, "AYRILDI");
  }

  await olayYaz(c, ctx, { tip: OLAY.URETIM, birimId: top.id, isEmriId: ie.id, miktar: metraj, olcuBirimi: ie.urun_birimi, veri: { agirlik } });
  const etiket = etiketKaydi ? await etiketBas(c, ctx, top.id) : null;

  // Agirlik girildiyse metrajla tutarli mi? (bolum 11)
  let uyari = null;
  if (agirlik) {
    const rc = await bir(c, "SELECT sum(gram_metre) AS gm FROM is_emri_recete WHERE is_emri_id = $1 AND aktif", [ie.id]);
    if (rc.gm) {
      const beklenen = (metraj * rc.gm) / 1000;
      const fark = Math.abs(agirlik - beklenen) / beklenen;
      if (fark > 0.05) uyari = `Agirlik metrajla uyumsuz: beklenen ~${yuvarla(beklenen, 2)} kg, girilen ${agirlik} kg. Metraji kontrol edin.`;
    }
  }
  // Makara kurali: bu degisimde olcum gerekiyorsa is kaliteye paslanir; olcum uygun cikmadan sonraki makara kapatilamaz
  const sonra = await prosesDurumu(c, ie);
  let durum = S.URETIMDE;
  if (sonra.makaraOlcumuGerekli) {
    await durumDegistir(c, ctx, ie, S.OLCUM_BEKLIYOR, `${ie.cikti_adi} degisti (${lotNo}); yeni ${ie.cikti_adi} olcumu bekleniyor`);
    durum = S.OLCUM_BEKLIYOR;
  }
  return { lot, top, etiket, uyari, karantinaBaglanan: krKok.length, sayaclar: await sayaclar(c, ie.id), durum, olcumBekleniyor: durum === S.OLCUM_BEKLIYOR };
}

// Isi bitirme (bolum 8.2): bagli bobinler kalan miktarla depoya iade edilir, miktar dengesi hesaplanir
// iadeler: [{ barkod, kalanMiktar }] -- listede olmayan bagli bobinin kalani 0 sayilir (tukendi)
async function isEmriBitir(c, ctx, no, { iadeler = [], aciklama } = {}) {
  const F = ctx.firmaId;
  const ie = await isEmriBul(c, F, no);
  durumBekle(ie, [S.URETIMDE, S.OLCUM_BEKLIYOR, S.DURAKLATILDI], "bitirme");
  const acikKr = await bir(c, "SELECT count(*) AS n FROM birim WHERE is_emri_id = $1 AND tip = 'KR' AND lot_id IS NULL", [ie.id]);
  if (acikKr.n) throw hatalar.engel(`Son ${ie.cikti_adi.toLocaleLowerCase("tr")} kapatildiktan sonra ayrilan karantina parcalari var. Once son ${ie.cikti_adi.toLocaleLowerCase("tr")} kapatilmali.`, "ACIK_KARANTINA");

  const aktifler = await c.query("SELECT * FROM is_emri_baglama WHERE is_emri_id = $1 AND cikarma_zamani IS NULL FOR UPDATE", [ie.id]);
  const kapanan = [];
  for (const g of aktifler.rows) {
    const birim = await bir(c, "SELECT barkod FROM birim WHERE id = $1", [g.birim_id]);
    const iade = iadeler.find((x) => barkodCoz(x.barkod) === birim.barkod);
    const kalan = iade ? d.sayi(iade.kalanMiktar, `${birim.barkod} kalan miktar`, { min: 0 }) : 0;
    kapanan.push(await baglamaKapat(c, ctx, ie, g, kalan));
  }
  const ayar = await firmaAyarlari(c, F);
  const denge = await dengeHesapla(c, ie, ayar.dengeToleransiYuzde ?? 3);
  const yeni = denge.toleransAsildi ? S.TAMAMLANDI_FARK : S.TAMAMLANDI;
  await c.query("UPDATE is_emri SET bitis = now(), denge = $1 WHERE id = $2", [denge, ie.id]);
  await durumDegistir(c, ctx, ie, yeni, aciklama);
  return { no: ie.no, durum: yeni, denge, kapananBaglamalar: kapanan };
}

module.exports = {
  isEmriBul, durumBekle, durumDegistir, prosesDurumu, sayaclar, baglamaKapat, dengeHesapla,
  isEmriBaslat, isEmriDuraklat, bobinBagla, karantinaAyir, makaraKapat, isEmriBitir,
};
