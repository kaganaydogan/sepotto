import { Link, Outlet } from 'react-router'
import { useMe } from '@/features/auth/use-me'
import { NotificationBell } from '@/features/admin/notification-bell'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { BRAND } from '@/lib/brand'
import { AccountMenu } from './account-menu'

/** Üye ekranlarının ortak iskeleti: üst menü + içerik + alt bilgi (sonra genişletilecek). */
export function AppLayout() {
  return (
    <AppFrame>
      <Outlet />
    </AppFrame>
  )
}

/** İskeletin kendisi; yönetim alanı da "erişim yok" ekranını bununla gösterir. */
export function AppFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-muted/50">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-10">{children}</main>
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
 * Üst menü: solda logo, sağda bildirim zili + hesap menüsü.
 * Yönetim alanına hesap menüsündeki "Yönetim paneli" ile geçilir (yönetimin kendi yan menüsü var).
 * (Giriş/kayıt ekranları bu iskeleti kullanmaz; onların üst menüsü yok.)
 */
function Header() {
  const { data: me, isPending } = useMe()

  return (
    <header className="sticky top-0 z-40 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
        <Link to="/" aria-label={`${BRAND.organization} ${BRAND.product} – Ana Sayfa`} className="shrink-0">
          <BrandLogo />
        </Link>

        <div className="ml-auto flex items-center gap-1.5">
          {/* Oturum bilgisi gelene kadar boş: "Giriş Yap" bir an görünüp kaybolmasın */}
          {isPending ? null : me ? (
            <>
              <NotificationBell me={me} />
              <AccountMenu me={me} />
            </>
          ) : (
            <Button asChild size="lg">
              <Link to="/giris">Giriş Yap</Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}
