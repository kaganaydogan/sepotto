import { Link, Outlet } from 'react-router'
import { isStaff } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { useLogout } from '@/features/auth/use-logout'
import { Button } from '@/components/ui/button'

/** Üye ekranlarının ortak iskeleti: üst menü + içerik + alt bilgi (sonra genişletilecek). */
export function AppLayout() {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link to="/" className="font-semibold">
            İlan Platformu
          </Link>
          <UserMenu />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <Outlet />
      </main>
      <footer className="border-t py-4 text-xs text-muted-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4">
          <span>İlan Platformu</span>
          <Link to="/kullanim-kosullari" className="hover:underline">
            Kullanım Koşulları
          </Link>
          <Link to="/aydinlatma-metni" className="hover:underline">
            Aydınlatma Metni
          </Link>
        </div>
      </footer>
    </div>
  )
}

/** Üst menünün sağı: oturum yoksa Giriş Yap / Kayıt Ol, varsa ad + (yetkiliyse Yönetim) + Çıkış Yap. */
function UserMenu() {
  const { data: me, isPending } = useMe()
  const logout = useLogout()

  // Oturum bilgisi gelene kadar boş: "Giriş Yap" bir an görünüp kaybolmasın
  if (isPending) return null

  return (
    <nav className="ml-auto flex items-center gap-3 text-sm">
      {me ? (
        <>
          {isStaff(me.role) && (
            <Link to="/yonetim" className="hover:underline">
              Yönetim
            </Link>
          )}
          <span className="hidden text-muted-foreground sm:inline">
            {me.firstName} {me.lastName}
          </span>
          <Button variant="outline" size="sm" onClick={() => logout.mutate()} disabled={logout.isPending}>
            Çıkış Yap
          </Button>
        </>
      ) : (
        <>
          <Link to="/giris" className="hover:underline">
            Giriş Yap
          </Link>
          <Link to="/kayit" className="hover:underline">
            Kayıt Ol
          </Link>
        </>
      )}
    </nav>
  )
}
