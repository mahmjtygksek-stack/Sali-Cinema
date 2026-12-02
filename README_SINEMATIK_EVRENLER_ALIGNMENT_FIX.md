# Sali Cinema — Sinematik Evrenler Row Alignment Fix

Bu patch sadece Home deck'in dikey hizalama değerlerini değiştirir.

Dokunulan dosya:
- src/App.tsx

Değişen şey:
- Film Serileri -> Sinematik Evrenler geçişinde Sinematik Evrenler row'unun ekrana daha tam ve hizalı oturması için row deck translate değeri ayarlandı.
- Yönetmenler row'u da aynı alt-row hizalama mantığıyla daha düzenli otursun diye son offset ayarı güncellendi.

Dokunulmayan şeyler:
- BrandHubs.tsx
- Sinematik Evrenler kart görsel tasarımı
- Marvel/DC/Animasyon/A24/Netflix kart renkleri ve hover/focus tasarımı
- CinemaHero.tsx
- MediaCard.tsx
- keyboard navigation mantığı
- command strip/sidebar
- row order
- kart boyları

Test:
- npm run lint geçti.
- npm run build bu ortamda Rollup optional dependency eksikliği yüzünden çalışmadı. Yerelde temiz npm install sonrası build çalışmalıdır.
