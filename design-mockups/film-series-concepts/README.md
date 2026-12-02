# Film Serileri — Sıradışı Tasarım Konseptleri

Bu klasördeki 3 dosya, ana uygulamadaki **"Film Serileri"** sekmesi
(`src/components/FilmSeriesLivingArchive.tsx`) için hazırlanmış, birbirinden
tamamen farklı görsel yön arayışlarını gösteren **bağımsız, çalışan HTML
taslaklarıdır**. Gerçek TMDB afiş/backdrop görselleri (`public/film-series/`)
kullanılır; hiçbir kurulum veya derleme gerekmez.

## Nasıl açılır?

Dosyaların herhangi birine çift tıklayıp tarayıcıda (Chrome/Edge önerilir)
açman yeterli. Afişlere tıklayarak seçili koleksiyonu değiştirebilirsin —
tüm etkileşim taklidi (seçim, panel güncellemesi) JavaScript ile canlandırılmış
durumda.

- `01-yorunge-sinemasi.html`
- `02-analog-film-seridi.html`
- `03-holografik-kasa.html`

## Konsept 1 — Yörünge Sineması (Orbital Cinema)

**Fikir:** Film serileri, merkezdeki dev bir "güneş"in etrafında yörüngede
dönen gezegenler gibi tasarlanmış. Seçili koleksiyonun backdrop'u merkezde
glow/corona efektiyle parlıyor, etrafında dönen ince yörünge halkaları ve
SVG ile çizilmiş dairesel "SİNEMATİK KOLEKSİYON ARŞİVİ" yazısı dönüyor.
Afişler saf CSS 3-katmanlı ters-döndürme tekniğiyle yörüngede sürekli
kayarken her zaman dik kalıyor (matematiksel olarak doğru bir orbit
simülasyonu — JS gerekmiyor).

**Ton:** Kozmik, bilim-kurgu, meditatif ve "canlı" bir his. Uzay temalı
yıldız alanı ve nebula parıltıları arka planda.

**Kimin için uygun:** Vitrin/hero niteliğinde, "wow" etkisi yaratmak
istenen, biraz daha soyut/sanatsal bir yön arıyorsanız.

## Konsept 2 — Analog Film Şeridi (Işık Masası)

**Fikir:** Gerçek bir 35mm film şeridi estetiği: yukarıda ve aşağıda
perforasyon (sprocket hole) deseni olan siyah bir film şeridi üzerinde
afişler eğik/organik yerleştirilmiş "kareler" olarak duruyor. Seçili kare
şeritten öne çıkıp ışığa tutuluyor (büyüyor, düzleşiyor, amber parıltı
alıyor). Altındaki "ışık masası" paneli, negatif filme bakar gibi backdrop
gösteriyor; metrikler yuvarlak metal "makara etiketleri" olarak, film
listesi numaralı bobin kayıtları olarak sunuluyor. CTA, kırmızı bir
projektör düğmesi.

**Ton:** Nostaljik, sıcak, dokunsal — dijital değil "gerçek sinema" hissi.
Hafif tane (grain) ve kırmızı safelight parıltısı atmosferi güçlendiriyor.

**Kimin için uygun:** Markanın "sinema"ya olan bağını duygusal ve zanaatkâr
bir dille anlatmak isteyen, sıcak/retro bir kimlik arayan kullanım.

## Konsept 3 — Holografik Kasa (3D Vault)

**Fikir:** Gerçek 3D perspektifle inşa edilmiş bir müze/kasa sahnesi.
Diğer koleksiyonlar arka planda derinlik içinde küçülüp bulanıklaşan
"mühürlü ciltler" olarak diziliyor; seçili koleksiyon ortada, parlayan bir
rün halkasının üzerinde yüzen bir hologram levhası olarak dönüyor (tarama
çizgisi/flicker efektiyle). Bilgi paneli, köşe parantezli bir HUD (Iron-Man
tarzı) gibi "glitch-in" animasyonuyla beliriyor.

**Ton:** Fütüristik, prestijli, "gizli hazine kasası" hissi — mevcut
uygulamadaki "Koleksiyon Kasası" temasının en uç, en sinematik hâli.

**Kimin için uygun:** Markanın premium/"gizli hazine" konumlandırmasını en
üst düzeye çıkarmak isteyen, teknik olarak en gösterişli seçenek.

## Not

Bu dosyalar tamamen **görsel taslaklardır** — gerçek uygulamanın state
yönetimi, klavye navigasyonu (App.tsx) veya veri katmanına bağlı değildir.
Biri beğenilirse, seçilen konsept `FilmSeriesLivingArchive.tsx` içine gerçek
React bileşeni olarak (mevcut `focusedIndex`, `onSelectCollection`,
klavye kısayolları vb. korunarak) uyarlanabilir.
