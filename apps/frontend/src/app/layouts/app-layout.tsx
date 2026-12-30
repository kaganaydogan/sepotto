import { Outlet, useMatches } from 'react-router'
import { cn } from '@/lib/utils'
import { SiteFooter } from './site-footer'
import { SiteHeader } from './site-header'
import { CartDrawer } from '@/features/cart/cart-drawer'

/**
 * Rota `handle: { fullBleed: true }` verirse sayfa tam genişlikte çizilir (ör. ana sayfa vitrini).
 * `wide: true`: beyaz zemin ve geniş alan (ana sayfa, karar #67); alt bilgi de aynı hizaya gelir.
 * `bottomNav: false`: telefondaki alt çubuk (karar #68) kurulmaz; sayfanın kendi alt çubuğu var (İlan Ver formu).
 * `plain: true`: zemin ana sayfadaki gibi beyaz (genişlik değişmez); ana sayfanın diliyle yenilenen sayfalar.
 * `focus: true`: odak ekranı (İlan Ver): üst menü, alt bilgi ve alt çubuk yok; sayfa kendi sade şeridini çizer
 *   (logo, kurallar, geri dönüş). Ödeme sayfalarındaki gibi kullanıcının dikkati yalnız işte kalır.
 * `app: true`: ekranı dolduran uygulama sayfası (Mesajlar, karar #88): sayfa kaymaz, alt bilgi yok; içerik kendi yüksekliğini çizer.
 */
interface RouteHandle {
  fullBleed?: boolean
  wide?: boolean
  bottomNav?: boolean
  plain?: boolean
  focus?: boolean
  app?: boolean
}

/** Sitenin ortak iskeleti: üst menü (kategoriler ve arama içinde) + içerik + alt bilgi.
 * Parçalar ayrı dosyalarda: site-header.tsx, site-mobile-menu.tsx, site-footer.tsx. */
export function AppLayout() {
  const handles = useMatches().map((m) => m.handle as RouteHandle | undefined)
  if (handles.some((h) => h?.focus)) return <FocusFrame />
  return (
    <AppFrame
      fullBleed={handles.some((h) => h?.fullBleed)}
      wide={handles.some((h) => h?.wide)}
      plain={handles.some((h) => h?.plain)}
      bottomNav={!handles.some((h) => h?.bottomNav === false)}
      app={handles.some((h) => h?.app)}
    >
      <Outlet />
    </AppFrame>
  )
}

/** İskeletin kendisi; yönetim alanı da "erişim yok" ekranını bununla gösterir. */
export function AppFrame({
  children,
  fullBleed = false,
  wide = false,
  bottomNav = true,
  plain = false,
  app = false,
}: RouteHandle & { children: React.ReactNode }) {
  return (
    <div
      className={cn(
        'app-frame flex min-h-svh flex-col',
        wide || plain ? 'bg-background' : 'bg-muted/60',
        // Sayfanın sonu alt çubuğun altında kalmasın; alt bilgi varsa boşluk onun içindedir (koyu zemin ekranın dibine iner)
        bottomNav && app && 'bottom-nav-room',
      )}
    >
      <a
        href="#icerik"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        İçeriğe geç
      </a>
      <SiteHeader bottomNav={bottomNav} />
      <main
        id="icerik"
        tabIndex={-1}
        className={cn(
          // Büyük alt bilgi açılışta ekranda görünmez (karar #76): içerik en az bir ekran boyu (min-h-svh). Yoksa liste
          // yüklenince alt bilgi aşağı itilir, sayfa zıplar (CLS).
          'flex-1 outline-none',
          !app && 'min-h-svh',
          !fullBleed && !app && 'mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-10',
        )}
      >
        {children}
      </main>
      {!app && <SiteFooter wide={wide} className={bottomNav ? 'bottom-nav-room' : undefined} />}
      {/* Sepete eklenince açılan panel (karar #83): sitede tek yerde kurulur */}
      <CartDrawer />
    </div>
  )
}

/** Odak ekranı: yalnız içerik. Sayfa kendi üst şeridini ve alt çubuğunu çizer. */
function FocusFrame() {
  return (
    <div className="flex min-h-svh flex-col bg-muted/60">
      <a
        href="#icerik"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        İçeriğe geç
      </a>
      <main id="icerik" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        <Outlet />
      </main>
    </div>
  )
}
