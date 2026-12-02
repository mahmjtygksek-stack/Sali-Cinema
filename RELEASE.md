# Sali Cinema üretim dağıtımı

Üretim anahtarları ve sertifikaları repoya eklenmez. CI veya güvenli yerel ortam şu değerleri sağlamalıdır:

- Android: `SALI_ANDROID_KEYSTORE_PATH`, `SALI_ANDROID_KEYSTORE_PASSWORD`, `SALI_ANDROID_KEY_ALIAS`, `SALI_ANDROID_KEY_PASSWORD`, `SALI_ANDROID_SIGNING_SHA256`
- Windows: `SALI_WINDOWS_CERT_PATH`, `SALI_WINDOWS_CERT_PASSWORD`, `SALI_WINDOWS_SIGNING_THUMBPRINT`
- Güncelleme: `SALI_DESKTOP_UPDATE_URL` (genel dağıtımda HTTPS; yalnızca aynı bilgisayardaki kapalı kullanımda loopback adresi)

Bu bilgisayardaki kalıcı üretim sırları `D:\SaliCinema\secrets` altında tutulur ve yalnızca mevcut Windows hesabına açıktır. Parolalar repoya, belgeye veya release manifestine yazılmaz. Android anahtarı aynı uygulamanın gelecek bütün sürümlerinde korunmalıdır; kaybedilirse telefon mevcut uygulamayı güncelleme olarak kabul etmez.

`npm run release:all` kalite kapılarını çalıştırır, Android ve Windows üretim paketlerini imzalar ve gerçek paketlerin sürüm, hash ve sertifika parmak izlerini doğrular. Sertifika eksikse işlem bilinçli olarak durur; debug veya imzasız paket üretim diye yayınlanamaz.

Windows çıktıları `release/desktop` klasöründeki `latest.yml`, kurulum dosyası ve blockmap ile birlikte güncelleme adresine yüklenir. Uygulama güncellemeyi indirirken manifest hash'ini, kurmadan önce de Authenticode sertifika parmak izini doğrular.

Bu makinedeki kapalı dağıtım, `D:\SaliCinema\updates\windows` klasörünü `http://127.0.0.1:3210/api/desktop-updates` üzerinden yayınlar. `npm run desktop:dist` üretim paketini imzaladıktan sonra bu klasörü atomik olarak günceller. Başka bilgisayarlara internet üzerinden dağıtım yapılacaksa aynı dosyalar HTTPS sunucuya taşınmalı ve `SALI_DESKTOP_UPDATE_URL` o adrese çevrilmelidir.

Windows sertifikası bu bilgisayarda güvenilen, kalıcı ve kendi yönettiğimiz bir üretim sertifikasıdır. Yerel kurulum ve otomatik güncelleme doğrulaması için geçerlidir; başka bilgisayarlarda SmartScreen itibarı için herkese açık bir kod imzalama sağlayıcısından alınmış sertifika gerekir.

Android manifesti `release/android/current/manifest.json` içinde üretilir. Telefon mevcut uygulamayla aynı imzayı taşımayan APK'yı güncelleme olarak kurmaz; backend ayrıca APK hash'ini `/api/mobile/release` üzerinden yayınlar.

## Zorunlu yayın kapıları

`npm run release:quality` kaynak güvenliğini, bağımlılıkları, TypeScript/runtime kontrollerini, web paket bütçesini, katalogları, backend ve eşleştirme/senkronizasyonu, oynatma senaryolarını, Android birim/lint derlemesini ve masaüstü smoke testini çalıştırır.

`npm run test:android-device` gerçek cihazda veya donanım hızlandırmalı emülatörde cold/warm açılış, doğrudan akış, CMAF foreground seek, ses değiştirme, altyazı, çık-gir ve process-restoration testlerini çalıştırır. Bu kapı geçmeden `npm run release:all` paket yayımlamaz.

`npm run verify:release` Android ve Windows paketlerinin sürümünü, hash'ini, mimarisini, imza kimliğini ve yerel güncelleme akışındaki dosyaları doğrular. Debug anahtarı, imzasız paket veya yanlış sertifika parmak izi bilinçli olarak reddedilir.
