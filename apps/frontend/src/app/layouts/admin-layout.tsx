import { useState } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigation } from 'react-router'
import {
  ArrowLeftIcon,
  ClipboardCheckIcon,
  FlagIcon,
  FolderTreeIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  MenuIcon,
  MoonIcon,
  SunIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react'
import { STAFF_ROLES, homePathFor, isStaff, type Role, type SessionUser } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { NotificationBell } from '@/features/notifications/notification-bell'
import { useStaffInbox } from '@/features/admin/inbox'
import { CrumbSlotContext } from '@/features/admin/chrome'
import { usePanelMenu, usePanelTheme } from '@/features/admin/panel-prefs'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Forbidden } from '@/app/guards/require-auth'
import { ServerUnavailable } from '@/app/guards/server-unavailable'
import { cn } from '@/lib/utils'
import { AdminAccountMenu } from './admin-account-menu'
import { AppFrame } from './app-layout'
import './admin-layout.css'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Bu bağlantıyı görebilen roller. Sunucu her isteği ayrıca doğrular; bu yalnız menüdür. */
  roles: readonly Role[]
  /** Bulunulan sayfa bu bağlantıya mı ait? */
  isActive: (path: string) => boolean
  /** Yanında gösterilen bekleyen iş: onay bekleyen ilan, açık hesap talebi (karar #78) */
  count?: 'pendingListings' | 'openReports' | 'openRequests'
}

/**
 * Yönetim yan menüsü — role göre (Sol menü), işin sıklığına göre gruplu (karar #78).
 * Yeni ekranlar buraya eklenir: Raporlar/Ayarlar (21).
 */
const SECTIONS: { label?: string; items: NavItem[] }[] = [
  {
    items: [{ to: '/yonetim', label: 'Genel bakış', icon: LayoutDashboardIcon, roles: STAFF_ROLES, isActive: (p) => p === '/yonetim' }],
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
        count: 'pendingListings',
        isActive: (p) => p.startsWith('/yonetim/ilanlar'),
      },
      {
        // Moderatör ve yönetici (karar #89)
        to: '/yonetim/sikayetler',
        label: 'Şikâyetler',
        icon: FlagIcon,
        roles: STAFF_ROLES,
        count: 'openReports',
        isActive: (p) => p.startsWith('/yonetim/sikayetler'),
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
  {
    label: 'Hesaplar',
    items: [
      {
        to: '/yonetim/kullanicilar',
        label: 'Kullanıcılar',
        icon: UsersIcon,
        roles: ['ADMIN'],
        // Doğrulama bekleyen kayıt yöneticinin işi değil (karar #62): yalnız açık hesap talebi sayılır
        count: 'openRequests',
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
]

const COUNT_LABELS = { pendingListings: 'onay bekleyen ilan', openReports: 'açık şikâyet', openRequests: 'açık hesap talebi' } as const

/**
 * Yönetim alanının iskeleti (karar #75, #78): solda daraltılabilir yan menü, üstte konum yolu + bildirim zili.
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
  const [crumbSlot, setCrumbSlot] = useState<HTMLElement | null>(null)
  const theme = usePanelTheme()
  const menu = usePanelMenu()
  // Yeni ekranın kodu yüklenirken (rotalar parça parça yüklenir) üst çubukta ince çizgi
  const busy = useNavigation().state !== 'idle'

  return (
    <CrumbSlotContext.Provider value={crumbSlot}>
      <div className="admin-shell flex min-h-svh" data-collapsed={menu.collapsed || undefined}>
        {/* Klavye kullanıcıları menüyü atlayıp doğrudan içeriğe geçebilsin */}
        <a
          href="#icerik"
          className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          İçeriğe geç
        </a>

        {/* Geniş ekran: sabit yan menü. Yeri (slot) sabit kalır; dar hâlde menü üzerine gelince içeriğin üstüne açılır. */}
        <div className="admin-rail-slot sticky top-0 z-30 hidden h-svh w-60 shrink-0 lg:block">
          <aside
            id="yonetim-menu"
            className="admin-side absolute inset-y-0 left-0 w-full overflow-hidden bg-sidebar text-sidebar-foreground"
          >
            <Sidebar
              me={me}
              dark={theme.dark}
              account={<AdminAccountMenu me={me} placement="sidebar" theme={theme.pref} onTheme={theme.setPref} />}
            />
          </aside>
        </div>

        {/* Telefon/tablet: soldan açılan çekmece */}
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="admin-sheet w-72 text-sidebar-foreground">
            <SheetTitle className="sr-only">Yönetim menüsü</SheetTitle>
            <SheetDescription className="sr-only">Yönetim bölümleri arasında geçiş yapın.</SheetDescription>
            <Sidebar me={me} dark={theme.dark} onNavigate={() => setMobileOpen(false)} />
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="admin-bar sticky top-0 z-20 backdrop-blur">
            <div className="relative flex h-14 items-center gap-2 px-4 sm:px-6 lg:px-9">
              <Button
                variant="ghost"
                size="icon-lg"
                className="-ml-2 lg:hidden"
                aria-label="Yönetim menüsünü aç"
                onClick={() => setMobileOpen(true)}
              >
                <MenuIcon className="size-5" aria-hidden />
              </Button>
              <Link to="/yonetim" className="mr-2 lg:hidden" aria-label="Yönetim paneli">
                <BrandLogo className="h-8" tone={theme.dark ? 'inverse' : 'default'} />
              </Link>
              <Button
                variant="ghost"
                size="icon"
                className="-ml-2 hidden text-muted-foreground hover:text-foreground lg:inline-flex"
                aria-controls="yonetim-menu"
                aria-expanded={!menu.collapsed}
                aria-label={menu.collapsed ? 'Menüyü genişlet' : 'Menüyü daralt'}
                title={menu.collapsed ? 'Menüyü genişlet' : 'Menüyü daralt'}
                onClick={menu.toggle}
              >
                <MenuIcon className="size-5" aria-hidden />
              </Button>
              {/* Konum yolu sayfadan buraya taşınır (features/admin/page-parts.tsx › Breadcrumb) */}
              <div ref={setCrumbSlot} className="hidden min-w-0 flex-1 md:flex" />

              <div className="ml-auto flex items-center gap-1">
                <NotificationBell me={me} />
                <ThemeToggle dark={theme.dark} onChange={(dark) => theme.setPref(dark ? 'dark' : 'light')} />
                <div className="lg:hidden">
                  <AdminAccountMenu me={me} placement="header" theme={theme.pref} onTheme={theme.setPref} />
                </div>
              </div>
              {busy && <span className="admin-topline" role="progressbar" aria-label="Sayfa yükleniyor" />}
            </div>
          </header>

          {/* Panelin temel yazısı 14 px (karar #78): yoğun yönetim ekranı; geniş ekranda içerik 100rem'e kadar açılır. Kenar boşluğu C (#80). */}
          <main id="icerik" tabIndex={-1} className="flex-1 px-4 py-5 text-sm outline-none sm:px-6 lg:px-9 lg:py-8">
            <div className="mx-auto w-full max-w-[100rem]">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </CrumbSlotContext.Provider>
  )
}

/** Yan menünün içeriği (geniş ekranda sabit menü, telefonda çekmece). Sayılar zilin isteğinden gelir (tek istek). */
function Sidebar({
  me,
  dark,
  account,
  onNavigate,
}: {
  me: SessionUser
  dark: boolean
  account?: React.ReactNode
  onNavigate?: () => void
}) {
  const { pathname } = useLocation()
  const inbox = useStaffInbox().data
  const counts = {
    pendingListings: inbox?.listings.pending ?? 0,
    openReports: inbox?.reports.open ?? 0,
    openRequests: inbox?.requests?.open ?? 0,
  }

  const sections = SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => i.roles.includes(me.role)) })).filter(
    (s) => s.items.length > 0,
  )

  return (
    <div className="flex h-full flex-col">
      <div className="admin-brand flex h-14 shrink-0 items-center gap-2.5 px-5">
        <Link
          to="/yonetim"
          onClick={onNavigate}
          aria-label="Yönetim paneli"
          className="rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <BrandLogo className="admin-brand-full h-8" tone={dark ? 'inverse' : 'default'} />
          <BrandLogo variant="mark" className="admin-brand-mark hidden h-8" tone={dark ? 'inverse' : 'default'} />
        </Link>
        <span className="admin-brand-tag border-l pl-2.5 text-xs leading-5 font-semibold text-muted-foreground">Yönetim</span>
      </div>

      <nav aria-label="Yönetim menüsü" className="flex-1 space-y-5 overflow-x-hidden overflow-y-auto px-3 py-4">
        {sections.map((section, si) => (
          <div key={section.label ?? si} className="space-y-1">
            {section.label && (
              <p data-group-label className="px-3 pb-1 text-xs font-medium whitespace-nowrap text-muted-foreground">
                {section.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {section.items.map(({ to, label, icon: Icon, isActive, count }) => {
                const active = isActive(pathname)
                const n = count ? counts[count] : 0
                return (
                  <li key={to}>
                    <Link
                      to={to}
                      onClick={onNavigate}
                      title={label}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'admin-nav-link relative flex h-9 items-center gap-3 rounded-md px-3 text-sm whitespace-nowrap transition-colors',
                        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        active
                          ? 'admin-pill font-semibold text-foreground'
                          : 'font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground',
                      )}
                    >
                      <Icon className={cn('size-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
                      <span data-label className="flex-1 truncate">
                        {label}
                      </span>
                      {n > 0 && (
                        <span className="admin-nav-count text-xs font-semibold text-primary tabular-nums">
                          <span className="sr-only">, </span>
                          {n}
                          <span className="sr-only"> {COUNT_LABELS[count!]}</span>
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

      <div className="admin-foot space-y-0.5 p-3">
        {account}
        <Link
          to="/"
          onClick={onNavigate}
          title="Siteye dön"
          className="flex h-9 items-center gap-3 rounded-md px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeftIcon className="size-4 shrink-0" aria-hidden />
          <span data-label>Siteye dön</span>
        </Link>
      </div>
    </div>
  )
}

/**
 * Açık / koyu tema düğmesi (üst şeridin sağında, çanın yanında). Tek dokunuşla geçer; "Cihaza göre" seçeneği hesap menüsünde.
 */
function ThemeToggle({ dark, onChange }: { dark: boolean; onChange: (dark: boolean) => void }) {
  const label = dark ? 'Açık temaya geç' : 'Koyu temaya geç'
  return (
    <Button
      variant="ghost"
      size="icon"
      className="text-muted-foreground hover:text-foreground"
      aria-label={label}
      title={label}
      onClick={() => onChange(!dark)}
    >
      {dark ? <SunIcon className="size-[1.15rem]" aria-hidden /> : <MoonIcon className="size-[1.15rem]" aria-hidden />}
    </Button>
  )
}
