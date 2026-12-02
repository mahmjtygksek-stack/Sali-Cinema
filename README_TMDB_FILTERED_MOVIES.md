# TMDb Filtered Movies Fix

Bu patch sadece `Güncel Popüler Film` TMDb veri kalitesini temizler.

Değişen dosya:
- `src/services/tmdb.ts`

Yapılanlar:
- `movie/popular` ham liste yerine `discover/movie` kalite filtresi kullanıldı.
- `language=tr-TR`, `region=TR`, `include_adult=false`, `include_video=false` korundu.
- Önce İngilizce/Türkçe orijinal dilli filmler alınır; böylece row rastgele yabancı alfabelerle dolmaz.
- `backdrop_path` olmayan film alınmaz.
- `poster_path` olmayan film alınmaz.
- Türkçe açıklaması çok kısa/boş olan film alınmaz.
- Düşük oy sayılı filmler filtrelenir.
- Çok düşük puanlı filmler filtrelenir.
- Sonuçlar popularity değerine göre sıralanır.
- TMDb başarısız olursa eski fallback mantığı korunur.

Dokunulmadı:
- Hero layout
- Studio logo position
- Row hizaları
- Command strip
- Keyboard navigation
- Sinematik Evrenler
- Film Serileri
- Güncel Diziler
