# TMDb Gerçek Görsel Bağlantısı

Bu sürümde sadece `Güncel Popüler Film` row'u TMDb'ye bağlandı.

- Token `.env.local` içinde `VITE_TMDB_TOKEN` olarak durur.
- Film row'u `/movie/popular` endpointinden gelir.
- Hero `backdrop_path` kullanır.
- Landscape kartlar `backdrop_path` kullanır.
- Poster fallback `poster_path` ile gelir.
- Runtime, certification, overview, puan ve stüdyo bilgisi film detayından alınır.
- Sağ alt stüdyo logosu TMDb `production_companies[0].logo_path` varsa gerçek logo ile görünür.

Dokunulmayan alanlar:

- Güncel Diziler
- Film Serileri
- Sinematik Evrenler / BrandHubs görsel tasarımı
- Yönetmenler
- Command strip
- Keyboard navigation
- Kart boyları / overlap fix
