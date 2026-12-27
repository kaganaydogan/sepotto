# Kurulum

Projeyi kendi bilgisayarınızda çalıştırmak için. Sunucuya kurulum: [YAYIN-VE-ISLETIM.md](YAYIN-VE-ISLETIM.md).

## Gerekenler

| Program | Sürüm | Not |
|---|---|---|
| Node.js | 24 ya da üzeri | |
| pnpm | 10 | `npm install -g pnpm@10` |
| PostgreSQL | 18 | `psql` komutu PATH'te olmalı; Windows'ta yoksa pgAdmin'den de veritabanı açılabilir |
| Google Chrome | güncel | Yalnız arayüz testleri için |

## Adımlar

1. **Paketleri kurun.** Ortak paket derlenir, Prisma istemcisi kendiliğinden üretilir.

   ```
   pnpm install
   ```

2. **Boş bir veritabanı açın.**

   ```
   psql -U postgres -h localhost -c "CREATE DATABASE sepotto;"
   ```

3. **Ayar dosyasını kopyalayın** ve `DATABASE_URL` içindeki `KENDI_PAROLAN` yerine PostgreSQL parolanızı yazın.

   ```
   copy apps\backend\.env.example apps\backend\.env      (Windows)
   cp apps/backend/.env.example apps/backend/.env        (macOS, Linux)
   ```

   Öteki satırlar yerelde olduğu gibi kalabilir; her birinin açıklaması dosyadadır.

4. **Tabloları ve örnek siteyi kurun.**

   ```
   pnpm db:deploy
   pnpm db:seed
   pnpm db:demo
   pnpm db:demo:history
   ```

   `db:seed` örnek hesapları ve kategorileri açar. `db:demo` ilanları, siparişleri, yorumları ve mesajları kurar; `db:demo:history` raporları dolduran
   geçmiş kayıtları ekler. Son ikisi isteğe bağlıdır.

5. **Başlatın.**

   ```
   pnpm dev
   ```

   Site: <http://localhost:5173> · Sunucu denetimi: <http://localhost:3000/api/v1/health>

## Örnek hesaplar

Hepsinin şifresi `apps/backend/.env` › `SEED_PASSWORD` satırındadır. Satır boşsa `pnpm db:seed` rastgele bir şifre üretir ve terminale bir kez yazar.
Bu hesaplar yalnız yereldedir; canlı veritabanında açılmaz.

| Hesap | Rol | Ne görülür |
|---|---|---|
| `uye@sepotto.test` | Üye | En dolu hesap: siparişler, satışlar, mesajlar, favoriler |
| `uye2@sepotto.test` | Üye | İki taraflı denemeler için ikinci hesap |
| `moderator@sepotto.test` | Moderatör | İlan inceleme, şikâyetler |
| `yonetici@sepotto.test` | Sistem Yöneticisi | Yönetimin bütün ekranları |
| `bekleyen@sepotto.test`, `bekleyen2@sepotto.test` | Üye | E-postası doğrulanmamış kayıt |

Ödemede yalnız test kartı kabul edilir; ödeme ekranındaki "Test kartını doldur" onu yazar.

## E-postalar

`.env`'de `SMTP_*` boşsa e-posta gönderilmez, içeriği `pnpm dev` çalışan terminale `[Mail]` başlığıyla yazılır; doğrulama ve şifre bağlantıları oradan
açılır. Bu yalnız `WEB_URL` yerel adresken olur; sunucuda e-posta içeriği kayda yazılmaz.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `pnpm dev` | Sunucu (3000) ve arayüz (5173), değişince kendini yeniler. İkisi de yalnız bu bilgisayardan açılır |
| `pnpm build` | Yayın derlemesi |
| `pnpm typecheck` · `pnpm lint` | Tip ve kod kontrolü |
| `pnpm test` | Birim testleri |
| `pnpm test:e2e` | Sunucu testleri. Ayrı test veritabanı (`<ad>_test`, ilk turda açılır) ve `storage-test/` kullanır |
| `pnpm test:ui` | Arayüz testleri (Playwright). Kendi sunucularını 3100 ve 5180'de açar, `pnpm dev`'e dokunmaz |
| `pnpm db:deploy` | Bekleyen migration'ları uygular |
| `pnpm db:migrate` | Yeni migration yazar ([GELISTIRME-KURALLARI.md](GELISTIRME-KURALLARI.md) › "Şema değişince") |
| `pnpm db:seed` | Örnek hesaplar, kategoriler, ayarlar; tekrar çalıştırmak güvenlidir |
| `pnpm db:demo` | Örnek site. Tarihler kurulduğu güne göredir; `--sifirla` bugüne göre yeniden kurar, elle verilmiş sipariş ve mesajlar korunur |
| `pnpm db:demo:history` | Son 200 günün örnek kayıtları (Raporlar). `--sifirla` yeniden kurar, `--sil` yalnız bunları kaldırır |
| `pnpm db:reset` | Veritabanını siler, yeniden kurar |
| `pnpm db:studio` | Tabloları tarayıcıda gösterir |
| `pnpm db:showcase` | Yalnız örnek veri içeren ayrı tanıtım veritabanı (`sepotto_tanitim`, `storage-tanitim/`); geliştirme verisine dokunmaz |
| `pnpm db:showcase:check` | Tanıtım verisinde örnek dışı e-posta, telefon ya da konum bilgisi arar |
| `pnpm dev:showcase` | Tarar, temizse siteyi tanıtım verisiyle açar (önce `pnpm dev` kapatılır) |

Yayın komutları (`pnpm live:*`): [YAYIN-VE-ISLETIM.md](YAYIN-VE-ISLETIM.md).

## Sorun çıkarsa

| Belirti | Çözüm |
|---|---|
| `DATABASE_URL tanımlı değil` ya da `The datasource.url property is required` | `apps/backend/.env` yok: 3. adım |
| `P1000` / parola doğrulanamadı | `.env`'deki parola yanlış. Parolada `@ : / # ?` varsa yüzde koduyla yazılır (`@` → `%40`) |
| `P1001` / sunucuya ulaşılamıyor | PostgreSQL çalışmıyor ya da 5432 dışında bir kapıda |
| 3000 ya da 5173 dolu | Açık kalmış başka bir `pnpm dev`'i kapatın |
| Tablo ya da sütun bulunamadı hatası | `pnpm db:deploy`, ardından `pnpm dev`'i yeniden başlatın |
| Windows'ta lint `tsgolint.exe` yüzünden durdu | Akıllı Uygulama Denetimi engelliyor. Tür bilgisiz yedek: `apps/backend` içinde `npx oxlint src/ test/` |
