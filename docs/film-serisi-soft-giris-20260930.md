# Film serisi yumuşak açılış

`src/components/FilmSeriesAtlas.css`: Atlas ilk açıldığında 420 ms opacity geçişi; başlık, seçili film ve afiş alanı 8 px aşağıdan yerlerine oturur. Root ölçüsü ve son yerleşim değişmez. Blur, yeni dependency, JS zamanlayıcı veya input kilidi eklenmedi. Animasyon tamamlanınca kalıcı transform/fill katmanı tutulmaz. Hareket azaltma tercihi root ve çocuklarında uygulanır.

`scripts/test-collection-transition.cjs --motion`: gerçek App/Atlas üzerinde izole Electron testi genişletildi. Giriş animasyonunun başlangıç/ara/bitiş durumu, sabit yükseklik, animasyon sırasında yön tuşları, odak değişiminde yeniden başlamama ve reduced-motion açıkken yeni giriş doğrulandı. Mevcut Home/arşiv cold geçişi ve geri dönüş kontrolleri korundu. Toplam 14 senaryo PASS; yanlış Home ara karesi ve renderer exception 0.

Test geri dönüş konumu toleransı, native smooth scroll/DPR yuvarlaması için 3 CSS px oldu; seçili afiş ve erken kaydırma regresyon kontrolü değişmedi. Sandbox Vite üst dizin çözümlemesini ve Electron localhost testini engelledi; gerekli hedefli komutlar yetkili yürütmeyle tamamlandı. Frontend build, test syntax ve diff kontrolü PASS. Kaynak TS/oynatıcı/input kodu değiştirilmedi; ilgisiz testler çalıştırılmadı.

Windows 1.0.99 paketleme ve yedekli kurulum PASS. 17 frontend dosyası ve main ASAR içinde birebir doğrulandı. Çalışan `desktop-unified/1.0.99`, kurulu main ve HTTP entry bytes PASS. Android native uygulamaya değişiklik yapılmadı.

Kurulu Windows penceresinde Film Serileri → Yüzüklerin Efendisi Atlas açılış sonrası görünümü kontrol edildi; mevcut yerleşim ve izlendi durumları korundu. Native bütün animasyon karelerine yönelik FPS ölçümü yapılmadı.
