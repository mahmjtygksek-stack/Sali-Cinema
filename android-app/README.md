# Sali Cinema Android

## 0.22.0 mobil arayüz

Telefon arayüzü büyük afiş, Oynat/Listem düğmeleri, yatay afiş sıraları ve sabit
Ana Sayfa / Listem / Ara / Profil gezinmesi kullanır. Film ve dizi filtreleri gerçek
kataloğa uygulanır. Oynatma, kaynak seçimi, kaldığın yerden devam ve PC ile liste
eşitlemesi mevcut servislere bağlıdır. Taslakta görünen Netflix markası yerine
Sali Cinema kimliği kullanılır; desteklenmeyen yayınlama/klip düğmeleri eklenmez.

Ekranlar Compose lazy listeleri ve Coil önbelleği kullanır; ana ekranda otomatik
video, bulanıklaştırma veya sürekli 3B animasyon çalışmaz. Oynatıcı ses ve altyazı
seçimleri aynı Media3 akışını kullanır.

Kontroller:

```powershell
.\gradlew.bat :app:testDebugUnitTest :app:lintDebug
.\gradlew.bat :app:connectedDebugAndroidTest '-Psali.testAbi=x86_64'
```

Test ABI seçeneği yalnızca debug/emülatör paketleri içindir; release ARM64 kalır.
Fiziksel telefon performansı ve gerçek uzak yayın koşulları ayrıca doğrulanmalıdır.

Sali Cinema'nin Android TV ve telefon icin hazirlanan yerel Jetpack Compose istemcisidir. Web arayuzunden bagimsiz calisir; katalog, kaynak cozme ve altyazi verisini mevcut `server.mjs` backend'inden alir.

## Calistirma

Once proje kokunde backend'i baslatin:

```powershell
npm run dev
```

Ardindan Android Studio ile `android-app` klasorunu acin veya terminalden APK olusturun:

```powershell
.\gradlew.bat assembleDebug
```

APK yolu:

```text
app/build/outputs/apk/debug/app-debug.apk
```

## Backend adresi

- Android Emulator: `http://10.0.2.2:3001/`
- Fiziksel telefon/TV: `http://BILGISAYARIN_YEREL_IP_ADRESI:3001/`

Cihaz ve bilgisayar ayni yerel agda olmalidir. Uygulamadaki **Ayarlar** ekranindan backend adresi degistirilebilir. Fiziksel cihazdan erisim icin Windows Guvenlik Duvari'nda Node.js veya kullanilan port icin yerel ag izni gerekebilir.

## Guvenlik

TMDB ve Real-Debrid anahtarlari APK icine gomulmez. Tum yetkili istekler mevcut Node backend uzerinden yapilir.
