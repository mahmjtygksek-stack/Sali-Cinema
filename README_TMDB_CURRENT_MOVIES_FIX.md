# TMDb Current Movies Filter Fix

Güncel Popüler Film rafında eski katalog filmleri görünmesin diye TMDb filtresi sıkılaştırıldı.

- `primary_release_date.gte` eklendi.
- Raf sadece içinde bulunulan yıl ve bir önceki yıl filmlerini kabul eder.
- 1992 gibi eski filmler artık Güncel Popüler Film rafına düşmez.
- `backdrop_path`, `poster_path`, Türkçe açıklama ve okunur başlık kontrolü korunur.
- Tasarıma, row hizalarına, Sinematik Evrenler'e ve navigation'a dokunulmadı.
