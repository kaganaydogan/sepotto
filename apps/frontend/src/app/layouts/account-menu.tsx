import { Link } from 'react-router'
import { ChevronDownIcon, HomeIcon, LayoutDashboardIcon, ListIcon, LogOutIcon, UserIcon } from 'lucide-react'
import { ROLE_LABELS, isStaff, type SessionUser } from '@sepotto/shared'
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

/**
 * Hesap menüsü: simge + ad + rol. Tıklayınca kimlik bilgisi, kısayollar ve Çıkış Yap.
 * Çıkış menünün içinde: yanlışlıkla tıklanma riski azalır, üst menü sade kalır.
 * Hem üye ekranlarının üst menüsünde hem yönetim alanında kullanılır.
 */
export function AccountMenu({ me, inAdmin = false }: { me: SessionUser; inAdmin?: boolean }) {
  const logout = useLogout()
  const fullName = `${me.firstName} ${me.lastName}`

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Hesap menüsü: ${fullName}`}
          className="group flex items-center gap-2.5 rounded-full p-1 transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-muted sm:pr-2.5"
        >
          <UserAvatar firstName={me.firstName} lastName={me.lastName} size="sm" />
          <span className="hidden max-w-44 text-left leading-tight sm:block">
            <span className="block truncate text-sm font-medium">{fullName}</span>
            <span className="block truncate text-xs text-muted-foreground">{ROLE_LABELS[me.role]}</span>
          </span>
          <ChevronDownIcon
            className="hidden size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 sm:block"
            aria-hidden
          />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" sideOffset={8} className="w-72 p-1.5">
        <DropdownMenuLabel className="flex items-center gap-3 px-2 py-2 font-normal">
          <UserAvatar firstName={me.firstName} lastName={me.lastName} />
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-semibold text-foreground">{fullName}</span>
            <span className="block truncate text-xs text-muted-foreground">{me.email}</span>
            <span className="mt-1.5 inline-flex rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
              {ROLE_LABELS[me.role]}
            </span>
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
