import { Link } from 'react-router'
import { HomeIcon, LayoutDashboardIcon, ListIcon, PlusIcon, SearchIcon, UserIcon } from 'lucide-react'
import { isStaff, type SessionUser } from '@sepotto/shared'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { searchHref, useCategoryOptions } from '@/features/catalog/queries'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { BRAND } from '@/lib/brand'

/** Telefon/tablet menüsü (mobil menü): İlan Ver, sayfalar, kategoriler, yasal metinler. */
export function MobileMenu({
  me,
  open,
  onOpenChange,
}: {
  me: SessionUser
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { data: categories } = useCategoryOptions(true)
  const close = () => onOpenChange(false)
  const linkClass =
    'flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 overflow-y-auto bg-card p-0">
        <SheetTitle className="sr-only">Menü</SheetTitle>
        <SheetDescription className="sr-only">Sayfalar ve kategoriler arasında geçiş yapın.</SheetDescription>
        <div className="flex h-16 shrink-0 items-center border-b px-4">
          <BrandLogo />
        </div>
        <div className="space-y-5 p-4">
          <Button asChild variant="cta" size="lg" className="h-11 w-full">
            <Link to="/ilan-ver" onClick={close}>
              <PlusIcon className="size-4.5" aria-hidden />
              İlan Ver
            </Link>
          </Button>

          <nav aria-label="Sayfalar" className="space-y-0.5">
            <Link to="/" onClick={close} className={linkClass}>
              <HomeIcon className="size-4.5 text-muted-foreground" aria-hidden />
              Ana sayfa
            </Link>
            <Link to="/ilanlar" onClick={close} className={linkClass}>
              <SearchIcon className="size-4.5 text-muted-foreground" aria-hidden />
              İlan Ara
            </Link>
            <Link to="/ilanlarim" onClick={close} className={linkClass}>
              <ListIcon className="size-4.5 text-muted-foreground" aria-hidden />
              İlanlarım
            </Link>
            <Link to="/profilim" onClick={close} className={linkClass}>
              <UserIcon className="size-4.5 text-muted-foreground" aria-hidden />
              Profilim
            </Link>
            {isStaff(me.role) && (
              <Link to="/yonetim" onClick={close} className={linkClass}>
                <LayoutDashboardIcon className="size-4.5 text-muted-foreground" aria-hidden />
                Yönetim paneli
              </Link>
            )}
          </nav>

          {categories && categories.length > 0 && (
            <nav aria-label="Kategoriler" className="space-y-1 border-t pt-4">
              <p className="px-3 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Kategoriler
              </p>
              {categories.map((c) => {
                return (
                  <Link key={c.id} to={searchHref({ kategori: c.id })} onClick={close} className={linkClass}>
                    <CategoryIcon name={c.name} className="size-4.5 text-primary/70" />
                    {c.name}
                  </Link>
                )
              })}
            </nav>
          )}

          <div className="space-y-2 border-t px-3 pt-3 text-xs text-muted-foreground">
            <div className="flex flex-wrap gap-x-4">
              <Link to="/kullanim-kosullari" onClick={close} className="py-2 hover:text-foreground hover:underline">
                Kullanım Koşulları
              </Link>
              <Link to="/aydinlatma-metni" onClick={close} className="py-2 hover:text-foreground hover:underline">
                Aydınlatma Metni
              </Link>
            </div>
            <p className="leading-relaxed">{BRAND.support}</p>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
