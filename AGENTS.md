# Project Instructions

Bu repository mevcut ve çalışan bir projedir.

## Ana çalışma kuralları

- Değişiklik yapmadan önce ilgili mevcut implementasyonu incele.
- Çalışan sistemi gereksiz yere yeniden yazma.
- Mümkün olduğunca mevcut mimariyi, servisleri, yardımcı fonksiyonları ve pattern'leri kullan.
- Yalnız verilen görev kapsamında çalış.
- İlgisiz refactor yapma.
- İlgisiz dosyalarda formatlama veya cleanup yapma.
- Gereksiz dependency ekleme.
- Mevcut davranışları görev gerektirmedikçe değiştirme.
- Büyük yeniden yazım yerine minimum gerekli değişikliği tercih et.
- Bir hata varsa semptomu gizlemek yerine kök nedenini düzelt.

## Repository tarama kuralları

Görev için özellikle gerekli değilse aşağıdaki klasörleri tarama veya değiştirme:

- node_modules/
- dist/
- build/
- release/
- media-output/
- tmp_video_frames/
- image_generate/

Ayrıca adında aşağıdakiler bulunan eski yedekleri varsayılan olarak inceleme:

- _backup
- backup_
- .bak
- AFTER-
- before-

Eski README/fix geçmişlerini yalnız mevcut görevi anlamak için gerçekten gerekliyse aç.

Öncelikle aktif kaynak kodu incele:

- src/
- services/
- scripts/
- public/
- android-app/
- server.mjs
- package.json
- vite.config.ts
- tsconfig.json

## Güvenlik ve ortam dosyaları

- .env ve .env.local içindeki gizli değerleri gereksiz yere okuma, değiştirme veya çıktıda gösterme.
- Secret, token, API key veya credential değerlerini raporlara yazma.
- Ortam değişkeni gerekiyorsa sadece değişken adını belirt.

## Test

- Değişiklikten sonra yalnız ilgili hedefli testleri çalıştır.
- Kullanıcı açıkça istemedikçe full regression çalıştırma.
- Kullanıcı açıkça istemedikçe tüm projeyi build etme.
- Kullanıcı açıkça istemedikçe browser/Chrome/E2E testi çalıştırma.
- İlgili bir typecheck/lint/test gerekiyorsa mümkün olan en dar kapsamda çalıştır.
- Test hatası çıkarsa önce yapılan değişiklikle ilişkili olup olmadığını belirle.

## Çalışma yöntemi

Her görevde:

1. İlgili aktif kodu bul.
2. Mevcut davranışı anla.
3. Gerekli minimum değişikliği belirle.
4. Değişikliği uygula.
5. Hedefli doğrulama/test yap.
6. Yapılanları kısa şekilde raporla.

## Dokümantasyon

- Büyük özellik/faz sonunda docs/ altında kısa sonuç raporu oluştur.
- Raporda:
  - değiştirilen ana dosyalar
  - yapılan davranış değişiklikleri
  - önemli teknik kararlar
  - çalıştırılan hedefli testler
  - varsa kalan sorun/risk
  belirtilsin.

## Kapsam kontrolü

- İstenen görev dışındaki sorunları kendiliğinden düzeltme.
- Başka bir sorun fark edilirse sadece sonuç raporunda belirt.
- Sonraki fazlara kullanıcı istemeden geçme.

## Sali Cinema'ya özel proje kuralları

- Web frontend giriş zincirinde öncelikle:
  - src/main.tsx
  - src/App.tsx
  - src/components/
  - src/services/
  dosyalarını esas al.

- src/services/ ile repo kökündeki services/ klasörünü karıştırma.
  - src/services/: web uygulamasının TypeScript servis katmanı.
  - services/ai-subtitle-local/: ayrı Python AI altyazı hattı.

- server.mjs merkezi backend modülüdür.
  Backend değişikliklerinde yalnız ilgili endpoint ve yardımcı fonksiyonları incele;
  tüm server.mjs'yi gereksiz yeniden yapılandırma.

- Web, Electron ve Android oynatıcı davranışlarını birbirinin aynısı varsayma.
  Bir özellik yalnız bir platformu hedefliyorsa diğer platformlara kapsamı gereksiz genişletme.

- Electron tarafında aktif dosyalar için öncelikle desktop/ giriş/import zincirini takip et.

- Android oynatıcı için aktif varsayılan PlayerScreen implementasyonu ExoPlayerScreen.kt içindedir.
  LegacyVlcPlayerScreen'i aktif varsayılan oynatıcı olarak kabul etme.

- Klavye/input değişikliklerinde yalnız App.tsx'i değiştirmekle yetinme veya tüm input sistemini tek merkez sanma.
  Göreve göre:
  - App.tsx global navigation
  - EmbyPlayer playback shortcuts
  - native player overlay
  - Electron before-input-event
  katmanlarını ayırt et.

- Generated/preloaded katalog dosyalarını otomatik olarak eski/yedek kabul etme.
  Aktif import/yükleme zincirinde kullanılıyorsa aktif veri olarak değerlendir.

- Diskte bulunan bir component veya dosyanın aktif olduğunu yalnız varlığına bakarak varsayma.
  Import/giriş zincirini doğrula.

- Web, Electron veya Android arasında ortak model/API değiştiriliyorsa ilgili sözleşmelerin etkisini kontrol et;
  fakat görev kapsamı gerektirmedikçe diğer platformları değiştirme.

- Kaynak/media değişikliklerinde tmdbId, media type, season ve episode bağlamının korunmasına dikkat et.

- Kayıtlı medya kaynaklarında yeni kaynak eklerken mevcut diğer kaynakları yanlışlıkla silme veya üzerine yazma.

- Secret değerlerini veya .env içeriklerini PROJECT.md, faz raporları veya terminal özetlerine kopyalama.

## Multi-Agent Workflow

Bu proje HCOM üzerinden birden fazla coding agent ile çalışabilir.

### OMP / QA Agent

Rol:
- analiz
- code review
- hedefli test
- security kontrolü
- edge-case kontrolü
- diğer agentların yaptığı işi doğrulama

Kurallar:
- Varsayılan olarak büyük implementasyon yapma.
- Bir hata bulursa ilgili dosya, hata çıktısı ve beklenen davranışı HCOM üzerinden ilgili worker'a gönder.
- Codex veya Antigravity işi tamamladığını söylediğinde sonucu bağımsız olarak doğrula.
- Bir iş doğrulanmadan tamamlandı kabul etme.

### Codex / Fixer Agent

Rol:
- backend
- Electron
- Node/TypeScript
- zor bug fix
- hedefli implementasyon
- test hatası düzeltme

Kurallar:
- Yalnız verilen somut problemi çöz.
- Gereksiz repository taraması yapma.
- İlgisiz refactor yapma.
- Mevcut diff ve belirtilen dosyalardan başla.
- İş sonunda:
  - değiştirilen dosyalar
  - çalıştırılan hedefli test
  - test sonucu
  - kalan risk
  bilgilerini HCOM üzerinden bildir.

### Antigravity / UI Agent

Rol:
- React UI
- frontend
- UX
- görsel entegrasyon
- frontend bağlantıları

Kurallar:
- Yalnız kendisine verilen UI/frontend kapsamı üzerinde çalış.
- Codex ile aynı dosyaya eşzamanlı yazma.
- Backend mimarisini görev gerektirmedikçe değiştirme.
- İş sonunda değiştirilen dosyaları ve doğrulama sonucunu HCOM üzerinden bildir.

## Tek Yazar Kuralı

Aynı dosyayı aynı anda yalnız bir implementasyon agent'ı değiştirebilir.

- Codex bir dosyada çalışıyorsa Antigravity aynı dosyayı değiştirmez.
- Antigravity bir dosyada çalışıyorsa Codex aynı dosyayı değiştirmez.
- OMP doğrulama sırasında mümkün olduğunca kod değiştirmez.
- Bir worker işi bitirmeden aynı dosyalar başka worker'a verilmez.

Paralel çalışma yalnız dosya sınırları açıkça ayrılmışsa yapılabilir.

Örnek:
- Codex: backend / IPC
- Antigravity: frontend / UI

## HCOM Handoff Protokolü

Agentlar uzun sohbet geçmişlerini birbirine aktarmamalıdır.

Handoff mesajı yalnızca şunları içermelidir:

1. Görev
2. İlgili dosyalar
3. Yapılan değişiklik
4. Exact hata varsa hata mesajı
5. Çalıştırılan hedefli test
6. Sonuç
7. Sonraki gerekli işlem

- Aktif agent isimleri için tahmin yürütme.
- HCOM agent instance adlarını sabit varsayma.
- `qa-humo`, `fixer-maki`, `ui-sara` gibi isimler oturumlar arasında değişebilir.
- Mesaj göndermeden önce gerekirse `hcom list` ile gerçek aktif agent adını doğrula.

## Context Ekonomisi

- Tüm repository'yi yeniden tarama.
- Önce planning-with-files çalışma durumunu kullan.
- PROJECT.md yalnız mimari bilgi gerçekten gerekiyorsa açılmalı.
- Eski uzun konuşma geçmişini worker agentlara aktarma.
- HCOM mesajlarını kısa, dosya ve hata odaklı tut.
- Codex özellikle geniş planlama/keşif için kullanılmamalı; somut implementasyon ve bug fix için kullanılmalı.
### Görsel Tasarım Yetki Sınırı

Antigravity varsayılan olarak creative director değildir.

- Büyük görsel kararları kendi başına üretme.
- Astra tarafından verilen art-direction, motion, lighting, spacing ve interaction spec'ini mümkün olduğunca birebir uygula.
- Astra tarafından sağlanan tasarım spec'i varsa Antigravity'nin görevi "tasarlamak" değil "uygulamak"tır.
- Spec dışında kendi zevkine göre renk, layout, animasyon, radius, glow, shadow veya typography değiştirme.
- "Daha güzel olur" gerekçesiyle mevcut tasarım dilini yeniden yorumlama.
- Mevcut premium görsel dili basitleştirme.
- Generic/template görünümlü UI üretme.
- Netflix, Disney, Apple vb. arayüzleri doğrudan taklit etme.
- Mevcut çalışan mikro-etkileşimleri kaldırma veya sadeleştirme.
- Yeni görsel fikir gerekiyorsa implementasyona geçmeden ana creative director kararını bekle.

## Görsel Kabul Kapısı

Görsel/UI görevleri Antigravity kodu tamamladığında bitmiş sayılmaz.

Sıra:

1. Astra görsel konsept ve art-direction spec'ini oluşturur.
2. Antigravity spec'i uygular.
3. OMP teknik regresyon, interaction ve edge-case kontrolü yapar.
4. Astra sonucu görsel açıdan tekrar değerlendirir.
5. Astra onaylamazsa görev Antigravity'ye refinement olarak geri döner.
6. Görsel kabul verilmeden görev tamamlandı sayılmaz.

Antigravity'nin "tamamlandı" demesi görsel kabul anlamına gelmez.
- Varsayılan olarak source code değiştirme.
- OMP'nin yazma yetkisi task_plan.md, findings.md, progress.md ve faz raporlarıyla sınırlıdır.
- Kaynak kod değişikliği gerekiyorsa işi uygun worker'a devret.
- Ancak kullanıcı açıkça OMP'nin source code değiştirmesini isterse istisna yapılabilir.
- Mimariyi geniş çapta değiştiren görevleri kendi başına başlatma.
- Bir worker'a "projeyi düzelt", "sistemi iyileştir" gibi belirsiz ve geniş görev gönderme.
- Her worker görevi mutlaka şu formatta olmalı:

  Problem:
  ...

  Relevant files:
  ...

  Expected behavior:
  ...

  Do not touch:
  ...

  Targeted verification:
  ...

- Bu formatı dolduramayacak kadar belirsiz bir görev varsa önce araştırma/analiz yap; worker'a geniş görev devretme.