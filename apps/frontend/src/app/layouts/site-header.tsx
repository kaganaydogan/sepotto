import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router'
import { BellIcon, HeartIcon, MenuIcon, MessageCircleIcon, PlusIcon, ShoppingCartIcon, type LucideIcon } from 'lucide-react'
import { isStaff } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { NotificationBell } from '@/features/admin/notification-bell'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { AccountMenu } from './account-menu'
import { CategoryNav } from './site-category-nav'
import { MobileMenu } from './site-mobile-menu'
import { SearchShade, SiteSearch } from './site-search'

/**
 * Üst menü (karar #61), tek satır: logo, kategoriler, arama, hesap, İlan Ver. Sayfa aşağı kayarken gizlenir, yukarı
 * kayınca gelir. Her hedefin tek yeri vardır: hesaba ait sayfalar (Profilim, İlanlarım, yönetim) yalnız hesap menüsünde,
 * kategoriler satırda (dar ekranda çekmecede). Aynı bağlantıyı ikinci bir yere koyma.
 * Favori, mesaj, bildirim (üyede) ve sepet simgeleri yerinde durur ama henüz çalışmaz (`SoonButton`); görevi yapılınca
 * bağlantıya çevrilir. Yetkilinin zili çalışır.
 * Giriş yapmamış kullanıcı yalnız logo + ad ve Giriş Yap / Kayıt Ol görür (ilanlar yalnız üyelere açık).
 */
export function SiteHeader() {
  const { data: me, isPending } = useMe()
  const [menuOpen, setMenuOpen] = useState(false)
  // Geniş ve dar ekranın arama kutuları ayrı; aynı anda biri açıktır
  const [searching, setSearching] = useState<'wide' | 'narrow' | null>(null)
  const { pathname, search } = useLocation()
  // Adres (ör. vitrinden arama) ya da kullanıcı değişince arama kutusu baştan kurulsun
  const searchKey = `${me?.id}${search}`
  const headerRef = useRef<HTMLElement>(null)
  const [hidden, show] = useHideOnScroll(headerRef, searching !== null)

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
    <header
      ref={headerRef}
      data-hidden={(hidden && !searching) || undefined}
      data-searching={searching === 'wide' || undefined}
      // Klavyeyle üst menüye gelince görünür olur
      onFocus={show}
      className="site-header sticky top-0 z-40 border-b bg-card"
    >
      <div className="relative flex h-16 items-center gap-3 px-4 max-[18em]:gap-1 max-[18em]:px-2 sm:px-6 lg:h-[4.5rem] lg:gap-7 xl:px-10">
        {me && (
          <Button
            variant="ghost"
            size="icon-lg"
            className="site-header-fade -ml-2 max-[18em]:ml-0 lg:hidden"
            inert={searching === 'wide'}
            aria-label="Menüyü aç"
            onClick={() => setMenuOpen(true)}
          >
            <MenuIcon className="size-5" aria-hidden />
          </Button>
        )}
        <Link to="/" aria-label={`${BRAND.organization} ${BRAND.product} – Ana Sayfa`} className="shrink-0 whitespace-nowrap">
          {/* Üye siteyi tanır: yalnız logo. Misafirde ad da yazar. */}
          <BrandLogo
            className={cn(
              'max-[18em]:[&>img]:size-8 lg:[&>img]:size-11',
              me || isPending ? '[&>span]:hidden' : '[&>span]:hidden sm:[&>span]:flex',
            )}
          />
        </Link>

        {me && (
          <>
            <CategoryNav inert={searching === 'wide'} />
            <SiteSearch
              key={searchKey}
              wide
              open={searching === 'wide'}
              onOpenChange={setWide}
              className="hidden h-10 flex-1 md:block lg:w-40 lg:flex-none xl:w-54"
            />
          </>
        )}

        <div
          inert={searching === 'wide'}
          className="site-header-fade ml-auto flex shrink-0 items-center gap-1 max-[18em]:gap-0.5 sm:gap-1.5"
        >
          {/* Oturum bilgisi gelene kadar boş: "Giriş Yap" bir an görünüp kaybolmasın */}
          {isPending ? null : me ? (
            <>
              <SoonButton icon={HeartIcon} label="Favorilerim" />
              {/* 1024–1279 px: kategorilere yer kalsın */}
              <SoonButton icon={MessageCircleIcon} label="Mesajlarım" className="lg:max-xl:hidden" />
              {isStaff(me.role) ? <NotificationBell me={me} /> : <SoonButton icon={BellIcon} label="Bildirimler" />}
              <SoonButton icon={ShoppingCartIcon} label="Sepetim" />
              <AccountMenu me={me} />
              <Button
                asChild
                variant="cta"
                size="lg"
                className="ml-1 h-10 rounded-full px-3 max-[18em]:ml-0 max-[18em]:px-1.5 sm:px-4 lg:ml-2"
              >
                <Link to="/ilan-ver">
                  <PlusIcon className="size-4.5" aria-hidden />
                  {/* Çok dar ekranda ya da büyük yazıda yalnız simge (ad ekran okuyucuda kalır) */}
                  <span className="max-[22em]:sr-only">İlan Ver</span>
                </Link>
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="lg" className="h-10 px-3 max-[19em]:px-1.5">
                <Link to="/kayit">Kayıt Ol</Link>
              </Button>
              <Button asChild size="lg" className="h-10 px-4 max-[19em]:px-2">
                <Link to="/giris">Giriş Yap</Link>
              </Button>
            </>
          )}
        </div>
      </div>

      {me && (
        <>
          {/* Ana sayfada vitrinin arama alanı hemen altta: telefonda üst üste iki arama kutusu olmasın */}
          {pathname !== '/' && (
            <div className="px-4 pb-3 md:hidden">
              <SiteSearch key={searchKey} wide={false} open={searching === 'narrow'} onOpenChange={setNarrow} />
            </div>
          )}
          <MobileMenu open={menuOpen} onOpenChange={setMenuOpen} />
          {createPortal(<SearchShade open={searching !== null} />, document.body)}
        </>
      )}
    </header>
  )
}

/**
 * Yeri hazır, sayfası henüz yapılmamış simge: tıklayınca bir yere gitmez. Telefonda yer dar olduğu için görünmez.
 * `disabled` değil `aria-disabled`: klavyeyle gelen ve ekran okuyucu kullanan da "yakında" olduğunu öğrenir.
 */
function SoonButton({ icon: Icon, label, className }: { icon: LucideIcon; label: string; className?: string }) {
  return (
    <button
      type="button"
      aria-disabled
      aria-label={`${label} (yakında)`}
      className={cn(
        'group relative hidden size-9 place-items-center rounded-full text-foreground/80 transition-colors outline-none hover:bg-muted hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 md:grid',
        className,
      )}
    >
      <Icon className="size-5" aria-hidden />
      <span
        aria-hidden
        className="pointer-events-none absolute top-full left-1/2 mt-1.5 -translate-x-1/2 rounded-md bg-brand-deep px-2 py-1 text-xs whitespace-nowrap text-white opacity-0 transition-opacity group-hover:opacity-100 group-hover:delay-200 group-focus-visible:opacity-100"
      >
        {label} · yakında
      </span>
    </button>
  )
}

/** Aşağı kayarken gizle, yukarı kayarken göster. Menülerden biri ya da arama açıkken olduğu gibi kalır. */
function useHideOnScroll(header: React.RefObject<HTMLElement | null>, locked: boolean) {
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      const moved = y - last
      // Parmak titremesi gibi küçük oynamalar sayılmaz
      if (Math.abs(moved) < 6) return
      last = y
      if (locked || header.current?.querySelector('[data-state="open"]')) return
      setHidden(moved > 0 && y > 140)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [header, locked])
  const show = useCallback(() => setHidden(false), [])
  return [hidden, show] as const
}
