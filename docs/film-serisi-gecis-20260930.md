# Film serisine giriş geçişi

Koleksiyon seçimi `startTransition` ile yapılıyordu; lazy Atlas hazırlanırken React mevcut ekranı koruyordu. Ancak seçim handler'ı eski ekranın kaydırmasını hemen sıfırladığı için ana sayfanın Hobbit hero'su gibi ilgisiz bir görünüm araya giriyordu.

`src/App.tsx`: erken kaydırma kaldırıldı. Mevcut `useLayoutEffect`, Atlas DOM'a geçtiğinde ve çizimden önce kaydırmayı sıfırlamaya devam ediyor. Disk önbelleğinden gelen koleksiyon filmleri de aynı route transition içinde uygulanıyor. Tasarım, film kaynakları ve geri dönüş odağı korundu; yeni route/oynatıcı sistemi eklenmedi.

`scripts/test-collection-transition.cjs`: geçici profilli, izole Electron renderer'da gerçek App çalıştırılır; Atlas chunk'ı kontrollü bekletilir. Backend proxy yalnız GET'e izin verir, kurulu uygulamanın kayıtlarını değiştirmez.

Hedefli doğrulama:
- Kurulu 1.0.97'nin gerçek frontend'i ASAR'dan alınarak karşılaştırıldı: başlangıç overlay'i yokken Hobbit girişi beklemede scroll 1174→0 (38 yanlış ara kare); arşiv 755.33→0 (30 ara kare).
- Düzeltme: Home 1174, arşiv 755.33 konumu yükleme sırasında korundu; her ikisinde yanlış ara kare 0. Atlas commit sonrası scroll 0, Home DOM'u yok. Başlangıç overlay'inin testi gizlemediği ayrıca doğrulandı; fontlar hazır beklenir.
- Sekiz farklı seri, seçili afişe geri dönüş ve devam eden native Home kaydırması sırasında açılış PASS; toplam 11 senaryo, renderer exception 0.
- App giriş zincirinde dar TypeScript kontrolü PASS. Frontend üretim paketi PASS.

Windows 1.0.98 paketi PASS; 17 frontend dosyası ve desktop main ASAR içinde kaynak/paket çıktısıyla birebir doğrulandı. Önceki EXE/ASAR yedeklenerek kuruldu. Çalışan backend `desktop-unified/1.0.98`, kurulu main ve sunulan frontend bytes PASS. İlk profile isteği backend başlamadan gelerek ECONNREFUSED verdi; uygulama hazır olunca tekrar doğrulandı.

Kurulu Windows penceresinde Sky ile Home → Film Serileri → Hobbit Atlas geçişi gözlendi. Kontrolde küçük pencerede mevcut Atlas rota sayacı ile son kart yazısının çakışması da görüldü; geçiş hatasından bağımsız olduğu için bu görevde değiştirilmedi.

Sınır: kontrollü gecikme testi belirlenen geçiş hatasını doğrular; bütün cihazlarda sıfır kare gecikmesi veya internetten görsellerin anında gelmesi iddiası değildir. İnternet yavaşsa hazır mevcut raf görünümü Atlas yüklenene kadar korunur.
