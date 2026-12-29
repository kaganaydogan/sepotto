# Sepotto

Üyelerin ürün sattığı, her ilanın moderatör onayından geçtiği pazaryeri. Vitrin, sepet, sipariş, iade ve mesajlaşmadan yönetim paneline kadar
uçtan uca çalışan bir e-ticaret sitesi.

[![Kontrol](https://github.com/kaganaydogan/sepotto/actions/workflows/kontrol.yml/badge.svg?branch=main)](https://github.com/kaganaydogan/sepotto/actions/workflows/kontrol.yml)

**React 19 · NestJS 12 · PostgreSQL 18 · TypeScript** · [English](#english)

https://github.com/user-attachments/assets/e656e43b-4215-46e8-9c20-c7462d7ab7d4

![Ana sayfa](docs/goruntuler/ana-sayfa.webp)

| | |
|---|---|
| ![İlan arama](docs/goruntuler/arama.webp) | ![İlan sayfası](docs/goruntuler/ilan.webp) |
| ![Ödeme](docs/goruntuler/odeme.webp) | ![Mesajlar](docs/goruntuler/mesajlar.webp) |
| ![Yönetim paneli](docs/goruntuler/yonetim.webp) | ![Raporlar, koyu tema](docs/goruntuler/raporlar-koyu.webp) |

![Telefonda](docs/goruntuler/telefon.webp)

Görüntülerdeki kişiler, ürünler ve siparişler örnektir. Ödeme yalnız test kartıyla çalışır; gerçek kart bilgisi alınmaz.

## Neler var

**Alıcı için**
- Kategori, şehir, marka, durum ve fiyata göre arama; her seçeneğin yanında kalacak ilan sayısı
- Favoriler ve fiyat düşüşü bildirimi, satıcı başına paketlenen sepet, taksit seçenekli ödeme
- Kargo takibi, iptal, ürün seçerek iade, ulaşmayan paket bildirimi ve itiraz; fotoğraflı değerlendirme, satıcıya soru ve mesaj

**Satıcı için**
- Üç adımlı ilan formu: canlı önizleme, kendiliğinden kaydedilen taslak, fiyat yardımcısı
- Stok, satış ve kargo takibi; iade ve ulaşmayan paket işlemleri; sorulara ve değerlendirmelere yanıt; satıcı sayfası

**Yönetim için**
- İlan inceleme, şikâyetler, siparişler, üyeler, kategoriler ve raporlar; açık ve koyu tema
- 25 ayrı yetkiyle rol ve kişiye özel, süreli yetki; değiştirilemeyen işlem geçmişi

**Güvenlik**
- Yönetimde iki adımlı giriş, hassas işlemde yeniden şifre, giriş kilidi, veritabanında tutulan oturumlar
- Fiyat, stok ve yetki her istekte sunucuda denetlenir; son ürünü iki kişi aynı anda alamaz
- Sitenin veritabanı kullanıcısı tablo değiştiremez, işlem geçmişini silemez; fotoğraflar konum bilgisi atılarak yeniden kodlanır

## Mimari

```
Tarayıcı → React (Vite)  →  /api/v1  →  NestJS  →  PostgreSQL
                                            └────→  fotoğraf klasörü
packages/shared: iki tarafın ortak doğrulama şemaları, yetkileri ve sipariş kuralları
```

| Klasör | İçinde |
|---|---|
| `apps/frontend` | React 19, React Router, TanStack Query, Tailwind 4 |
| `apps/backend` | NestJS 12, Prisma 7; 206 API ucu, 38 tablo |
| `packages/shared` | zod şemaları: aynı kural formda da sunucuda da çalışır |

1.200'den fazla test (birim, sunucu, arayüz) GitHub'da kendiliğinden koşar: [test sonuçları](docs/TEST-SONUCLARI.md).

## Kendi bilgisayarınızda çalıştırın

Node.js 24, pnpm 10 ve PostgreSQL 18 gerekir.

```
git clone https://github.com/kaganaydogan/sepotto.git
cd sepotto
pnpm install
psql -U postgres -h localhost -c "CREATE DATABASE sepotto;"
```

`apps/backend/.env.example` dosyasını aynı klasörde `.env` adıyla kopyalayıp PostgreSQL parolanızı yazın, sonra:

```
pnpm db:deploy
pnpm db:seed
pnpm db:demo
pnpm dev
```

Site <http://localhost:5173> adresinde açılır. Örnek hesapların şifresini `pnpm db:seed` terminale yazar.

Örnek hesaplar, macOS / Linux ve olası sorunlar: [kurulum belgesi](docs/KURULUM.md).

## Belgeler

| Belge | İçinde |
|---|---|
| [KURULUM](docs/KURULUM.md) | Yerel kurulum, örnek hesaplar, komutlar |
| [YAYIN-VE-ISLETIM](docs/YAYIN-VE-ISLETIM.md) | Sunucuya kurulum, güncelleme ve yedek |
| [API](docs/API.md) | Bütün uçlar ve kimlerin kullanabildiği |
| [VERI-MODELI](docs/VERI-MODELI.md) | Tablolar, ilişkiler ve veritabanı kuralları |
| [KARAR-TABLOSU](docs/KARAR-TABLOSU.md) | İş kuralları ve tasarım kararları, kısaca |
| [TEST-SONUCLARI](docs/TEST-SONUCLARI.md) | Neyin nasıl denendiği |
| [GELISTIRME-KURALLARI](docs/GELISTIRME-KURALLARI.md) | Mimari ve kod kuralları |
| [GORSEL-KAYNAKLARI](docs/GORSEL-KAYNAKLARI.md) | Fotoğrafların kaynağı ve lisansı |

## İletişim

Geliştiren: Kağan · [github.com/kaganaydogan](https://github.com/kaganaydogan). Güvenlik açığı bildirimi: [SECURITY.md](SECURITY.md).

## Lisans

Tüm hakları saklıdır; kod yalnız incelenmek üzere paylaşılmıştır ([LICENSE](LICENSE)).

## English

Sepotto is a full-stack marketplace where members sell products and every listing is reviewed by a moderator before going live. It covers search,
favourites, cart, checkout (test card only), shipping and returns, reviews, messaging, notifications and a full admin panel with reports and
fine-grained permissions.

- **Stack:** React 19, Vite, Tailwind 4 · NestJS 12, Prisma 7, PostgreSQL 18 · TypeScript end to end, with validation schemas shared by both sides
- **Security:** two-factor sign-in for staff, server-side sessions, re-authentication for sensitive actions, append-only audit log, a restricted database
  user in production
- **Quality:** 1,200+ unit, API and browser tests, run automatically in CI; keyboard and WCAG 2.2 AA checks
- **Setup:** see the commands above; the interface and the documents are in Turkish

All rights reserved. The source code is shared for viewing only.
