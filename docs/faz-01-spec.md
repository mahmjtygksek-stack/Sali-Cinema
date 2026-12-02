\# FAZ 1 — Source Center'dan PC'deki yerel video dosyasını kaynak olarak bağlama



\## Amaç



Sali Source Center ekranında kullanıcı, Real-Debrid linki/magnet eklemeye ek olarak

PC'de daha önce indirilmiş mevcut bir video dosyasını seçebilmeli.



Seçilen yerel video ilgili film veya dizi bölümüne kaynak olarak kaydedilmeli ve

mevcut kaynak sistemi üzerinden oynatılabilmeli.



Bu fazın ana hedefi yeni bir local-media sistemi yazmak değil;

repository'de mevcut olan PersonalSourcePicker, personal-media ve personal: kaynak

altyapısını mümkün olduğunca yeniden kullanarak Source Center'a uçtan uca bağlamaktır.



\## Hedef platform



Bu faz öncelikle Windows masaüstü / Electron uygulamasını hedefler.



Web tarayıcı ve Android için yeni dosya seçme deneyimi bu fazın kapsamında değildir.



Ortak backend/model sözleşmesinde zorunlu bir değişiklik gerekiyorsa etkisi kontrol edilmeli,

ancak Android veya bağımsız web deneyimi gereksiz yere değiştirilmemelidir.



\## Mevcut durum



Source Center ekranında mevcut kaynaklar seçilebiliyor ve sağ taraftan

link/magnet eklenebiliyor.



Repository'de daha önce oluşturulmuş `PersonalSourcePicker.tsx` bulunuyor ancak

aktif Source Center akışından kullanıldığı doğrulanmamış durumda.



Backend'de personal-media ile ilgili mevcut endpointler,

`/:id/bind` desteği ve `personal:` kaynak desteği bulunuyor.



Bu mevcut altyapı önce incelenmeli.



\## İstenen kullanıcı akışı



Source Center'da kullanıcıya PC'den yerel dosya seçme seçeneği sun.



Örneğin mevcut tasarıma uygun bir:



\- "PC'DEN DOSYA SEÇ"

veya

\- "YEREL DOSYA SEÇ"



aksiyonu bulunabilir.



Kesin metin mevcut UI diline ve tasarım pattern'ine uygun seçilebilir.



Akış:



1\. Kullanıcı Source Center'ı ilgili film veya dizi bölümü için açar.

2\. Yerel dosya seçme aksiyonuna basar.

3\. Windows/Electron native dosya seçici açılır.

4\. Kullanıcı PC'deki mevcut video dosyasını seçer.

5\. Dosya mevcut personal-media/local source altyapısı kullanılarak sisteme kaydedilir veya tanımlanır.

6\. Kaynak mevcut içerikle doğru bağlam üzerinden ilişkilendirilir.

7\. Başarılı işlemden sonra yerel kaynak Source Center'daki kayıtlı kaynaklar arasında görünür.

8\. Kullanıcı bu kaynağı seçerek mevcut player akışıyla oynatabilir.

9\. Mümkünse kaynak ekleme işleminden sonra mevcut Source Center akışına uygun şekilde doğrudan oynatma da desteklenebilir; bunun için mevcut pattern esas alınmalıdır.



\## Çok önemli veri bağlamı



Yerel kaynak bağlanırken mevcut içerik bağlamı korunmalıdır:



\- tmdbId

\- media type

\- film/dizi ayrımı

\- dizi ise season

\- dizi ise episode



Yeni yerel kaynak eklemek mevcut kayıtlı RD/magnet veya diğer kaynakları silmemeli,

üzerine yazmamalı veya ilişkiyi bozmamalıdır.



\## Dosya seçimi ve güvenlik



Kullanıcıdan elle dosya yolu yazması istenmemelidir.



Frontend'den backend'e keyfi Windows dosya yolu göndererek yeni bir güvenlik modeli oluşturma.



Mevcut Electron trusted file picker / preload / IPC altyapısı varsa onu kullan.



Mevcut personal-media sisteminin opak ID / kayıt modeli varsa bunu koru.



`.env`, token veya credential bilgileri bu akışla ilişkilendirilmemelidir.



Dosyanın kendisini gereksiz yere başka klasöre kopyalama veya upload etme.

Amaç PC'de mevcut olan dosyayı kaynak olarak tanımlamak ve oynatmaktır.



\## Mevcut altyapının yeniden kullanılması



Kod yazmadan önce özellikle şunları araştır:



\- PersonalSourcePicker.tsx

\- personal-media frontend akışı

\- server.mjs içindeki personal-media endpointleri

\- `/:id/bind`

\- `personal:` source desteği

\- Electron preload / IPC file picker API'leri

\- mevcut player'ın personal source oynatma yolu

\- Source Center'ın aktif component/import zinciri



PersonalSourcePicker mevcut ihtiyacın büyük kısmını karşılıyorsa sıfırdan yeni component yazmak yerine

onu aktif Source Center'a bağla veya minimum gerekli düzeltmeyle yeniden kullan.



Diskte bulunması tek başına aktif olduğunun kanıtı değildir;

önce import/giriş zincirini doğrula.



\## UI



Mevcut Source Center tasarım dilini koru.



Büyük ekran yeniden tasarımı yapma.



Yerel dosya seçme aksiyonu mevcut RD/magnet akışını bozmayacak şekilde eklenmeli.



Seçilen yerel kaynak, kayıtlı kaynaklar listesinde diğer kaynaklardan anlaşılabilir şekilde ayrılmalı.



Örneğin mevcut tasarım uygunsa "Yerel Dosya" / "PC Dosyası" benzeri kaynak tipi gösterilebilir.



Yeni bir design system oluşturma.



\## Hata durumları



Aşağıdaki durumlar kullanıcıya anlaşılır şekilde gösterilmeli:



\- dosya seçiminin iptal edilmesi

\- seçilen dosyanın artık erişilebilir olmaması

\- dosyanın kaydedilememesi/bağlanamaması

\- oynatma kaynağının çözülememesi

\- backend veya Electron picker hatası



Kullanıcının dosya seçiminden vazgeçmesi hata gibi gösterilmemeli.



Mevcut hata/toast pattern'i varsa onu kullan.



\## Local library uyarısı



Source Center'da görünen local library root erişim hatası ile

manuel PC dosyası seçme özelliğini gereksiz yere birbirine bağlama.



Manuel dosya seçimi mevcut local-library root erişilebilirliğine zorunlu olarak bağımlı olmamalı,

eğer mevcut personal-media mimarisi bunu gerektirmiyorsa.



`Z:\\...` gibi mevcut local library yapılandırmasını bu faz kapsamında kendiliğinden değiştirme.



\## Kapsam dışı



Bu fazda:



\- Local library sistemini baştan yazma.

\- Zurg/rclone mimarisini değiştirme.

\- Real-Debrid akışını yeniden yazma.

\- Magnet sistemini değiştirme.

\- Player'ı yeniden yazma.

\- Altyazı sistemini değiştirme.

\- Android için yeni dosya picker geliştirme.

\- Tarayıcı için yeni upload sistemi geliştirme.

\- Dosyaları otomatik tarayan yeni kütüphane sistemi oluşturma.

\- Mevcut video dosyalarını başka klasöre kopyalayan medya yöneticisi oluşturma.

\- Source Center ekranını komple yeniden tasarlama.

\- İlgisiz backup/fix dosyalarını değiştirme.



\## Kabul kriterleri



Faz başarılı sayılırsa:



1\. Windows/Electron Source Center'dan PC'deki mevcut video dosyası seçilebiliyor.

2\. Native/trusted dosya seçme akışı kullanılıyor.

3\. Seçilen dosya doğru film veya dizi bölümüne bağlanıyor.

4\. Film/dizi ve season/episode bağlamı kaybolmuyor.

5\. Yerel kaynak Source Center'da kayıtlı kaynak olarak görünüyor.

6\. Yerel kaynak tekrar Source Center açıldığında kaybolmuyor.

7\. Kaynak mevcut oynatıcı akışıyla açılabiliyor.

8\. Yeni kaynak eklemek diğer kayıtlı kaynakları silmiyor.

9\. Mevcut RD/magnet kaynak akışı çalışmaya devam ediyor.

10\. Dosya seçimini iptal etmek sistemi hata durumuna sokmuyor.

11\. Kaynak dosya artık bulunamıyorsa anlaşılır hata gösteriliyor.

12\. Mevcut güvenlik modelini aşan keyfi path API'si oluşturulmuyor.



\## Doğrulama



Yalnız bu özelliğe doğrudan bağlı hedefli test/doğrulamaları çalıştır.



Full regression çalıştırma.

Tüm projeyi build etme.

Chrome/browser E2E çalıştırma.



Electron UI'yi otomatik açarak geniş smoke testi yapma;

gerekliyse ilgili IPC/backend/component sözleşmelerini hedefli olarak doğrula.



\## Faz sonu raporu



İş tamamlandığında:



`docs/faz-01-rapor.md`



oluştur.



Raporda:



\- kullanılan mevcut altyapı

\- değiştirilen dosyalar

\- PersonalSourcePicker'ın kullanılıp kullanılmadığı

\- eklenen/değiştirilen Electron IPC varsa bunun özeti

\- personal-media/bind tarafındaki değişiklikler

\- Source Center UI değişikliği

\- çalıştırılan hedefli testler

\- test sonuçları

\- manuel olarak doğrulanması gereken nokta varsa bu

\- kalan risk veya eksik



kısa şekilde yazılmalıdır.

