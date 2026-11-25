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
 * Yönetim alanının iskeleti: solda lacivert yan menü, üstte bildirim zili + hesap menüsü.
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
    <div className="flex min-h-svh bg-muted/40">
      {/* Klavye kullanıcıları menüyü atlayıp doğrudan içeriğe geçebilsin */}
      <a
        href="#icerik"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        İçeriğe geç
      </a>

      {/* Masaüstü: sabit yan menü */}
      <aside className="sticky top-0 hidden h-svh w-64 shrink-0 flex-col bg-primary text-primary-foreground lg:flex">
        <Sidebar me={me} />
      </aside>

      {/* Telefon/tablet: soldan açılan çekmece */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="bg-primary text-primary-foreground" closeClassName="text-white">
          <SheetTitle className="sr-only">Yönetim menüsü</SheetTitle>
          <SheetDescription className="sr-only">Yönetim bölümleri arasında geçiş yapın.</SheetDescription>
          <Sidebar me={me} onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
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
              <BrandLogo className="[&>span]:hidden sm:[&>span]:flex" />
            </Link>
            <p className="hidden text-sm font-medium text-muted-foreground lg:block">Yönetim paneli</p>

            <div className="ml-auto flex items-center gap-1.5">
              <NotificationBell me={me} />
              <AccountMenu me={me} inAdmin />
            </div>
          </div>
        </header>

        <main id="icerik" tabIndex={-1} className="flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8 xl:px-12">
          <div className="mx-auto w-full max-w-6xl">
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
      <div className="flex h-16 shrink-0 items-center border-b border-white/10 px-5">
        <Link to="/yonetim" onClick={onNavigate} aria-label="Yönetim paneli">
          <BrandLogo tone="inverse" />
        </Link>
      </div>

      <nav aria-label="Yönetim menüsü" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {sections.map((section) => (
          <div key={section.label} className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-white/45 uppercase">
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
                        'relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
                        'focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none',
                        active ? 'bg-white/12 text-white' : 'text-white/70 hover:bg-white/8 hover:text-white',
                      )}
                    >
                      {/* Seçili bölümün solunda ince çizgi */}
                      {active && (
                        <span aria-hidden className="absolute top-2 bottom-2 left-0 w-1 rounded-full bg-amber-400" />
                      )}
                      <Icon className="size-4.5 shrink-0" aria-hidden />
                      <span className="flex-1 truncate">{label}</span>
                      {count > 0 && (
                        <span className="rounded-full bg-amber-400 px-2 py-px text-xs font-semibold text-amber-950 tabular-nums">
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

      <div className="border-t border-white/10 p-3">
        <Link
          to="/"
          onClick={onNavigate}
          className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-white/70 transition-colors hover:bg-white/8 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
        >
          <ArrowLeftIcon className="size-4" aria-hidden />
          Siteye dön
        </Link>
      </div>
    </div>
  )
}
