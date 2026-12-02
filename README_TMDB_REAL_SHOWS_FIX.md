# TMDb Real Shows Fix

Bu patch sadece Güncel Popüler Dizi satırını TMDb gerçek verisine bağlar.

## Değişenler
- `src/services/tmdb.ts`
  - TV list/detail tipleri eklendi.
  - `fetchPopularShowsFromTmdb()` eklendi.
  - TV için `trending/tv/week` + `tv/popular` fallback kullanılır.
  - `poster_path`, `backdrop_path`, Türkçe overview, puan ve oy sayısı filtreleri uygulanır.
  - TV network / production company logosu mevcut StudioLogo sistemine verilir.
- `src/App.tsx`
  - `tmdbShows` state eklendi.
  - Home row 1 artık TMDb dizileri gelirse onları kullanır.
  - TMDb dizi bağlantısı başarısız olursa eski demo dizilere düşer.

## Dokunulmayanlar
- StudioLogo resolver / ağır logo sistemi değiştirilmedi.
- Hero tasarımı değiştirilmedi.
- Row hizaları değiştirilmedi.
- Sinematik Evrenler değiştirilmedi.
- Film Serileri değiştirilmedi.
- Keyboard navigation değiştirilmedi.
- Command strip değiştirilmedi.
