# Sali Cinema — TMDb Film Serileri Fix

Bu patch sadece Film Serileri/Koleksiyonlar tarafını TMDb'ye bağlar.

## Değişiklikler

- Güncel Popüler Film ve Güncel Popüler Dizi mevcut haliyle korunur.
- Film Serileri için TMDb collection arama sistemi eklendi.
- En bilindik/popüler franchise isimlerinden başlayan 100 parçalık curated collection seed list kullanılır.
- Ana sayfada Film Serileri row'u sadece ilk 20 koleksiyonu gösterir.
- Film Serileri row sağ üstüne `Tümünü Gör` butonu eklendi.
- `Tümünü Gör` ile Koleksiyonlar sayfasında 100 koleksiyon görünür.
- TMDb collection sonuçları 24 saat localStorage cache'lenir.
- TMDb çalışmazsa eski yerel COLLECTIONS datasına düşer.

## Dokunulmayanlar

- Sinematik Evrenler görsel tasarımı
- Yönetmenler tasarımı
- Command strip
- Hero tasarımı
- Kart boyları/focus sistemi
- Keyboard navigation mantığı
- Studio logo resolver/ağır Kodi logo sistemi

