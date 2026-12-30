import { useEffect, useState, type CSSProperties } from 'react'
import './site-bottom-nav.css'
import { Link, useLocation } from 'react-router'
import { HeartIcon, HomeIcon, LayoutGridIcon, PlusIcon, type LucideIcon } from 'lucide-react'
import { useMe } from '@/features/auth/use-me'
import { useFavoriteNumbers } from '@/features/favorites/queries'
import { cn } from '@/lib/utils'
import { AccountMenu, GuestMenu } from './account-menu'
import { barItemClass, barLabelClass } from './bottom-nav-item'

/**
 * Telefonda alt çubuk (karar #68; yüzen kapsül, karar #132): Ana sayfa, Kategoriler, İlan Ver, Favoriler, Hesabım. Yalnız 768 px altında görünür;
 * İlan Ver ve hesap menüsü telefonda üst menüden buraya iner, kategoriler de hamburger yerine buradan açılır
 * (karar #61: her hedefin tek yeri). Favoriler Favorilerim'e gider (misafir önce girişe).
 * Yazı yazılırken (ekran klavyesi açıkken) aşağı çekilir: klavyenin üstünde durup formu kapatmasın.
 * Sayfanın kendi alt çubuğu olan ekranlarda (İlan Ver formu) ve kaydırmasız yasal sayfalarda hiç kurulmaz (`AppFrame`).
 */
export function SiteBottomNav({ onOpenCategories }: { onOpenCategories: () => void }) {
  const { data: me, isPending } = useMe()
  const { pathname, search } = useLocation()
  const typing = useTyping(pathname + search)
  const onSearch = pathname === '/ilanlar'
  // Seçili öğenin arkasındaki zemin: sayfa değişince yeni öğeye kayar; hiçbiri seçili değilse olduğu yerde solar
  const onAccount = ['/hesabim', '/ilanlarim', '/siparislerim', '/satislarim'].some((p) => pathname === p || pathname.startsWith(`${p}/`))

  const current = pathname === '/' ? 0 : onSearch ? 1 : pathname === '/favorilerim' ? 3 : onAccount ? 4 : null
  const [spot, setSpot] = useState(current ?? 0)
  if (current !== null && current !== spot) setSpot(current)

  return (
    <nav
      aria-label="Alt menü"
      data-typing={typing || undefined}
      className="site-bottom-nav fixed inset-x-3 z-20 mx-auto grid max-w-md grid-cols-5 rounded-full bg-card p-1.5 md:hidden print:hidden"
    >
      <span
        aria-hidden
        data-shown={current !== null || undefined}
        style={{ '--spot': spot } as CSSProperties}
        className={cn('site-bottom-nav-spot', spot === 3 ? 'bg-favorite/10' : 'bg-primary/10')}
      />
      <BarLink to="/" icon={HomeIcon} label="Ana sayfa" active={pathname === '/'} />
      <button type="button" onClick={onOpenCategories} data-active={onSearch || undefined} className={barItemClass}>
        <LayoutGridIcon className="size-5.5" aria-hidden />
        <span className={barLabelClass}>Kategoriler</span>
      </button>
      <Link to="/ilan-ver" className={cn(barItemClass, 'font-semibold text-foreground')}>
        <span className="grid h-7 w-11 place-items-center rounded-full bg-cta text-cta-foreground">
          <PlusIcon className="size-5" aria-hidden />
        </span>
        <span className={barLabelClass}>İlan Ver</span>
      </Link>
      <FavoritesBarLink active={pathname === '/favorilerim'} />
      {/* Oturum bilgisi gelene kadar yer boş durur: misafir menüsü bir an görünüp kaybolmasın */}
      {isPending ? (
        <span className={barItemClass} />
      ) : me ? (
        <AccountMenu me={me} placement="bar" active={onAccount} />
      ) : (
        <GuestMenu placement="bar" />
      )}
    </nav>
  )
}

function BarLink({ to, icon: Icon, label, active }: { to: string; icon: LucideIcon; label: string; active: boolean }) {
  return (
    <Link to={to} aria-current={active ? 'page' : undefined} data-active={active || undefined} className={barItemClass}>
      <Icon className="size-5.5" aria-hidden />
      <span className={barLabelClass}>{label}</span>
    </Link>
  )
}

/** Favoriler: üst menüdeki gibi adet rozeti; seçiliyken kalp ve yazı favorinin kırmızısı, kalp dolu */
function FavoritesBarLink({ active }: { active: boolean }) {
  const { data: numbers } = useFavoriteNumbers()
  const n = numbers?.length ?? 0
  return (
    <Link
      to="/favorilerim"
      aria-label={n ? `Favoriler, ${n} ilan` : undefined}
      aria-current={active ? 'page' : undefined}
      className={cn(barItemClass, active && 'font-semibold text-favorite-strong')}
    >
      <span className="relative my-0.75">
        <HeartIcon className={cn('size-5.5', active && 'fill-current text-favorite')} aria-hidden data-favorites-icon />
        {n > 0 && (
          <span
            aria-hidden
            className="absolute -top-1.5 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-favorite-badge px-1 text-[0.625rem] leading-none font-bold text-white tabular-nums ring-2 ring-card"
          >
            {n > 99 ? '99+' : n}
          </span>
        )}
      </span>
      <span className={barLabelClass}>Favoriler</span>
    </Link>
  )
}

/**
 * Odak bir yazı alanındayken true: telefonda ekran klavyesi açık demektir. Odaktaki alan sayfadan kalkarsa tarayıcı
 * çoğu zaman "odak gitti" demez; bu yüzden sayfa (adres) değişince, sekmeye dönülünce ve ekrana dokununca yeniden bakılır.
 */
function useTyping(location: string) {
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    const isField = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.isContentEditable ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color'].includes(el.type)))
    const update = () => setTyping(isField(document.activeElement))
    // Odak ayrılırken yeni yer henüz belli değil: bir kare sonra bakılır
    let frame = 0
    const later = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', later)
    document.addEventListener('visibilitychange', later)
    document.addEventListener('pointerdown', later, true)
    update()
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', later)
      document.removeEventListener('visibilitychange', later)
      document.removeEventListener('pointerdown', later, true)
    }
  }, [location])
  return typing
}
