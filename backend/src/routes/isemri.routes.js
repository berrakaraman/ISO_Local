// Is emri ve kiosk akisi (bolum 6.3, 7, 8.1, 8.2, 11)
const express = require("express");
const { pool, tx, bir } = require("../config/db");
const { sar, hatalar } = require("../lib/hata");
const d = require("../lib/dogrula");
const { barkodCoz } = require("../lib/barkod");
const { ROLLER, BIRIM_DURUM: D, IS_EMRI_DURUM: S, OLAY } = require("../lib/sabitler");
const { rol } = require("../middleware/auth");
const { yeniNumara } = require("../services/numara");
const { olayYaz, izYaz, farklar } = require("../services/iz");
const { etiketBas, etiketDurumuSql } = require("../services/etiket");
const { birimBul, birimOlustur, bagla, birimGuncelle, blokeKontrol, firmaAyarlari } = require("../services/birim");
const { onayOlustur, onayKontrol, onaySifirla, onayEsitle } = require("../services/onay");
const { yuvarla, sifirMi } = require("../lib/miktar");
const { aletKontrol } = require("../services/alet");
const { makineKurali, makaraKurali, sureKurali, olcumYetkili, urunHazirMi } = require("../services/makine");
const { isEmriReceteYaz, isEmriRecetesi, ihtiyac } = require("../services/recete");
const { isEmriStokKontrolEt, ACIK_IS: STOK_ACIK_IS } = require("../services/stok");
// Baslat / duraklat / bagla / makara / karantina / bitir: web ve el terminali ayni kodu kullanir
const {
  isEmriBul, durumBekle, durumDegistir, prosesDurumu, sayaclar, baglamaKapat, dengeHesapla,
  isEmriBaslat, isEmriDuraklat, bobinBagla, karantinaAyir, makaraKapat, isEmriBitir,
} = require("../services/isemri-islem");

const router = express.Router();

// Urun karti uretime hazir mi? (services/makine.js -> urunHazirMi). Hazir degilse is emri acilmaz (bolum 6.3, 11).

// Is emrinin urunu: bu firmanin, aktif ve bu makinede uretime hazir (makine cinsinin olcum kuralina gore) olmali
async function urunHazirla(c, F, urunId, kural) {
  const urun = await bir(c, "SELECT * FROM urun WHERE id = $1 AND firma_id = $2", [urunId, F]);
  if (!urun) throw hatalar.gecersiz("Urun bulunamadi");
  if (!urun.aktif) throw hatalar.engel(`${urun.kod} pasif; is emrinde secilemez`, "URUN_PASIF");
  const eksik = await urunHazirMi(c, urun.id, kural.olcum_kurali);
  if (eksik.length) throw hatalar.engel(`${urun.kod} urun kartinda eksik var: ${eksik.join(", ")}. Tanimlar'dan tamamlayin.`, "URUN_KARTI_EKSIK");
  return urun;
}

// POST /api/is-emirleri  { makineId, urunId, hedefMiktar, planlananTarih?, oncelik?, musteriId?, siparisNo?, aciklama?, atananId,
//                         recete?: { kalemler: [{ malzemeId, gramMetre }], fireYuzde?, gerekce? } }
// Recete verilmezse urunun gecerli recetesi is emrine kopyalanir. Verilir ve standarttan farkliysa "ozel recete" olur
// (gerekce zorunlu). Hammadde ihtiyaci fire payiyla hesaplanir.
// Urun is emrinde secilir: her urun her makinede uretilebilir (17 Aralik 2026 karari). Urun karti uretime hazir olmali
// (recete, kontrol plani; makinenin cinsi proses olcumu istiyorsa proses kontrol plani da).
router.post(
  "/",
  rol(ROLLER.SEF),
  sar(async (req, res) => {
    const b = req.body;
    const urunId = d.metin(b.urunId, "Urun", { max: 40 });
    const makineId = d.metin(b.makineId, "Makine", { max: 40 });
    const hedef = d.sayi(b.hedefMiktar, "Hedef miktar", { pozitif: true });
    const oncelik = d.sayi(b.oncelik, "Oncelik", { zorunlu: false, min: 1, max: 5 }) ?? 3;
    const sonuc = await tx(async (c) => {
      const F = req.ctx.firmaId;
      const makine = await bir(c, "SELECT * FROM makine WHERE id = $1 AND firma_id = $2 AND aktif", [makineId, F]);
      if (!makine) throw hatalar.gecersiz("Makine bulunamadi veya pasif");
      const kural = await makineKurali(c, makine.id);
      const urun = await urunHazirla(c, F, urunId, kural);
      if (b.musteriId) {
        const mu = await bir(c, "SELECT 1 FROM musteri WHERE id = $1 AND firma_id = $2 AND aktif", [b.musteriId, F]);
        if (!mu) throw hatalar.gecersiz("Musteri bulunamadi veya pasif");
      }
      if (b.planlananTarih && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.planlananTarih))) throw hatalar.gecersiz("Planlanan tarih YYYY-AA-GG olmali");
      const ayar = await firmaAyarlari(c, F);
      const atananId = d.metin(b.atananId, "Is emrini onaylayacak kisi", { zorunlu: ayar.isEmriOnayZorunlu !== false, max: 40 });
      const no = await yeniNumara(c, F, "IE", ayar.saatDilimi);
      const ie = await bir(
        c,
        `INSERT INTO is_emri (firma_id, no, urun_id, makine_id, hedef_miktar, planlanan_tarih, oncelik, musteri_id, siparis_no, aciklama, olusturan)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [F, no, urun.id, makine.id, hedef, b.planlananTarih || null, oncelik, b.musteriId || null,
          d.metin(b.siparisNo, "Siparis no", { zorunlu: false, max: 60 }), d.metin(b.aciklama, "Aciklama", { zorunlu: false, max: 1000 }),
          req.ctx.kullaniciId],
      );
      const rc = await isEmriReceteYaz(c, req.ctx, ie, urun.id, b.recete || null);
      // Depo Paket 1: depoda yeterli onayli hammadde yoksa is emri acilmaz (firma ayari; hata olunca hicbir sey kaydedilmez)
      const stok = ayar.isEmriStokKontrolu ? await isEmriStokKontrolEt(c, F, ie.id) : null;
      await olayYaz(c, req.ctx, { tip: OLAY.IS_EMRI_ACILDI, isEmriId: ie.id, miktar: hedef, olcuBirimi: urun.olcu_birimi, aciklama: `${urun.kod} - ${makine.kod}` });
      await izYaz(c, req.ctx, {
        tablo: "is_emri", kayitId: ie.id, islem: "EKLEME",
        degisiklikler: [
          { alan: "is_emri", eski: null, yeni: `${no} - ${urun.kod} ${hedef} ${urun.olcu_birimi} - ${makine.kod}` },
          { alan: "recete", eski: null, yeni: `${rc.ozel ? "Ozel" : `Rev ${rc.surumNo}`}: ${rc.ozet}${rc.fireYuzde ? ` (fire %${rc.fireYuzde})` : ""}` },
        ],
        gerekce: rc.ozel ? rc.gerekce : undefined,
      });
      const onay = atananId ? await onayOlustur(c, req.ctx, { kayitTuru: "IS_EMRI", kayitNo: no, atananId }) : null;
      const guncel = await bir(c, "SELECT * FROM is_emri WHERE id = $1", [ie.id]);
      return {
        isEmri: guncel, hammaddeIhtiyaci: ihtiyac(rc.kalemler, hedef, rc.fireYuzde),
        recete: { ozel: rc.ozel, surumNo: rc.surumNo, fireYuzde: rc.fireYuzde, gerekce: rc.gerekce }, onay,
        stok: stok ? stok.satirlar : null,
      };
    });
    res.status(201).json(sonuc);
  }),
);

// GET /api/is-emirleri?makine=OR03&durum=PLANLANDI,URETIMDE
router.get(
  "/",
  sar(async (req, res) => {
    const durum = req.query.durum ? String(req.query.durum).split(",") : null;
    const makine = req.query.makine ? String(req.query.makine).toUpperCase() : null;
    const r = await pool.query(
      `SELECT ie.id, ie.no, ie.durum, ie.hedef_miktar, ie.planlanan_tarih, ie.oncelik, ie.siparis_no, ie.aciklama,
              ie.baslangic, ie.bitis, ie.olusturma_zamani, ie.denge, ie.recete_ozel, ie.fire_yuzde,
              u.kod AS urun_kod, u.ad AS urun_ad, u.olcu_birimi, m.kod AS makine_kod, m.cikti_adi, mu.unvan AS musteri,
              COALESCE(s.uretilen, 0) AS uretilen, COALESCE(s.karantina, 0) AS karantina,
              COALESCE(s.top_sayisi, 0) AS top_sayisi, COALESCE(s.kr_sayisi, 0) AS kr_sayisi, COALESCE(s.bekleyen_etiket, 0) AS bekleyen_etiket,
              ko.ad_soyad AS olusturan_ad, ki.ad_soyad AS iptal_eden_ad, ie.iptal_zamani, ie.iptal_gerekcesi,
              o.id AS onay_id, o.durum AS onay_durum, o.atanan AS onay_atanan_id, ka.ad_soyad AS onay_atanan_ad,
              o.karar_zamani AS onay_karar_zamani, o.karar_notu AS onay_karar_notu, kk.ad_soyad AS onay_karar_veren_ad
         FROM is_emri ie
         JOIN urun u ON u.id = ie.urun_id
         JOIN makine m ON m.id = ie.makine_id
         LEFT JOIN musteri mu ON mu.id = ie.musteri_id
         LEFT JOIN kullanici ko ON ko.id = ie.olusturan
         LEFT JOIN kullanici ki ON ki.id = ie.iptal_eden
         LEFT JOIN onay o ON o.firma_id = ie.firma_id AND o.kayit_turu = 'IS_EMRI' AND o.kayit_no = ie.no
         LEFT JOIN kullanici ka ON ka.id = o.atanan
         LEFT JOIN kullanici kk ON kk.id = o.karar_veren
         LEFT JOIN LATERAL (
           SELECT sum(ilk_miktar) FILTER (WHERE tip = 'FG_LOT') AS uretilen,
                  sum(ilk_miktar) FILTER (WHERE tip = 'KR' AND kaynak_birim_id IS NULL) AS karantina,
                  count(*) FILTER (WHERE tip = 'FG_LOT')::int AS top_sayisi,
                  count(*) FILTER (WHERE tip = 'KR' AND kaynak_birim_id IS NULL)::int AS kr_sayisi,
                  -- Etiketi henuz basilmamis: makara, karar bekleyen karantina parcasi (el terminalinden gelenler)
                  -- ve karantina kararindan cikan yeni parca (FG)
                  count(*) FILTER (WHERE (tip = 'FG_LOT' OR (tip = 'KR' AND durum IN ('KARAR_BEKLIYOR','YENIDEN_ISLEME'))
                                          OR (tip = 'FG' AND EXISTS (SELECT 1 FROM birim k WHERE k.id = birim.kaynak_birim_id AND k.tip = 'KR')))
                                     AND NOT EXISTS (SELECT 1 FROM etiket_baskisi e WHERE e.birim_id = birim.id))::int AS bekleyen_etiket
             FROM birim WHERE is_emri_id = ie.id AND tip IN ('FG_LOT','KR','FG') AND durum <> 'IPTAL') s ON true
        WHERE ie.firma_id = $1 AND ($2::text[] IS NULL OR ie.durum = ANY($2)) AND ($3::text IS NULL OR m.kod = $3)
        ORDER BY ie.olusturma_zamani DESC
        LIMIT 500`,
      [req.ctx.firmaId, durum, makine],
    );
    res.json(r.rows);
  }),
);

// GET /api/is-emirleri/:no/ciktilar -> is emrinin makaralari, karantina parcalari ve karantina kararindan cikan
// yeni parcalar (FG) + etiket durumu. (Uretim Emri listesinde satirin altinda acilir; kiosk'ta etiket buradan basilir)
// kaynak_barkod: alt parcanin / yeni parcanin geldigi karantina kaydi. Iptal edilen yeni parcalar da gelir
// (karar geri alindi: etiketi parcadan sokulmeli), iptal edilen alt karantina parcalari gelmez.
router.get(
  "/:no/ciktilar",
  sar(async (req, res) => {
    const ie = await isEmriBul(pool, req.ctx.firmaId, req.params.no, { kilit: false });
    const r = await pool.query(
      `SELECT b.barkod, b.tip, b.ilk_miktar, b.olcu_birimi, b.durum, b.olusturma_zamani, b.ek->>'hataKodu' AS hata_kodu,
              h.aciklama AS hata_aciklama, k.ad_soyad AS kaydeden_ad, kb.barkod AS kaynak_barkod,
              (b.ek->>'sartliKabul')::boolean AS sartli_kabul,
              et.etiket_kopya, et.etiket_zamani, et.etiket_kisi
         FROM birim b
         LEFT JOIN birim kb ON kb.id = b.kaynak_birim_id
         LEFT JOIN kullanici k ON k.id = b.olusturan
         LEFT JOIN hata_kodu h ON h.firma_id = b.firma_id AND h.kod = b.ek->>'hataKodu'
         ${etiketDurumuSql("b")}
        WHERE b.is_emri_id = $1
          AND ((b.tip IN ('FG_LOT','KR') AND b.durum <> 'IPTAL') OR (b.tip = 'FG' AND kb.tip = 'KR'))
        ORDER BY b.olusturma_zamani DESC, b.sira`,
      [ie.id],
    );
    res.json(r.rows);
  }),
);

// GET /api/is-emirleri/:no  -> kiosk ve detay ekrani icin her sey
router.get(
  "/:no",
  sar(async (req, res) => {
    const F = req.ctx.firmaId;
    const ie = await isEmriBul(pool, F, req.params.no, { kilit: false });
    const [baglamalar, birimler, olcumler, karakteristikler, recete, sayac] = await Promise.all([
      pool.query(
        `SELECT g.*, b.barkod, b.miktar AS guncel_miktar, b.olcu_birimi, l.no AS lot_no, m.kod AS malzeme_kod, m.ad AS malzeme_ad
           FROM is_emri_baglama g JOIN birim b ON b.id = g.birim_id LEFT JOIN lot l ON l.id = b.lot_id
           LEFT JOIN malzeme m ON m.id = b.malzeme_id
          WHERE g.is_emri_id = $1 ORDER BY g.baglama_zamani`,
        [ie.id],
      ),
      pool.query(
        `SELECT b.id, b.barkod, b.tip, b.ilk_miktar, b.miktar, b.olcu_birimi, b.durum, b.bloke, b.ek, b.olusturma_zamani,
                b.kaynak_birim_id, l.no AS lot_no, k.sicil_no AS operator_sicil
           FROM birim b LEFT JOIN lot l ON l.id = b.lot_id LEFT JOIN kullanici k ON k.id = b.olusturan
          WHERE b.is_emri_id = $1 AND b.tip IN ('FG_LOT','KR') ORDER BY b.olusturma_zamani`,
        [ie.id],
      ),
      pool.query(
        `SELECT o.*, k.ad AS karakteristik, k.alt_sinir, k.ust_sinir, k.olcu_birimi
           FROM olcum o LEFT JOIN karakteristik k ON k.id = o.karakteristik_id
          WHERE o.is_emri_id = $1 ORDER BY o.zaman`,
        [ie.id],
      ),
      pool.query("SELECT * FROM karakteristik WHERE urun_id = $1 AND aktif ORDER BY asama, sira", [ie.urun_id]),
      isEmriRecetesi(pool, ie.id),
      sayaclar(pool, ie.id),
    ]);
    const proses = await prosesDurumu(pool, ie);
    const k = await makineKurali(pool, ie.makine_id);
    const rs = ie.recete_surum_id ? await bir(pool, "SELECT surum_no FROM recete_surum WHERE id = $1", [ie.recete_surum_id]) : null;
    res.json({
      isEmri: ie,
      makine: {
        kod: k.kod, ad: k.ad, cinsAd: k.cins_ad, ciktiAdi: k.cikti_adi, parcaAdi: k.parca_adi,
        olcumKurali: k.olcum_kurali, olcumHerMakara: k.olcum_her_makara, olcumAraligiDk: k.olcum_araligi_dk,
        olcumUyariDk: k.olcum_uyari_dk, olcumuYapan: k.olcumu_yapan,
      },
      prosesDurumu: proses,
      sayaclar: sayac,
      baglamalar: baglamalar.rows,
      toplar: birimler.rows.filter((b) => b.tip === "FG_LOT"),
      // Makine basinda ayrilan ana kayitlar (parcalara bolunenlerin alt parcalari F-04'te)
      karantinalar: birimler.rows.filter((b) => b.tip === "KR" && !b.kaynak_birim_id),
      olcumler: olcumler.rows,
      karakteristikler: karakteristikler.rows,
      // Bu isin recetesi (acilista kopyalanan ya da sefin girdigi ozel recete)
      recete: recete.map((r) => ({ ...r, malzeme_kod: r.kod, malzeme_ad: r.ad })),
      receteBilgi: {
        surumNo: rs?.surum_no ?? null, ozel: ie.recete_ozel, gerekce: ie.recete_gerekce, fireYuzde: ie.fire_yuzde,
        ihtiyac: ihtiyac(recete, ie.hedef_miktar, ie.fire_yuzde),
      },
    });
  }),
);

// POST /api/is-emirleri/:no/baslat
router.post(
  "/:no/baslat",
  rol(ROLLER.OPERATOR, ROLLER.SEF),
  sar(async (req, res) => {
    const sonuc = await tx((c) => isEmriBaslat(c, req.ctx, req.params.no));
    res.json(sonuc);
  }),
);

// POST /api/is-emirleri/:no/bagla  { barkod }  -> hammadde/masura makineye takildi (bolum 7.1)
router.post(
  "/:no/bagla",
  rol(ROLLER.OPERATOR, ROLLER.SEF),
  sar(async (req, res) => {
    const sonuc = await tx((c) => bobinBagla(c, req.ctx, req.params.no, req.body.barkod));
    res.json(sonuc);
  }),
);

// Bir baglamayi kapatir: tuketilen = baglanan - kalan
// POST /api/is-emirleri/:no/cikar  { barkod, kalanMiktar }  -> uretim sirasinda biten/degisen bobin
router.post(
  "/:no/cikar",
  rol(ROLLER.OPERATOR, ROLLER.SEF),
  sar(async (req, res) => {
    const sonuc = await tx(async (c) => {
      const F = req.ctx.firmaId;
      const ie = await isEmriBul(c, F, req.params.no);
      durumBekle(ie, [S.ILK_PARCA_BEKLIYOR, S.URETIMDE, S.OLCUM_BEKLIYOR, S.DURAKLATILDI], "hammadde cikarma");
      if (req.body.kalanMiktar === undefined || req.body.kalanMiktar === "") throw hatalar.gecersiz("Kalan miktar zorunlu (bitmisse 0 girin)");
      const birim = await birimBul(c, F, req.body.barkod, { kilit: false });
      const g = await bir(c, "SELECT * FROM is_emri_baglama WHERE is_emri_id = $1 AND birim_id = $2 AND cikarma_zamani IS NULL FOR UPDATE", [ie.id, birim.id]);
      if (!g) throw hatalar.engel(`${birim.barkod} bu is emrine bagli degil`, "BAGLI_DEGIL");
      return baglamaKapat(c, req.ctx, ie, g, d.sayi(req.body.kalanMiktar ?? 0, "Kalan miktar", { min: 0 }));
    });
    res.json(sonuc);
  }),
);

// POST /api/is-emirleri/:no/ilk-parca  { olcumler: [{ karakteristikId, deger }] }  (bolum 7.2)
router.post(
  "/:no/ilk-parca",
  rol(ROLLER.KALITE, ROLLER.OPERATOR),
  sar(async (req, res) => {
    const olcumler = d.dizi(req.body.olcumler, "Olcumler", { min: 1, max: 50 });
    const sonuc = await tx(async (c) => {
      const F = req.ctx.firmaId;
      const ie = await isEmriBul(c, F, req.params.no);
      durumBekle(ie, [S.ILK_PARCA_BEKLIYOR], "ilk parca onayi");
      const ayar = await firmaAyarlari(c, F);
      const alet = await aletKontrol(c, F, req.body.aletKod, { zorunlu: ayar.olcumAletiZorunlu === true });
      const kalite = req.kullanici.roller.some((r) => r === ROLLER.KALITE || r === ROLLER.ADMIN);
      // Kim onaylar: makine cinsinde belirlenir (Tanimlar -> Makine cinsleri -> "Ilk parca ve makara olcumunu kim yapar")
      const mk = await makineKurali(c, ie.makine_id);
      if (!olcumYetkili(req.kullanici, mk.olcumu_yapan)) throw hatalar.yasak("Ilk parca onayini kalite verir");

      const kars = await c.query("SELECT * FROM karakteristik WHERE urun_id = $1 AND asama = 'ILK_PARCA' AND aktif", [ie.urun_id]);
      const eksik = kars.rows.filter((k) => !olcumler.some((o) => o.karakteristikId === k.id));
      if (eksik.length) throw hatalar.gecersiz(`Eksik olcum: ${eksik.map((k) => k.ad).join(", ")}`);
      const deneme = (await bir(c, "SELECT COALESCE(max(deneme_no),0)+1 AS n FROM olcum WHERE is_emri_id = $1 AND asama = 'ILK_PARCA'", [ie.id])).n;

      const sonuclar = [];
      for (const o of olcumler) {
        const k = kars.rows.find((x) => x.id === o.karakteristikId);
        if (!k) throw hatalar.gecersiz("Karakteristik bu urunun ilk parca planinda yok");
        const deger = d.sayi(o.deger, k.ad);
        const uygun = (k.alt_sinir === null || deger >= k.alt_sinir) && (k.ust_sinir === null || deger <= k.ust_sinir);
        await c.query(
          `INSERT INTO olcum (firma_id, is_emri_id, karakteristik_id, asama, deger, sonuc, deneme_no, kullanici_id, alet_id)
           VALUES ($1,$2,$3,'ILK_PARCA',$4,$5,$6,$7,$8)`,
          [F, ie.id, k.id, deger, uygun ? "UYGUN" : "UYGUN_DEGIL", deneme, req.ctx.kullaniciId, alet?.id || null],
        );
        sonuclar.push({ karakteristik: k.ad, deger, altSinir: k.alt_sinir, ustSinir: k.ust_sinir, uygun });
      }
      const hepsiUygun = sonuclar.every((s) => s.uygun);
      await olayYaz(c, req.ctx, {
        tip: OLAY.ILK_PARCA, isEmriId: ie.id, aciklama: hepsiUygun ? "Ilk parca onaylandi" : "Ilk parca uygun degil",
        veri: { deneme, sonuclar, onaylayanRol: kalite ? "KALITE" : "OPERATOR" },
      });
      if (hepsiUygun) await durumDegistir(c, req.ctx, ie, S.URETIMDE);
      return { onaylandi: hepsiUygun, deneme, sonuclar, durum: hepsiUygun ? S.URETIMDE : ie.durum };
    });
    res.json(sonuc);
  }),
);

// POST /api/is-emirleri/:no/karantina  { hataKodu, miktar, not? }  (bolum 7.3)
router.post(
  "/:no/karantina",
  rol(ROLLER.OPERATOR, ROLLER.SEF, ROLLER.KALITE),
  sar(async (req, res) => {
    const miktar = d.sayi(req.body.miktar, "Miktar", { pozitif: true });
    const sonuc = await tx((c) => karantinaAyir(c, req.ctx, req.params.no, { hataKodu: req.body.hataKodu, miktar, not: req.body.not }));
    res.status(201).json(sonuc);
  }),
);

// POST /api/is-emirleri/:no/top-bitir  { metraj, agirlik? }  -> bitmis urun lotu (bolum 8.1)
router.post(
  "/:no/top-bitir",
  rol(ROLLER.OPERATOR, ROLLER.SEF),
  sar(async (req, res) => {
    const metraj = d.sayi(req.body.metraj, "Metraj", { pozitif: true });
    const agirlik = d.sayi(req.body.agirlik, "Agirlik", { zorunlu: false, pozitif: true });
    const sonuc = await tx((c) => makaraKapat(c, req.ctx, req.params.no, { metraj, agirlik }));
    res.status(201).json(sonuc);
  }),
);

// POST /api/is-emirleri/:no/duraklat  { gerekce? }  -> is durur (mola, ariza, malzeme bekleme...).
// Durus suresi tutulmaz; ariza / bakim KYS'de elle kaydedilir (makine, tarih, durus dk).
router.post(
  "/:no/duraklat",
  rol(ROLLER.OPERATOR, ROLLER.SEF),
  sar(async (req, res) => {
    const gerekce = d.metin(req.body.gerekce, "Aciklama", { zorunlu: false, max: 1000 });
    const sonuc = await tx((c) => isEmriDuraklat(c, req.ctx, req.params.no, gerekce));
    res.json(sonuc);
  }),
);

// POST /api/is-emirleri/:no/proses-olcum  { olcumler: [{ karakteristikId, deger }], aletKod? }
// Uretim sirasinda proses kontrolu. Iki durumda yapilir:
//  - "Olcum bekliyor" (makara degisti): yeni makaranin basindan olcum. Kimin yapacagi makine cinsinde
//    belirlenir (yalnizca kalite ya da kalite veya operator). Uygunsa is "Uretimde"ye doner.
//  - "Uretimde": periyodik (sureye gore) ya da istege bagli olcum.
// Bir deger bile tolerans disiysa is emri otomatik DURAKLATILDI olur. Ayar duzeltilip "Devam et" denince
// makara kuralinda is yeniden "Olcum bekliyor"a doner; uygun olcum olmadan makara kapatilamaz.
router.post(
  "/:no/proses-olcum",
  rol(ROLLER.OPERATOR, ROLLER.KALITE, ROLLER.SEF),
  sar(async (req, res) => {
    const olcumler = d.dizi(req.body.olcumler, "Olcumler", { min: 1, max: 50 });
    const sonuc = await tx(async (c) => {
      const F = req.ctx.firmaId;
      const ie = await isEmriBul(c, F, req.params.no);
      durumBekle(ie, [S.URETIMDE, S.OLCUM_BEKLIYOR], "proses olcumu");
      const mk = await makineKurali(c, ie.makine_id);
      const makaraOlcumu = ie.durum === S.OLCUM_BEKLIYOR;
      if (makaraOlcumu && !olcumYetkili(req.kullanici, mk.olcumu_yapan)) {
        throw hatalar.yasak(`Yeni ${mk.cikti_adi} olcumunu kalite yapar`);
      }
      const ayar = await firmaAyarlari(c, F);
      const alet = await aletKontrol(c, F, req.body.aletKod, { zorunlu: ayar.olcumAletiZorunlu === true });
      const kars = (await c.query("SELECT * FROM karakteristik WHERE urun_id = $1 AND asama = 'PROSES' AND aktif ORDER BY sira", [ie.urun_id])).rows;
      if (!kars.length) throw hatalar.engel(`${ie.urun_kod} icin proses kontrol plani tanimli degil`, "KONTROL_PLANI_YOK");
      const eksik = kars.filter((k) => !olcumler.some((o) => o.karakteristikId === k.id));
      if (eksik.length) throw hatalar.gecersiz(`Eksik olcum: ${eksik.map((k) => k.ad).join(", ")}`);
      const deneme = (await bir(c, "SELECT COALESCE(max(deneme_no),0)+1 AS n FROM olcum WHERE is_emri_id = $1 AND asama = 'PROSES'", [ie.id])).n;
      const sonuclar = [];
      for (const o of olcumler) {
        const k = kars.find((x) => x.id === o.karakteristikId);
        if (!k) throw hatalar.gecersiz("Karakteristik bu urunun proses planinda yok");
        const deger = d.sayi(o.deger, k.ad);
        const uygun = (k.alt_sinir === null || deger >= k.alt_sinir) && (k.ust_sinir === null || deger <= k.ust_sinir);
        await c.query(
          `INSERT INTO olcum (firma_id, is_emri_id, karakteristik_id, asama, deger, sonuc, deneme_no, kullanici_id, alet_id)
           VALUES ($1,$2,$3,'PROSES',$4,$5,$6,$7,$8)`,
          [F, ie.id, k.id, deger, uygun ? "UYGUN" : "UYGUN_DEGIL", deneme, req.ctx.kullaniciId, alet?.id || null],
        );
        sonuclar.push({ karakteristik: k.ad, deger, altSinir: k.alt_sinir, ustSinir: k.ust_sinir, uygun });
      }
      const hepsiUygun = sonuclar.every((x) => x.uygun);
      // Son uygun olcum: bu ana kadar uretilen ve henuz top olarak kapanmamis kisim suphelidir
      const onceki = await bir(
        c,
        "SELECT max(zaman) AS t FROM olcum WHERE is_emri_id = $1 AND asama IN ('ILK_PARCA','PROSES') AND sonuc = 'UYGUN' AND NOT (asama = 'PROSES' AND deneme_no = $2)",
        [ie.id, deneme],
      );
      await olayYaz(c, req.ctx, {
        tip: OLAY.PROSES_OLCUM, isEmriId: ie.id,
        aciklama: makaraOlcumu
          ? (hepsiUygun ? `Yeni ${mk.cikti_adi} olcumu uygun` : `Yeni ${mk.cikti_adi} olcumu tolerans disi - is emri durduruldu`)
          : (hepsiUygun ? "Proses olcumu uygun" : "Proses olcumu tolerans disi - is emri durduruldu"),
        veri: { deneme, sonuclar, makaraOlcumu },
      });
      if (hepsiUygun && makaraOlcumu) {
        await durumDegistir(c, req.ctx, ie, S.URETIMDE, `Yeni ${mk.cikti_adi} olcumu uygun`);
      }
      if (!hepsiUygun) {
        await durumDegistir(c, req.ctx, ie, S.DURAKLATILDI,
          `Proses olcumu tolerans disi: ${sonuclar.filter((x) => !x.uygun).map((x) => `${x.karakteristik} ${x.deger}`).join(", ")}`);
      }
      return {
        uygun: hepsiUygun,
        makaraOlcumu,
        deneme,
        sonuclar,
        durum: hepsiUygun ? S.URETIMDE : S.DURAKLATILDI,
        supheliAralik: hepsiUygun ? null : { baslangic: onceki.t, bitis: new Date().toISOString() },
      };
    });
    res.json(sonuc);
  }),
);

// POST /api/is-emirleri/:no/bitir  { iadeler: [{ barkod, kalanMiktar }], aciklama? }  (bolum 8.2)
router.post(
  "/:no/bitir",
  rol(ROLLER.OPERATOR, ROLLER.SEF),
  sar(async (req, res) => {
    const iadeler = Array.isArray(req.body.iadeler) ? req.body.iadeler : [];
    const sonuc = await tx((c) => isEmriBitir(c, req.ctx, req.params.no, { iadeler, aciklama: req.body.aciklama }));
    res.json(sonuc);
  }),
);

// POST /api/is-emirleri/:no/fark-aciklamasi  { aciklama }  -> sef farki aciklar
router.post(
  "/:no/fark-aciklamasi",
  rol(ROLLER.SEF),
  sar(async (req, res) => {
    const aciklama = d.metin(req.body.aciklama, "Aciklama", { max: 2000 });
    const sonuc = await tx(async (c) => {
      const ie = await isEmriBul(c, req.ctx.firmaId, req.params.no);
      durumBekle(ie, [S.TAMAMLANDI_FARK], "fark aciklamasi");
      await c.query("UPDATE is_emri SET denge = denge || jsonb_build_object('farkAciklamasi', $1::text) WHERE id = $2", [aciklama, ie.id]);
      await durumDegistir(c, req.ctx, ie, S.TAMAMLANDI, aciklama);
      return { no: ie.no, durum: S.TAMAMLANDI };
    });
    res.json(sonuc);
  }),
);

// PATCH /api/is-emirleri/:no  { hedefMiktar?, makineId?, urunId?, oncelik?, planlananTarih?, gerekce }
// Urun ve makine yalnizca baslamamis is emrinde degisir; degisirse onay sifirlanir.
router.patch(
  "/:no",
  rol(ROLLER.SEF),
  sar(async (req, res) => {
    const b = req.body;
    const sonuc = await tx(async (c) => {
      const ie = await isEmriBul(c, req.ctx.firmaId, req.params.no);
      if ([S.TAMAMLANDI, S.TAMAMLANDI_FARK, S.IPTAL].includes(ie.durum)) throw hatalar.engel("Kapanmis is emri degistirilemez", "YANLIS_DURUM");
      const yeni = {};
      if ("hedefMiktar" in b) yeni.hedef_miktar = d.sayi(b.hedefMiktar, "Hedef miktar", { pozitif: true });
      if ("oncelik" in b) yeni.oncelik = d.sayi(b.oncelik, "Oncelik", { min: 1, max: 5 });
      if ("planlananTarih" in b) yeni.planlanan_tarih = b.planlananTarih || null;
      if ("makineId" in b || "urunId" in b) {
        if (ie.durum !== S.PLANLANDI) throw hatalar.engel("Makine ve urun yalnizca baslamamis is emrinde degistirilebilir", "YANLIS_DURUM");
        let makineId = ie.makine_id;
        if ("makineId" in b) {
          const mk = await bir(c, "SELECT id FROM makine WHERE id = $1 AND firma_id = $2 AND aktif", [d.metin(b.makineId, "Makine", { max: 40 }), req.ctx.firmaId]);
          if (!mk) throw hatalar.gecersiz("Makine bulunamadi veya pasif");
          makineId = mk.id;
        }
        // Yeni makinenin cinsi proses olcumu istiyorsa urunun proses kontrol plani olmali
        const urun = await urunHazirla(c, req.ctx.firmaId, "urunId" in b ? d.metin(b.urunId, "Urun", { max: 40 }) : ie.urun_id, await makineKurali(c, makineId));
        if (makineId !== ie.makine_id) yeni.makine_id = makineId;
        if (urun.id !== ie.urun_id) yeni.urun_id = urun.id;
      }
      if ("planlananTarih" in b && b.planlananTarih && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.planlananTarih))) throw hatalar.gecersiz("Planlanan tarih YYYY-AA-GG olmali");
      // Recete yalnizca baslamamis iste degisir. Urun degisirse yeni urunun recetesi kopyalanir (ya da verilen recete).
      const receteDegisir = "recete" in b || !!yeni.urun_id;
      if ("recete" in b && ie.durum !== S.PLANLANDI) throw hatalar.engel("Recete yalnizca baslamamis is emrinde degistirilebilir", "YANLIS_DURUM");
      const kolonlar = Object.keys(yeni);
      if (!kolonlar.length && !receteDegisir) throw hatalar.gecersiz("Degistirilecek alan yok");
      const gerekce = d.metin(b.gerekce, "Gerekce", { zorunlu: ie.durum !== S.PLANLANDI, max: 1000 });
      const set = kolonlar.map((k, i) => `${k} = $${i + 2}`).join(", ");
      const r = kolonlar.length
        ? await bir(c, `UPDATE is_emri SET ${set} WHERE id = $1 RETURNING *`, [ie.id, ...kolonlar.map((k) => yeni[k])])
        : ie;
      const degisenler = farklar(ie, yeni, kolonlar);
      if (receteDegisir) {
        const eskiRecete = await isEmriRecetesi(c, ie.id);
        const eskiOzet = `${eskiRecete.map((x) => `${x.kod} ${Number(x.gram_metre)}`).join(" + ")}${ie.fire_yuzde ? ` (fire %${Number(ie.fire_yuzde)})` : ""}`;
        const rc = await isEmriReceteYaz(c, req.ctx, ie, yeni.urun_id || ie.urun_id, b.recete || null);
        const yeniOzet = `${rc.ozet}${rc.fireYuzde ? ` (fire %${rc.fireYuzde})` : ""}`;
        if (yeniOzet !== eskiOzet) degisenler.push({ alan: "recete", eski: eskiOzet, yeni: `${rc.ozel ? "Ozel" : `Rev ${rc.surumNo}`}: ${yeniOzet}` });
        if (rc.ozel && rc.gerekce && !b.gerekce) b.gerekce = rc.gerekce;
      }
      if (!degisenler.length && !kolonlar.length) throw hatalar.gecersiz("Degisiklik yok");
      await izYaz(c, req.ctx, { tablo: "is_emri", kayitId: ie.id, islem: "GUNCELLEME", degisiklikler: degisenler, gerekce: gerekce || b.gerekce });
      // Onaylanmis ama baslamamis is emrinin miktari/makinesi/urunu/recetesi degisirse onay gecersiz olur, yeniden onay gerekir
      const kritik = degisenler.some((x) => ["hedef_miktar", "makine_id", "urun_id", "recete"].includes(x.alan));
      // Depo Paket 1: miktar / urun / recete degisirse yeni ihtiyac depodan karsilanabilmeli (firma ayari)
      if (degisenler.some((x) => ["hedef_miktar", "urun_id", "recete"].includes(x.alan)) && STOK_ACIK_IS.includes(ie.durum)) {
        const ayarP = await firmaAyarlari(c, req.ctx.firmaId);
        if (ayarP.isEmriStokKontrolu) await isEmriStokKontrolEt(c, req.ctx.firmaId, ie.id);
      }
      const onaySifirlandi = kritik && ie.durum === S.PLANLANDI
        ? await onaySifirla(c, req.ctx, "IS_EMRI", ie.no, `Is emri degisti (${degisenler.map((x) => x.alan).join(", ")}), yeniden onay gerekli`)
        : false;
      const son = await bir(c, "SELECT * FROM is_emri WHERE id = $1", [ie.id]);
      return { ...son, onaySifirlandi };
    });
    res.json(sonuc);
  }),
);

// POST /api/is-emirleri/:no/iptal  { gerekce }  -> yalnizca baslamamis is emri
router.post(
  "/:no/iptal",
  rol(ROLLER.SEF),
  sar(async (req, res) => {
    const gerekce = d.metin(req.body.gerekce, "Gerekce", { max: 1000 });
    const sonuc = await tx(async (c) => {
      const ie = await isEmriBul(c, req.ctx.firmaId, req.params.no);
      durumBekle(ie, [S.PLANLANDI], "iptal");
      if (gerekce.length < 5) throw hatalar.gecersiz("Iptal gerekcesi en az 5 karakter olmali");
      await durumDegistir(c, req.ctx, ie, S.IPTAL, gerekce);
      await c.query("UPDATE is_emri SET iptal_eden = $1, iptal_zamani = now(), iptal_gerekcesi = $2 WHERE id = $3", [req.ctx.kullaniciId, gerekce, ie.id]);
      // Bekleyen onay kapanir (iptal edilen is emri kimsenin onay kutusunda kalmasin)
      await onayEsitle(c, req.ctx, "IS_EMRI", ie.no, "REDDEDILDI", `Kayit iptal edildi: ${gerekce}`);
      return { no: ie.no, durum: S.IPTAL };
    });
    res.json(sonuc);
  }),
);

module.exports = router;
