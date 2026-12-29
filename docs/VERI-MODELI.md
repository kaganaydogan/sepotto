# Veri Modeli

Tek kaynak: `apps/backend/prisma/schema.prisma`. Tabloları görmek için: `pnpm db:studio`.

```mermaid
erDiagram
    User ||--o{ Session : "oturumları"
    User ||--o| TwoFactor : "iki adımlı girişi"
    User ||--o{ TwoFactorBackupCode : "yedek kodları"
    User ||--o{ PasswordResetToken : "şifre yenileme bağlantıları"
    User ||--o{ EmailVerificationToken : "e-posta doğrulama bağlantıları"
    User ||--o{ Listing : "ilan verir"
    User ||--o{ Favorite : "favoriler"
    User ||--o{ Report : "şikâyet eder / edilir"
    User ||--o{ Notification : "bildirim alır"
    User ||--o{ AccountRequest : "hesap talebi"
    StaffRole ||--o{ User : "ekip rolü"
    User ||--o{ UserPermission : "ek yetki"
    User ||--o{ PermissionRequest : "yetki isteği"
    Category ||--o{ Category : "alt kategori"
    Category ||--o{ CategoryField : "özel alanlar"
    Category ||--o{ Listing : "içerir"
    Listing ||--o{ ListingPhoto : "fotoğraflar"
    Listing ||--o{ StagedListingPhoto : "düzenlemede bekleyen fotoğraflar"
    Listing ||--o{ ListingStatusHistory : "durum geçmişi"
    Listing ||--o{ Favorite : "favorilenir"
    Listing ||--o{ Conversation : "hakkında konuşulur"
    Listing ||--o{ Report : "şikâyet edilir"
    Listing ||--o{ ListingQuestion : "soru ve cevap (#82)"
    User ||--o{ CartItem : "sepet (#83)"
    Listing ||--o{ CartItem : "sepete eklenir"
    User ||--o{ Address : "adresler (#84)"
    User ||--o{ Order : "sipariş verir (#84)"
    Order ||--|{ OrderPackage : "satıcı başına paket"
    User ||--o{ OrderPackage : "satıcı"
    OrderPackage ||--|{ OrderItem : "satırlar"
    OrderPackage ||--|{ OrderPackageEvent : "durum geçmişi (#86)"
    OrderPackage ||--o{ OrderReturn : "iadeler (#124)"
    OrderReturn ||--|{ OrderReturnItem : "seçilen ürünler"
    OrderItem ||--o{ OrderReturnItem : "iade edilir"
    OrderPackage ||--o{ DeliveryIssue : "ulaşmadı bildirimi (#125)"
    OrderPackage ||--o{ Dispute : "Sepotto'nun kararını bekler"
    OrderReturn ||--o{ Dispute : "iade anlaşmazlığı"
    DeliveryIssue ||--o{ Dispute : "teslimat anlaşmazlığı"
    Order ||--o{ OrderNote : "yönetimin iç notu (#92)"
    User ||--o{ OrderNote : "notu yazan yönetici"
    Listing ||--o{ OrderItem : "satılır"
    User ||--o{ ListingQuestion : "soru sorar"
    OrderItem ||--o| Review : "değerlendirilir (#87)"
    Review ||--o{ ReviewPhoto : "fotoğraflar (en çok 3)"
    Conversation ||--o{ Message : "mesajlar"
    Review ||--o{ Report : "şikâyet edilir"
    ListingQuestion ||--o{ Report : "şikâyet edilir (#128)"
    Conversation ||--o{ Report : "şikâyet edilir"
    User ||--o{ Conversation : "alıcı / satıcı"
    User ||--o{ Block : "engeller"
    User ||--o{ AccountEvent : "hesap hareketleri (#91)"
    User ||--o{ KnownDevice : "tanınan cihazlar (#91)"
    User ||--o{ EmailChangeToken : "e-posta değişikliği bağlantısı (#91)"
    User ||--o{ NotificationSetting : "bildirim tercihleri (#91)"

    User {
        uuid id
        string email "benzersiz"
        enum role "MEMBER | MODERATOR | ADMIN"
        enum status "PENDING | ACTIVE | REJECTED | SUSPENDED | FROZEN | DELETED (#91)"
        string phone "isteğe bağlı"
        bool showPhone "satıcı özetinde göster (yalnız giriş yapmış üyelere, #63)"
        datetime emailVerifiedAt "e-postasını doğruladığı an (#62)"
        string termsVersion "kayıtta kabul edilen yasal metin sürümü (#77)"
        datetime termsAcceptedAt "o sürümün kabul edildiği an"
        datetime staffInboxSeenAt "yetkilinin bildirim zilini son açtığı an (#78)"
        string sellerHandle "satıcı sayfasının adresi: rastgele 12 onaltılık hane, benzersiz (#81)"
        datetime passwordChangedAt "şifrenin son değiştiği an (#91)"
        datetime frozenAt "dondurulduğu an (FROZEN iken dolu)"
        datetime deletedAt "kişisel verilerin silindiği an (DELETED)"
    }
    Category {
        uuid parentId "boşsa ana kategori"
        bool isActive "pasif kategori silinmez"
        int maxInstallments "kredi kartına en çok kaç taksit, boşsa 12, 0 = yok (BDDK, #81)"
    }
    Listing {
        uuid id
        int number "ilan no"
        uuid ownerId
        uuid categoryId
        enum status "DRAFT ... PUBLISHED ... DELETED"
        decimal price "yalnız TL, en az 1 (#69)"
        decimal publishedPrice "son onaylanan fiyat; fiyat düşüşü buna göre (#90)"
        enum condition "NEW | USED (#69)"
        string brand "isteğe bağlı; brandKey süzgeç anahtarı"
        string city "81 ilden biri"
        int stock "0–999, CHECK kısıtı"
        enum shippingPayer "SELLER (ücretsiz kargo) | BUYER (#81)"
        decimal shippingFee "yalnız BUYER'da, 1–2.000 TL, CHECK kısıtı"
        bool hasInvoice "isteğe bağlı: fatura var / yok"
        enum warranty "isteğe bağlı: NONE | ACTIVE | EXPIRED"
        json attributes "kategoriye özel alan değerleri"
        int contentVersion "içerik sürümü: yalnız içerik yazımında artar (#73)"
    }
    ListingPhoto {
        uuid listingId
        string storageKey
        bool isCover
        int sortOrder
    }
    Favorite {
        uuid userId "birincil anahtar (userId, listingId)"
        uuid listingId "indeksli: ilan silinince favorileri bulunur"
        decimal priceAtAdd "eklenme anındaki fiyat, yalnız TL (#79)"
        string titleAtAdd "ilan yayından kalkınca gösterilen başlık (#79)"
        datetime createdAt
    }
    CartItem {
        uuid userId "kullanıcı + ilan birincil anahtar: aynı ilan tek satır"
        uuid listingId
        int quantity "1-999; geçerli adet stokla sınırlanır"
        decimal priceAtAdd "yalnız fiyatı değişti uyarısı; fiyat sepette tutulmaz"
        string titleAtAdd "ilan kapanınca gösterilen başlık"
        datetime createdAt
        datetime updatedAt
    }
    Address {
        uuid userId "yalnız sahibi; kişi başına en çok 10"
        string title "Ev, İş"
        string fullName
        string phone "05XXXXXXXXX"
        string city "81 ilden"
        string district "ilin ilçelerinden"
        string neighborhood
        string line
        boolean isDefault "en çok bir varsayılan"
    }
    Order {
        string number "SP- + rastgele 8 hane"
        uuid buyerId
        decimal itemsTotal "ürünler toplamı"
        decimal shippingTotal "kargo toplamı"
        decimal total "ürünler + kargo; sunucu hesaplar"
        int installments "1-12"
        decimal installmentTotal
        string cardBrand "VISA | MASTERCARD"
        string cardBank "tanıtım amaçlı banka adı (#84)"
        string cardLast4 "yalnız test kartı; kart no saklanmaz"
        json shippingAddress "adresin KOPYASI"
        json billingAddress
        json invoice "kurumsal fatura (isteğe bağlı)"
        string legalVersion "onaylanan sözleşme sürümü"
        datetime preInfoAcceptedAt "Ön Bilgilendirme Formu onayı"
        datetime contractAcceptedAt "Mesafeli Satış Sözleşmesi onayı"
        uuid idempotencyKey "alıcıyla tekil: çift tıklama tek sipariş"
    }
    OrderPackage {
        uuid orderId
        uuid sellerId
        enum status "PackageStatus: 10 durum"
        decimal itemsTotal
        decimal shippingFee "paket başına bir kez, en yükseği (#126)"
        date shipBy "en geç kargo günü"
        string carrier "kargo firması kodu (#86)"
        string trackingNo
        datetime shippedAt "ilk kargo anı"
        datetime deliveredAt "iade süresi buradan"
        enum cancelledBy "BUYER | SELLER | SYSTEM | PLATFORM (#92)"
        string cancelReason "gerekçe kodu"
        datetime lateWarnedAt "satıcıya kendiliğinden iptal uyarısı gitti (bir kez, #93)"
    }
    OrderReturn {
        uuid packageId "pakette en çok bir süren iade"
        enum status "REQUESTED, APPROVED, SHIPPED, REFUNDED, REJECTED, WITHDRAWN"
        string reason "gerekçe kodu"
        string note "alıcının açıklaması"
        datetime requestedAt
        datetime rejectedAt
        string rejectReason "alıcıya gösterilir"
        datetime approvedAt
        string carrier "ücretini satıcının ödediği firma"
        json address "satıcının iade adresinin kopyası; telefon yok"
        string trackingNo
        datetime shippedAt
        datetime closedAt "tutar iade edildi ya da vazgeçildi"
        boolean restocked "ürün yeniden satışa çıktı"
    }
    OrderReturnItem {
        uuid returnId
        uuid itemId
        int quantity
    }
    DeliveryIssue {
        uuid packageId "pakette en çok bir açık bildirim"
        string reason "gerekçe kodu"
        string note
        datetime openedAt
        datetime resolvedAt
    }
    Dispute {
        uuid packageId "pakette en çok bir açık anlaşmazlık"
        uuid returnId "iade anlaşmazlığında"
        uuid issueId "ulaşmayan pakette"
        enum kind "RETURN_REJECTED, RETURN_PROBLEM, NOT_DELIVERED"
        enum openedBy "BUYER | SELLER | SYSTEM"
        datetime openedAt
        string reason
        string note
        datetime resolvedAt
        enum outcome "BUYER | SELLER"
        enum resolvedBy "PLATFORM | SYSTEM (5 iş günü dolunca)"
        string decisionNote "iki tarafa gösterilir"
    }
    OrderNote {
        uuid orderId
        uuid authorId "yönetici"
        string text "1–1000; düzenlenmez, silinmez"
        datetime createdAt
    }
    OrderPackageEvent {
        uuid packageId
        string action "işlem kodu"
        enum fromStatus
        enum toStatus
        enum actor "BUYER | SELLER | SYSTEM | PLATFORM"
        uuid actorId "sistemde boş"
        string reason
        datetime createdAt
    }
    OrderItem {
        uuid packageId
        uuid listingId
        int listingNo "ilan no (kopya)"
        string title "sipariş anındaki ad"
        enum condition "NEW | USED (kopya)"
        decimal unitPrice "sipariş anındaki fiyat"
        int quantity "1-999"
        int returnedQuantity "iade edilen adet (#124)"
        decimal shippingFee "satırın kargosu (kopya)"
        uuid coverPhotoId "sipariş anındaki kapak fotoğrafı"
    }
    ListingQuestion {
        uuid listingId
        uuid askerId "soranın adı hiçbir yerde gösterilmez (#82)"
        string text "10-500 karakter, telefon ve e-posta yok"
        enum status "PENDING / ANSWERED / REMOVED / WITHDRAWN"
        string answer "yalnız ilan sahibi, bir kez, değiştirilemez"
        datetime answeredAt
        uuid removedById "satıcı (yayımlamadı) ya da moderatör"
        string removeReason "yalnız moderatör kaldırınca"
        datetime createdAt
    }
    Review {
        uuid orderItemId "tekil: satır başına bir değerlendirme"
        uuid listingId "kopya: ilan sayfası"
        uuid sellerId "kopya: satıcı puanı"
        uuid authorId "alıcı; adı Elif K. olarak görünür"
        string itemTitle "sipariş anındaki ürün adı"
        int rating "1-5"
        string comment "isteğe bağlı, 10-1000"
        enum status "PUBLISHED | REMOVED"
        string reply "satıcı, bir kez, 2-500"
        uuid removedById "moderatör / yönetici"
        datetime editedAt
    }
    StagedListingPhoto {
        uuid listingId
        string storageKey "kaydedilince aynı kimlikle ListingPhoto olur"
        uuid editSession "düzenleme ekranının oturumu (#72)"
        datetime lastSeenAt "ekranın son buradayım bildirimi (#73)"
    }
```

Diyagramda olmayan iki tablo: `AuditLog` (yönetim işlemleri geçmişi) ve `SystemSetting` (sistem ayarları; canlı veritabanında kurulum damgası `liveSince` da burada, #106). Başka tabloya
ilişkileri yoktur; kim ve hangi kayıt bilgisi kimlik olarak saklanır.

Diyagramda yalnız ilişkisi çizilen tabloların öne çıkan sütunları (tamamı şemada):

| Tablo | Sütunlar |
|---|---|
| `Session` | `tokenHash` (çerezin yalnız özeti), `userAgent`, `expiresAt`, `lastSeenAt`, `reauthUntil` (yönetimde şifre doğrulaması, #93), `twoFactorAt` (iki adımlı girişin kodu en son bu an girildi, #110) |
| `TwoFactor` | Ekip üyesinin iki adımlı girişi (#110): `secret` (şifreli), `enabledAt` (boşsa kurulum yarım), `lastStep`, `failures`, `lockedUntil`, süren kurulumun alanları |
| `TwoFactorBackupCode` | Tek kullanımlık yedek kodların özeti (#110): `codeHash`, `usedAt` |
| `PasswordResetToken`, `EmailVerificationToken` | `tokenHash`, `expiresAt`, `usedAt` |
| `EmailChangeToken` (#91) | `newEmail`, `tokenHash`, `sessionId` (isteği yapan oturum), `expiresAt`, `usedAt` |
| `AccountRequest` | `type` (FREEZE, DELETE; #91'den beri yalnız DELETE açılır), `status`, `note` (ret gerekçesi), `resolvedById`, `resolvedAt` |
| `StaffRole` (#104) | `name`, `nameKey` (katlanmış, tekil), `description`, `builtIn`, `permissions` (anahtar listesi), `version` |
| `UserPermission` (#104) | `permission`, `reason`, `grantedById`, `grantedAt`, `expiresAt` (boşsa süresiz), `endedAt`, `endedById` (boşsa süresi doldu) |
| `PermissionRequest` (#104) | `permissions`, `reason`, `status` (OPEN, APPROVED, REJECTED), `decidedById`, `decidedAt`, `decisionReason` |
| `AccountEvent`, `KnownDevice` (#91) | hareketin `type`'ı, `device` (kısa ad), `count`; cihazın `deviceHash`'i ve `lastSeenAt`'i |
| `NotificationSetting` (#91) | `topic`, `inApp`, `email` |
| `Notification` (#90, #91, #96) | `type`, `subject`, `targetId`, `count`, `readAt`, `silent`, `emailPending`, `emailedAt`, `emailAttempts` |
| `CategoryField` | `key` (değişmez), `label`, `type` (TEXT, NUMBER, SELECT, BOOLEAN), `required`, `options`, `sortOrder`, `isActive` |
| `ListingStatusHistory` | `fromStatus`, `toStatus`, `actorId`, `reason` |
| `Conversation`, `Message`, `Block` (#88) | `buyerId`, `sellerId`, `lastMessageAt`, `buyerClearedAt`, `sellerClearedAt`; `body`, `clientMessageId`, `readAt`; `blockerId`, `blockedId` |
| `Report` (#89) | `targetType` ve hedefin kimliği, `reporterId`, `reportedUserId`, `reason`, `description`, `status`, `resolution`, `resolvedById` |
| `ReviewPhoto` (#87) | `storageKey`, `thumbKey`, `sortOrder` |

## Önemli kurallar (veritabanı düzeyinde)

| Kural | Nasıl sağlanıyor |
|---|---|
| Aynı e-postayla iki hesap olmaz | `User.email` benzersiz |
| Doğrulama ve şifre yenileme bağlantısı birbirinin yerine kullanılamaz (#62) | Ayrı tablolar; token yalnız SHA-256 özeti olarak saklanır |
| Aynı favori iki kez eklenmez | `Favorite` birincil anahtarı `(userId, listingId)`; ekleme kullanıcı satırı kilitlenerek (`FOR UPDATE`), en çok 500 (#79) |
| İlan silinince favorileri hızlı bulunur | `Favorite (listingId)` indeksi (migration `favori_ekleme_ani`) |
| Aynı ilan + aynı iki kişi = tek konuşma | `Conversation (listingId, buyerId)` benzersiz |
| Mesaj çift gönderilmez | `Message (conversationId, senderId, clientMessageId)` benzersiz |
| Kendi ilanına konuşma açılmaz, kişi kendini engelleyemez, mesaj 1–1000 karakter (#88) | `Conversation_parties`, `Block_not_self`, `Message_body` CHECK (migration `mesajlar`) |
| Konuşmayı silen yalnız kendi ekranından siler; yeni mesajla geri gelir (#88) | `Conversation.buyerClearedAt` / `sellerClearedAt`: o andan önceki mesajlar ona gösterilmez |
| Okunmamış sayısı hızlı (#88) | Kısmi indeks `Message_unread_idx (conversationId, senderId) WHERE readAt IS NULL` |
| Gönderim kilit kurallarını atlatamaz; günlük yeni konuşma sınırı aşılamaz (#88) | Gönderim konuşma satırını, yeni konuşma kullanıcı satırını kilitler (`FOR UPDATE`); engel, askı ve ilanın durumu kilitten sonra okunur |
| Aynı kişinin aynı hedefe (ilan, değerlendirme, soru, konuşma) tek açık şikâyeti (#89, #128) | Kısmi benzersiz indeksler `Report_open_listing_idx`, `Report_open_review_idx`, `Report_open_question_idx`, `Report_open_conversation_idx` (`WHERE status = 'OPEN'`) |
| Şikâyetin hedefi türüyle uyumlu; açık şikâyette karar yok, kapalıda karar zamanı var; açıklama en çok 500; kişi kendini şikâyet edemez (#89) | `Report_target`, `Report_resolution`, `Report_description`, `Report_not_self` CHECK (migration `sikayetler`) |
| İçerik kalkınca şikâyetleri kapanır (#89) | Kaldıran işlemin transaction'ında `resolveOpenReports` (kaldırılan / askı: `ACTIONED`; sahibi sildi, satış tamamlandı: `CLOSED`) |
| Bildirim olayla birlikte yazılır, kendine gitmez; özel içerik yok (#90) | `notify` olayın transaction'ında; `Notification.subject` yalnız ilan / ürün adı (1–200, `Notification_subject` CHECK) |
| Aynı konuşmanın / ilanın okunmamış bildirimi tek satır (#90) | Kısmi benzersiz indeks `Notification_open_group_idx (userId, type, targetId) WHERE readAt IS NULL AND type IN (NEW_MESSAGE, PRICE_DROPPED)`; `count` artar |
| Bildirimin hedefi silinse de bildirim durur (#90) | `targetId` yabancı anahtar değil; açılınca hedef yeniden denetlenir. Şikâyet sonucunun hedefi yok (`Notification_target` CHECK) |
| Okunmamış sayısı hızlı; eski bildirim birikmez (#90) | Kısmi indeks `Notification_unread_idx (userId) WHERE readAt IS NULL`; okunmuş bildirim 90 gün sonra silinir |
| Fiyat düşüşü son onaylanan fiyata göre (#90) | `Listing.publishedPrice` onayda yazılır |
| Donduruldu / silindi durumu zamanıyla birlikte; hesap başına en çok bir açık silme talebi (#91) | `User_frozen_at`, `User_deleted_at` CHECK; kısmi tekil indeks `AccountRequest_one_open_delete (userId) WHERE status = OPEN AND type = DELETE` (migration `hesap_ayarlari`) |
| Dondurulan / silinen hesabın ilanı, satıcı sayfası, değerlendirmesi, sorusu, mesajlaşması kendiliğinden kapanır (#91) | Hepsi "sahibi `ACTIVE`" kuralına bakar (`PUBLIC_LISTING_WHERE`, `lockOf`, `PUBLIC_REVIEW_WHERE`); oturum da yalnız `ACTIVE` hesapta geçerli |
| Silinen hesapta kişisel veri kalmaz, sipariş kayıtları yasal süre durur (#91) | `applyDeletion` tek işlemde: ad / e-posta / telefon / şifre özeti anonimleşir, adres, favori, sepet, oturum, bağlantı, cihaz, hareket, bildirim, tercih ve engeller silinir; `Order` ve `OrderPackage` kalır |
| Şifre değişince e-posta değişikliği de düşer; aynı adrese dakikada bir (#95) | `EmailChangeToken` satırı silinir; vazgeçilen bağlantının süresi bitirilir, satırı sıklık denetimi için bir gün durur |
| E-posta değişikliği bağlantısı tek kullanımlık, yalnız özeti saklanır; yeni adres hâlâ boşta olmalı (#91) | `EmailChangeToken.tokenHash` tekil, koşullu tüketim (`usedAt IS NULL`); `User.email` benzersizliği yarışı yakalar |
| Bildirim tercihi yalnız farklı seçilen konu için satır; sitede kapalı konu sessiz satır, giden e-posta bir kez (#91) | `NotificationSetting (userId, topic)` birincil anahtar; `Notification.silent` listede yok; `emailPending` + `emailedAt` (`Notification_emailed_pending` CHECK), biriken satır ikinci e-posta göndermez. Gönderilemeyen yeniden denenir (aşağıdaki #96 satırı) |
| Hareketler 90 gün; cihaz yalnız kısa adıyla, IP yok (#91) | `AccountEvent` (`AccountEvent_device_len` CHECK) altı saatte bir temizlenir; `KnownDevice (userId, deviceHash)` tekil, çerezin yalnız özeti |
| İşlem geçmişi değiştirilemez ve silinemez (#94) | `AuditLog_immutable` tetikleyicisi (migration `islem_gecmisi`): `sepotto.audit_maintenance = 'on'` olmayan işlemde UPDATE / DELETE reddedilir. Açanlar: test veritabanı, örnek veri komutları ve silinen üyenin adını / e-postasını kayıtlardan çıkaran `applyDeletion` (yalnız kendi işleminde, #95; izni dar: aşağıdaki #96 satırı) |
| İşlem geçmişi süzgeçleri hızlı (#94) | `AuditLog (actorId, createdAt)`, `(action, createdAt)` indeksleri |
| Rol değişikliği hesap hareketlerinde (#94) | `AccountEvent` türü `ROLE_CHANGED` (migration `rol_degisikligi`) |
| Kargolayamayacak satıcıya sipariş düşmez (#95) | Sipariş alıcıyı `FOR UPDATE`, satıcıları `FOR SHARE` kilitler (kimlik sırasıyla); dondurma ve askı satıcı satırını bekler, yeni paketi görür |
| Donuk ya da askıdaki hesaptan sipariş, eski bilgiyle hesap bağlantısı çıkmaz (#96) | Kilit sırası: önce `User` satırı (`FOR UPDATE`), sonra bağlantı satırı; durum, e-posta, şifre özeti ve oturum kilitten SONRA okunur |
| Gönderilemeyen bildirim e-postası kaybolmaz (#96) | `Notification.emailAttempts`: gönderim öncesi `emailedAt` yazılır ve sayı artar, hata olursa `emailedAt` geri alınır; beşinci denemeden sonra `emailPending` kapanır |
| Hesap silme işlem geçmişinde yalnız kişi bilgisini değiştirebilir (#96) | `audit_log_immutable()`: `sepotto.audit_maintenance = 'anonymize'` ile yalnız UPDATE ve yalnız `metadata` farkı kabul edilir |
| Son aktif yönetici kalkmaz; ayar kaydı ezilmez (#94) | Rol: bütün yönetici satırları kimlik sırasıyla `FOR UPDATE`. Ayar: `pg_advisory_xact_lock` altında sürüm (`SystemSetting.updatedAt`) karşılaştırılır |
| Ekip üyesinin rolü hep dolu, ötekilerde hep boş (#104) | `User_staff_role` tetikleyicisi (rol verilmemişse yerleşik Moderatör rolü, `MODERATOR` değilse boş) ve `User_staffRole_check` |
| Yerleşik rol silinemez; kişisi olan rol silinemez (#104) | `StaffRole_protect_built_in` tetikleyicisi; `User.staffRoleId` yabancı anahtarı `RESTRICT`; tek yerleşik rol kısmi tekil indeksle |
| Kişide aynı ek yetkiden tek açık satır; kişi başına tek açık istek (#104) | Kısmi tekil indeksler `UserPermission_open_key`, `PermissionRequest_open_key` |
| Yetkisi düşen yönetici yetki dağıtamaz (#104) | `lockStaff`: işlemi yapan ve hedefler kimlik sırasıyla `FOR UPDATE`, yöneticilik kilit altında yeniden okunur; sonra rol satırı kilitlenir |
| Raporlar kayıtlardan anında sayılır, ayrı özet tablosu yok (#94) | `createdAt` indeksleri (`User`, `Order`, `Report`), `ListingStatusHistory (toStatus, createdAt)` ve `(fromStatus, createdAt)` (migration `rapor_indeksleri`); sayılar tek görüntüden (`RepeatableRead`) |
| Pasif kategori silinmez, eski ilanlar korunur | `Category.isActive` |
| Silinen ilan fiziksel olarak silinmez | `Listing.status = DELETED` |
| Türkçe arama hızlı | `Listing.searchText` (başlık + marka + açıklama, `foldForSearch` ile katlanmış, #69) üzerinde `pg_trgm` GIN indeksi |
| Stok eksiye düşmez, 999'u aşmaz (#69) | `Listing_stock_range` CHECK kısıtı (migration `urun_bilgisi`; Prisma CHECK'i yönetmez, şemada yorumla yazılı) |
| Kategorinin taksit sınırı 0–12 ya da boş (#81) | `Category_max_installments` CHECK (migration `kategori_taksit_siniri`) |
| Marka ve şehir süzgeci hızlı (#69) | `(status, brandKey)` ve `(status, city)` indeksleri |
| Kargo ücreti yalnız alıcı öderken ve 1–2.000 TL (#81) | `Listing_shipping_fee` CHECK kısıtı (migration `ilan_kargo_fatura_garanti`) |
| Soru metni ve cevap tutarlı (#82): cevaplanan soruda cevap ve tarihi dolu, kaldırılanda tarihi dolu, geri çekilende cevap yok (#127), uzunluk üst sınırları | `ListingQuestion_text_length`, `_answer_length`, `_answer_pair`, `_answered`, `_removed`, `_withdrawn` CHECK kısıtları (migration `soru_cevap`, `soru_bildirme`) |
| Bir üye bir ilanda en çok 3 bekleyen, saatte en çok 10 soru sorar; aynı anda gelen istekler sınırı aşamaz (#82) | Soru, soranın `User` satırı kilitlenerek (`FOR UPDATE`) yazılır; indeks `(askerId, createdAt)` |
| Aynı soru iki kez cevaplanmaz, cevap ile kaldırma çakışmaz (#82) | Koşullu yazım (`updateMany where status = PENDING`) |
| Sepette aynı ilan tek satır, adet 1–999 (#83) | Birincil anahtar `(userId, listingId)`; `CartItem_quantity` CHECK kısıtı (migration `sepet`) |
| Aynı anda gelen sepet eklemeleri stoğu ve 50 ürün sınırını aşamaz (#83) | Ekleme ve adet değişikliği kullanıcının `User` satırını kilitler (`FOR UPDATE`) |
| Kişi başına en çok bir varsayılan adres; telefon ve uzunluklar biçimde (#84) | Kısmi tekil indeks `Address_one_default`; `Address_phone`, `Address_lengths` CHECK (migration `adres_siparis`); 10 adres sınırı kullanıcı satırı kilitlenerek sayılır |
| Aynı son ürüne aynı anda iki sipariş: yalnız biri alır; stok eksiye düşmez (#84) | Sipariş kullanıcı satırını ve sepetteki ilanları (`FOR UPDATE`, kimlik sırasıyla) kilitler; stok koşullu düşer (`stock >= adet`); `Listing` stok CHECK'i |
| Sipariş tutarları tutarlı; sipariş sonradan değişmez (#84) | `Order_totals`, `Order_installments`, `Order_card_last4`, `OrderPackage_totals`, `OrderItem_quantity`, `OrderItem_amounts` CHECK; ad, fiyat ve adres siparişe kopyalanır |
| Aynı sipariş isteği iki kez işlenmez (#84) | `Order (buyerId, idempotencyKey)` tekil |
| Paketin durumu yalnız izinli geçişle değişir; aynı pakete aynı anda gelen iki işlemden yalnız biri olur; stok bir kez döner (#86) | Paket satırı kilitlenir (`FOR UPDATE`), yazım beklenen durum koşullu (`updateMany where status`); `OrderPackage_shipped`, `_delivered`, `_cancelled`, `_text_lengths` CHECK (her durum kendi bilgisini taşır; migration `siparis_takibi`, `iade_ve_teslimat`) |
| Pakette aynı anda en çok bir süren iade, bir açık bildirim ve bir açık anlaşmazlık; aynı iadeye bir kez itiraz (#92, #124, #125) | Kısmi tekil indeksler `OrderReturn_one_active`, `DeliveryIssue_one_open`, `Dispute_one_open`, `Dispute_once_per_return` (migration `iade_ve_teslimat`); kayıtlar paket kilidi altında koşullu yazılır |
| İadenin her durumu kendi bilgisini taşır; iade edilen adet satın alınanı aşmaz; kararın alanları birlikte dolar (#124) | `OrderReturn_state`, `OrderReturnItem_quantity`, `OrderItem_returned`, `Dispute_subject`, `Dispute_decision` CHECK |
| Yönetimin iç notu 1–1000 karakter (#92) | `OrderNote_text_len` CHECK (migration `siparis_yonetimi`) |
| Bir sipariş satırına tek değerlendirme; aynı anda gelen iki istekte de (#87) | `Review.orderItemId` tekil (ikinci istek 409); puan, uzunluklar, yanıt ve kaldırma tutarlılığı, yazarın satıcı olmaması `Review_rating`, `_text_lengths`, `_reply`, `_removed`, `_not_own` CHECK (migration `degerlendirme`); satıcı yanıtı koşullu yazım (`reply IS NULL`) |
| Satıcı sayfasının adresi tahmin edilemez ve hiç değişmez (#81) | `User.sellerHandle` benzersiz; veritabanı üretir (`gen_random_uuid`), uygulama yazmaz |
| Yayındaki ilanın kaydedilmemiş düzenlemesi ilana sızmaz (#49) | Yeni fotoğraflar ayrı tabloda (`StagedListingPhoto`); ilanı gösteren sorgular yalnız `ListingPhoto`'yu okur |
| Eski taslak formu başka sekmede kaydedilen içeriği ezmez (#73) | `Listing.contentVersion` taslak kaydının koşulu (`updateMany where contentVersion`); fotoğraf ve stok işlemleri artırmaz |
| Satıcıya kendiliğinden iptal uyarısı bir kez gider (#93) | `OrderPackage.lateWarnedAt` koşullu yazılır (`updateMany where lateWarnedAt null`); bildirim aynı işlemde |
| Hassas yönetim işlemi yakın zamanda şifresi doğrulanmış oturum ister (#93) | `Session.reauthUntil` (oturum başına; yalnız `POST /my/account/confirm-password` yazar, 15 dakika); `RolesGuard` `@RecentAuth()` uçlarında denetler |
| Bir doğrulama kodu iki kez geçmez, yanlış deneme sayısı yarışta aşılmaz (#110) | `TwoFactorService`: önce hesap satırı kilitlenir (`FOR UPDATE`), sonra `lastStep` / `failures` değişir; yedek kod `usedAt` boşken koşullu güncellenir. `enabledAt` doluysa `secret` da doludur (CHECK) |
| İki sekmedeki düzenleme birbirinin bekleyen fotoğrafını silmez (#72) | `StagedListingPhoto.editSession` (indeks `listingId, editSession`); kayıt ve vazgeçme yalnız kendi oturumuna dokunur |

## İlan durumları

Tek kaynak `packages/shared/src/listing-status.ts`. Bu tablo o dosyanın birebir özetidir:

| İşlem | Kim yapar | Hangi durumlardan | Yeni durum | Gerekçe |
|---|---|---|---|---|
| SUBMIT (onaya gönder) | Sahibi | Taslak, Reddedildi, Pasif | Onay bekliyor | — |
| APPROVE (onayla) | Moderatör | Onay bekliyor | Yayında | — |
| REJECT (reddet) | Moderatör | Onay bekliyor | Reddedildi | Zorunlu |
| REMOVE (yayından kaldır) | Moderatör | Yayında, Onay bekliyor, Pasif | Kaldırıldı | Zorunlu |
| DEACTIVATE (pasife al) | Sahibi | Yayında | Pasif | — |
| COMPLETE (tamamlandı) | Sahibi | Yayında, Pasif | Tamamlandı | — |
| EDIT_PUBLISHED (yayındakini düzenle) | Sahibi | Yayında | Onay bekliyor | — |
| DELETE (sil) | Sahibi | Kaldırıldı ve Silindi dışında hepsi | Silindi | — |

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> PENDING_REVIEW: SUBMIT
    REJECTED --> PENDING_REVIEW: SUBMIT
    INACTIVE --> PENDING_REVIEW: SUBMIT
    PENDING_REVIEW --> PUBLISHED: APPROVE
    PENDING_REVIEW --> REJECTED: REJECT
    PUBLISHED --> PENDING_REVIEW: EDIT_PUBLISHED
    PUBLISHED --> INACTIVE: DEACTIVATE
    PUBLISHED --> COMPLETED: COMPLETE
    INACTIVE --> COMPLETED: COMPLETE
    PUBLISHED --> REMOVED: REMOVE
    PENDING_REVIEW --> REMOVED: REMOVE
    INACTIVE --> REMOVED: REMOVE
```

Silme (DELETE) okunabilirlik için diyagramda gösterilmedi.

## Seçenek listeleri (enum)

Değerlerin ekrandaki karşılığı `packages/shared` içindedir.

| Ad | Tablo | Değerler |
|---|---|---|
| `Role` | User | MEMBER, MODERATOR, ADMIN |
| `UserStatus` | User | PENDING, ACTIVE, REJECTED, SUSPENDED, FROZEN, DELETED |
| `AccountEventType` | AccountEvent | LOGIN, NEW_DEVICE_LOGIN, PASSWORD_CHANGED, PASSWORD_RESET, EMAIL_CHANGED, NAME_CHANGED, SESSION_CLOSED, OTHER_SESSIONS_CLOSED, ACCOUNT_FROZEN, ACCOUNT_REOPENED, DELETION_REQUESTED, DATA_EXPORTED, ROLE_CHANGED, PERMISSIONS_CHANGED, TWO_FACTOR_ENABLED, TWO_FACTOR_RESET, TWO_FACTOR_LOCKED, BACKUP_CODE_USED, BACKUP_CODES_RENEWED |
| `NotificationTopic` | NotificationSetting | ORDERS, SALES, MESSAGES, QUESTIONS, LISTINGS, REVIEWS, PRICE_DROPS, REPORTS |
| `PermissionRequestStatus` | PermissionRequest | OPEN, APPROVED, REJECTED |
| `AccountRequestType` | AccountRequest | FREEZE, DELETE |
| `RequestStatus` | AccountRequest | OPEN, DONE, CANCELLED |
| `FieldType` | CategoryField | TEXT, NUMBER, SELECT, BOOLEAN |
| `ItemCondition` | Listing, OrderItem, Review | NEW, USED |
| `ShippingPayer` | Listing | SELLER, BUYER |
| `WarrantyStatus` | Listing | NONE, ACTIVE, EXPIRED |
| `ListingStatus` | Listing, ListingStatusHistory | DRAFT, PENDING_REVIEW, PUBLISHED, REJECTED, INACTIVE, COMPLETED, REMOVED, DELETED |
| `PackageStatus` | OrderPackage, OrderPackageEvent | PLACED, PREPARING, SHIPPED, NOT_DELIVERED, DELIVERED, CANCELLED, RETURN_REQUESTED, RETURN_APPROVED, RETURN_SHIPPED, RETURNED |
| `ReturnState` | OrderReturn | REQUESTED, APPROVED, SHIPPED, REFUNDED, REJECTED, WITHDRAWN |
| `DisputeKind` | Dispute | RETURN_REJECTED, RETURN_PROBLEM, NOT_DELIVERED |
| `PackageActor` | OrderPackage, OrderPackageEvent, Dispute | BUYER, SELLER, SYSTEM, PLATFORM |
| `DisputeOutcome` | Dispute | BUYER, SELLER |
| `ReviewStatus` | Review | PUBLISHED, REMOVED |
| `QuestionStatus` | ListingQuestion | PENDING, ANSWERED, REMOVED, WITHDRAWN |
| `ReportTarget` | Report | LISTING, REVIEW, CONVERSATION, QUESTION |
| `ReportReason` | Report | PROHIBITED_ITEM, MISLEADING, INAPPROPRIATE, DUPLICATE, OTHER, FRAUD, COUNTERFEIT, OFF_PLATFORM, HARASSMENT, SPAM |
| `ReportStatus` | Report | OPEN, CLOSED, ACTIONED |
| `NotificationType` | Notification | NEW_MESSAGE, LISTING_APPROVED, LISTING_REJECTED, LISTING_REMOVED, PRICE_DROPPED, QUESTION_RECEIVED, QUESTION_ANSWERED, ORDER_RECEIVED, ORDER_CANCELLED_BY_BUYER, RETURN_REQUESTED, ORDER_SHIPPED, ORDER_CANCELLED_BY_SELLER, RETURN_APPROVED, RETURN_REJECTED, REVIEW_RECEIVED, REVIEW_REPLIED, REVIEW_REMOVED, REPORT_RESOLVED, ORDER_CANCELLED_BY_SEPOTTO, SALE_CANCELLED_BY_SEPOTTO, ORDER_MARKED_DELIVERED, DISPUTE_OPENED, DISPUTE_DECIDED, SALE_DISPUTE_DECIDED, SALE_CANCEL_WARNING, RETURN_WITHDRAWN, RETURN_LAPSED, RETURN_SENT_BACK, RETURN_PROBLEM, RETURN_REFUNDED, SALE_RETURN_APPROVED, SALE_RETURN_REFUNDED, PACKAGE_MISSING, PACKAGE_RESENT, PACKAGE_ARRIVED, PACKAGE_REFUNDED, PACKAGE_ESCALATED |
