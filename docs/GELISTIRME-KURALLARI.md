# Mimari ve kod kuralları

Kodun uyduğu temel kurallar. İş kurallarının gerekçesi [KARAR-TABLOSU.md](KARAR-TABLOSU.md)'de, tablolar [VERI-MODELI.md](VERI-MODELI.md)'de,
uçlar [API.md](API.md)'dedir.

## Teknoloji

| Katman | Seçim |
|---|---|
| Monorepo | pnpm workspaces: `apps/backend`, `apps/frontend`, `packages/shared` |
| Sunucu | NestJS 12 (ESM, Express), Prisma 7 + `@prisma/adapter-pg`, PostgreSQL 18 |
| Arayüz | React 19, Vite 8, React Router 8, TanStack Query 5, react-hook-form, Tailwind 4, shadcn/ui |
| Doğrulama | zod 4: şemalar `packages/shared/src/schemas/` içinde, iki taraf da aynısını kullanır |
| Oturum | Veritabanında `Session` + HttpOnly çerez (JWT yok) |
| Parola | argon2id |
| Fotoğraf | Yerel disk, sharp ile yeniden kodlama |
| Test | Vitest (+ supertest), Playwright |

## Klasörler

| Yer | İçinde |
|---|---|
| `apps/backend/src/<modül>/` | Her iş alanı bir modül: `listings`, `orders`, `cart`, `messages`, `reviews`, `reports`, `account`… |
| `apps/backend/src/auth/` | Oturum, yetki denetimi, iki adımlı giriş, şifre yenileme |
| `apps/backend/src/live/` | Yayın komutları: ilk kurulum, yedek, kısıtlı veritabanı kullanıcısı |
| `apps/backend/prisma/` | Şema, migration'lar, örnek veri |
| `apps/frontend/src/features/<alan>/` | O alanın sayfaları, bileşenleri ve sorguları |
| `apps/frontend/src/components/ui/` | Ortak arayüz parçaları |
| `packages/shared/src/` | Şemalar, yetki listesi ve durum makineleri (`listing-status`, `package-status`, `user-status`) |

## Güvenlik ve yetki

1. Yetki her zaman sunucuda denetlenir; arayüzde düğmeyi gizlemek yetki sayılmaz.
2. Bütün uçlar oturum ister. Herkese açık olanlar `@Public()` ile işaretlenir ve `uc-guvenligi.e2e-spec.ts`'teki listede durur; listede olmayan açık uç
   testi düşürür (karar #106).
3. Yönetim uçları yetkisini yazar (`@Can('order.cancel')`). İşaretsiz yönetim ucu kapalıdır (karar #104).
4. Sahiplik servis katmanında denetlenir: başkasının kaydı 404 ya da 403 döner.
5. İstek gövdesi ortak zod şemasıyla doğrulanır. Fiyat, rol, durum ve sahip istekten alınmaz.
6. Parola, token ve oturum bilgisi yanıtta ya da kayıtta yer almaz.
7. Geri alınamayan ya da başkasının parasına dokunan yönetim işlemi son 15 dakikada şifre doğrulaması ister (karar #93).
8. Yanıtlar bir adresin üye olduğunu ele vermez: kayıt, şifre yenileme ve doğrulamada yanıt ve süre aynıdır (karar #107).
9. Güvenlik sınırları (istek sınırı, giriş kilidi, bağlantı süresi) kodda sabittir; yönetim ekranından değiştirilemez.

## Sunucu

- Katmanlar: controller yalnız HTTP, service iş kuralı, yetki ve transaction. Ayrı repository katmanı yoktur.
- Hata biçimi `{ code, message, fieldErrors?, requestId }`, liste biçimi `{ items, total, page, pageSize }`.
- Durum değiştiren işlem beklenen durumu koşula yazar (`updateMany … where status`); kayıt bu arada değiştiyse 409 döner.
- Birden çok satır kilitlenecekse sıra hep aynıdır; karar kilitten sonra okunan bilgiyle verilir (karar #95, #96).
- Her yönetim işlemi `AuditLog`'a yazılır. Kayıt sonradan değiştirilemez; bunu veritabanı tetikleyicisi sağlar (karar #94).
- Tutarlar kuruşla ve yalnız sunucuda hesaplanır (karar #83, #84).
- Beklenmeyen hata `safeErrorLog` ile yazılır: sorgu değerleri ve sırlar kayda girmez (karar #73).
- Veri silen ya da örnek veri yazan komutlar canlı veritabanında çalışmaz (`assertNotLive`, karar #106).

### Şema değişince

Migration anlamlı bir adla yazılır; adındaki zaman son migration'dan büyüktür ve uygulanmış olanın adı değişmez (karar #103). Taslak SQL şöyle çıkarılır,
CHECK ve kısmi indeksler elle eklenir:

```
cd apps/backend
pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

Dosya `prisma/migrations/YYYYMMDDHHMMSS_ad/migration.sql` olarak konur, `pnpm db:deploy` ve `pnpm exec prisma generate` ile uygulanır.

## Arayüz

- Sunucu verisi yalnız TanStack Query'de tutulur; ayrı bir durum kütüphanesi yoktur.
- Süzgeç, sayfa ve sekme adreste durur: bağlantı paylaşılabilir, geri tuşu çalışır.
- Sayfalar rota düzeyinde bölünerek yüklenir.
- Her listenin yükleniyor, boş ve hata hâli vardır.
- Renkler `index.css` değişkenlerinden gelir. Metinler Türkçedir, üyeye "siz" der (karar #121).
- Klavye ve ekran okuyucu: WCAG 2.2 AA hedeflenir, yeni ekran `erisilebilirlik.spec.ts` listesine girer (karar #117).

### Önbellek

İlanın yayınını etkileyen her işlem ilgili sorguları tazeler (karar #55). Kullanıcı değişince önbellek silinir ve açık sayfa baştan kurulur; bu yüzden kişiye özel
veri `localStorage`'da ya da modül değişkeninde saklanmaz. Cihazın görünüm ayarları (tema, menü genişliği) bunun dışındadır.

## Testler

- Testler gerçek PostgreSQL ve gerçek tarayıcıyla koşar, geliştirme verisine dokunmaz: ayrı `<ad>_test` veritabanı ve `storage-test/` (karar #72).
- Her tur yalnız kendi açtığı kayıtları siler.
- Örnek veride telefon `0500 000 xx xx`, e-posta `@sepotto.test` biçimindedir; gerçek birine ait olamaz (karar #112).
- Yeni uç ya da değişen yetki `docs/API.md`'ye yazılır; bir test belgeyi kodla karşılaştırır.
- Uzun arayüz testleri GitHub'da `main`'e girince dört parçada koşar (karar #102).
