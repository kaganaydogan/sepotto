# Test sonuçları

Her iş kuralının testi, kuralın yazıldığı işte yazılır. Testler gerçek PostgreSQL ve gerçek tarayıcıyla koşar; veritabanı ya da tarayıcı taklit edilmez.

## Sayılar

| Tür | Ne dener | Sayı | Komut |
|---|---|---|---|
| Birim | Hesaplar, durum geçişleri, yetki listesi, API belgesi | 326 | `pnpm test` |
| Sunucu | API uçları, gerçek veritabanı, yarış durumları | 523 | `pnpm test:e2e` |
| Arayüz | Kullanıcının gördüğü akışlar, bilgisayar ve 360 px telefon | 415 | `pnpm test:ui` |

GitHub her gönderimde tip denetimini, lint'i, birim ve sunucu testlerini, derlemeyi ve paket açığı taramasını; `main`'de bunlara ek olarak bütün
arayüz testlerini koşar (`.github/workflows/kontrol.yml`). `main`'in son koşusu:
[Actions › Kontrol](https://github.com/kaganaydogan/sepotto/actions/workflows/kontrol.yml).

## Konulara göre

Sunucu dosyaları `apps/backend/test/*.e2e-spec.ts`, arayüz dosyaları `apps/frontend/e2e/*.spec.ts`.

| Konu | Denenen | Dosyalar | Sonuç |
|---|---|---|---|
| Ana senaryo | Kayıt, ilan, onay, mesaj, sipariş ve kaldırma tek akışta | · `ana-senaryo` | Geçti |
| Yetki | Üye, moderatör ve yönetici sınırları; başkasının ilanı, siparişi, adresi, konuşması; yetki yükseltme | `admin-users`, `roller-ayarlar`, `roller-yetkiler`, `siparis-yonetimi`, `mesajlar` · `access` | Geçti |
| Geçersiz dosya | Sahte, büyük, bozuk ya da türü yanlış fotoğraf | `listings`, `listing-edit`, `degerlendirme` · `listing-form` | Geçti |
| Boş liste ve sunucu hatası | Yeni üyenin listeleri, sonuçsuz arama, ulaşılamayan sunucu | `listing-search` · `ana-senaryo`, `liste-durumlari`, `search`, `favorites`, `home` | Geçti |
| Telefon ve dar ekran | 320 ve 360 px, %150 ve %200 yazı, yana taşma | · `mobile`, `responsive`, `header`, `checkout`, `orders`, `messages` | Geçti |
| Sipariş | Fiyat ve stok sunucuda; son ürünü iki kişi aynı anda alamaz; iptal, ürün seçerek iade, ulaşmayan paket, itiraz süreleri | `siparis`, `siparis-takibi`, `iade-ve-teslimat`, `siparis-yonetimi` · `checkout`, `orders` | Geçti |
| Güvenlik | Giriş kilidi, oturumsuz uçlar, iki adımlı giriş, içerik kuralı, çerçeveleme | `hesap-kilidi`, `uc-guvenligi`, `iki-adimli-giris` · `guvenlik`, `iki-adimli-giris` | Geçti |
| Canlı koruması | Örnek veri ve silme komutları canlıda durur, eksik ayarla açılmaz | `canli-kurulum`, `kapanis`, `yedek-ve-kullanici` | Geçti |

## Elle yapılan denemeler

| Deneme | Sonuç |
|---|---|
| **Yedekten dönme** (2026-12-25) | 5.508 kayıt ve 688 fotoğraf dosyası boş ortama bire bir döndü; ilan görseliyle açıldı |
| **Yayın provası** (2026-12-25) | Canlı ayarlarla, HTTPS sunucusunun arkasında: sahte `X-Forwarded-*` etkisiz, eksik ayarla açılmıyor |
| **Hız** (2026-12-25) | 100 bin ilan ve 198 bin siparişle ölçüldü; yavaş kalan yönetim ve satış sorguları düzeltildi (karar #117) |
| **Firefox ve WebKit** (2026-12-25) | Arayüz testleri birer kez koştu, bulunan kusurlar düzeltildi. Günlük testler Chrome'da koşar |
| **Erişilebilirlik** (2026-12-25) | Ekranlar WCAG 2.2 AA'ya göre tarandı; yalnız klavyeyle satın alma testi yazıldı (`erisilebilirlik`) |
| **Paket açıkları** (2026-12-26) | `pnpm audit` temiz; ana paketlerin kendi duyuruları da okundu, NestJS ve Nodemailer yükseltildi (karar #120) |
| **Son gezinti** (2026-12-26) | Misafir, üye, moderatör ve yönetici olarak 343 sayfa açılışı, bilgisayar ve 360 px: kırık bağlantı, kırık görsel, konsol hatası, yana taşma yok |

## Bilinen sınırlar

- Gerçek iPhone'da ve ekran okuyucuyla dinleyerek denenmedi; site yayına alınınca yapılır.
- Ödeme yalnız test kartıyladır; banka ve kargo firması bağlantısı yoktur.
- Bilerek bırakılan erişilebilirlik istisnaları `erisilebilirlik.spec.ts` › `ACCEPTED` listesinde gerekçesiyle durur.
