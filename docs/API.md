# API

Sepotto'nun sunucu uçları. Bütün adresler `/api/v1` ile başlar; istek ve yanıt gövdeleri JSON'dur (dosya yükleme ve CSV hariç). Gövdelerin ve
sorguların biçimi koddadır: `packages/shared/src/schemas/` (sunucu doğrular, arayüz aynı şemayı kullanır).

Bu listeyi `apps/backend/src/common/api-doc.spec.ts` kodla karşılaştırır: uç eklenir, silinir ya da yetkisi değişirse belge güncellenene kadar test kırılır.

## Ortak kurallar

- **Oturum:** girişte `HttpOnly`, `SameSite=Lax` bir çerez yazılır (HTTPS'te `Secure`). Belirtilmeyen her uç oturum ister; oturum yoksa 401.
- **Kim sütunu:** *Herkes* oturumsuz açılır. *Üye* girişli her hesaptır; kişi yalnız kendi kayıtlarına erişir. Kod biçiminde yazılan
  (ör. `order.view`) o yetkiye sahip ekip üyesidir (`packages/shared/src/permissions.ts`). *Ekip* yönetim rolü olan herkestir. *+ şifre*: işlemden önceki
  15 dakikada şifre yeniden girilmiş olmalıdır, yoksa 403 `REAUTH_REQUIRED`.
- **İki adımlı giriş:** ikinci adımı tamamlanmamış oturum yalnız kurulum ve kod uçlarını, `/auth/me`'yi ve kurulumdaki şifre doğrulamasını kullanabilir.
- **Kaynak denetimi:** veri değiştiren istekler yalnız sitenin kendi adresinden (`WEB_URL`) kabul edilir; başka `Origin` 403.
- **Sınırlar:** her uçta IP başına dakikada 120 istek; giriş, kayıt, şifre ve doğrulama kodu gibi uçlarda daha az, fotoğraflarda daha çoktur. Aşılınca 429.
- **Hatalar:** `{ code, message, fieldErrors?, requestId }`. `message` kullanıcıya gösterilebilir Türkçe metindir, `fieldErrors` alan adına göre form hatalarıdır,
  `requestId` sunucu kaydındaki satırı bulur. Beklenmeyen hatanın ayrıntısı yanıta yazılmaz.
- **Saklama:** yanıtlar varsayılan olarak saklanmaz (`private, no-store`).
- **Sayfalama:** liste uçları `page` alır; toplam ve sayfa boyu yanıttadır.

## Üyelik ve oturum

Kod: `src/auth/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `POST /auth/register` | Herkes | Kayıt; hesap e-posta doğrulanana kadar bekler. E-posta kayıtlıysa yanıt aynıdır |
| `POST /auth/verification/resend` | Herkes | Doğrulama bağlantısını yeniden gönderir |
| `POST /auth/verification/check` | Herkes | Bağlantı geçerli mi |
| `POST /auth/verification/confirm` | Herkes | Bağlantı ve şifreyle hesabı açar, oturum başlatır |
| `POST /auth/login` | Herkes | Giriş; `HttpOnly` oturum çerezi yazar |
| `POST /auth/logout` | Herkes | Çıkış |
| `GET /auth/me` | Üye | Oturumdaki kişi, yetkileri ve ikinci adımın durumu |
| `POST /auth/reopen` | Herkes | Dondurulmuş hesabı şifreyle yeniden açar |
| `POST /auth/forgot-password` | Herkes | Şifre yenileme bağlantısı ister; yanıt her zaman aynıdır |
| `POST /auth/reset-password/check` | Herkes | Bağlantı geçerli mi |
| `POST /auth/reset-password` | Herkes | Yeni şifreyi yazar, bütün oturumları kapatır |
| `POST /auth/email-change/confirm` | Herkes | Yeni e-posta adresini bağlantıyla doğrular |
| `POST /auth/two-factor/verify` | Üye | Girişin ikinci adımı: uygulama kodu ya da yedek kod |
| `POST /auth/two-factor/setup/email` | Üye | Kurulum için e-postaya kod gönderir |
| `POST /auth/two-factor/setup/check-email` | Üye | E-posta kodunu denetler, karekodun anahtarını verir |
| `POST /auth/two-factor/setup/finish` | Üye | Uygulamadaki kodla kurulumu bitirir, yedek kodları verir |
| `POST /auth/two-factor/backup-codes` | Üye | Yedek kodları yeniler |

## Vitrin

Kod: `src/listings/`, `src/categories/`, `src/questions/`, `src/reviews/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /listings` | Herkes | Arama: metin, kategori, şehir, durum, marka, fiyat, tarih, sıralama, sayfa; seçenek sayılarıyla |
| `GET /listings/home` | Herkes | Ana sayfanın rafları |
| `GET /listings/:no` | Herkes | İlan sayfası; yayında olmayan ilan hiç yokmuş gibi 404 |
| `GET /listings/:no/questions` | Herkes | İlanın yayımlanmış soru ve cevapları |
| `GET /listings/:no/reviews` | Herkes | İlanın değerlendirmeleri, puan dağılımı |
| `GET /sellers/:handle` | Herkes | Satıcı sayfası |
| `GET /sellers/:handle/reviews` | Herkes | Satıcının aldığı değerlendirmeler |
| `GET /categories` | Herkes | Açık kategoriler ve özel alanları |
| `GET /listing-photos/:photoId/:size` | Herkes | İlan fotoğrafı; izin her istekte denetlenir |
| `GET /review-photos/:photoId/:size` | Herkes | Değerlendirme fotoğrafı; izin her istekte denetlenir |
| `POST /cart/preview` | Herkes | Misafir sepetinin güncel fiyat ve stok durumu |
| `GET /health` | Herkes | API ve veritabanı çalışıyor mu |

## İlanlarım

Kod: `src/listings/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /my/listings` | Üye | Üyenin ilanları, duruma göre |
| `GET /my/listings/limits` | Üye | Formun sınırları: fotoğraf sayısı, boyutu, metin uzunluğu |
| `GET /my/listings/price-hint` | Üye | Aynı kategorideki fiyat aralığı |
| `POST /my/listings` | Üye | Yeni taslak |
| `GET /my/listings/:id` | Üye | Düzenlenecek ilan |
| `PATCH /my/listings/:id` | Üye | Taslağı kaydeder |
| `PATCH /my/listings/:id/stock` | Üye | Stoğu değiştirir; yeniden onay gerekmez |
| `POST /my/listings/:id/submit` | Üye | Onaya gönderir |
| `POST /my/listings/:id/edit` | Üye | Yayındaki ilanın yeni hâlini kaydeder, yeniden onaya gönderir |
| `POST /my/listings/:id/deactivate` | Üye | Pasife alır |
| `POST /my/listings/:id/complete` | Üye | Tamamlandı işaretler |
| `DELETE /my/listings/:id` | Üye | Görünümden kaldırır; kayıt saklanır |
| `POST /my/listings/:id/photos` | Üye | Fotoğraf ekler |
| `PUT /my/listings/:id/photos/order` | Üye | Fotoğrafların sırası ve kapak |
| `DELETE /my/listings/:id/photos/:photoId` | Üye | Fotoğrafı siler |
| `POST /my/listings/:id/edit-photos/:session` | Üye | Yayındaki ilanın düzenlemesine fotoğraf ekler; kaydedilene kadar ilanda görünmez |
| `POST /my/listings/:id/edit-photos/:session/keepalive` | Üye | Düzenleme ekranının açık kaldığını bildirir |
| `DELETE /my/listings/:id/edit-photos` | Üye | Bırakılmış düzenlemelerin fotoğraflarını temizler |
| `DELETE /my/listings/:id/edit-photos/:session` | Üye | Bu düzenlemenin fotoğraflarını atar |
| `DELETE /my/listings/:id/edit-photos/:session/:photoId` | Üye | Bu düzenlemenin bir fotoğrafını kaldırır |

## Favoriler, sepet, adresler

Kod: `src/favorites/`, `src/cart/`, `src/addresses/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /my/favorites` | Üye | Favori listesi |
| `GET /my/favorites/numbers` | Üye | Favorideki ilan numaraları (kalpler için) |
| `PUT /my/favorites/:no` | Üye | Favoriye ekler |
| `DELETE /my/favorites/:no` | Üye | Favoriden çıkarır |
| `POST /my/favorites/remove` | Üye | Birden çok favoriyi çıkarır |
| `GET /my/cart` | Üye | Sepet, satın alınamayanlar ve sunucunun hesapladığı toplam |
| `GET /my/cart/count` | Üye | Sepetteki ürün sayısı |
| `POST /my/cart/items/:no` | Üye | Sepete ekler |
| `PATCH /my/cart/items/:no` | Üye | Adedi değiştirir |
| `POST /my/cart/items/:no/save-for-later` | Üye | Sepetten favorilere taşır |
| `DELETE /my/cart/items/:no` | Üye | Sepetten çıkarır |
| `POST /my/cart/merge` | Üye | Girişte misafir sepetini hesaba aktarır |
| `DELETE /my/cart/unavailable` | Üye | Satın alınamayanları çıkarır |
| `GET /my/addresses` | Üye | Adresler |
| `POST /my/addresses` | Üye | Adres ekler |
| `PATCH /my/addresses/:id` | Üye | Adresi değiştirir |
| `DELETE /my/addresses/:id` | Üye | Adresi siler |
| `POST /my/addresses/:id/default` | Üye | Varsayılan yapar |

## Sipariş ve satış

Kod: `src/orders/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `POST /my/orders` | Üye | Sepetten sipariş verir; fiyat ve stok sunucuda yeniden hesaplanır |
| `GET /my/orders` | Üye | Siparişlerim |
| `GET /my/orders/:number` | Üye | Sipariş ayrıntısı |
| `POST /my/orders/packages/:id/cancel` | Üye | Alıcı paketi iptal eder |
| `POST /my/orders/packages/:id/deliver` | Üye | Alıcı teslim aldığını bildirir |
| `POST /my/orders/packages/:id/missing` | Üye | Kargodaki paketin ulaşmadığını bildirir |
| `POST /my/orders/packages/:id/return` | Üye | Seçilen ürün ve adetler için iade ister |
| `POST /my/orders/packages/:id/return/ship` | Üye | Onaylanan iadeyi kargoya verir; takip numarası |
| `POST /my/orders/packages/:id/return/withdraw` | Üye | Ürün gönderilmeden iadeden vazgeçer |
| `POST /my/orders/packages/:id/dispute` | Üye | Reddedilen iadeye itiraz eder |
| `GET /my/sales` | Üye | Satışlarım |
| `POST /my/sales/:id/prepare` | Üye | Satıcı hazırlamaya başlar |
| `POST /my/sales/:id/ship` | Üye | Kargoya verir; takip numarası |
| `POST /my/sales/:id/cancel` | Üye | Satıcı paketi iptal eder |
| `POST /my/sales/:id/resend` | Üye | Ulaşmayan paketi yeniden gönderir |
| `POST /my/sales/:id/refund` | Üye | Ulaşmayan paketin tutarını iade eder |
| `POST /my/sales/:id/contest` | Üye | Paketin teslim edildiğini bildirir; kararı Sepotto verir |
| `POST /my/sales/:id/return/approve` | Üye | İadeyi onaylar; iade adresi ve kargo firması |
| `POST /my/sales/:id/return/reject` | Üye | İadeyi gerekçeyle reddeder |
| `POST /my/sales/:id/return/receive` | Üye | İade edilen ürünü teslim alır; tutar iade edilir |
| `POST /my/sales/:id/return/problem` | Üye | İade edilen üründe sorun bildirir; kararı Sepotto verir |

## Soru, değerlendirme, şikâyet

Kod: `src/questions/`, `src/reviews/`, `src/reports/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /my/questions` | Üye | Sorduğum sorular |
| `POST /listings/:no/questions` | Üye | Satıcıya soru sorar |
| `POST /questions/:id/answer` | Üye | Satıcı soruyu cevaplar (bir kez) |
| `POST /questions/:id/reject` | Üye | Satıcı soruyu yayımlamaz |
| `POST /questions/:id/withdraw` | Üye | Soran, cevaplanmamış sorusunu geri çeker |
| `GET /my/reviews` | Üye | Yazdığım değerlendirmeler |
| `GET /my/reviews/pending` | Üye | Değerlendirme bekleyen ürünler |
| `POST /my/reviews` | Üye | Teslim alınan ürünü değerlendirir; fotoğraf eklenebilir |
| `PATCH /my/reviews/:id` | Üye | Değerlendirmeyi değiştirir |
| `DELETE /my/reviews/:id` | Üye | Değerlendirmeyi siler |
| `POST /reviews/:id/reply` | Üye | Satıcı değerlendirmeyi yanıtlar (bir kez; değerlendirme sonradan değiştiyse yeniden) |
| `POST /reports` | Üye | İlan, değerlendirme, soru ya da konuşma şikâyet eder |
| `GET /my/reports/open` | Üye | Açık şikâyetlerim |

## Mesajlar ve bildirimler

Kod: `src/messages/`, `src/notifications/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /my/conversations` | Üye | Konuşmalar; süzgeç ve arama |
| `GET /my/conversations/listing/:no` | Üye | İlandan "Satıcıya yaz": varsa konuşma, yoksa başlangıç bilgisi |
| `POST /my/conversations` | Üye | İlk mesajla konuşma başlatır |
| `GET /my/conversations/:id` | Üye | Konuşma, karşı taraf ve ilan |
| `GET /my/conversations/:id/messages` | Üye | Mesajlar, 30'ar 30'ar |
| `POST /my/conversations/:id/messages` | Üye | Mesaj gönderir |
| `POST /my/conversations/:id/read` | Üye | Okundu yapar |
| `DELETE /my/conversations/:id` | Üye | Konuşmayı yalnız kendi ekranından siler |
| `POST /my/conversations/:id/block` | Üye | Karşı tarafı engeller |
| `DELETE /my/conversations/:id/block` | Üye | Engeli kaldırır |
| `GET /my/messages/unread` | Üye | Okunmamış mesaj sayısı |
| `GET /my/blocks` | Üye | Engellenen kişiler |
| `DELETE /my/blocks/:handle` | Üye | Kişinin engelini kaldırır |
| `GET /my/notifications` | Üye | Bildirimler |
| `GET /my/notifications/unread` | Üye | Okunmamış bildirim sayısı |
| `POST /my/notifications/:id/open` | Üye | Okundu yapar, gidilecek adresi verir |
| `POST /my/notifications/read-all` | Üye | Hepsini okundu yapar |
| `POST /my/notifications/delete-read` | Üye | Okunmuşları siler |
| `DELETE /my/notifications/:id` | Üye | Bildirimi siler |
| `GET /my/notification-settings` | Üye | E-posta tercihleri |
| `PATCH /my/notification-settings` | Üye | E-posta tercihlerini değiştirir |

## Hesabım

Kod: `src/account/`, `src/profile/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /my/account/overview` | Üye | Hesap özeti ve süren işler |
| `GET /my/profile` | Üye | Telefon ve görünürlük |
| `PATCH /my/profile` | Üye | Telefonu ve görünürlüğünü değiştirir |
| `PATCH /my/account/name` | Üye | Ad soyadı değiştirir |
| `GET /my/account/security` | Üye | Şifre, e-posta ve ikinci adımın durumu |
| `POST /my/account/confirm-password` | Üye | Hassas işlemden önce şifreyi doğrular (15 dakika geçerli) |
| `POST /my/account/password` | Üye | Şifreyi değiştirir |
| `POST /my/account/email` | Üye | Yeni e-posta adresine bağlantı gönderir |
| `POST /my/account/email/resend` | Üye | Bağlantıyı yeniden gönderir |
| `DELETE /my/account/email` | Üye | Bekleyen e-posta değişikliğinden vazgeçer |
| `GET /my/account/sessions` | Üye | Açık oturumlar |
| `DELETE /my/account/sessions/:id` | Üye | Bir oturumu kapatır |
| `POST /my/account/sessions/close-others` | Üye | Öteki oturumları kapatır |
| `GET /my/account/events` | Üye | Hesabın güvenlik hareketleri |
| `GET /my/account/export` | Üye | Kişisel verilerin JSON dosyası |
| `GET /my/account/blockers` | Üye | Dondurmayı ya da silmeyi engelleyen süren siparişler ve iade süresi dolmamış satışlar |
| `POST /my/account/freeze` | Üye | Hesabı dondurur |
| `POST /my/account/delete-request` | Üye | Hesap silme talebi açar |

## Yönetim: içerik

Kod: `src/moderation/`, `src/reports/`, `src/categories/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /admin/listings` | `listing.view` | İlan listesi |
| `GET /admin/listings/summary` | `listing.view` | Duruma göre sayılar |
| `GET /admin/listings/next` | `listing.view` | Sıradaki bekleyen ilan |
| `GET /admin/listings/:id` | `listing.view` | İnceleme ekranı |
| `GET /admin/listings/:id/preview` | `listing.view` | İlanın sitedeki görünümü |
| `POST /admin/listings/:id/approve` | `listing.review` | Yayına alır |
| `POST /admin/listings/:id/reject` | `listing.review` | Gerekçeyle geri gönderir |
| `POST /admin/listings/:id/remove` | `listing.remove` | Gerekçeyle yayından kaldırır |
| `POST /admin/listings/bulk` | `listing.view` | Seçilen en çok 20 ilana aynı kararı verir (kararın kendi yetkisi de aranır); değişmeyenler nedeniyle döner |
| `GET /admin/reports` | `report.view` | Şikâyet vakaları |
| `GET /admin/reports/:type/:id` | `report.view` | Vakanın ayrıntısı |
| `POST /admin/reports/:type/:id/decision` | `report.decide` | Vakayı karara bağlar |
| `POST /admin/reports/bulk-close` | `report.decide` | Seçilen en çok 20 vakayı aynı gerekçeyle kapatır |
| `POST /admin/questions/:id/remove` | `question.remove` | Soruyu gerekçeyle kaldırır |
| `POST /admin/reviews/:id/remove` | `review.remove` | Değerlendirmeyi gerekçeyle kaldırır |
| `GET /admin/categories` | `category.view` | Kategori ağacı, pasifler dahil |
| `GET /admin/categories/:id` | `category.view` | Kategori ve özel alanları |
| `POST /admin/categories` | `category.edit` | Kategori ekler |
| `PATCH /admin/categories/:id` | `category.edit` | Adını değiştirir |
| `PATCH /admin/categories/:id/installments` | `category.installments` | Taksit sınırını değiştirir |
| `POST /admin/categories/:id/move` | `category.edit` | Başka ana kategoriye taşır |
| `POST /admin/categories/:id/reorder` | `category.edit` | Sırasını değiştirir |
| `POST /admin/categories/:id/deactivate` | `category.toggle` | Pasife alır |
| `POST /admin/categories/:id/activate` | `category.toggle` | Açar |
| `POST /admin/categories/:id/fields` | `category.edit` | Özel alan ekler |
| `PATCH /admin/categories/:id/fields/:fieldId` | `category.edit` | Özel alanı değiştirir |
| `POST /admin/categories/:id/fields/:fieldId/reorder` | `category.edit` | Özel alanın sırasını değiştirir |
| `POST /admin/categories/:id/fields/:fieldId/deactivate` | `category.toggle` | Özel alanı kapatır |
| `POST /admin/categories/:id/fields/:fieldId/activate` | `category.toggle` | Özel alanı açar |

## Yönetim: siparişler ve üyeler

Kod: `src/orders/`, `src/admin-users/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /admin/orders` | `order.view` | Paket listesi |
| `GET /admin/orders/summary` | `order.view` | Dikkat isteyen işlerin sayısı |
| `GET /admin/orders/:number` | `order.view` | Sipariş ayrıntısı |
| `POST /admin/orders/:number/notes` | `order.note` | İç not yazar |
| `POST /admin/orders/packages/:id/cancel` | `order.cancel` + şifre | Paketi iptal eder; kargodaysa tutarını iade eder |
| `POST /admin/orders/packages/:id/deliver` | `order.deliver` + şifre | Teslim edildi sayar |
| `POST /admin/orders/packages/:id/dispute` | `order.dispute` + şifre | İade ve ulaşmayan paket anlaşmazlığını karara bağlar |
| `GET /admin/users` | `user.view` | Üye listesi |
| `GET /admin/users/summary` | `user.view` | Duruma göre sayılar |
| `GET /admin/users/history` | `user.view` | Üyelerle ilgili işlemler |
| `GET /admin/users/:id` | `user.view` | Üye ayrıntısı |
| `POST /admin/users/:id/approve` | `user.registration` | Bekleyen kaydı onaylar |
| `POST /admin/users/:id/reject` | `user.registration` | Bekleyen kaydı reddeder |
| `POST /admin/users/:id/suspend` | `user.suspend` + şifre | Askıya alır, oturumlarını kapatır |
| `POST /admin/users/:id/activate` | `user.suspend` | Askıyı kaldırır |
| `POST /admin/users/:id/sessions/close` | `user.suspend` + şifre | Oturumlarını kapatır |
| `POST /admin/users/:id/password-link` | `user.suspend` + şifre | Üyenin e-postasına şifre yenileme bağlantısı gönderir |
| `POST /admin/users/:id/deletion/apply` | `user.deletion` + şifre | Silme talebini uygular, kişisel verileri siler |
| `POST /admin/users/:id/deletion/reject` | `user.deletion` | Silme talebini reddeder, hesabı açar |
| `POST /admin/users/:id/role` | Sistem Yöneticisi + şifre | Rolünü değiştirir |
| `POST /admin/users/:id/two-factor/reset` | Sistem Yöneticisi + şifre | Ekip üyesinin iki adımlı girişini sıfırlar |

## Yönetim: roller ve yetkiler

Kod: `src/staff/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /admin/roles` | Sistem Yöneticisi | Roller ve yetkileri |
| `GET /admin/roles/:id/history` | Sistem Yöneticisi | Rolün değişiklik geçmişi |
| `POST /admin/roles` | Sistem Yöneticisi + şifre | Rol ekler |
| `PATCH /admin/roles/:id` | Sistem Yöneticisi + şifre | Rolün adını ve açıklamasını değiştirir |
| `PUT /admin/roles/:id/permissions` | Sistem Yöneticisi + şifre | Rolün yetkilerini yazar |
| `POST /admin/roles/:id/delete` | Sistem Yöneticisi + şifre | Rolü siler, kişilerini başka role taşır |
| `GET /admin/staff` | Sistem Yöneticisi | Ekip ve etkin yetkileri |
| `GET /admin/staff/permissions` | Sistem Yöneticisi | Kişiye özel verilen yetkiler |
| `POST /admin/staff/permissions` | Sistem Yöneticisi + şifre | Kişilere süreli ya da süresiz ek yetki verir |
| `GET /admin/staff/:id/permissions` | Sistem Yöneticisi | Bir kişinin yetkileri |
| `POST /admin/staff/:id/permissions` | Sistem Yöneticisi + şifre | Bir kişinin ek yetkilerini değiştirir |
| `GET /admin/permission-requests` | Sistem Yöneticisi | Yetki istekleri |
| `GET /admin/permission-requests/mine` | Ekip | Kendi yetkilerim ve isteklerim |
| `POST /admin/permission-requests` | Ekip | Yetki ister |
| `POST /admin/permission-requests/mine/withdraw` | Ekip | İsteğini geri alır |
| `POST /admin/permission-requests/:id/reject` | Sistem Yöneticisi | İsteği reddeder |

## Yönetim: genel bakış, raporlar, ayarlar

Kod: `src/staff-inbox/`, `src/statistics/`, `src/settings/`

| Uç | Kim | Ne yapar |
|---|---|---|
| `GET /admin/inbox` | Ekip | Bekleyen ve yeni işlerin sayısı (zil) |
| `POST /admin/inbox/seen` | Ekip | Zili görüldü yapar |
| `GET /admin/activity` | Ekip | Son işlemler |
| `GET /admin/search` | Ekip | Panelin her yerinde arama |
| `GET /admin/statistics` | `statistics.view` | Raporlar: seçilen aralığın özeti, grafiği ve kırılımları |
| `GET /admin/statistics/recent` | `statistics.view` | Son 14 gün |
| `GET /admin/statistics/export` | `statistics.export` | Rapor CSV'si |
| `GET /admin/audit` | `audit.view` | İşlem geçmişi |
| `GET /admin/audit/export` | `audit.export` | İşlem geçmişi CSV'si |
| `GET /admin/settings` | `setting.update` | İlan sınırları |
| `PUT /admin/settings` | `setting.update` + şifre | İlan sınırlarını değiştirir |
