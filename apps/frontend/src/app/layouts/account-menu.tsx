import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ChevronDownIcon, HomeIcon, LayoutDashboardIcon, ListIcon, LogInIcon, LogOutIcon, UserIcon, UserPlusIcon } from 'lucide-react'
import { ROLE_LABELS, isStaff, type SessionUser } from '@sepotto/shared'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { useLogout } from '@/features/auth/use-logout'
import { UserAvatar } from '@/components/user-avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { barItemClass, barLabelClass } from './bottom-nav-item'

/** Menünün yeri: üst menü (site ya da yönetim) ya da telefondaki alt çubuk (karar #68) */
type Placement = 'header' | 'bar'

/** Fareyle üzerine gelince açılma / uzaklaşınca kapanma beklemesi (ms) */
const HOVER_OPEN = 110
const HOVER_CLOSE = 260

/**
 * Hesap menüsü. Sitede düğme yalnız simgedir (ad menüde yazar) ve fareyle üzerine gelince de açılır; yönetim alanında
 * düğmede "ad + rol" yazar, tıklayınca açılır. Ad düğmede yazıyorsa menüde tekrar edilmez.
 * Çıkış menünün içinde: yanlışlıkla tıklanma riski azalır, üst menü sade kalır.
 * Hem üye ekranlarının üst menüsünde hem yönetim alanında kullanılır; telefonda sitedeki yeri alt çubuktur ("Hesabım",
 * menü yukarı açılır). `active`: hesaba ait bir sayfadayız (Profilim, İlanlarım), çubukta seçili görünür.
 */
export function AccountMenu({
  me,
  inAdmin = false,
  placement = 'header',
  active = false,
}: {
  me: SessionUser
  inAdmin?: boolean
  placement?: Placement
  active?: boolean
}) {
  const logout = useLogout()
  const inBar = placement === 'bar'
  const { open, onOpenChange, byHover, hoverProps } = useHoverMenu(!inAdmin && !inBar)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const fullName = `${me.firstName} ${me.lastName}`

  return (
    // Sitede modal değil: fare menüden çıkınca kapanabilsin, sayfa kilitlenmesin
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={inAdmin}>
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
            className={cn(
              'group flex items-center gap-2.5 rounded-full p-1 transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-muted',
              inAdmin && 'sm:pr-2.5',
            )}
          >
            <UserAvatar firstName={me.firstName} lastName={me.lastName} size="sm" />
            {inAdmin ? (
              <>
                <span className="hidden max-w-44 text-left leading-tight sm:block">
                  <span className="block truncate text-sm font-medium">{fullName}</span>
                  <span className="block truncate text-xs text-muted-foreground">{ROLE_LABELS[me.role]}</span>
                </span>
                <ChevronDownIcon
                  className="hidden size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 sm:block"
                  aria-hidden
                />
              </>
            ) : (
              <span className="sr-only">{fullName}</span>
            )}
          </button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side={inBar ? 'top' : 'bottom'}
        align="end"
        sideOffset={inAdmin || inBar ? 8 : 12}
        collisionPadding={8}
        className="w-72 rounded-2xl p-1.5 shadow-xl duration-200"
        {...hoverProps}
        onInteractOutside={(e) => {
          if (byHover.current && triggerRef.current?.contains(e.target as Node)) e.preventDefault()
        }}
        onCloseAutoFocus={(e) => byHover.current && e.preventDefault()}
      >
        <DropdownMenuLabel className="flex items-center gap-3 px-2 py-2 font-normal">
          <UserAvatar firstName={me.firstName} lastName={me.lastName} className={cn(inAdmin && 'sm:hidden')} />
          <span className="min-w-0 leading-tight">
            <span className={cn('block truncate text-sm font-semibold text-foreground', inAdmin && 'sm:hidden')}>{fullName}</span>
            <span className="block truncate text-xs text-muted-foreground">{me.email}</span>
            {!inAdmin && isStaff(me.role) && (
              <span className="mt-1.5 inline-flex rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                {ROLE_LABELS[me.role]}
              </span>
            )}
          </span>
        </DropdownMenuLabel>

        {!inAdmin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="px-2 py-2">
              <Link to="/profilim">
                <UserIcon className="text-muted-foreground" aria-hidden />
                Profilim
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="px-2 py-2">
              <Link to="/ilanlarim">
                <ListIcon className="text-muted-foreground" aria-hidden />
                İlanlarım
              </Link>
            </DropdownMenuItem>
          </>
        )}

        {/* Yetkili: yönetimdeyken siteye, sitedeyken yönetime kısayol */}
        {isStaff(me.role) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="px-2 py-2">
              {inAdmin ? (
                <Link to="/">
                  <HomeIcon className="text-muted-foreground" aria-hidden />
                  Siteye dön
                </Link>
              ) : (
                <Link to="/yonetim">
                  <LayoutDashboardIcon className="text-muted-foreground" aria-hidden />
                  Yönetim paneli
                </Link>
              )}
            </DropdownMenuItem>
          </>
        )}

        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          className="px-2 py-2"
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
      </DropdownMenuContent>
    </DropdownMenu>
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
