import { Link, Outlet } from 'react-router'
import { isStaff } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { useLogout } from '@/features/auth/use-logout'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { BRAND } from '@/lib/brand'

/** Üye ekranlarının ortak iskeleti: üst menü + içerik + alt bilgi (sonra genişletilecek). */
export function AppLayout() {
  return (
    <div className="flex min-h-svh flex-col bg-muted/50">
      <header className="sticky top-0 z-40 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <Link to="/" aria-label={`${BRAND.organization} ${BRAND.product} – Ana Sayfa`}>
            <BrandLogo />
          </Link>
          <UserMenu />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-10">
        <Outlet />
      </main>
      <footer className="border-t bg-card py-5 text-xs text-muted-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4">
          <span>
            {BRAND.organization} · {BRAND.product}
          </span>
          <Link to="/kullanim-kosullari" className="hover:text-foreground hover:underline">
            Kullanım Koşulları
          </Link>
          <Link to="/aydinlatma-metni" className="hover:text-foreground hover:underline">
            Aydınlatma Metni
          </Link>
        </div>
      </footer>
    </div>
  )
}

/**
 * Üst menünün sağı. (Giriş/kayıt ekranları bu iskeleti kullanmaz; onların üst menüsü yok.)
 * - Oturum varsa: ad + (yetkiliyse Yönetim) + Çıkış Yap
 * - Oturum yoksa (ör. Kullanım Koşulları): tek "Giriş Yap" düğmesi
 */
function UserMenu() {
  const { data: me, isPending } = useMe()
  const logout = useLogout()

  // Oturum bilgisi gelene kadar boş: "Giriş Yap" bir an görünüp kaybolmasın
  if (isPending) return null

  return (
    <nav className="ml-auto flex items-center gap-2 text-sm sm:gap-3">
      {me ? (
        <>
          {isStaff(me.role) && (
            <Button asChild variant="ghost" size="sm">
              <Link to="/yonetim">Yönetim</Link>
            </Button>
          )}
          <span className="hidden text-muted-foreground sm:inline">
            {me.firstName} {me.lastName}
          </span>
          <Button variant="outline" size="sm" onClick={() => logout.mutate()} disabled={logout.isPending}>
            Çıkış Yap
          </Button>
        </>
      ) : (
        <Button asChild size="sm">
          <Link to="/giris">Giriş Yap</Link>
        </Button>
      )}
    </nav>
  )
}
