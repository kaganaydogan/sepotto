import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { Link, Navigate, Outlet, useLocation, useNavigation } from 'react-router'
import {
  ArrowLeftIcon,
  ChartColumnIcon,
  ClipboardCheckIcon,
  EyeIcon,
  FlagIcon,
  FolderTreeIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  MenuIcon,
  MoonIcon,
  PackageIcon,
  SearchIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SunIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { can, homePathFor, isStaff, type Permission, type SessionUser } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { NotificationBell } from '@/features/notifications/notification-bell'
import { useStaffInbox, waitingCount } from '@/features/admin/inbox'
import { CrumbSlotContext, ShowMenuContext, type MenuOwner } from '@/features/admin/chrome'
import { useDeskMotion } from '@/features/admin/desk-motion'
import type { PanelWarmup } from '@/features/admin/panel-warmup'
import { pageDrawn, pageLoading } from '@/features/admin/page-transition'
import { usePanelMenu, usePanelTheme, type ThemePref } from '@/features/admin/panel-prefs'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Forbidden } from '@/app/guards/require-auth'
import { ServerUnavailable } from '@/app/guards/server-unavailable'
import { cn } from '@/lib/utils'
import { AdminAccountMenu } from './admin-account-menu'
import { AppFrame } from './app-layout'
import { ReauthHost } from '@/features/admin/reauth'
import { CommandPalette, ShortcutsDialog } from '@/features/admin/command-palette'
import { Kbd } from '@/features/admin/ui'
import { canViewTransition } from '@/lib/view-transition'
import '@/features/admin/desk.css'
import './admin-layout.css'
import './admin-motion.css'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Bağlantıyı görmek için gereken yetki (yoksa bütün ekip görür). Sunucu her isteği ayrıca doğrular; bu yalnız menüdür. */
  permission?: Permission
  /** Yalnız Sistem Yöneticisi (rol ve yetki dağıtmak devredilmez) */
  adminOnly?: boolean
  /** Bulunulan sayfa bu bağlantıya mı ait? */
  isActive: (path: string) => boolean
  /** Yanında gösterilen bekleyen iş: onay bekleyen ilan, açık hesap talebi (karar #78) */
  count?: 'pendingListings' | 'openReports' | 'openRequests' | 'orderAttention' | 'permissionRequests'
}

/**
 * Yönetim yan menüsü — yetkiye göre (karar #104), işin sıklığına göre gruplu (karar #78).
 * Yeni ekranlar buraya eklenir.
 */
const SECTIONS: { label?: string; items: NavItem[] }[] = [
  {
    items: [{ to: '/yonetim', label: 'Genel bakış', icon: LayoutDashboardIcon, isActive: (p) => p === '/yonetim' }],
  },
  {
    label: 'İçerik',
    items: [
      {
        to: '/yonetim/ilanlar',
        label: 'İlanlar',
        icon: ClipboardCheckIcon,
        permission: 'listing.view',
        count: 'pendingListings',
        isActive: (p) => p.startsWith('/yonetim/ilanlar'),
      },
      {
        to: '/yonetim/sikayetler',
        label: 'Şikâyetler',
        icon: FlagIcon,
        permission: 'report.view',
        count: 'openReports',
        isActive: (p) => p.startsWith('/yonetim/sikayetler'),
      },
      {
        to: '/yonetim/kategoriler',
        label: 'Kategoriler',
        icon: FolderTreeIcon,
        permission: 'category.view',
        isActive: (p) => p.startsWith('/yonetim/kategoriler'),
      },
    ],
  },
  {
    label: 'Alışveriş',
    items: [
      {
        // Karar #92 · sayaç: kargo süresi geçen, itirazdaki ve satıcısı askıdaki paketler
        to: '/yonetim/siparisler',
        label: 'Siparişler',
        icon: PackageIcon,
        permission: 'order.view',
        count: 'orderAttention',
        isActive: (p) => p.startsWith('/yonetim/siparisler'),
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
        permission: 'user.view',
        // Doğrulama bekleyen kayıt yöneticinin işi değil (karar #62): yalnız açık hesap talebi sayılır
        count: 'openRequests',
        isActive: (p) => p.startsWith('/yonetim/kullanicilar'),
      },
      {
        to: '/yonetim/roller',
        label: 'Roller ve yetkiler',
        icon: ShieldCheckIcon,
        adminOnly: true,
        count: 'permissionRequests',
        isActive: (p) => p.startsWith('/yonetim/roller'),
      },
    ],
  },
  {
    label: 'Sistem',
    items: [
      {
        to: '/yonetim/raporlar',
        label: 'Raporlar',
        icon: ChartColumnIcon,
        permission: 'statistics.view',
        isActive: (p) => p.startsWith('/yonetim/raporlar'),
      },
      // Karar #94 · işlem geçmişi bütün alanların kaydı (hesaplardan buraya taşındı)
      {
        to: '/yonetim/islem-gecmisi',
        label: 'İşlem geçmişi',
        icon: HistoryIcon,
        permission: 'audit.view',
        isActive: (p) => p.startsWith('/yonetim/islem-gecmisi'),
      },
      { to: '/yonetim/ayarlar', label: 'Ayarlar', icon: SettingsIcon, permission: 'setting.update', isActive: (p) => p.startsWith('/yonetim/ayarlar') },
    ],
  },
]

const COUNT_LABELS = {
  pendingListings: 'onay bekleyen ilan',
  openReports: 'açık şikâyet',
  openRequests: 'açık hesap talebi',
  orderAttention: 'dikkat isteyen sipariş',
  permissionRequests: 'bekleyen yetki isteği',
} as const

/**
 * Yönetim alanının iskeleti (karar #75, #78): solda daraltılabilir yan menü, üstte konum yolu + bildirim zili.
 * Yalnız ekip girer; üyeye "erişim yok" ekranı gösterilir.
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

let themeRun = 0
/**
 * Tema değişimini tek yumuşak geçişle yapar (karar #97, admin-motion.css). "Hareketi azalt" açıkken de çalışır (bilinçli karar: yalnız
 * saydamlık değişir, hiçbir şey yer değiştirmez); tarayıcı desteklemiyorsa tema hemen değişir. Art arda basılınca yeni geçiş eskisini bitirir; işaret sınıfını yalnız sonuncusu kaldırır.
 */
function switchTheme(apply: () => void) {
  if (!canViewTransition) return apply()
  const root = document.documentElement
  const run = ++themeRun
  const transition = document.startViewTransition(() => {
    root.classList.add('admin-theme-switching')
    flushSync(apply)
  })
  transition.ready.catch(() => {}) // yeni geçiş eskisini atladı ya da sekme gizli: tema yine değişir
  void transition.finished.finally(() => {
    if (run === themeRun) root.classList.remove('admin-theme-switching')
  })
}

/** Öteki ekranların ilk verisi: açılan ekran yerleştikten sonra, bir kez */
function useWarmup() {
  const [Warmup, setWarmup] = useState<typeof PanelWarmup | null>(null)
  useEffect(() => {
    const t = setTimeout(() => {
      import('@/features/admin/panel-warmup').then(
        (m) => setWarmup(() => m.PanelWarmup),
        () => {}, // yalnız hız içindir; ekranlar verisini kendisi de ister
      )
    }, 400)
    return () => clearTimeout(t)
  }, [])
  const done = useCallback(() => setWarmup(null), [])
  return { Warmup, done }
}

function AdminShell({ me }: { me: SessionUser }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  useAdminKeys(setPaletteOpen, setShortcutsOpen)
  useTabCount()
  const [crumbSlot, setCrumbSlot] = useState<HTMLElement | null>(null)
  const panelTheme = usePanelTheme()
  const theme = { ...panelTheme, setPref: (next: ThemePref) => switchTheme(() => panelTheme.setPref(next)) }
  const menu = usePanelMenu()
  // Yeni ekranın kodu yüklenirken (rotalar parça parça yüklenir) üst çubukta ince çizgi
  const loading = useSyncExternalStore(pageLoading.subscribe, pageLoading.get)
  const busy = useNavigation().state !== 'idle' || loading
  const { Warmup, done } = useWarmup()
  const page = useRef<HTMLDivElement>(null)
  useDeskMotion(page)
  // Başka sayfaya geçince kendi menüsüne döner
  const [shown, setShown] = useState<{ owner: MenuOwner; at: string } | null>(null)
  const { pathname, key } = useLocation()
  useLayoutEffect(() => pageDrawn(key), [key])
  const owner = shown?.at === pathname ? shown.owner : null
  const showMenu = (next: MenuOwner) => {
    setShown({ owner: next, at: pathname })
    // Dar ekranda menü çekmecededir
    if (!window.matchMedia('(min-width: 64rem)').matches) setMobileOpen(true)
  }

  return (
    <CrumbSlotContext.Provider value={crumbSlot}>
      <ShowMenuContext.Provider value={showMenu}>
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
                owner={owner}
                account={<AdminAccountMenu me={me} placement="sidebar" theme={theme.pref} onTheme={theme.setPref} />}
              />
            </aside>
          </div>

          {/* Telefon/tablet: soldan açılan çekmece */}
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetContent side="left" className="admin-sheet w-72 text-sidebar-foreground">
              <SheetTitle className="sr-only">Yönetim menüsü</SheetTitle>
              <SheetDescription className="sr-only">Yönetim bölümleri arasında geçiş yapın.</SheetDescription>
              <Sidebar me={me} owner={owner} onNavigate={() => setMobileOpen(false)} />
            </SheetContent>
          </Sheet>

          <ReauthHost panel />
          <CommandPalette me={me} open={paletteOpen} onOpenChange={setPaletteOpen} />
          <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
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
                  <button
                    type="button"
                    onClick={() => setPaletteOpen(true)}
                    className="mr-1 hidden h-8 w-56 items-center gap-2 rounded-md border bg-muted/40 px-2.5 text-[0.8125rem] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:flex xl:w-72"
                  >
                    <SearchIcon className="size-3.5" aria-hidden />
                    <span className="flex-1 text-left">Ara…</span>
                    <Kbd>Ctrl K</Kbd>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground lg:hidden"
                    aria-label="Ara"
                    onClick={() => setPaletteOpen(true)}
                  >
                    <SearchIcon className="size-[1.15rem]" aria-hidden />
                  </Button>
                  <a
                    href="/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="admin-ext mr-1 hidden h-8 items-center rounded-md border px-2.5 text-[0.8125rem] font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
                  >
                    Siteyi aç<span className="sr-only"> (yeni sekmede açılır)</span>
                  </a>
                  <NotificationBell me={me} />
                  {/* Dar telefonda tema düğmesi hesap menüsünde (üst çubuk 320 px'e sığsın) */}
                  <div className="hidden sm:contents">
                    <ThemeToggle dark={theme.dark} onChange={(dark) => theme.setPref(dark ? 'dark' : 'light')} />
                  </div>
                  <div className="lg:hidden">
                    <AdminAccountMenu me={me} placement="header" theme={theme.pref} onTheme={theme.setPref} />
                  </div>
                </div>
                {busy && <span className="admin-topline" role="progressbar" aria-label="Sayfa yükleniyor" />}
              </div>
            </header>

            {owner && (
              <div role="status" className="admin-as">
                <EyeIcon aria-hidden />
                <span>
                  Yan menüyü <b>{owner.name}</b> gibi görüyorsunuz
                </span>
                <button type="button" onClick={() => setShown(null)}>
                  Kapat
                </button>
              </div>
            )}

            {/* Panelin temel yazısı 14 px (karar #78): yoğun yönetim ekranı; geniş ekranda içerik 100rem'e kadar açılır. Kenar boşluğu C (#80). */}
            <main id="icerik" tabIndex={-1} className="flex-1 px-4 py-5 text-sm outline-none sm:px-6 lg:px-9 lg:py-8">
              {Warmup && <Warmup isAdmin={me.role === 'ADMIN'} onDone={done} />}
            <div ref={page} className="mx-auto w-full max-w-[100rem]">
              <Outlet />
            </div>
            </main>
          </div>
        </div>
      </ShowMenuContext.Provider>
    </CrumbSlotContext.Provider>
  )
}

/** Yan menünün içeriği (geniş ekranda sabit menü, telefonda çekmece). Sayılar zilin isteğinden gelir (tek istek). */
function Sidebar({
  me,
  owner,
  account,
  onNavigate,
}: {
  me: SessionUser
  /** Menüsü gösterilen kişi: öğeler onun yetkileriyle süzülür, basılınca bir yere gidilmez */
  owner: MenuOwner | null
  account?: React.ReactNode
  onNavigate?: () => void
}) {
  const { pathname } = useLocation()
  const inbox = useStaffInbox().data
  const counts = {
    pendingListings: inbox?.listings?.pending ?? 0,
    openReports: inbox?.reports?.open ?? 0,
    openRequests: inbox?.requests?.open ?? 0,
    orderAttention: inbox?.orders?.attention ?? 0,
    permissionRequests: inbox?.permissionRequests?.open ?? 0,
  }

  const sections = SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => (!i.permission || can(owner ?? me, i.permission)) && (!i.adminOnly || (!owner && me.role === 'ADMIN'))) })).filter(
    (s) => s.items.length > 0,
  )

  // Karar #93: seçili satırın zemini yeni sayfaya kayar. Kutu nav'ın içinde mutlak konumlu; ilk çizimde yerinde durur.
  const navRef = useRef<HTMLElement>(null)
  const gliderRef = useRef<HTMLSpanElement>(null)
  const placed = useRef(false)
  useLayoutEffect(() => {
    const nav = navRef.current
    const glider = gliderRef.current
    if (!nav || !glider) return
    const place = (animate: boolean) => {
      const on = nav.querySelector<HTMLElement>('a[aria-current=page]')
      if (!on) {
        glider.style.opacity = '0'
        nav.classList.remove('has-glider')
        return
      }
      const jump = !animate || !placed.current
      if (jump) glider.style.transition = 'none'
      glider.style.opacity = '1'
      glider.style.width = `${on.offsetWidth}px`
      glider.style.height = `${on.offsetHeight}px`
      glider.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`
      nav.classList.add('has-glider')
      if (jump) {
        void glider.offsetWidth
        glider.style.transition = ''
        placed.current = true
      }
    }
    // Sayfa değişince kayar; menü ya da pencere boyutu değişince kaymadan yerine oturur
    place(true)
    // Gözlem başlarken bir kez hemen çağrılır: o çağrı kaymayı kesmesin. Yer o arada değiştiyse (stil geç geldiyse) yine oturur
    const spot = () => {
      const on = nav.querySelector<HTMLElement>('a[aria-current=page]')
      return on ? [on.offsetLeft, on.offsetTop, on.offsetWidth, on.offsetHeight].join() : ''
    }
    const first = spot()
    let started = false
    const ro = new ResizeObserver(() => {
      if (started || spot() !== first) place(false)
      started = true
    })
    ro.observe(nav)
    return () => ro.disconnect()
  }, [pathname, owner])

  return (
    <div className="flex h-full flex-col">
      <div className="admin-brand flex h-14 shrink-0 items-center gap-2.5 px-5">
        <Link
          to="/yonetim"
          onClick={onNavigate}
          aria-label="Yönetim paneli"
          className="rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <BrandLogo className="admin-brand-full h-8" tone="inverse" />
          <BrandLogo variant="mark" className="admin-brand-mark hidden h-8" tone="inverse" />
        </Link>
        <span className="admin-brand-tag border-l pl-2.5 text-xs leading-5 font-semibold text-muted-foreground">Yönetim</span>
      </div>

      <nav ref={navRef} aria-label="Yönetim menüsü" className="admin-nav relative flex-1 space-y-5 overflow-x-hidden overflow-y-auto px-3 py-4">
        <span
          ref={gliderRef}
          aria-hidden
          className="admin-nav-pill admin-pill pointer-events-none absolute top-0 left-0 rounded-md opacity-0"
        />
        {sections.map((section, si) => (
          <div key={section.label ?? si} className="space-y-1">
            {section.label && (
              <p data-group-label className="px-3 pb-1 text-xs font-medium whitespace-nowrap text-muted-foreground">
                {section.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {section.items.map(({ to, label, icon: Icon, isActive, count }) => {
                const active = !owner && isActive(pathname)
                const n = count ? counts[count] : 0
                return (
                  <li key={to}>
                    <Link
                      to={to}
                      onClick={(e) => {
                        if (!owner) return onNavigate?.()
                        e.preventDefault()
                        toast.info(`${owner.name} bu menüyü görüyor; gezinmek için görünümü kapatın`)
                      }}
                      title={label}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'admin-nav-link relative flex h-9 items-center gap-3 rounded-md px-3 text-sm whitespace-nowrap transition-colors',
                        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        active
                          ? 'admin-pill font-semibold text-white'
                          : 'font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground',
                      )}
                    >
                      <Icon className={cn('size-4 shrink-0', active ? 'text-white' : 'text-muted-foreground')} aria-hidden />
                      <span data-label className="flex-1 truncate">
                        {label}
                      </span>
                      {n > 0 && (
                        <span className="admin-nav-count min-w-5.5 rounded-full bg-white/13 px-1.5 text-center text-xs leading-5.5 font-semibold text-white tabular-nums">
                          <span className="sr-only">, </span>
                          {/* key: sayı değişince küçük "pop" */}
                          <span key={n} className="admin-pop inline-block">
                            {n}
                          </span>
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
          className="flex h-9 items-center gap-3 rounded-md px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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

/** Ctrl / ⌘ + K her yerden arama; "?" (yazı alanında değilken) kısayollar penceresi */
function useAdminKeys(openPalette: (o: boolean) => void, openShortcuts: (o: boolean) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        openPalette(true)
        return
      }
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
      if (document.querySelector('[role=dialog]')) return
      e.preventDefault()
      openShortcuts(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openPalette, openShortcuts])
}

/**
 * Karar #93 · sekme başlığında bekleyen iş sayısı: "(8) İlanlar · Sepotto". Sayfalar başlığı kendisi değiştirir; başlık değişince sayı
 * yeniden eklenir. Yönetimden çıkınca sayı kalkar.
 */
function useTabCount() {
  const inbox = useStaffInbox().data
  const n = waitingCount(inbox)
  useEffect(() => {
    const strip = (t: string) => t.replace(/^\(\d+\) /, '')
    const apply = () => {
      const base = strip(document.title)
      const next = n > 0 ? `(${n}) ${base}` : base
      if (document.title !== next) document.title = next
    }
    apply()
    const el = document.querySelector('title')
    const mo = el ? new MutationObserver(apply) : null
    if (el && mo) mo.observe(el, { childList: true })
    return () => {
      mo?.disconnect()
      document.title = strip(document.title)
    }
  }, [n])
}
