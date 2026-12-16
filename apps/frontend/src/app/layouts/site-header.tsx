import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { Link, useLocation } from 'react-router'
import { BellIcon, HeartIcon, MenuIcon, MessageCircleIcon, PlusIcon, ShoppingCartIcon, type LucideIcon } from 'lucide-react'
import { isStaff } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { useUnreadMessages } from '@/features/messages/queries'
import { useCartCount } from '@/features/cart/queries'
import { useFavoriteNumbers } from '@/features/favorites/queries'
import { NotificationBell } from '@/features/admin/notification-bell'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { AccountMenu, GuestMenu } from './account-menu'
import { setMenuCollapsed, useOnMenuBand } from './menu-band'
import { CategoryNav } from './site-category-nav'
import { SiteBottomNav } from './site-bottom-nav'
import { MobileMenu } from './site-mobile-menu'
import { SearchShade, SiteSearch } from './site-search'
import './site-header.css'

/** Satırda aramanın yeri: tablette satırı doldurur, kapsülde logo ile simgelerin arasında ortadadır */
const SEARCH_SLOT = 'hidden h-10 flex-1 md:block lg:mx-auto lg:h-8 lg:w-[22rem] lg:max-w-[calc(100%-2rem)] lg:flex-initial'

/**
 * Üst menü (karar #61). Geniş ekranda (64rem+, karar #76) sayfanın ortasında yüzen iki katlı kapsül: üst katta logo, arama,
 * simgeler, hesap ve İlan Ver; alt katta kategoriler (site-category-nav.tsx). Aşağı kayınca alt kat katlanır, yukarı kayınca açılır;
 * kapsülün rengi altındaki zemine göre değişir (menu-band.ts, site-header.css). Tablette ve telefonda tek satır: aşağı kayarken
 * gizlenir, yukarı kayınca gelir. Her hedefin tek yeri vardır: hesaba ait sayfalar (Profilim, İlanlarım, yönetim) yalnız hesap menüsünde,
 * kategoriler satırda (dar ekranda çekmecede). Aynı bağlantıyı ikinci bir yere koyma.
 * Telefonda (768 px altı, karar #68) hesap menüsü, İlan Ver ve kategoriler alt çubuktadır (`site-bottom-nav.tsx`); üstte logo,
 * arama, bildirim ve sepet kalır. `bottomNav` false ise (İlan Ver formu, yasal sayfalar) çubuk kurulmaz; o sayfalarda
 * telefonda üst menü eski düzenindedir (hamburger, hesap, İlan Ver): çıkış yolu kalsın, satıra sığsın.
 * Mesajlar okunmamış sayısıyla; bildirim simgesi (üyede) yerinde durur ama henüz çalışmaz (`SoonButton`).
 * Favorilerim, Sepetim (adet rozetiyle) ve yetkilinin zili çalışır.
 * Misafir de kategorileri ve aramayı kullanır (karar #63); bildirim ve mesaj simgesi yoktur, profil simgesinde Giriş Yap ve Kayıt Ol
 * açılır (karar #67); İlan Ver girişe yönlendirir.
 */
export function SiteHeader({ bottomNav = true }: { bottomNav?: boolean }) {
  const { data: me, isPending } = useMe()
  const [menuOpen, setMenuOpen] = useState(false)
  // Geniş ve dar ekranın arama kutuları ayrı; aynı anda biri açıktır
  const [searching, setSearching] = useState<'wide' | 'narrow' | null>(null)
  const { search, pathname } = useLocation()
  // Adres (ör. yeni arama) ya da kullanıcı değişince arama kutusu baştan kurulsun
  const searchKey = `${me?.id}${search}`
  const headerRef = useRef<HTMLElement>(null)
  const [hidden, show, scrolled] = useHideOnScroll(headerRef, searching !== null)
  const onBand = useOnMenuBand()
  // Kapsül tek kata inince (alt kat katlanır) rengin bakıldığı çizgi de yukarı kayar (menu-band.ts)
  useEffect(() => setMenuCollapsed(hidden && !searching), [hidden, searching])

  const setWide = useCallback((open: boolean) => setSearching(open ? 'wide' : null), [])
  const setNarrow = useCallback((open: boolean) => setSearching(open ? 'narrow' : null), [])
  // Ekran boyu telefon ↔ geniş sınırını geçerse açık arama kapanır (öteki kutu görünür hâle gelir)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 48rem)')
    const onChange = () => setSearching(null)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  return (
    <>
      {/* Geniş ekranda kapsül sabittir (sayfanın akışında değil): yerini bu boşluk tutar, alt katı katlanınca sayfa kaymaz */}
      <div aria-hidden className="hidden h-(--header-space) lg:block print:hidden" />
      <header
        ref={headerRef}
        data-hidden={(hidden && !searching) || undefined}
        data-scrolled={scrolled || undefined}
        data-searching={searching === 'wide' || undefined}
        data-on-band={onBand || undefined}
        // Klavyeyle üst menüye gelince görünür olur. Alt çubuk React ağacında üst menünün içinde (portal), sayfada değil:
        // oradaki odak üst menüyü geri getirmesin
        onFocus={(e) => e.currentTarget.contains(e.target) && show()}
        // Geniş ekranda menü kapsülün kendisi kadar: sabit, ortalı (iki yanı sayfaya açık kalır)
        className="site-header sticky top-0 z-40 print:hidden border-b bg-card lg:fixed lg:inset-x-0 lg:top-3 lg:mx-auto lg:w-[min(66rem,calc(100%-5rem))] lg:border-b-0 lg:bg-transparent"
      >
        <div className="site-capsule relative lg:rounded-[0.625rem]">
          <div className="relative flex h-16 items-center gap-3 px-4 max-[18em]:gap-1 max-[18em]:px-2 sm:px-6 lg:h-[2.875rem] lg:gap-4 lg:pr-1.5 lg:pl-3.5">
            <Button
              variant="ghost"
              size="icon-lg"
              className={cn('site-header-fade -ml-2 max-[18em]:ml-0 lg:hidden', bottomNav && 'max-md:hidden')}
              inert={searching === 'wide'}
              aria-label="Menüyü aç"
              onClick={() => setMenuOpen(true)}
            >
              <MenuIcon className="size-5" aria-hidden />
            </Button>
            <Link to="/" aria-label={`${BRAND.name} – Ana Sayfa`} className="shrink-0 whitespace-nowrap">
              {/* Telefonda yalnız simge, tablette ve kapsülde yazılı logo */}
              <BrandLogo variant="mark" animate className="h-9 max-[18em]:h-8 md:hidden" />
              <BrandLogo animate className="hidden h-9 md:block lg:h-[1.45rem]" />
            </Link>

            {/* Oturum belli olana kadar yeri boş durur: kutu bir kez kurulsun, o arada yazılan kaybolmasın */}
            {isPending ? (
              <div className={SEARCH_SLOT} />
            ) : (
              <SiteSearch key={searchKey} wide open={searching === 'wide'} onOpenChange={setWide} className={SEARCH_SLOT} />
            )}

            <div
              inert={searching === 'wide'}
              className="site-header-fade ml-auto flex shrink-0 items-center gap-1 max-[18em]:gap-0.5 sm:gap-1.5 lg:ml-0 lg:gap-1"
            >
              {/* Oturum bilgisi gelene kadar boş: misafir simgesi bir an görünüp kaybolmasın */}
              {!isPending && (
                <>
                  {/* Telefonda Favoriler alt çubukta (karar #68); misafir girişe gider, girişten sonra listeye döner */}
                  <FavoritesLink active={pathname === '/favorilerim'} className={bottomNav ? 'max-md:hidden' : undefined} />
                  {me && (
                    <>
                      <MessagesLink active={pathname.startsWith('/mesajlar')} />
                      {isStaff(me.role) ? (
                        <NotificationBell me={me} />
                      ) : (
                        // Çok dar ekranda büyük yazıyla (18em altı) yer yok: henüz çalışmayan zil gizlenir, Mesajlar ve Sepet sığsın
                        <SoonButton icon={BellIcon} label="Bildirimler" phone={bottomNav} className="max-[18em]:hidden" />
                      )}
                    </>
                  )}
                  <CartLink active={pathname === '/sepetim'} phone={bottomNav} />
                  {/* Telefonda hesap ve İlan Ver alt çubukta (karar #68) */}
                  <div className={cn('flex items-center gap-1 max-[18em]:gap-0.5 sm:gap-1.5', bottomNav && 'max-md:hidden')}>
                    <span aria-hidden className="mx-1.5 hidden h-5 w-px bg-foreground/12 lg:block" />
                    {me ? <AccountMenu me={me} /> : <GuestMenu />}
                    <Button
                      asChild
                      variant="cta"
                      size="lg"
                      className="ml-1 h-10 rounded-full px-3 max-[18em]:ml-0 max-[18em]:px-1.5 sm:px-4 lg:h-[2.125rem] lg:px-3.5 lg:text-[0.8125rem]"
                    >
                      <Link to="/ilan-ver">
                        <PlusIcon className="size-4.5 lg:size-4" aria-hidden />
                        {/* Çok dar ekranda ya da büyük yazıda yalnız simge (ad ekran okuyucuda kalır) */}
                        <span className="max-[22em]:sr-only">İlan Ver</span>
                      </Link>
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Kapsülün alt katı: kategoriler (yalnız geniş ekran; tablette ve telefonda çekmecede) */}
          <div className="site-capsule-cats hidden">
            <CategoryNav inert={searching === 'wide'} />
          </div>

          <div className="px-4 pb-3 md:hidden">
            {isPending ? (
              <div className="h-11" />
            ) : (
              <SiteSearch key={searchKey} wide={false} open={searching === 'narrow'} onOpenChange={setNarrow} />
            )}
          </div>
        </div>
        <MobileMenu open={menuOpen} onOpenChange={setMenuOpen} />
        {createPortal(<SearchShade open={searching !== null} />, document.body)}
        {/* Üst menü kayarken taşınır (transform): sabit çubuk onun içinde değil, sayfanın kökünde durur */}
        {bottomNav && createPortal(<SiteBottomNav onOpenCategories={() => setMenuOpen(true)} />, document.body)}
      </header>
    </>
  )
}

/**
 * Sepetim (karar #83): rozet satın alınabilir ürün adedidir (favori kalbinde de rozet var:
 * `FavoritesLink`). Telefonda da üstte (karar #68), dokunma alanı 44 px. Misafirde rozet tarayıcıdaki sepetin adedidir (karar #83 değişikliği).
 * `data-cart-icon` / `data-cart-badge`: sepete uçan görselin hedefi ve yaylanan rozet (cart-fly.ts).
 */
/**
 * Mesajlar (karar #88): okunmamış mesaj sayısıyla. Telefonda da üst menüde (alt çubuk dolu); sayı 15 sn'de bir yenilenir.
 */
function MessagesLink({ active }: { active: boolean }) {
  const n = useUnreadMessages() ?? 0
  return (
    <Link
      to="/mesajlar"
      aria-label={n ? `Mesajlar, ${n} okunmamış` : 'Mesajlar'}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative grid size-9 place-items-center rounded-full text-foreground/80 transition-colors outline-none hover:bg-muted hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 max-md:size-11 max-[18em]:size-9! lg:size-[2.125rem]',
        active && 'bg-primary/10 text-primary',
      )}
    >
      <MessageCircleIcon className="size-5" aria-hidden />
      {n > 0 && (
        <span
          aria-hidden
          className="absolute -top-0.5 -right-0.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-primary px-1 text-[0.6875rem] leading-none font-bold text-primary-foreground tabular-nums ring-2 ring-background max-md:top-0.5 max-md:right-0.5"
        >
          {n > 99 ? '99+' : n}
        </span>
      )}
      <span
        aria-hidden
        className="pointer-events-none absolute top-full left-1/2 mt-1.5 -translate-x-1/2 rounded-md bg-brand-deep px-2 py-1 text-xs whitespace-nowrap text-white opacity-0 transition-opacity group-hover:opacity-100 group-hover:delay-200 group-focus-visible:opacity-100 max-md:hidden"
      >
        Mesajlar
      </span>
    </Link>
  )
}

function CartLink({ active, phone }: { active: boolean; phone: boolean }) {
  const count = useCartCount()
  const n = count ?? 0
  const label = n ? `Sepetim, ${n} ürün` : 'Sepetim'
  return (
    <Link
      to="/sepetim"
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      data-cart-icon
      className={cn(
        'group relative grid size-9 place-items-center rounded-full text-foreground/80 transition-colors outline-none hover:bg-muted hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 lg:size-[2.125rem]',
        phone ? 'max-md:size-11 max-[18em]:size-9!' : 'max-md:hidden',
        active && 'bg-primary/10 text-primary',
      )}
    >
      <ShoppingCartIcon className="size-5" aria-hidden />
      {n > 0 && (
        <span
          data-cart-badge
          aria-hidden
          className="absolute -top-0.5 -right-0.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-primary px-1 text-[0.6875rem] leading-none font-bold text-primary-foreground tabular-nums ring-2 ring-background max-md:top-0.5 max-md:right-0.5"
        >
          {n > 99 ? '99+' : n}
        </span>
      )}
      <span
        aria-hidden
        className="pointer-events-none absolute top-full left-1/2 mt-1.5 -translate-x-1/2 rounded-md bg-brand-deep px-2 py-1 text-xs whitespace-nowrap text-white opacity-0 transition-opacity group-hover:opacity-100 group-hover:delay-200 group-focus-visible:opacity-100 max-md:hidden"
      >
        Sepetim
      </span>
    </Link>
  )
}

/**
 * Favorilerim: Sepetim gibi adet rozetiyle (ürün kararı #85, #79'daki "kalpte kalıcı sayı yok"un yerine). Rozet ve seçili
 * hâl favorinin kırmızısıyla (ilan kartındaki dolu kalp gibi); o sayfadayken kalp kırmızı dolar. Misafirde rozet yok.
 * `data-favorites-icon`: favoriye eklenince bir kez zıplar (`pingFavoritesIcon`).
 */
function FavoritesLink({ active, className }: { active: boolean; className?: string }) {
  const { data: numbers } = useFavoriteNumbers()
  const n = numbers?.length ?? 0
  const label = n ? `Favorilerim, ${n} ilan` : 'Favorilerim'
  return (
    <Link
      to="/favorilerim"
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative grid size-9 place-items-center rounded-full text-foreground/80 transition-colors outline-none hover:bg-muted hover:text-favorite focus-visible:ring-3 focus-visible:ring-ring/50 lg:size-[2.125rem]',
        active && 'bg-favorite-soft text-favorite hover:bg-favorite-soft',
        className,
      )}
    >
      <HeartIcon className={cn('size-5', active && 'fill-current')} aria-hidden data-favorites-icon />
      {n > 0 && (
        <span
          aria-hidden
          className="absolute -top-0.5 -right-0.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-favorite px-1 text-[0.6875rem] leading-none font-bold text-white tabular-nums ring-2 ring-background max-md:top-0.5 max-md:right-0.5"
        >
          {n > 99 ? '99+' : n}
        </span>
      )}
      <span
        aria-hidden
        className="pointer-events-none absolute top-full left-1/2 mt-1.5 -translate-x-1/2 rounded-md bg-brand-deep px-2 py-1 text-xs whitespace-nowrap text-white opacity-0 transition-opacity group-hover:opacity-100 group-hover:delay-200 group-focus-visible:opacity-100 max-md:hidden"
      >
        Favorilerim
      </span>
    </Link>
  )
}

/**
 * Yeri hazır, sayfası henüz yapılmamış simge: tıklayınca bir yere gitmez. Telefonda yalnız `phone` verilenler (bildirim)
 * görünür, dokunma alanı orada 44 px; favori telefonda alt çubukta, mesaj yer darlığından görünmez.
 * `disabled` değil `aria-disabled`: klavyeyle gelen ve ekran okuyucu kullanan da "yakında" olduğunu öğrenir. Dokunmatik
 * ekranda ipucu çıkmadığı için tıklayınca kısa bir bildirim nedenini söyler (alt çubuktaki Favoriler gibi).
 */
function SoonButton({
  icon: Icon,
  label,
  phone = false,
  className,
}: {
  icon: LucideIcon
  label: string
  phone?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      aria-disabled
      aria-label={`${label} (yakında)`}
      // Sabit kimlik: art arda tıklamada bildirimler üst üste yığılmaz
      onClick={() => toast.info(`${label} çok yakında açılacak.`, { id: `soon-${label}` })}
      className={cn(
        'group relative size-9 place-items-center rounded-full lg:size-[2.125rem] text-foreground/80 transition-colors outline-none hover:bg-muted hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50',
        phone ? 'grid max-md:size-11' : 'hidden md:grid',
        className,
      )}
    >
      <Icon className="size-5" aria-hidden />
      <span
        aria-hidden
        // Telefonda ipucu yok (dokunmada görünmez; sağ kenardaki simgede sayfayı yana taşırdı)
        className="pointer-events-none absolute top-full left-1/2 mt-1.5 -translate-x-1/2 rounded-md max-md:hidden bg-brand-deep px-2 py-1 text-xs whitespace-nowrap text-white opacity-0 transition-opacity group-hover:opacity-100 group-hover:delay-200 group-focus-visible:opacity-100"
      >
        {label} · yakında
      </span>
    </button>
  )
}

const BOTTOM_NAV_OPEN = 'nav[aria-label="Alt menü"] [data-state="open"]'

/**
 * Aşağı kayarken gizle, yukarı kayarken göster (geniş ekranda kapsül gizlenmez, alt katı katlanır: site-header.css).
 * Menülerden biri ya da arama açıkken olduğu gibi kalır. `scrolled`: sayfa başında değil (kapsülün arkasındaki geçiş).
 */
function useHideOnScroll(header: React.RefObject<HTMLElement | null>, locked: boolean) {
  const [hidden, setHidden] = useState(false)
  const [scrolled, setScrolled] = useState(() => window.scrollY > 40)
  useEffect(() => {
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      setScrolled(y > 40)
      const moved = y - last
      // Parmak titremesi gibi küçük oynamalar sayılmaz
      if (Math.abs(moved) < 6) return
      last = y
      // Telefonda hesap menüsü alt çubukta (karar #68): onun açık menüsü de sayılır
      if (locked || header.current?.querySelector('[data-state="open"]') || document.querySelector(BOTTOM_NAV_OPEN)) return
      setHidden(moved > 0 && y > 140)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [header, locked])
  const show = useCallback(() => setHidden(false), [])
  return [hidden, show, scrolled] as const
}
