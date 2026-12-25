# Sepotto

Üyelerin ürün sattığı, ilanların moderasyondan geçtiği, herkesin giriş yapmadan gezebildiği pazaryeri: ilan verme ve arama,
favoriler, soru ve cevap, sepet, test kartıyla sipariş, kargo ve iade takibi, değerlendirme, mesajlaşma, bildirimler, hesap
yönetimi ve yönetim paneli (moderasyon, siparişler, şikâyetler, raporlar, ayarlar). Gerçek ödeme alınmaz (karar #84).


## Gereksinimler

- Node.js 24 veya üzeri
- pnpm 10 (`npm install -g pnpm@10`)
- PostgreSQL 18

## Kurulum (yeni bir bilgisayarda)

1. **Bağımlılıkları kur**

   ```
   pnpm install
   ```

   Ortak paket derlenir ve Prisma client otomatik üretilir.

2. **Veritabanını oluştur**

   ```
   psql -U postgres -h localhost -c "CREATE DATABASE sepotto;"
   ```

3. **Ortam dosyasını hazırla**

   ```
   copy apps\backend\.env.example apps\backend\.env
   ```

   `DATABASE_URL` içindeki kullanıcı adı ve şifreyi kendi PostgreSQL bilgilerine göre düzenle.
   `ALLOWED_EMAIL_DOMAINS` isteğe bağlıdır: doluysa yalnız o alan adlarıyla kayıt olunur; boşsa her e-postayla (karar #62).

4. **Tabloları oluştur ve deneme verisini yükle**

   ```
   pnpm db:deploy
   pnpm db:seed
   pnpm db:demo           # isteğe bağlı: örnek site (ilanlar, siparişler, yorumlar, mesajlar, yönetim kayıtları)
   pnpm db:demo:history   # isteğe bağlı: geçmişe yayılmış örnek kayıtlar (Yönetim › Raporlar)
   ```

5. **Çalıştır**

   ```
   pnpm dev
   ```

   Tarayıcıda http://localhost:5173 adresini aç; ana sayfa gelmeli ve deneme hesabıyla giriş yapılabilmeli.
   API ve veritabanı kontrolü: http://localhost:3000/api/v1/health

   **E-postalar (geliştirme):** `.env`'de `SMTP_*` doluysa gerçek e-posta gider (karar #65); boşsa gönderilmez. Bütün
   e-postalar (kayıt doğrulama, Şifremi Unuttum, sipariş, bildirim, hesap uyarıları) o zaman `pnpm dev` çalışan
   terminale `[Mail]` başlığıyla yazdırılır; bağlantıyı oradan kopyalayıp tarayıcıda aç. Bu yalnız `.env` → `WEB_URL`
   yerel adresken (`localhost`) olur; sunucuda e-posta içeriği güvenlik gereği log'a yazılmaz.

## Deneme hesapları

Şifre hepsi için: `OrnekSifre1`

| Rol | E-posta | Durum |
|---|---|---|
| Üye | uye@sepotto.test | Aktif |
| Üye (ikinci) | uye2@sepotto.test | Aktif |
| Moderatör | moderator@sepotto.test | Aktif |
| Sistem yöneticisi | yonetici@sepotto.test | Aktif |
| Üye | bekleyen@sepotto.test | Doğrulama bekliyor |
| Üye | bekleyen2@sepotto.test | Doğrulama bekliyor |

Geliştirmede giriş ekranındaki **Deneme hesapları** menüsünden de seçilip girilebilir (yalnız `pnpm dev`; derlenen
sitede yoktur). Bu hesaplar ve şifre yalnız yerel denemeler içindir, canlıda kullanılmaz.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `pnpm dev` | Backend (3000) + frontend (5173) izleme modunda; ikisi de yalnız bu bilgisayarda, IPv4: http://127.0.0.1:5173 (ya da http://localhost:5173), API http://127.0.0.1:3000/api/v1/health |
| `pnpm test` | Birim testleri |
| `pnpm test:e2e` | Backend uçtan uca testleri (PostgreSQL çalışıyor olmalı). Geliştirme verisine dokunmaz: ayrı test veritabanı (`<ad>_test`, ilk turda kendiliğinden açılır) ve `storage-test/` kullanır |
| `pnpm test:ui` | Arayüz testleri (Playwright, kurulu Google Chrome ile). Kendi sunucularını 3100/5180'de açar, açık `pnpm dev`'e dokunmaz; aynı test veritabanını kullanır, kendi hesap ve ilanlarını kurup sonunda yalnız onları siler. Hata raporu: `pnpm --filter @sepotto/frontend exec playwright show-report` |
| `pnpm typecheck` | Tip kontrolü |
| `pnpm lint` | Kod kontrolü (oxlint) |
| `pnpm db:migrate` | Prisma'nın etkileşimli migration komutu; Prisma 7'de istemciyi üretmez, migration yazımı için [docs/GELISTIRME-KURALLARI.md](docs/GELISTIRME-KURALLARI.md) › Backend › "Şema değişince" |
| `pnpm db:deploy` | Bekleyen migration'ları uygular (yeni kurulum, sunucu) |
| `pnpm db:seed` | Deneme verisini yükler (tekrar çalıştırmak güvenli) |
| `pnpm db:demo` | Örnek siteyi kurar: 80 yayında ilan, siparişin her durumu, değerlendirme, soru, mesaj, favori, bildirim, şikâyet, iade itirazı, ekip rolleri ve işlem geçmişi. En dolu hesap `uye`; yönetim için `yonetici`. Tarihler kurulduğu güne göredir: `--sifirla` ile bugüne göre baştan kurar (elle verilmiş sipariş ve mesajlar korunur) |
| `pnpm db:demo:history` | Son 200 güne yayılmış örnek üye, ilan, sipariş ve şikâyet kurar (Yönetim › Raporlar dolu görünsün). Giriş yapılamayan `ornek-…@sepotto.test` hesaplarına bağlıdır; `--sifirla` bugüne göre yeniden kurar, `--sil` yalnız bunları kaldırır |
| `pnpm db:showcase` | Tanıtım sitesini baştan kurar: yalnız örnek veri içeren ayrı `sepotto_tanitim` veritabanı ve `storage-tanitim/`. Geliştirme verisine dokunmaz. Ekran görüntüsü, video ve yedek denemesi buradan alınır |
| `pnpm db:showcase:check` | Tanıtım sitesinde örnek veriden başka e-posta, telefon ya da konum bilgisi var mı, tarar |
| `pnpm dev:showcase` | Tarar, temizse siteyi tanıtım veritabanıyla açar (önce `pnpm dev`'i kapatın) |
| `pnpm db:reset` | Veritabanını siler, yeniden kurar ve seed çalıştırır |
| `pnpm db:studio` | Tabloları tarayıcıda gösterir |
| `pnpm live:setup` | Canlı veritabanının ilk kurulumu (aşağıda) |
| `pnpm live:db-user` | Canlıda sitenin kısıtlı veritabanı kullanıcısını kurar ya da parolasını yeniler |
| `pnpm live:backup <klasör>` | Veritabanı ve fotoğrafların yedeğini alır; klasör projenin dışında olmalı |
| `pnpm live:restore <yedek>` | Yedeği boş veritabanına ve boş klasöre kurar, satır satır ve dosya dosya karşılaştırır |
| `pnpm live:two-factor-reset` | Telefonunu ve yedek kodlarını kaybeden tek yöneticinin iki adımlı girişini sunucudan sıfırlar |

GitHub'a her gönderimde tip, lint, birim ve sunucu testleri, derleme ve paket açığı taraması kendiliğinden çalışır; arayüz testleri
`main`'e girerken dört makineye bölünerek koşar (`.github/workflows/kontrol.yml`; sonuç deponun Actions sekmesinde).

## Canlı kurulum

1. Boş bir veritabanı açılır. İki kullanıcı vardır: tabloların **sahibi** (adresi `apps/backend/.env.owner` içinde `DATABASE_OWNER_URL`) ve yalnız
   kayıt okuyup yazan **site** kullanıcısı (`apps/backend/.env` içinde `DATABASE_URL`; yeni bir ad ve rastgele, en az 20 karakter parola).
2. `apps/backend/.env` canlı değerlerle hazırlanır: `NODE_ENV="production"`, `WEB_URL` (HTTPS), `SMTP_*`, `MAIL_FROM`, `ALERT_EMAIL` (site hata verince
   haber gidecek adres), `TRUST_PROXY="1"`, `TWO_FACTOR_KEY` (iki adımlı girişin anahtarı; bir kopyası yedekten ayrı yerde saklanır).
3. Site, adresiyle derlenir (paylaşım kartı için): `SITE_URL=https://… pnpm build`.
4. Sırayla `pnpm db:deploy` (tablolar), `pnpm live:db-user` (site kullanıcısı), `pnpm live:setup` (kategoriler, ayarlar, ilk Sistem Yöneticisi).
   Örnek veriyle açılacaksa ilk adımın yerine tanıtım sitesinin yedeği kurulur: `pnpm live:restore <yedek>`, sonra aynı sıra. Kurulum bütün
   örnek hesapların girişini kapatır.
5. HTTPS'i Caddy karşılar: `deploy/Caddyfile` (`SEPOTTO_SITE`, `SEPOTTO_ROOT`). Backend dışarıya kapalıdır.
6. Dışarıdan izleme hizmeti `/api/v1/health` adresine bakar; site kapanırsa haberi o verir.

Her gün `pnpm live:backup <klasör>` çalıştırılır ve yedek başka bir yerde, korunarak saklanır. Geri dönüşten sonra `pnpm live:db-user` yeniden
çalıştırılır; bütün oturumlar kapanmış olur.

Ayar eksikse sunucu açılmaz ve eksikleri listeler. Kurulan veritabanı canlı olarak işaretlenir: sıfırlama, deneme verisi ve şemayı zorla
değiştiren komutlar orada çalışmaz (karar #106).

## Mimari

```
Tarayıcı → Frontend (React, :5173) → /api/v1 → Backend (NestJS, :3000) → PostgreSQL
                                                                     → storage/ (fotoğraflar)
packages/shared: frontend ve backend'in ortak kullandığı doğrulama şemaları, roller, ilan / hesap / sipariş paketi durum makineleri
```

Ayrıntılar ve kodlama kuralları: [docs/GELISTIRME-KURALLARI.md](docs/GELISTIRME-KURALLARI.md)
· İş kuralları: [docs/KARAR-TABLOSU.md](docs/KARAR-TABLOSU.md) · Veri modeli: [docs/VERI-MODELI.md](docs/VERI-MODELI.md)
