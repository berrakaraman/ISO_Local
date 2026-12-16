# El terminali uzaktan yazılım güncelleme (OTA): sunucu sözleşmesi

16 Aralık 2026 · Unity Otomasyon (Berra Karaman) → Akın Alemdar
`docs/SUNUCU_API_SOZLESMESI.md` dosyasına **§14** olarak eklenebilir. Sunucu tarafı hazır ve 178.105.208.113 üzerinde çalışır.

## Özet

- Terminal güncellemeyi **aynı ERP adresinden** (`ayar erp`) ve **aynı cihaz anahtarıyla** (`Authorization: Bearer ...`) alır. İkinci bir adres ya da şifre gerekmez.
- **Tek dosya = tek paket.** Sunucu paketin içine bakmaz; içinden ESP yazılımını ve ekran (DWIN) dosyalarını ayırmak ve ekrana yazmak terminalin işidir. Paketin biçimine sen karar verirsin.
- Paketin **sürüm numarası** = terminalin kurulumdan sonra `X-Yazilim` başlığında göndereceği sürüm. Sunucu "bu terminal güncel mi?" sorusunu yalnızca buna bakarak cevaplar. (ET-01 şu an `1.4.4` gönderiyor.)
- Yönetici paketi panelden yükler, önce seçili terminallere (örn. yalnızca ET-01) sonra hepsine yayınlar.

## Akış

```
ping (dakikada bir) ──► "guncelleme": true ?
        │ evet
        ▼
GET /guncelleme ──► surum, boyut, sha256, yol, kosullar
        │ koşullar uygun değilse ──► POST /guncelleme/sonuc  ERTELENDI  (sonra tekrar dener)
        ▼
POST /guncelleme/sonuc  BASLADI
GET  <yol>  (paket indirilir, Range ile kaldığı yerden devam edebilir)
sha256 kontrolü → kurulum (ESP + ekran) → yeniden başlama → kendini deneme
        │
        ├─ sorun yok  ──► POST /guncelleme/sonuc  TAMAM, sonra yeni sürümle ping
        └─ sorun var  ──► eski sürüme dön ──► POST /guncelleme/sonuc  GERI_DONULDU (ya da HATA)
```

## Başlıklar

| Başlık | Durum | Açıklama |
|---|---|---|
| `X-Yazilim` | var (her istekte) | Paket sürümü. Kurulumdan sonra paketteki sürümün **aynısı** olmalı. |
| `X-Ekran` | yeni, isteğe bağlı | Ekran (DWIN) dosyalarının sürümü. Yalnızca panelde gösterilir, karar vermez. |

## Uçlar

Tüm yollar `/api/terminal/v1` ile başlar. Hata gövdesi diğer uçlardakiyle aynı: `{"hata": {"kod", "mesaj"}}`.

### 1. `GET /ping` (değişti: bir alan eklendi)

```json
{"durum": "ok", "zaman": "2026-12-16T14:00:00.000Z", "cihaz": "ET-01", "guncelleme": false}
```

`guncelleme: true` ise bu terminal için yayında bir paket var. Terminal tanımadığı alanları görmezden gelmeli (şu an da `zaman` ve `cihaz` alanlarını görmezden geliyor).

### 14a. `GET /guncelleme`

Paket yoksa:
```json
{"guncelleme": false, "surum_mevcut": "1.4.4"}
```
Paket varsa:
```json
{
  "guncelleme": true,
  "surum": "1.5.0",
  "boyut": 2969600,
  "sha256": "6461f559fcbeaa8721993e888437497a2a29fc8...(64 karakter, küçük harf hex)",
  "yol": "/api/terminal/v1/guncelleme/paket/5d0c...-uuid",
  "notlar": "Yeni ekran sayfaları",
  "kosullar": {"oturum_kapali": true, "kuyruk_bos": true, "pil_en_az": 30}
}
```
- `yol`: ERP adresinin sonuna eklenir (`ayar erp` + `yol`). Yedek adres (`erp2`) kullanılıyorsa onunla da çalışır.
- `kosullar`: sunucunun isteği. **Karar terminalindir**: oturum açıksa, kuyrukta gönderilmemiş okutma varsa ya da pil düşükse kurmaz, `ERTELENDI` bildirir ve sonra tekrar dener.

### 14b. `GET /guncelleme/paket/{id}`

- Yanıt: paketin kendisi. `Content-Type: application/octet-stream`, `Content-Length`, `X-Sha256`, `X-Surum`.
- `Range: bytes=N-` gönderilirse `206` ile N. bayttan devam eder (Wi-Fi koparsa baştan indirmek gerekmez).
- Yalnızca **o an bu terminale teklif edilen** paket indirilebilir; değilse `404 PAKET_YOK`.
- **Dikkat:** Sözleşmedeki "yanıt 64 KB'tan küçük" ve "toplam istek 8 sn" kuralları bu uca **uymaz**. Paket en çok 16 MB olabilir; doğrudan flash'a akıtılarak indirilmeli (`esp_https_ota` ya da `esp_ota_write`), RAM'e alınmamalı.
- Terminal `Accept-Encoding` göndermemeli (sıkıştırılmış gelmesin, `Content-Length` = paket boyu olsun).

### 14c. `POST /guncelleme/sonuc`

```json
{
  "olay_id": "uuid4",
  "surum": "1.5.0",
  "sonuc": "GERI_DONULDU",
  "neden": "Ekran yanıt vermedi",
  "parcalar": {"esp": "GERI_DONULDU", "ekran": "HATA"},
  "sure_ms": 72000
}
```
Yanıt: `{"durum": "ok"}`. Aynı `olay_id` ikinci kez gelirse `409` döner, ikinci kayıt açılmaz.

| `sonuc` | Ne zaman | Sunucu ne yapar |
|---|---|---|
| `BASLADI` | İndirmeye başlarken | Panelde "Kuruluyor". Teklif sürer (yarıda kalırsa tekrar isteyebilirsin). |
| `ERTELENDI` | Koşullar uygun değil (`neden`: "Oturum açık", "Pil %18"...) | Teklif sürer, sonra tekrar dene. |
| `TAMAM` | Kurdun, yeni yazılım kendini denedi ve onayladı | 10 dk içinde yeni sürümle (`X-Yazilim`) gelmen beklenir. Gelmezse panelde "Kurulamadı (sürüm uyuşmadı)" olur. |
| `GERI_DONULDU` | Yeni yazılım açılmadı / kendini deneyemedi, eskiye dönüldü | **Bu paket bu terminale bir daha teklif edilmez** (sonsuz indirme döngüsü olmasın). Yönetici panelden "Yeniden dene" diyene kadar. |
| `HATA` | İndirme, sha256, yazma vb. hata | `GERI_DONULDU` ile aynı. |

- `parcalar`: içerik serbest (en çok 8 alan, değer en çok 40 karakter). Panelde olduğu gibi gösterilir. Önerimiz: `esp` ve `ekran` için `TAMAM` / `ATLANDI` / `HATA` / `GERI_DONULDU`.
- `neden` en çok 200 karakter. `sure_ms` isteğe bağlı.
- `GERI_DONULDU` bildirimi, eski yazılım açıldıktan sonra gönderilir. Bunun için eski yazılımın da bu ucu bilmesi gerekir; yani bu sözleşme **ilk OTA'lı sürümden** itibaren geçerli.

## Senden beklediklerimiz (öneri)

1. **Geri dönüş açık olsun** (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`). Yeni yazılım açılınca kendini denesin (Wi-Fi + ping + ekran cevap veriyor + okuyucu cevap veriyor); hepsi tamamsa `esp_ota_mark_app_valid_cancel_rollback()`, değilse `esp_ota_mark_app_invalid_rollback_and_reboot()`.
2. **sha256 kontrolü zorunlu.** İndirilen dosyanın özeti `sha256` alanıyla tutmuyorsa kurma, `HATA` bildir.
3. **İmza:** senin kararın. Çipe kalıcı ayar gerektirmeyen yol (`CONFIG_SECURE_SIGNED_APPS_NO_SECURE_BOOT`) da olur.
4. **Sürüm kilidi (anti-rollback eFuse) şimdilik KAPALI.** Geri alınamıyor; açılırsa panelden eski sürüme dönülemez.
5. **Ekran yazarken elektrik kesilirse:** paket ekrana tamamen yazılana kadar ESP'de silinmesin, açılışta yarım kalan yazma tamamlansın.

## Deneme

1. Berra panelden (Tanımlar → Terminaller → Yazılım güncelleme) paketi yükler: sürüm numarasını ve dosyayı girer.
2. Yayına alırken "Yalnızca seçili terminaller" → **ET-01** seçilir.
3. ET-01 en geç 1 dakika içinde ping'de `"guncelleme": true` görür.
4. Panelde sırasıyla "Sırada → Kuruluyor → Güncel" görünür. Sorun olursa "Kurulamadı" ve senin gönderdiğin `neden` / `parcalar` görünür.

Firmware hazır olmadan uçları bilgisayardan denemek için (ET-01 anahtarıyla, `ANAHTAR` ve `ID` yerine kendi değerlerini yaz):

```bash
S=https://178.105.208.113/api/terminal/v1
A="Authorization: Bearer ANAHTAR"
curl -s -H "$A" -H "X-Yazilim: 1.4.4" $S/ping
curl -s -H "$A" -H "X-Yazilim: 1.4.4" $S/guncelleme
curl -s -H "$A" -H "X-Yazilim: 1.4.4" -o paket.bin $S/guncelleme/paket/ID && shasum -a 256 paket.bin
curl -s -H "$A" -H "X-Yazilim: 1.4.4" -H "Content-Type: application/json" \
     -d '{"olay_id":"deneme-1","surum":"1.5.0","sonuc":"ERTELENDI","neden":"Elle deneme"}' $S/guncelleme/sonuc
```

Not: `curl` ile `X-Yazilim: 1.4.4` gönderildiğinde panelde ET-01'in sürümü 1.4.4 görünür. Deneme bitince gerçek terminal bir sonraki ping'de kendi sürümünü yeniden yazar.
