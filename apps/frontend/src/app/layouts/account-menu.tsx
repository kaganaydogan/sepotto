import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import {
  ChevronRightIcon,
  LayoutDashboardIcon,
  ListIcon,
  LogInIcon,
  LogOutIcon,
  MessageCircleQuestionIcon,
  PackageIcon,
  SettingsIcon,
  StarIcon,
  StoreIcon,
  UserIcon,
  UserPlusIcon,
  type LucideIcon,
} from 'lucide-react'
import { ROLE_LABELS, isStaff, type SessionUser } from '@sepotto/shared'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { useLogout } from '@/features/auth/use-logout'
import { UserAvatar } from '@/components/user-avatar'
import { useAccountOverview } from '@/features/account/queries'
import { cn } from '@/lib/utils'
import './account-menu.css'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { barItemClass, barLabelClass } from './bottom-nav-item'

/** Menünün yeri: üst menü (site ya da yönetim) ya da telefondaki alt çubuk (karar #68) */
type Placement = 'header' | 'bar'

/** Fareyle üzerine gelince açılma / uzaklaşınca kapanma beklemesi (ms) */
const HOVER_OPEN = 110
const HOVER_CLOSE = 260

/**
 * Sitenin hesap menüsü. Düğme yalnız simgedir (ad menüde yazar) ve fareyle üzerine gelince de açılır.
 * Çıkış menünün içinde: yanlışlıkla tıklanma riski azalır, üst menü sade kalır.
 * Telefonda yeri alt çubuktur ("Hesabım", menü yukarı açılır). `active`: hesaba ait bir sayfadayız (Profilim, İlanlarım),
 * çubukta seçili görünür. Yönetim alanının kendi menüsü var (`admin-account-menu.tsx`, karar #78).
 */
export function AccountMenu({ me, placement = 'header', active = false }: { me: SessionUser; placement?: Placement; active?: boolean }) {
  const logout = useLogout()
  const inBar = placement === 'bar'
  const { open, onOpenChange, byHover, hoverProps } = useHoverMenu(!inBar)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const fullName = `${me.firstName} ${me.lastName}`
  // Satırlardaki sayılar (yoldaki sipariş, bekleyen satış…): menü ilk açılınca sorulur, sonra önbellekten
  const overview = useAccountOverview(open)
  const counts = overview.data?.counts

  return (
    // Sitede modal değil: fare menüden çıkınca kapanabilsin, sayfa kilitlenmesin
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>
        {inBar ? (
          <button type="button" ref={triggerRef} data-active={active || undefined} className={barItemClass}>
            <UserIcon className="size-5.5" aria-hidden />
            <span className={barLabelClass}>Hesabım</span>
            <span className="sr-only">: {fullName}</span>
          </button>
        ) : (
          <button
            type="button"
            aria-label={`Hesap menüsü: ${fullName}`}
            ref={triggerRef}
            {...hoverProps}
            // Üzerine gelince açılmış menü tıklayınca kapanmasın
            onPointerDown={(e) => byHover.current && e.preventDefault()}
            className="group flex items-center gap-2.5 rounded-full p-1 transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-muted"
          >
            <UserAvatar firstName={me.firstName} lastName={me.lastName} size="sm" />
            <span className="sr-only">{fullName}</span>
          </button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side={inBar ? 'top' : 'bottom'}
        align="end"
        sideOffset={inBar ? 8 : 12}
        collisionPadding={8}
        className={cn(
          'account-menu overflow-hidden rounded-[1.1rem] p-0 shadow-[0_28px_56px_-20px_rgb(16_32_31/0.4),0_8px_18px_-10px_rgb(16_32_31/0.18)]',
          inBar ? 'w-[calc(100vw-1rem)] max-w-sm' : 'w-[20.5rem]',
        )}
        {...hoverProps}
        onInteractOutside={(e) => {
          if (byHover.current && triggerRef.current?.contains(e.target as Node)) e.preventDefault()
        }}
        onCloseAutoFocus={(e) => byHover.current && e.preventDefault()}
      >
        <DropdownMenuItem asChild className="account-menu-head rounded-none px-4.5 py-4 focus:bg-transparent">
          <Link to="/hesabim">
            <span
              aria-hidden
              className="grid size-12 shrink-0 place-items-center rounded-full bg-brand-deep text-[0.95rem] font-semibold text-white"
            >
              {`${me.firstName[0] ?? ''}${me.lastName[0] ?? ''}`.toLocaleUpperCase('tr')}
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[0.98rem] font-bold tracking-[-0.01em] text-foreground">{fullName}</span>
              <span className="mt-0.5 block truncate text-[0.8rem] text-foreground/75">{me.email}</span>
              {isStaff(me.role) && <span className="mt-1 block text-[0.78rem] font-semibold text-primary">{ROLE_LABELS[me.role]}</span>}
            </span>
            <span className="account-menu-go flex shrink-0 items-center gap-0.5 text-[0.84rem] font-semibold text-foreground">
              Hesabım
              <ChevronRightIcon className="size-4" aria-hidden />
            </span>
          </Link>
        </DropdownMenuItem>
        <div className="p-1.5">
          <MenuLink
            to="/siparislerim"
            icon={PackageIcon}
            label="Siparişlerim"
            meta={counts && counts.ordersInProgress > 0 ? `${counts.ordersInProgress} yolda` : null}
          />
          <MenuLink
            to="/hesabim/degerlendirmeler"
            icon={StarIcon}
            label="Değerlendirmelerim"
            meta={counts && counts.pendingReviews > 0 ? String(counts.pendingReviews) : null}
          />
          <MenuLink to="/hesabim/sorular" icon={MessageCircleQuestionIcon} label="Sorularım" />
          <DropdownMenuSeparator className="mx-2" />
          <MenuLink to="/ilanlarim" icon={ListIcon} label="İlanlarım" meta={counts ? String(counts.publishedListings) : null} />
          <MenuLink
            to="/satislarim"
            icon={StoreIcon}
            label="Satışlarım"
            meta={counts && counts.salesAwaiting > 0 ? `${counts.salesAwaiting} bekliyor` : null}
            alert
          />
          <DropdownMenuSeparator className="mx-2" />
          <MenuLink to="/hesabim/bilgiler" icon={SettingsIcon} label="Hesap ayarları" />
          {/* Yetkili: sitedeyken yönetime kısayol */}
          {isStaff(me.role) && <MenuLink to="/yonetim" icon={LayoutDashboardIcon} label="Yönetim paneli" />}
          <DropdownMenuSeparator className="mx-2" />
          <DropdownMenuItem
            variant="destructive"
            className="account-menu-item rounded-[0.6rem] px-3 py-2.5 text-[0.95rem]"
            disabled={logout.isPending}
            // Menü kapanmasın: çıkış sürerken "Çıkış yapılıyor…" görünsün
            onSelect={(e) => {
              e.preventDefault()
              logout.mutate()
            }}
          >
            <LogOutIcon aria-hidden />
            {logout.isPending ? 'Çıkış yapılıyor…' : 'Çıkış Yap'}
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Menü satırı: simge, ad, sağda varsa kısa bilgi (sayı belirince yumuşakça gelir) */
function MenuLink({
  to,
  icon: Icon,
  label,
  meta,
  alert,
}: {
  to: string
  icon: LucideIcon
  label: string
  meta?: string | null
  alert?: boolean
}) {
  return (
    <DropdownMenuItem asChild className="account-menu-item rounded-[0.6rem] px-3 py-2.5 text-[0.95rem]">
      <Link to={to}>
        <Icon className="text-muted-foreground" aria-hidden />
        {label}
        {meta && (
          <span
            className={cn(
              'account-menu-meta ml-auto flex items-center gap-1.5 text-[0.8rem] tabular-nums',
              alert ? 'font-semibold text-destructive-strong' : 'text-muted-foreground',
            )}
          >
            {alert && <span aria-hidden className="size-1.5 rounded-full bg-destructive" />}
            {meta}
          </span>
        )}
      </Link>
    </DropdownMenuItem>
  )
}

/** Misafirin hesap menüsü (karar #67): profil simgesi; Giriş Yap ve Kayıt Ol içinde. Girişten sonra bulunulan sayfaya dönülür. */
export function GuestMenu({ placement = 'header' }: { placement?: Placement }) {
  const inBar = placement === 'bar'
  const { open, onOpenChange, byHover, hoverProps } = useHoverMenu(!inBar)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { pathname, search } = useLocation()

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>
        {inBar ? (
          <button type="button" ref={triggerRef} className={barItemClass}>
            <UserIcon className="size-5.5" aria-hidden />
            <span className={barLabelClass}>Hesabım</span>
            <span className="sr-only">: giriş yap veya kayıt ol</span>
          </button>
        ) : (
          <button
            type="button"
            aria-label="Giriş yap veya kayıt ol"
            ref={triggerRef}
            {...hoverProps}
            onPointerDown={(e) => byHover.current && e.preventDefault()}
            className="grid size-9 place-items-center rounded-full text-foreground/80 transition-colors hover:bg-muted hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-muted data-[state=open]:text-primary"
          >
            <UserIcon className="size-5" aria-hidden />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={inBar ? 'top' : 'bottom'}
        align="end"
        sideOffset={inBar ? 8 : 12}
        collisionPadding={8}
        className="w-60 rounded-xl p-1.5 shadow-xl duration-200"
        {...hoverProps}
        onInteractOutside={(e) => {
          if (byHover.current && triggerRef.current?.contains(e.target as Node)) e.preventDefault()
        }}
        onCloseAutoFocus={(e) => byHover.current && e.preventDefault()}
      >
        <DropdownMenuItem asChild className="px-2 py-2.5">
          <Link to="/giris" state={{ from: pathname + search } satisfies LoginRedirectState}>
            <LogInIcon className="text-muted-foreground" aria-hidden />
            Giriş Yap
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="px-2 py-2.5">
          <Link to="/kayit">
            <UserPlusIcon className="text-muted-foreground" aria-hidden />
            Kayıt Ol
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Menünün fareyle açılıp kapanması (dokunma ve klavye her zamanki gibi çalışır) */
function useHoverMenu(enabled: boolean) {
  const [open, setOpen] = useState(false)
  const byHover = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const onOpenChange = useCallback((next: boolean) => {
    clearTimeout(timer.current)
    if (next) byHover.current = false
    setOpen(next)
  }, [])
  const onPointerEnter = (e: React.PointerEvent) => {
    if (!enabled || e.pointerType !== 'mouse') return
    clearTimeout(timer.current)
    if (open) return
    timer.current = setTimeout(() => {
      // Yazı yazan kişinin odağı alınmasın
      if (document.activeElement?.matches('input, textarea, select')) return
      byHover.current = true
      setOpen(true)
    }, HOVER_OPEN)
  }
  const onPointerLeave = (e: React.PointerEvent) => {
    if (!enabled || e.pointerType !== 'mouse') return
    clearTimeout(timer.current)
    // Tıklayarak ya da klavyeyle açılan menü fare çıkınca kapanmaz
    if (byHover.current) timer.current = setTimeout(() => setOpen(false), HOVER_CLOSE)
  }
  return { open, onOpenChange, byHover, hoverProps: { onPointerEnter, onPointerLeave } }
}
