import { Link } from 'react-router'
import { ChevronUpIcon, HomeIcon, ListIcon, LogOutIcon, MonitorIcon, MoonIcon, PackageIcon, ShieldCheckIcon, StoreIcon, SunIcon, UserIcon } from 'lucide-react'
import { roleName, type SessionUser } from '@sepotto/shared'
import { useLogout } from '@/features/auth/use-logout'
import { THEME_LABELS, type ThemePref } from '@/features/admin/panel-prefs'
import { UserAvatar } from '@/components/user-avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const THEME_ICONS = { light: SunIcon, dark: MoonIcon, system: MonitorIcon } satisfies Record<ThemePref, unknown>

/**
 * Yönetim panelinin hesap menüsü (karar #78). Geniş ekranda yan menünün en altında (ad + rol, menü yukarı açılır),
 * telefon ve tablette üst çubukta (yalnız baş harfler). İçinde panelin teması: Açık / Koyu / Cihaza göre (site hep açıktır).
 */
export function AdminAccountMenu({
  me,
  placement,
  theme,
  onTheme,
}: {
  me: SessionUser
  placement: 'sidebar' | 'header'
  theme: ThemePref
  onTheme: (t: ThemePref) => void
}) {
  const logout = useLogout()
  const fullName = `${me.firstName} ${me.lastName}`
  const inSidebar = placement === 'sidebar'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {inSidebar ? (
          <button
            type="button"
            aria-label={`Hesap menüsü: ${fullName}, ${roleName(me)}`}
            className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:bg-sidebar-accent"
          >
            <UserAvatar firstName={me.firstName} lastName={me.lastName} size="sm" />
            <span data-label className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[0.8125rem] font-semibold">{fullName}</span>
              <span className="block truncate text-xs text-muted-foreground">{roleName(me)}</span>
            </span>
            <ChevronUpIcon data-label className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            aria-label={`Hesap menüsü: ${fullName}`}
            className="rounded-full p-1 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:bg-muted"
          >
            <UserAvatar firstName={me.firstName} lastName={me.lastName} size="sm" />
          </button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side={inSidebar ? 'top' : 'bottom'}
        align={inSidebar ? 'start' : 'end'}
        sideOffset={8}
        collisionPadding={8}
        className="w-64 p-1.5"
      >
        <DropdownMenuLabel className="px-2 py-2 font-normal">
          <span className="block truncate text-sm font-semibold text-foreground">{fullName}</span>
          <span className="block truncate text-xs text-muted-foreground">{me.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="px-2 py-2">
          <Link to="/yonetim/yetkilerim">
            <ShieldCheckIcon className="text-muted-foreground" aria-hidden />
            Yetkilerim
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="px-2 py-2">
          <Link to="/hesabim">
            <UserIcon className="text-muted-foreground" aria-hidden />
            Hesabım
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="px-2 py-2">
          <Link to="/ilanlarim">
            <ListIcon className="text-muted-foreground" aria-hidden />
            İlanlarım
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="px-2 py-2">
          <Link to="/siparislerim">
            <PackageIcon className="text-muted-foreground" aria-hidden />
            Siparişlerim
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="px-2 py-2">
          <Link to="/satislarim">
            <StoreIcon className="text-muted-foreground" aria-hidden />
            Satışlarım
          </Link>
        </DropdownMenuItem>
        {/* Yan menüde "Siteye dön" ayrıca görünür; çekmecede (telefon) menü kapalıyken tek yol burası */}
        {!inSidebar && (
          <DropdownMenuItem asChild className="px-2 py-2">
            <Link to="/">
              <HomeIcon className="text-muted-foreground" aria-hidden />
              Siteye dön
            </Link>
          </DropdownMenuItem>
        )}

        <DropdownMenuSeparator />
        <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">Panel teması</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={(v) => onTheme(v as ThemePref)}>
          {(Object.keys(THEME_LABELS) as ThemePref[]).map((t) => {
            const Icon = THEME_ICONS[t]
            return (
              <DropdownMenuRadioItem key={t} value={t} className="py-1.5" onSelect={(e) => e.preventDefault()}>
                <Icon className="text-muted-foreground" aria-hidden />
                {THEME_LABELS[t]}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>

        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          className="px-2 py-2"
          disabled={logout.isPending}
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
