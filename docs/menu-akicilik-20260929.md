# Menü ve afiş akıcılığı — 29 Eylül 2026

Kullanıcının tarif ettiği alan menü/afiş gezinmesi. Görünüm, animasyonlar, katalog ve oynatma özellikleri korunarak masaüstü 1.0.95'e uygulandı.

## Değişiklikler
- `src/components/MediaGrid.tsx`: mevcut MediaCard bileşenlerini DOM sarmalayıcısı eklemeden memoize satırlara ayırır. Odak değişiminde ayrılan/girilen satırlar işlenir. Güncel seçim callback'i ref üzerinden korunur.
- `src/App.tsx`: film ve dizi arşivleri aynı CSS grid içinde MediaGrid kullanır.
- `src/components/MediaCard.tsx`: sabit ölçülü, odakta olmayan posterlerde `content-visibility: auto`; ekran dışı alt öğelerin çizimi tarayıcıya ertelenir. Bütün kartlar DOM'da ve klavyeyle erişilebilir kalır; odaktaki kart hemen çizilir.
- `src/components/StudioLogo.tsx`: aynı logonun canvas piksel analizi URL başına saklanır; 128 kayıt sınırı vardır. Okunamayan canvas sonuçları saklanmaz, yeniden deneme korunur. Bileşen primitive prop karşılaştırmasıyla memoize edilir.
- `package.json`, `package-lock.json`: masaüstü sürümü 1.0.95.

## Hedefli doğrulama
- `scripts/test-menu-performance.cjs`: gerçek React/Electron üzerinde 1.200 afiş, 60 odak geçişi; tüm kartların korunması, aynı geometri, odak, güncel tıklama callback'i, sütun sayısı değişikliği ve filtreleme PASS.
- Aynı testte fontlar hazır olduktan sonra önce/sonra görünen grid bitmap'i birebir aynı. İlk karşılaştırma font yüklenmesini beklemediği için başarısızdı; font hazır olma koşulu eklenerek doğrulandı.
- React development Profiler toplam güncelleme süresi: 121,8 ms → 88,0 ms (yaklaşık %27,8 azalma). Bu sonuç yalnız testteki grid reconciliation işini ölçer; genel uygulama FPS artışı değildir. Zamanlamalar test geçme/kalma eşiği değildir.
- Logo testi: aynı koyu logo 101 çağrıda 1 piksel okuması; açık logo, erişim hatasından sonra tekrar deneme ve cache sınırı PASS.
- `scripts/test-living-info-navigation.cjs`: mevcut yön tuşu ve modal izolasyonu PASS.
- App giriş zinciri için hedefli TypeScript PASS. İlk komutta ortam bildirimleri eksikti; `src/vite-env.d.ts` ve `src/desktop.d.ts` dahil edilerek doğru kapsamla tekrarlandı.
- Vite ve Windows paketleme PASS. ASAR sürümü ve frontend giriş dosyaları kaynak build ile birebir doğrulandı.

## Kurulu uygulama ölçümü ve sınırlar
`scripts/profile-menu-navigation.cjs` aynı 74 yön tuşunu izole offscreen Electron oturumunda çalıştırır. Ana sayfa örneğinde önce/sonra:

| Ölçüm | Önce | Sonra |
|---|---:|---:|
| JS süresi | 421 ms | 388 ms |
| Style + layout | 257 ms | 296 ms |
| Toplam task süresi | 1.631 ms | 1.644 ms |
| Frame aralığı p95 | 16,8 ms | 16,8 ms |
| 34 ms üstü kare | 4 | 3 |
| Long task / console error | 0 / 0 | 0 / 0 |

Bu kısa ana sayfa örneğinde genel FPS iyileşmesi kanıtlanmadı; esas doğrulanmış kazanım büyük listelerin React işi ve tekrarlı logo analizidir. GPU/sürücü, gerçek oturum yükü ve ağdan afiş gelmesi bu testin garantisi kapsamında değildir. Video oynatma/önbellek ayarları değiştirilmedi.

Kurulum ilk denemede Windows dosya kilidine takıldı ve geri alındı. Yalnız uygulamanın kendi süreçlerinin kapanması beklenerek tekrarlandı, 1.0.95 başarıyla kuruldu. Önceki EXE/ASAR `release/menu-smooth-20260929/previous-*` altında yedeklendi. Çalışan `/api/system/profile` sürümü ve HTTP'den sunulan frontend baytları doğrulandı. Test çıktıları `release/diagnostics/menu-performance/`, `menu-before.json`, `menu-after.json` içindedir.
