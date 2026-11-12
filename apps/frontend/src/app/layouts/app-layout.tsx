import { Outlet, useMatches } from 'react-router'
import { cn } from '@/lib/utils'
import { SiteFooter } from './site-footer'
import { SiteHeader } from './site-header'

/** Rota `handle: { fullBleed: true }` verirse sayfa tam genişlikte çizilir (ör. ana sayfa vitrini). */
interface RouteHandle {
  fullBleed?: boolean
}

/** Üye ekranlarının ortak iskeleti: üst menü + kategori çubuğu + içerik + alt bilgi.
 * Parçalar ayrı dosyalarda: site-header.tsx, site-mobile-menu.tsx, site-footer.tsx. */
export function AppLayout() {
  const fullBleed = useMatches().some((m) => (m.handle as RouteHandle | undefined)?.fullBleed)
  return (
    <AppFrame fullBleed={fullBleed}>
      <Outlet />
    </AppFrame>
  )
}

/** İskeletin kendisi; yönetim alanı da "erişim yok" ekranını bununla gösterir. */
export function AppFrame({ children, fullBleed = false }: { children: React.ReactNode; fullBleed?: boolean }) {
  return (
    <div className="flex min-h-svh flex-col bg-muted/60">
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
        className={cn('flex-1 outline-none', !fullBleed && 'mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-10')}
      >
        {children}
      </main>
      <SiteFooter />
    </div>
  )
}
