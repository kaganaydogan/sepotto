import { useState } from 'react'
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router'
import { ChevronDownIcon, ListIcon, MenuIcon, PlusIcon, SearchIcon, ShieldCheckIcon } from 'lucide-react'
import type { CategoryOption } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { NotificationBell } from '@/features/admin/notification-bell'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { searchHref, useCategoryOptions } from '@/features/catalog/queries'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { AccountMenu } from './account-menu'
import { MobileMenu } from './site-mobile-menu'

/**
 * Üst menü: logo, arama, İlanlarım, bildirim zili, hesap menüsü ve İlan Ver.
 * Altında ana kategoriler; üzerine gelince/tıklayınca alt kategoriler açılır.
 * Telefonda: menü düğmesi soldan çekmece açar, arama kutusu logonun altına iner.
 * Giriş yapmamış kullanıcı yalnız logo + Giriş Yap / Kayıt Ol görür (ilanlar yalnız üyelere açık).
 */
export function SiteHeader() {
  const { data: me, isPending } = useMe()
  const [menuOpen, setMenuOpen] = useState(false)
  // Adres (ör. vitrinden arama) ya da kullanıcı değişince arama kutusu baştan kurulsun
  const { pathname, search } = useLocation()
  const searchKey = `${me?.id}${search}`

  return (
    <header className="sticky top-0 z-40 border-b bg-card shadow-[0_1px_0_0_var(--border),0_4px_16px_-12px_oklch(0.25_0.07_266/0.25)]">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:h-[4.5rem] lg:gap-6">
        {me && (
          <Button
            variant="ghost"
            size="icon-lg"
            className="-ml-2 lg:hidden"
            aria-label="Menüyü aç"
            onClick={() => setMenuOpen(true)}
          >
            <MenuIcon className="size-5" aria-hidden />
          </Button>
        )}
        <Link to="/" aria-label={`${BRAND.organization} ${BRAND.product} – Ana Sayfa`} className="shrink-0">
          <BrandLogo className="[&>span]:hidden sm:[&>span]:flex" />
        </Link>

        {me && <HeaderSearch key={searchKey} className="hidden max-w-xl flex-1 md:flex" />}

        <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
          {/* Oturum bilgisi gelene kadar boş: "Giriş Yap" bir an görünüp kaybolmasın */}
          {isPending ? null : me ? (
            <>
              {/* Bu sayfadayken etkin görünür (NavLink aria-current="page" ekler) */}
              <Button
                asChild
                variant="ghost"
                size="lg"
                className="hidden px-3 text-muted-foreground aria-[current=page]:bg-muted aria-[current=page]:text-foreground xl:inline-flex"
              >
                <NavLink to="/ilanlarim">
                  <ListIcon aria-hidden />
                  İlanlarım
                </NavLink>
              </Button>
              <NotificationBell me={me} />
              <AccountMenu me={me} />
              <Button asChild variant="cta" size="lg" className="ml-1 hidden h-10 px-4 sm:inline-flex">
                <Link to="/ilan-ver">
                  <PlusIcon className="size-4.5" aria-hidden />
                  İlan Ver
                </Link>
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="lg" className="h-10 px-3 max-[19em]:px-1.5">
                <Link to="/kayit">Kayıt Ol</Link>
              </Button>
              <Button asChild size="lg" className="h-10 px-4 max-[19em]:px-2">
                <Link to="/giris">Giriş Yap</Link>
              </Button>
            </>
          )}
        </div>
      </div>

      {me && (
        <>
          {/* Ana sayfada vitrinin arama alanı hemen altta: telefonda üst üste iki arama kutusu olmasın */}
          {pathname !== '/' && (
            <div className="px-4 pb-3 md:hidden">
              <HeaderSearch key={searchKey} />
            </div>
          )}
          <CategoryBar />
          <MobileMenu me={me} open={menuOpen} onOpenChange={setMenuOpen} />
        </>
      )}
    </header>
  )
}

/**
 * Kelime ile arama → İlan Ara. İlan Ara sayfasındayken kutu aranan kelimeyle dolu gelir ve yeni arama
 * seçili filtreleri/sıralamayı korur (yalnız kelime değişir, 1. sayfaya dönülür). Başka sayfadan yeni arama başlar.
 */
function HeaderSearch({ className }: { className?: string }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const onSearchPage = pathname === '/ilanlar'
  const [q, setQ] = useState(() => (onSearchPage ? (params.get('q') ?? '') : ''))
  const submit = () => {
    if (!onSearchPage) return navigate(searchHref({ q }))
    const next = new URLSearchParams(params)
    next.delete('sayfa')
    if (q.trim()) next.set('q', q.trim())
    else next.delete('q')
    const qs = next.toString()
    navigate(qs ? `/ilanlar?${qs}` : '/ilanlar')
  }

  return (
    <form
      role="search"
      className={cn('relative flex w-full items-center', className)}
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <SearchIcon className="pointer-events-none absolute left-3.5 size-4.5 text-muted-foreground" aria-hidden />
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="İlanlarda ara: bisiklet, buzdolabı, kiralık daire…"
        aria-label="İlanlarda ara"
        maxLength={100}
        className="h-11 w-full rounded-xl border border-input bg-muted/60 pr-24 pl-10 text-sm transition-colors outline-none placeholder:text-muted-foreground focus:border-ring focus:bg-card focus:ring-3 focus:ring-ring/25"
      />
      <Button type="submit" size="lg" className="absolute right-1.5 h-8 rounded-lg px-3.5">
        Ara
      </Button>
    </form>
  )
}

/** Ana kategoriler çubuğu (yalnız geniş ekran). Her biri alt kategorilerini açan bir menü. */
function CategoryBar() {
  const { data: categories, isPending, isError } = useCategoryOptions(true)

  return (
    <nav aria-label="Kategoriler" className="hidden border-t lg:block">
      <div className="mx-auto flex h-11 max-w-7xl items-center gap-1 px-4 sm:px-6">
        {isPending ? (
          // Yüklenirken çubuk zıplamasın: yer tutucular
          Array.from({ length: 5 }, (_, i) => (
            <span key={i} className="mx-2 h-3 w-20 animate-pulse rounded bg-muted" aria-hidden />
          ))
        ) : isError ? (
          <span className="px-2 text-xs text-muted-foreground">Kategoriler yüklenemedi.</span>
        ) : (
          categories.map((c) => <CategoryMenu key={c.id} category={c} />)
        )}
        {/* Yer kategorilerin: kategori çoğalırsa veya ekran darsa önce bu not kısalır, sonra uzun kategori adları */}
        <span className="ml-auto hidden min-w-0 shrink-99 items-center gap-1.5 text-xs text-muted-foreground xl:flex">
          <ShieldCheckIcon className="size-3.5 shrink-0 text-success" aria-hidden />
          <span className="truncate">Bütün ilanlar moderatör onayından geçer</span>
        </span>
      </div>
    </nav>
  )
}

function CategoryMenu({ category }: { category: CategoryOption }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group flex h-8 min-w-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-muted data-[state=open]:text-foreground"
        >
          <CategoryIcon name={category.name} className="size-4 shrink-0 text-primary/70" />
          <span className="truncate">{category.name}</span>
          <ChevronDownIcon
            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
            aria-hidden
          />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="w-60 p-1.5">
        <DropdownMenuLabel className="px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {category.name}
        </DropdownMenuLabel>
        {category.children.map((child) => (
          <DropdownMenuItem key={child.id} asChild className="px-2 py-2">
            <Link to={searchHref({ kategori: child.id })}>{child.name}</Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="px-2 py-2 font-medium text-primary">
          <Link to={searchHref({ kategori: category.id })}>Tüm {category.name} ilanları</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
