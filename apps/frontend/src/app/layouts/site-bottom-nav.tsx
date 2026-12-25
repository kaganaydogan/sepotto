import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { HeartIcon, HomeIcon, LayoutGridIcon, PlusIcon, type LucideIcon } from 'lucide-react'
import { useMe } from '@/features/auth/use-me'
import { useFavoriteNumbers } from '@/features/favorites/queries'
import { cn } from '@/lib/utils'
import { AccountMenu, GuestMenu } from './account-menu'
import { barItemClass, barLabelClass } from './bottom-nav-item'

/**
 * Telefonda alt çubuk (karar #68): Ana sayfa, Kategoriler, İlan Ver, Favoriler, Hesabım. Yalnız 768 px altında görünür;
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
  const onAccount = ['/hesabim', '/ilanlarim', '/siparislerim', '/satislarim'].some((p) => pathname === p || pathname.startsWith(`${p}/`))

  return (
    <nav
      aria-label="Alt menü"
      data-typing={typing || undefined}
      className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t bg-card transition-transform duration-200 data-[typing]:translate-y-full motion-reduce:transition-none md:hidden print:hidden"
    >
      <BarLink to="/" icon={HomeIcon} label="Ana sayfa" active={pathname === '/'} />
      <button type="button" onClick={onOpenCategories} data-active={onSearch || undefined} className={barItemClass}>
        <LayoutGridIcon className="size-5.5" aria-hidden />
        <span className={barLabelClass}>Kategoriler</span>
      </button>
      <Link to="/ilan-ver" className={cn(barItemClass, 'font-semibold text-foreground')}>
        <span className="grid h-7 w-10 place-items-center rounded-full bg-cta text-cta-foreground">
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
      className={cn(barItemClass, active && 'font-semibold text-favorite')}
    >
      <span className="relative my-0.75">
        <HeartIcon className={cn('size-5.5', active && 'fill-current')} aria-hidden data-favorites-icon />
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
