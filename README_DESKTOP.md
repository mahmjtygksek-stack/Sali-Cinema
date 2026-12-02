# Sali Cinema Desktop

Sali Cinema'nın Windows masaüstü sürümü Electron üzerinde çalışır. Uygulama arayüzü
yerel sunucuyla birlikte tek uygulama olarak açılır; ayrı tarayıcı penceresi veya
elle başlatılan sunucu gerekmez.

## Çalıştırma ve paketleme

```powershell
npm run desktop:start
npm run desktop:smoke
npm run desktop:pack
npm run desktop:dist
```

- `desktop:start`: masaüstü uygulamasını geliştirme klasöründen açar.
- `desktop:smoke`: pencere, taşma, satır seçimi ve klavye gezinmesini otomatik sınar.
- `desktop:pack`: kurulumsuz uygulama klasörünü üretir.
- `desktop:dist`: Windows kurulum ve taşınabilir EXE dosyalarını üretir.

## Kullanıcı verileri

Uygulamanın ayarları, önbelleği ve yerel medya dizini kullanıcı hesabında tutulur:

```text
%APPDATA%\sali-cinema
```

İlk açılışta bu klasörde `desktop.env` oluşturulur. TMDB, altyazı, yerel arşiv ve
isteğe bağlı servis ayarları buradan yönetilir. Uygulama güncellendiğinde kullanıcı
verileri kurulum paketinin içinde kalmadığı için silinmez.

## Pencere davranışı

- Uygulama ilk çizimden önce büyütülür; açılış sırasında görünür yerleşim sıçraması oluşmaz.
- Ekran yoğunluğuna göre tek ve kararlı bir ölçek uygulanır.
- Tarayıcı yakınlaştırma kısayolları kapalıdır.
- `F11` tam ekranı açıp kapatır.
- Video oynarken Windows'un ekranı uykuya alması engellenir.
- Harici bağlantılar varsayılan tarayıcıda açılır; uygulama penceresi başka sitelere yönlenmez.
