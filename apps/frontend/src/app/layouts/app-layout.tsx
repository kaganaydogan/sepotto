import { Outlet, useMatches } from 'react-router'
import { cn } from '@/lib/utils'
import { CompactFooter, SiteFooter } from './site-footer'
import { SiteHeader } from './site-header'

/**
 * Rota `handle: { fullBleed: true }` verirse sayfa tam genişlikte çizilir (ör. ana sayfa vitrini).
 * `wide: true`: beyaz zemin ve geniş alan (ana sayfa, karar #67); alt bilgi de aynı hizaya gelir.
 * `compactFooter: true`: ince alt bilgi; sayfa ekran yüksekliğine kilitlenir (kaydırmasız yasal metinler).
 * `bottomNav: false`: telefondaki alt çubuk (karar #68) kurulmaz; sayfanın kendi alt çubuğu var (İlan Ver formu).
 * `plain: true`: zemin ana sayfadaki gibi beyaz (genişlik değişmez); ana sayfanın diliyle yenilenen sayfalar.
 * `focus: true`: odak ekranı (İlan Ver): üst menü, alt bilgi ve alt çubuk yok; sayfa kendi sade şeridini çizer
 *   (logo, kurallar, geri dönüş). Ödeme sayfalarındaki gibi kullanıcının dikkati yalnız işte kalır.
 */
interface RouteHandle {
  fullBleed?: boolean
  wide?: boolean
  compactFooter?: boolean
  bottomNav?: boolean
  plain?: boolean
  focus?: boolean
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
      compactFooter={handles.some((h) => h?.compactFooter)}
      bottomNav={!handles.some((h) => h?.bottomNav === false)}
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
  compactFooter = false,
  bottomNav = true,
  plain = false,
}: RouteHandle & { children: React.ReactNode }) {
  // Kaydırmasız sayfa ekrana kilitli: altına sabit çubuk binerse içerik kesilir
  const withBottomNav = bottomNav && !compactFooter
  return (
    <div
      className={cn(
        'flex min-h-svh flex-col',
        wide || plain ? 'bg-background' : 'bg-muted/60',
        compactFooter && 'lockable:h-svh lockable:overflow-hidden',
        // Alt çubuğun yüksekliği kadar boşluk: sayfanın sonu (alt bilgi) çubuğun altında kalmasın
        withBottomNav && 'max-md:pb-[calc(3.6rem+1px)]',
      )}
    >
      <a
        href="#icerik"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        İçeriğe geç
      </a>
      <SiteHeader bottomNav={withBottomNav} />
      <main
        id="icerik"
        tabIndex={-1}
        className={cn(
          'flex-1 outline-none',
          !fullBleed && 'mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-10',
          // Büyük alt bilgi açılışta ekranda görünmez (karar #76): içerik en az bir ekran boyu. Yoksa liste yüklenince alt bilgi
          // aşağı itilir, sayfa zıplar (CLS). Kaydırmasız yasal sayfaların ince alt bilgisi bunun dışında.
          compactFooter ? 'flex min-h-0 flex-col' : 'min-h-svh',
        )}
      >
        {children}
      </main>
      {compactFooter ? <CompactFooter /> : <SiteFooter wide={wide} />}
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
