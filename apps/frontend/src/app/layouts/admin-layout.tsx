import { useState } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router'
import {
  ArrowLeftIcon,
  ClipboardCheckIcon,
  FolderTreeIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  MenuIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react'
import { STAFF_ROLES, homePathFor, isStaff, type Role, type SessionUser } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { NotificationBell } from '@/features/admin/notification-bell'
import { useAdminSummary } from '@/features/admin-users/queries'
import { useListingSummary } from '@/features/admin-listings/queries'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Forbidden } from '@/app/guards/require-auth'
import { ServerUnavailable } from '@/app/guards/server-unavailable'
import { cn } from '@/lib/utils'
import { AccountMenu } from './account-menu'
import { AppFrame } from './app-layout'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Bu bağlantıyı görebilen roller. Sunucu her isteği ayrıca doğrular; bu yalnız menüdür. */
  roles: readonly Role[]
  /** Bulunulan sayfa bu bağlantıya mı ait? */
  isActive: (path: string) => boolean
  /** Yanında bekleyen iş sayısı gösterilsin mi? */
  badge?: 'pendingUsers' | 'pendingListings'
}

/**
 * Yönetim yan menüsü — role göre (Sol menü).
 * Yeni ekranlar buraya eklenir: Şikâyetler (17), Raporlar/Ayarlar (21).
 */
const SECTIONS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Genel',
    items: [
      {
        to: '/yonetim',
        label: 'Genel bakış',
        icon: LayoutDashboardIcon,
        roles: STAFF_ROLES,
        isActive: (p) => p === '/yonetim',
      },
    ],
  },
  {
    label: 'Kullanıcı yönetimi',
    items: [
      {
        to: '/yonetim/kullanicilar',
        label: 'Kullanıcılar',
        icon: UsersIcon,
        roles: ['ADMIN'],
        badge: 'pendingUsers',
        isActive: (p) => p.startsWith('/yonetim/kullanicilar') && !p.startsWith('/yonetim/kullanicilar/islem-gecmisi'),
      },
      {
        to: '/yonetim/kullanicilar/islem-gecmisi',
        label: 'İşlem geçmişi',
        icon: HistoryIcon,
        roles: ['ADMIN'],
        isActive: (p) => p.startsWith('/yonetim/kullanicilar/islem-gecmisi'),
      },
    ],
  },
  {
    label: 'İçerik',
    items: [
      {
        // Moderatör ve yönetici
        to: '/yonetim/ilanlar',
        label: 'İlanlar',
        icon: ClipboardCheckIcon,
        roles: STAFF_ROLES,
        badge: 'pendingListings',
        isActive: (p) => p.startsWith('/yonetim/ilanlar'),
      },
      {
        // Yalnız Sistem Yöneticisi (karar #30)
        to: '/yonetim/kategoriler',
        label: 'Kategoriler',
        icon: FolderTreeIcon,
        roles: ['ADMIN'],
        isActive: (p) => p.startsWith('/yonetim/kategoriler'),
      },
    ],
  },
]

/**
 * Yönetim alanının iskeleti (kurumsal görünüm, karar #75): solda açık gri yan menü, üstte bildirim zili + hesap menüsü.
 * Yalnız yetkililer (moderatör, yönetici) girer; üyeye "erişim yok" ekranı gösterilir.
 * Asıl yetki kontrolü backend'de; bu yalnız arayüzdür.
 */
export function AdminLayout() {
  const { data: me, isPending, isError, isFetching, refetch } = useMe()
  const location = useLocation()

  if (isPending) {
    return <p className="grid min-h-svh place-items-center text-sm text-muted-foreground">Yükleniyor…</p>
  }
  if (isError && me === undefined) return <ServerUnavailable onRetry={() => void refetch()} retrying={isFetching} />
  if (!me) {
    const state: LoginRedirectState = { from: location.pathname + location.search }
    return <Navigate to="/giris" replace state={state} />
  }
  if (!isStaff(me.role)) {
    return (
      <AppFrame>
        <Forbidden homePath={homePathFor(me.role)} />
      </AppFrame>
    )
  }
  // key: aynı sekmede başka yetkiliye geçilirse açık pencere ve yazılmış gerekçe kalmaz (karar #55)
  return <AdminShell key={me.id} me={me} />
}

function AdminShell({ me }: { me: SessionUser }) {
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <div className="flex min-h-svh bg-background">
      {/* Klavye kullanıcıları menüyü atlayıp doğrudan içeriğe geçebilsin */}
      <a
        href="#icerik"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        İçeriğe geç
      </a>

      {/* Masaüstü: sabit yan menü */}
      <aside className="sticky top-0 hidden h-svh w-60 shrink-0 flex-col border-r bg-muted/45 lg:flex">
        <Sidebar me={me} />
      </aside>

      {/* Telefon/tablet: soldan açılan çekmece */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="bg-background">
          <SheetTitle className="sr-only">Yönetim menüsü</SheetTitle>
          <SheetDescription className="sr-only">Yönetim bölümleri arasında geçiş yapın.</SheetDescription>
          <Sidebar me={me} onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <Button
              variant="ghost"
              size="icon-lg"
              className="-ml-1 lg:hidden"
              aria-label="Yönetim menüsünü aç"
              onClick={() => setMobileOpen(true)}
            >
              <MenuIcon className="size-5" aria-hidden />
            </Button>
            <Link to="/yonetim" className="lg:hidden" aria-label="Yönetim paneli">
              <BrandLogo className="h-8" />
            </Link>
            <p className="hidden text-sm text-muted-foreground lg:block">Yönetim paneli</p>

            <div className="ml-auto flex items-center gap-1.5">
              <NotificationBell me={me} />
              <AccountMenu me={me} inAdmin />
            </div>
          </div>
        </header>

        <main id="icerik" tabIndex={-1} className="flex-1 px-4 py-5 outline-none sm:px-6 lg:px-8 lg:py-7">
          <div className="mx-auto w-full max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}

/** Yan menünün içeriği (masaüstü ve telefon çekmecesi aynısını kullanır). */
function Sidebar({ me, onNavigate }: { me: SessionUser; onNavigate?: () => void }) {
  const { pathname } = useLocation()
  const isAdmin = me.role === 'ADMIN'
  const pendingUsers = useAdminSummary(isAdmin).data?.counts.PENDING ?? 0
  const pendingListings = useListingSummary().data?.pending ?? 0

  const sections = SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => i.roles.includes(me.role)) })).filter(
    (s) => s.items.length > 0,
  )

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center px-5">
        <Link to="/yonetim" onClick={onNavigate} aria-label="Yönetim paneli">
          <BrandLogo className="h-8" />
        </Link>
      </div>

      <nav aria-label="Yönetim menüsü" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {sections.map((section) => (
          <div key={section.label} className="space-y-1">
            <p className="px-3 pb-1 text-xs text-muted-foreground">
              {section.label}
            </p>
            <ul className="space-y-0.5">
              {section.items.map(({ to, label, icon: Icon, isActive, badge }) => {
                const active = isActive(pathname)
                const count = badge === 'pendingUsers' ? pendingUsers : badge === 'pendingListings' ? pendingListings : 0
                return (
                  <li key={to}>
                    <Link
                      to={to}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative flex h-9 items-center gap-3 rounded-md px-3 text-sm transition-colors',
                        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        active
                          ? 'bg-card font-semibold text-foreground shadow-xs ring-1 ring-border'
                          : 'font-medium text-foreground/75 hover:bg-muted hover:text-foreground',
                      )}
                    >
                      <Icon className={cn('size-4 shrink-0', active ? 'text-foreground' : 'text-muted-foreground')} aria-hidden />
                      <span className="flex-1 truncate">{label}</span>
                      {count > 0 && (
                        <span className="text-xs font-semibold text-primary tabular-nums">
                          <span className="sr-only">, </span>
                          {count}
                          <span className="sr-only"> bekleyen</span>
                        </span>
                      )}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t p-3">
        <Link
          to="/"
          onClick={onNavigate}
          className="flex h-9 items-center gap-3 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeftIcon className="size-4" aria-hidden />
          Siteye dön
        </Link>
      </div>
    </div>
  )
}
