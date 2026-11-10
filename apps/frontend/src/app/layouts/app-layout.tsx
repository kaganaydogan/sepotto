import { Link, Outlet } from 'react-router'

/** Üye ekranlarının ortak iskeleti: üst menü + içerik + alt bilgi (sonra genişletilecek). */
export function AppLayout() {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link to="/" className="font-semibold">
            İlan Platformu
          </Link>
          <nav className="ml-auto flex items-center gap-3 text-sm">
            <Link to="/giris" className="hover:underline">
              Giriş Yap
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <Outlet />
      </main>
      <footer className="border-t py-4 text-center text-xs text-muted-foreground">İlan Platformu</footer>
    </div>
  )
}
