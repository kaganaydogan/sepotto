# Yayın ve işletim

Sepotto'nun bir Linux sunucusunda (VPS) yayına alınması, güncellenmesi ve yedeği. Kuralların gerekçesi
[KARAR-TABLOSU.md](KARAR-TABLOSU.md) #105–#118.

```
Ziyaretçi → HTTPS (Caddy, 443) → /            → apps/frontend/dist (dosyalar)
                               → /api/*       → sunucu (Node, 127.0.0.1:3000) → PostgreSQL (127.0.0.1:5432)
                                                                            → fotoğraf klasörü (STORAGE_DIR)
```

Dışarıya yalnız 80 ve 443 (ve yönetim için SSH) açıktır. 3000 ve 5432 kapalı kalır.

## 1. Hazırlık

- Node.js 24, pnpm 10, PostgreSQL 18, Caddy 2; projeyi çalıştıracak, yönetici olmayan bir sistem kullanıcısı (aşağıda `sepotto`).
- Sunucuyu gösteren bir alan adı ve e-posta gönderebilen bir hesap (SMTP). Destek adresi `apps/frontend/src/lib/brand.ts` › `supportEmail`.
- İki ayar dosyası; ikisi de yalnız `sepotto` kullanıcısınca okunur (`chmod 600`) ve depoya girmez:

| Dosya | İçinde | Kim okur |
|---|---|---|
| `apps/backend/.env.owner` | `DATABASE_OWNER_URL`: tabloların sahibi | Yalnız kurulum, güncelleme ve yedek komutları |
| `apps/backend/.env` | Aşağıdaki tablo | Çalışan site |

| `.env` satırı | Değer |
|---|---|
| `NODE_ENV` | `production` |
| `WEB_URL` | `https://alan-adi` |
| `DATABASE_URL` | Sitenin kısıtlı kullanıcısı: yeni bir ad ve rastgele, en az 20 karakter parola |
| `STORAGE_DIR` | Fotoğraf klasörü (kod klasörünün dışında) |
| `TRUST_PROXY` | `1` |
| `SMTP_*`, `MAIL_FROM` | E-posta gönderimi |
| `ALERT_EMAIL` | Site hata vermeye başlayınca haber gidecek adres |
| `TWO_FACTOR_KEY` | İki adımlı girişin anahtarı (nasıl üretildiği `.env.example`'da). Kopyası yedekten **ayrı** yerde saklanır |

Eksik ya da hatalı ayarla sunucu açılmaz, eksikleri listeler.

## 2. İlk kurulum

```
pnpm install --frozen-lockfile
SITE_URL=https://alan-adi pnpm build
pnpm db:deploy            # tablolar
pnpm live:db-user         # sitenin kısıtlı veritabanı kullanıcısı
pnpm live:setup           # kategoriler, ayarlar, ilk Sistem Yöneticisi (şifre klavyeden sorulur)
```

Site örnek veriyle açılacaksa `pnpm db:deploy` yerine tanıtım verisinin yedeği kurulur (`pnpm live:restore <yedek>`), sonra aynı sırayla devam edilir;
`live:setup` örnek hesapların girişini kapatır.

**Sunucuyu sürekli açık tutmak** (`/etc/systemd/system/sepotto.service`):

```ini
[Unit]
Description=Sepotto API
After=network.target postgresql.service

[Service]
User=sepotto
WorkingDirectory=/srv/sepotto/apps/backend
ExecStart=/usr/bin/node dist/main.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

`systemctl enable --now sepotto` başlatır; bilgisayar yeniden açılınca ya da süreç düşünce kendiliğinden kalkar. Kapanışta süren istekler tamamlanır.

**HTTPS:** `deploy/Caddyfile`; `SEPOTTO_SITE` alan adı, `SEPOTTO_ROOT` `apps/frontend/dist`'in tam yolu. Sertifikayı Caddy alır ve yeniler.
Erişim kaydı `/var/log/caddy/sepotto.log`'dadır: 30 gün saklanır, çerez ve arama metni yazılmaz.

**Açılış denetimi:**

- [ ] `https://alan-adi/api/v1/health` `ok` döner; `http://` isteği `https://`'e gider.
- [ ] Sunucunun dışından 3000 ve 5432'ye bağlanılamaz.
- [ ] Yönetici girer, iki adımlı girişi kurar, yedek kodlarını saklar.
- [ ] Yeni üye kaydı açılır, doğrulama e-postası gelir (gereksiz klasörü dahil bakılır).
- [ ] İlan verilir, onaylanır, test kartıyla satın alınır; fotoğraflar görünür.
- [ ] Yedek alınır ve başka bir bilgisayarda bir kez geri kurulur.
- [ ] Dışarıdan izleme hizmeti `/api/v1/health` adresine bakar.
- [ ] Giriş, kayıt ve tanıtım filmi gerçek telefonda denenir.

## 3. Güncelleme

1. `pnpm live:backup <klasör>`
2. Yeni sürüm alınır, `pnpm install --frozen-lockfile`, `SITE_URL=… pnpm build`
3. `pnpm db:deploy`, yeni tablo geldiyse `pnpm live:db-user`
4. `systemctl restart sepotto`, ardından `/api/v1/health` ve ana sayfa denetlenir.

Yeni sürüm sorunluysa önceki commit derlenip yeniden başlatılır. Migration'lar geri alınmaz: veri yapısı da bozulduysa 1. adımdaki yedeğe dönülür.

## 4. Yedek

`pnpm live:backup <klasör>` veritabanını ve fotoğrafları tarihli yeni bir klasöre yazar; klasör projenin dışında olmalıdır. Her gün kendiliğinden alınması
için (`crontab -e`, `sepotto` kullanıcısı):

```
30 3 * * * cd /srv/sepotto && pnpm -s live:backup /var/yedek/sepotto >> /var/yedek/sepotto.log 2>&1
```

- Yedek **başka bir bilgisayara ya da depolama hizmetine** şifreli kopyalanır; sunucudaki tek kopya yedek sayılmaz.
- Son 7 günün her günü ve son 4 haftanın birer yedeği yeterlidir; daha eskisi silinir. Yedekte üyelerin kişisel verisi vardır.
- `TWO_FACTOR_KEY` yedeğe girmez, ayrı saklanır.

**Geri dönüş:** site durdurulur, boş bir veritabanı ve boş fotoğraf klasörü hazırlanır, sonra:

```
pnpm live:restore <yedek>     # döner ve yedekle bire bir aynı olduğunu denetler
pnpm live:db-user
systemctl start sepotto
```

Bütün oturumlar kapanmış, bekleyen tek kullanımlık bağlantılar geçersiz olmuş olur.
