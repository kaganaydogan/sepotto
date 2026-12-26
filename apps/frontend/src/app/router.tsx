import { Navigate, Outlet, ScrollRestoration, createBrowserRouter, useSearchParams, type RouteObject } from 'react-router'
import { AppLayout } from './layouts/app-layout'
import { AuthLayout } from './layouts/auth-layout'
import { AdminLayout } from './layouts/admin-layout'
import { GuestOnly } from './guards/guest-only'
import { RequireAuth } from './guards/require-auth'
import { RouteErrorPage } from './route-error'
import { AdminNotFoundPage } from '@/features/admin/page-parts'
import { preloadPanel, withPanelTransitions } from '@/features/admin/page-transition'
import { LEGAL_LINKS } from './layouts/legal-links'

/**
 * Doğrudan açılan her adresin anahtarı yönlendiricide aynıdır ("default"): aynı sekmede adres yazılınca önceki sayfanın kaydırma yeri
 * yeni sayfaya uygulanırdı (karar #117). Yer, adresin kendisiyle saklanır; yenilemede yine korunur. `#` bölümü yalnız kısaysa (sayfa içi
 * başlık) katılır: e-postadaki tek kullanımlık bağlantıların anahtarı da oradadır ve tarayıcının deposuna yazılmamalı (karar #120).
 */
const scrollKey = (l: { key: string; pathname: string; search: string; hash: string }) =>
  l.key === 'default' ? l.pathname + l.search + (l.hash.length <= 32 ? l.hash : '') : l.key

/**
 * Bütün sayfalar burada tanımlanır. Adresler:
 *   /kayit, /giris
 *   /sifremi-unuttum, /yeni-sifre#<token>
 *   /eposta-dogrula#<token>                   → kayıt sonrası doğrulama (karar #62)
 *   /ilan-ver, /ilanlarim, /ilanlarim/:id/duzenle
 *   /satici/:handle → karar #81 (herkese açık satıcı sayfası)
 *   /sepetim, /odeme, /siparis/:no
 *   /ilanlar (İlan Ara), /ilan/:no (İlan Detay)
 *   /yonetim/...  (AdminLayout: yalnız ekip; her sayfa RequireAuth permission=… ile kendi yetkisini ister, karar #104)
 *
 * Üç iskelet var: AuthLayout (üst menüsüz, tam ekran giriş/kayıt), AppLayout (üst menülü üye ekranları)
 * ve AdminLayout (yan menülü yönetim alanı; yeni yönetim ekranı eklenince yan menüye de eklenir).
 * Sayfalar `lazy` ile yüklenir: her sayfanın kodu yalnız o sayfa açılınca indirilir,
 * uygulamanın ilk açılışı küçük kalır. İskelet ve guard'lar doğrudan import edilir.
 *
 * En dıştaki rota yalnız kaydırma konumunu yönetir (`ScrollRestoration`): yeni sayfa en üstten açılır (formun altındaki
 * düğmeye basıp İlanlarım'a dönünce sayfa ortadan açılmasın), geri tuşunda eski konuma dönülür. Aynı sayfadaki
 * sekme/arama gibi geçişlerde konumun korunması için bağlantıya `preventScrollReset` verilir.
 */
const routes: RouteObject[] = [
  {
    element: (
      <>
        <Outlet />
        <ScrollRestoration getKey={scrollKey} />
      </>
    ),
    HydrateFallback: () => null,
    // Yakalanmamış sayfa hatası (beklenmeyen yanıt, yüklenemeyen sayfa kodu): boş ekran yerine kontrollü hata ekranı
    ErrorBoundary: RouteErrorPage,
    children: [
      {
        element: <AuthLayout />,
        // İlk açılışta lazy sayfa inerken (birkaç milisaniye) gösterilecek içerik
        HydrateFallback: () => null,
        children: [
          {
            // Oturumu açık kullanıcı bu sayfalara gelirse rolüne göre yönlendirilir
            element: <GuestOnly />,
            children: [
              {
                path: '/kayit',
                lazy: () => import('@/features/auth/register-page').then((m) => ({ Component: m.RegisterPage })),
              },
              {
                path: '/giris',
                lazy: () => import('@/features/auth/login-page').then((m) => ({ Component: m.LoginPage })),
              },
            ],
          },
          // Şifremi Unuttum ve Yeni Şifre: GuestOnly DIŞINDA. Bu tarayıcıda oturum açık olsa bile
          // (ör. başka biri açık bırakmış) e-postadaki bağlantı ve "Yeni bağlantı iste" çalışmalı; şifre
          // kaydedilince sunucu bu tarayıcının oturumunu da kapatır. Giriş yapmamış biri de aynı isteği
          // gönderebildiği için oturumluya açmak yeni bir yetki vermez.
          {
            path: '/sifremi-unuttum',
            lazy: () => import('@/features/auth/forgot-password-page').then((m) => ({ Component: m.ForgotPasswordPage })),
          },
          {
            path: '/yeni-sifre',
            lazy: () => import('@/features/auth/reset-password-page').then((m) => ({ Component: m.ResetPasswordPage })),
          },
          {
            // Karar #110 · Girişin ikinci adımı: doğrulama kodu
            path: '/giris/dogrulama',
            lazy: () => import('@/features/two-factor/code-page').then((m) => ({ Component: m.TwoFactorCodePage })),
          },
          {
            // Karar #110 · İki adımlı girişi kur ya da telefonu değiştir (yalnız ekip)
            path: '/iki-adimli-giris',
            lazy: () => import('@/features/two-factor/setup-page').then((m) => ({ Component: m.TwoFactorSetupPage })),
          },
          {
            // E-posta doğrulama (karar #62): aynı gerekçeyle GuestOnly dışında
            path: '/eposta-dogrula',
            lazy: () => import('@/features/auth/verify-email-page').then((m) => ({ Component: m.VerifyEmailPage })),
          },
          {
            // Karar #91 · E-posta değişikliği bağlantısı (/eposta-degistir#token): oturumsuz da açılır
            path: '/eposta-degistir',
            lazy: () => import('@/features/account/email-change-page').then((m) => ({ Component: m.EmailChangePage })),
          },
        ],
      },
      {
        element: <AppLayout />,
        HydrateFallback: () => null,
        children: [
          {
            // Ana Sayfa: vitrin tam genişlikte (AppLayout kenar boşluğu eklemez), beyaz zemin (karar #67)
            path: '/',
            handle: { fullBleed: true, wide: true },
            lazy: () => import('@/features/home/home-page').then((m) => ({ Component: m.HomePage })),
          },
          // Yasal bilgiler (karar #77): bant kenardan kenara, beyaz zemin; dört belge tek sayfa bileşeniyle (adresten seçilir)
          // Belge adresten değil rotadan seçilir (`legalPath`): sonda "/" ya da büyük harfle yazılan adres de doğru belgeyi açar
          ...LEGAL_LINKS.map(({ path }) => ({
            path,
            handle: { fullBleed: true, plain: true, legalPath: path },
            lazy: () => import('@/features/legal/legal-pages').then((m) => ({ Component: m.LegalDocPage })),
          })),
          {
            // Karar #111 · Fotoğrafçılar ve açık kaynak paketler (alt bilgide küçük bağlantı)
            path: '/lisanslar',
            handle: { fullBleed: true, plain: true },
            lazy: () => import('@/features/legal/licenses-page').then((m) => ({ Component: m.LicensesPage })),
          },
          // Herkese açık vitrin (karar #63): arama ve ilan sayfası giriş istemez
          {
            // İlan Ara (?q=&kategori=&min=&max=&durum=&sehir=&marka=&tarih=&sirala=&sayfa=, karar #36, #52, #69)
            path: '/ilanlar',
            // Vitrin bandı kenardan kenara (karar #71); içerik sayfanın kendi `max-w-7xl` kapsayıcısında
            handle: { fullBleed: true, plain: true },
            lazy: () => import('@/features/search/search-page').then((m) => ({ Component: m.SearchPage })),
          },
          {
            // İlan Detay (ilan numarasıyla, karar #53). Yalnız yayındaki ilan açılır.
            path: '/ilan/:no',
            // Beyaz zemin (vitrin dili, karar #71, #74); genişlik sitenin ana kapsayıcısı
            handle: { plain: true },
            lazy: () => import('@/features/listing-detail/listing-detail-page').then((m) => ({ Component: m.ListingDetailPage })),
          },
          {
            // Sepetim (karar #83): misafire sayfanın içinde giriş formu, bu yüzden RequireAuth dışında. Beyaz zemin.
            path: '/sepetim',
            handle: { plain: true },
            lazy: () => import('@/features/cart/cart-page').then((m) => ({ Component: m.CartPage })),
          },
          {
            // Karar #81 · herkese açık satıcı sayfası (rastgele satıcı adresiyle; kimlik ve e-posta dışarı çıkmaz)
            path: '/satici/:handle',
            handle: { plain: true },
            lazy: () => import('@/features/seller/seller-page').then((m) => ({ Component: m.SellerPage })),
          },
          {
            element: <RequireAuth />,
            children: [
              {
                // İlan Ver. :id = kayıtlı taslak (isteğe bağlı): ilk kayıtta adres değişir, sayfa yeniden kurulmaz
                path: '/ilan-ver/:id?',
                // Odak ekranı: site menüsü ve alt çubuğu yok; form kendi şeridini ve alt çubuğunu çizer
                handle: { focus: true },
                lazy: () => import('@/features/listing-form/create-listing-page').then((m) => ({ Component: m.CreateListingPage })),
              },
              {
                // İlan Düzenle: reddedilen, pasif, yayındaki (ve taslak) ilan. Başarıda İlanlarım'a dönülür.
                path: '/ilanlarim/:id/duzenle',
                handle: { focus: true },
                lazy: () => import('@/features/listing-form/create-listing-page').then((m) => ({ Component: m.EditListingPage })),
              },
              {
                // İlanlarım (?durum=yayinda&sayfa=2)
                path: '/ilanlarim',
                handle: { fullBleed: true },
                lazy: () => import('@/features/my-listings/my-listings-page').then((m) => ({ Component: m.MyListingsPage })),
              },
              {
                // Favorilerim (karar #79): oturumdaki kullanıcının kendi listesi; adreste kimlik yok.
                // Seçimler adreste: ?goster=dusen&sirala=fiyat-artan&ara=bisiklet
                path: '/favorilerim',
                handle: { plain: true },
                lazy: () => import('@/features/favorites/favorites-page').then((m) => ({ Component: m.FavoritesPage })),
              },
              {
                // Mesajlar (karar #88): liste, konuşma, ilandan ilk mesaj. Ekranı dolduran gelen kutusu (alt bilgi yok)
                path: '/mesajlar',
                handle: { app: true },
                lazy: () => import('@/features/messages/messages-page').then((m) => ({ Component: m.MessagesPage })),
              },
              {
                path: '/mesajlar/:id',
                handle: { app: true },
                lazy: () => import('@/features/messages/messages-page').then((m) => ({ Component: m.MessagesPage })),
              },
              {
                path: '/mesajlar/ilan/:no',
                handle: { app: true },
                lazy: () => import('@/features/messages/messages-page').then((m) => ({ Component: m.MessagesPage })),
              },
              {
                // Bildirimler (karar #90, #100): ?sekme=okunmamis&sayfa=2
                path: '/bildirimler',
                handle: { fullBleed: true },
                lazy: () => import('@/features/notifications/notifications-page').then((m) => ({ Component: m.NotificationsPage })),
              },
              {
                // Siparişlerim (karar #86): ?sekme=devam&donem=6ay&q=&sayfa=2
                path: '/siparislerim',
                handle: { fullBleed: true },
                lazy: () => import('@/features/orders/my-orders-page').then((m) => ({ Component: m.MyOrdersPage })),
              },
              {
                // Sipariş ayrıntısı: yalnız alıcısı açar
                path: '/siparislerim/:no',
                lazy: () => import('@/features/orders/order-detail-page').then((m) => ({ Component: m.OrderDetailPage })),
              },
              {
                // Satışlarım (karar #86): satıcının paketleri; ?sekme=kargo&q=&sayfa=2
                path: '/satislarim',
                handle: { fullBleed: true },
                lazy: () => import('@/features/orders/my-sales-page').then((m) => ({ Component: m.MySalesPage })),
              },
              {
                // Ödeme (karar #84): odak ekranı, sade üst şerit (site menüsü yok). Sepetim'deki onay bu sekmede taşınır.
                path: '/odeme',
                handle: { focus: true },
                lazy: () => import('@/features/checkout/checkout-page').then((m) => ({ Component: m.CheckoutPage })),
              },
              {
                // Sipariş alındı (karar #84): yalnız alıcısı açar
                path: '/siparis/:no',
                handle: { focus: true },
                lazy: () => import('@/features/checkout/order-page').then((m) => ({ Component: m.OrderPage })),
              },
              // Karar #91 · Hesabım: vitrin bandı kenardan kenara (fullBleed), gövde sayfanın kendi kapsayıcısında. Eski Profilim adresi buraya gelir.
              { path: '/profilim', element: <Navigate to="/hesabim" replace /> },
              {
                // Hesabım: ad, süren işler, bölümler
                path: '/hesabim',
                handle: { fullBleed: true },
                lazy: () => import('@/features/account/account-home-page').then((m) => ({ Component: m.AccountHomePage })),
              },
              {
                // Kişisel bilgiler
                path: '/hesabim/bilgiler',
                handle: { fullBleed: true },
                lazy: () => import('@/features/account/personal-page').then((m) => ({ Component: m.PersonalPage })),
              },
              {
                // Giriş ve güvenlik
                path: '/hesabim/guvenlik',
                handle: { fullBleed: true },
                lazy: () => import('@/features/account/security-page').then((m) => ({ Component: m.SecurityPage })),
              },
              {
                // Adreslerim
                path: '/hesabim/adresler',
                handle: { fullBleed: true },
                lazy: () => import('@/features/account/addresses-page').then((m) => ({ Component: m.AddressesPage })),
              },
              {
                // Bildirim tercihleri
                path: '/hesabim/bildirimler',
                handle: { fullBleed: true },
                lazy: () =>
                  import('@/features/account/notification-settings-page').then((m) => ({ Component: m.NotificationSettingsPage })),
              },
              {
                // Verilerim ve hesabım (indir, dondur, sil)
                path: '/hesabim/verilerim',
                handle: { fullBleed: true },
                lazy: () => import('@/features/account/data-page').then((m) => ({ Component: m.DataPage })),
              },
              {
                // Değerlendirmelerim (?sekme=yazdiklarim&sayfa=)
                path: '/hesabim/degerlendirmeler',
                handle: { fullBleed: true },
                lazy: () => import('@/features/account/list-pages').then((m) => ({ Component: m.MyReviewsPage })),
              },
              {
                // Sorularım (?sekme=bekleyen&sayfa=)
                path: '/hesabim/sorular',
                handle: { fullBleed: true },
                lazy: () => import('@/features/account/list-pages').then((m) => ({ Component: m.MyQuestionsPage })),
              },
              {
                // Engellediklerim
                path: '/hesabim/engellenenler',
                handle: { fullBleed: true },
                lazy: () => import('@/features/account/list-pages').then((m) => ({ Component: m.BlockedPage })),
              },
            ],
          },
          {
            path: '*',
            lazy: () => import('@/features/home/status-pages').then((m) => ({ Component: m.NotFoundPage })),
          },
        ],
      },
      {
        // Yönetim alanı: kendi iskeleti (koyu yeşil yan menü). Yalnız yetkililer girer (AdminLayout kontrol eder).
        path: '/yonetim',
        element: <AdminLayout />,
        HydrateFallback: () => null,
        children: [
          {
            index: true,
            lazy: () => import('@/features/admin/admin-home-page').then((m) => ({ Component: m.AdminHomePage })),
          },
          // Karar #104 · her yönetim sayfası kendi "… gör" yetkisiyle açılır (sunucudaki uçlarla aynı anahtar)
          {
            element: <RequireAuth permission="listing.view" />,
            children: [
              {
                path: 'ilanlar',
                lazy: () => import('@/features/admin-listings/listings-page').then((m) => ({ Component: m.AdminListingsPage })),
              },
              {
                path: 'ilanlar/:id',
                lazy: () => import('@/features/admin-listings/listing-review-page').then((m) => ({ Component: m.AdminListingReviewPage })),
              },
            ],
          },
          {
            element: <RequireAuth permission="report.view" />,
            children: [
              {
                path: 'sikayetler',
                lazy: () => import('@/features/admin-reports/reports-page').then((m) => ({ Component: m.AdminReportsPage })),
              },
              {
                path: 'sikayetler/:type/:id',
                lazy: () => import('@/features/admin-reports/case-page').then((m) => ({ Component: m.AdminReportCasePage })),
              },
            ],
          },
          // Karar #94 · eski adres yeni işlem geçmişine (hesap süzgeci "hedef" olarak taşınır)
          { path: 'kullanicilar/islem-gecmisi', element: <LegacyHistoryRedirect /> },
          {
            element: <RequireAuth permission="user.view" />,
            children: [
              {
                path: 'kullanicilar',
                lazy: () => import('@/features/admin-users/users-page').then((m) => ({ Component: m.AdminUsersPage })),
              },
              {
                path: 'kullanicilar/:id',
                lazy: () => import('@/features/admin-users/user-detail-page').then((m) => ({ Component: m.AdminUserDetailPage })),
              },
            ],
          },
          // Karar #104 · ekipteki herkes kendi yetkilerini görür ve ister
          {
            path: 'yetkilerim',
            lazy: () => import('@/features/admin-staff/my-access-page').then((m) => ({ Component: m.MyAccessPage })),
          },
          // Karar #104 · rol ve yetki dağıtmak yalnız Sistem Yöneticisinde
          {
            element: <RequireAuth adminOnly />,
            children: [
              {
                path: 'roller',
                lazy: () => import('@/features/admin-staff/roles-page').then((m) => ({ Component: m.AdminRolesPage })),
              },
              {
                path: 'roller/:id',
                lazy: () => import('@/features/admin-staff/roles-page').then((m) => ({ Component: m.AdminRolesPage })),
              },
            ],
          },
          {
            element: <RequireAuth permission="audit.view" />,
            children: [
              {
                path: 'islem-gecmisi',
                lazy: () => import('@/features/admin-audit/audit-page').then((m) => ({ Component: m.AdminAuditPage })),
              },
            ],
          },
          {
            element: <RequireAuth permission="order.view" />,
            children: [
              {
                path: 'siparisler',
                lazy: () => import('@/features/admin-orders/orders-page').then((m) => ({ Component: m.AdminOrdersPage })),
              },
              {
                path: 'siparisler/:number',
                lazy: () => import('@/features/admin-orders/order-page').then((m) => ({ Component: m.AdminOrderPage })),
              },
            ],
          },
          {
            element: <RequireAuth permission="statistics.view" />,
            children: [
              {
                path: 'raporlar',
                lazy: () => import('@/features/admin-statistics/statistics-page').then((m) => ({ Component: m.AdminStatisticsPage })),
              },
            ],
          },
          {
            element: <RequireAuth permission="setting.update" />,
            children: [
              {
                path: 'ayarlar',
                lazy: () => import('@/features/admin-settings/settings-page').then((m) => ({ Component: m.AdminSettingsPage })),
              },
            ],
          },
          {
            element: <RequireAuth permission="category.view" />,
            children: [
              {
                path: 'kategoriler',
                lazy: () => import('@/features/admin-categories/categories-page').then((m) => ({ Component: m.AdminCategoriesPage })),
              },
              {
                path: 'kategoriler/:id',
                lazy: () => import('@/features/admin-categories/category-detail-page').then((m) => ({ Component: m.AdminCategoryDetailPage })),
              },
            ],
          },
          { path: '*', element: <AdminNotFoundPage /> },
        ],
      },
    ],
  },
]

export const router = withPanelTransitions(routes, () => createBrowserRouter(routes))

let preloaded = false
router.subscribe(({ location }) => preload(location.pathname))
function preload(pathname: string) {
  if (preloaded || !pathname.startsWith('/yonetim')) return
  preloaded = true
  preloadPanel(routes[0].children?.find((r) => r.path === '/yonetim')?.children ?? [])
}

/** Karar #94 · /yonetim/kullanicilar/islem-gecmisi?kullanici=… → /yonetim/islem-gecmisi?hedef=… (eski yer imleri çalışsın) */
function LegacyHistoryRedirect() {
  const [params] = useSearchParams()
  const id = params.get('kullanici')
  return <Navigate to={id ? `/yonetim/islem-gecmisi?hedef=${encodeURIComponent(id)}` : '/yonetim/islem-gecmisi'} replace />
}
