# Detay ekranı yerleşim düzeltmesi

- `src/components/LivingInfoView.tsx`: üst çubuk ayrı satıra, film bilgileri ve kadro içerik yüksekliğini takip eden iki sütuna alındı. Dar pencerede tek sütun kullanılır. Seri başlığı ve açıklaması gerektiğinde satır değiştirir.
- Kadronun küçük oyuncu kartlarındaki üst sırayı örten balon kaldırıldı. Aynı ad/rol bilgisi fare veya klavye odağında kadro altında ayrılmış sabit yükseklikli alanda gösterilir. İçerik değişiminde seçim temizlenir.
- `package.json` ve `package-lock.json`: masaüstü sürümü 1.0.91. Önceki paket yedeklenerek kuruldu; çalışan `/api/system/profile` sürümü doğrulandı.

Dar TypeScript ve diff kontrolleri geçti. Önceki devam adımında Vite ve Windows paketleme tamamlandı. Tam regresyon çalıştırılmadı. Ön incelemede 1280px görünüm ölçüldü; kurulum sonrasında açılan 1706px sayfada içerik henüz yükleniyordu, dolayısıyla bu adım görsel kabul sayılmadı. Son AGENTS.md hatırlatmasından sonra ek build veya tarayıcı testi yapılmadı. Gerçek Electron ekranında görsel kabul açık kaldı.

## Yan yana raflar — 1.0.92

Devam Filmleri ve Benzer Yapımlar, ikisi de mevcutken 1200 CSS piksel ve üzerindeki pencerede yan yana gösterilir. Dar pencerede alt alta, tek raf mevcutsa tam genişlikte kalır. Her rafın başlığı, açıklaması ve sayısı ayrı hücrelerde; afişler kendi yatay kaydırma alanındadır. Yeni sarmalayıcıya göre klavye kaydırma hesabı düzeltildi.

LivingInfoView dar TypeScript kontrolü geçti. Kullanıcı onayıyla frontend/Windows paketleme ve 1.0.92 kurulumu tamamlandı. Paketlenen ve çalışan arayüz dosyaları birebir doğrulandı. Görsel/E2E kontrolü yapılmadı.

## Raflar arası klavye geçişi — 1.0.93

LivingInfoView sağ/sol handler raf sınırında aynı rafı clamp ediyordu. Yan yana görünümde son Devam Filmi kartında sağ ok, ilk Benzer Yapım kartına; orada sol ok, son Devam Filmi kartına geçer. Dar görünümde mevcut yukarı/aşağı raf akışı korunur. Mevcut handler üzerinde scripts/test-living-info-navigation.cjs testi, dar TypeScript, Vite ve Windows paketleme geçti. 1.0.93 kuruldu; çalışan frontend çıktısı birebir doğrulandı. Native pencere üzerinde otomasyon yapılmadı.
