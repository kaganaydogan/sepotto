import { Outlet, useMatches } from 'react-router'
import { cn } from '@/lib/utils'
import { CompactFooter, SiteFooter } from './site-footer'
import { SiteHeader } from './site-header'

/**
 * Rota `handle: { fullBleed: true }` verirse sayfa tam genişlikte çizilir (ör. ana sayfa vitrini).
 * `wide: true`: beyaz zemin ve geniş alan (ana sayfa, karar #67); alt bilgi de aynı hizaya gelir.
 * `compactFooter: true`: ince alt bilgi; sayfa ekran yüksekliğine kilitlenir (kaydırmasız yasal metinler).
 */
interface RouteHandle {
  fullBleed?: boolean
  wide?: boolean
  compactFooter?: boolean
}

/** Sitenin ortak iskeleti: üst menü (kategoriler ve arama içinde) + içerik + alt bilgi.
 * Parçalar ayrı dosyalarda: site-header.tsx, site-mobile-menu.tsx, site-footer.tsx. */
export function AppLayout() {
  const handles = useMatches().map((m) => m.handle as RouteHandle | undefined)
  return (
    <AppFrame
      fullBleed={handles.some((h) => h?.fullBleed)}
      wide={handles.some((h) => h?.wide)}
      compactFooter={handles.some((h) => h?.compactFooter)}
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
}: RouteHandle & { children: React.ReactNode }) {
  return (
    <div className={cn('flex min-h-svh flex-col', wide ? 'bg-background' : 'bg-muted/60', compactFooter && 'lockable:h-svh lockable:overflow-hidden')}>
      <a
        href="#icerik"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        İçeriğe geç
      </a>
      <SiteHeader />
      <main
        id="icerik"
        tabIndex={-1}
        className={cn(
          'flex-1 outline-none',
          !fullBleed && 'mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-10',
          compactFooter && 'flex min-h-0 flex-col',
        )}
      >
        {children}
      </main>
      {compactFooter ? <CompactFooter /> : <SiteFooter wide={wide} />}
    </div>
  )
}
