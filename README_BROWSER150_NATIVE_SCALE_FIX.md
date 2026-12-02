# Sali Cinema Browser-150 Native Scale Fix

Bu patch global CSS transform/zoom kullanmaz. Google/Chrome %150 görünümünü gerçek ölçülerle taklit eder:

- Hero büyütüldü.
- Hero başlık, metadata, açıklama ve butonlar büyütüldü.
- Güncel Filmler landscape kartları büyütüldü.
- Güncel Diziler poster kartları büyütüldü.
- Row sol başlangıcı geniş ekran için yaklaşık 288px yapıldı.
- Film Serileri ilk ekranda görünmemesi için row aralıkları açıldı.
- Detached command strip, keyboard logic ve card-overlap fix korunur.

Hedef: browser zoom %150 hissi, ama uygulama içinde native ölçülerle.
