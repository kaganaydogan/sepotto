import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ChevronDownIcon, HomeIcon, LayoutGridIcon } from 'lucide-react'
import type { CategoryOption } from '@sepotto/shared'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { searchHref, useCategoryOptions } from '@/features/catalog/queries'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'

const linkClass =
  'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'

/**
 * Telefon/tablet menüsü (karar #61): gezinme ve kategoriler (dokununca alt kategoriler açılır), yasal metinler.
 * Hesap sayfaları ve İlan Ver burada YOK; ikisi de üst menüde her ekranda görünür. Misafirde telefonda üst menüye
 * sığmayan Kayıt Ol buradadır.
 */
export function MobileMenu({
  open,
  onOpenChange,
  guest,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  guest: boolean
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 overflow-y-auto bg-card p-0">
        <SheetTitle className="sr-only">Menü</SheetTitle>
        <SheetDescription className="sr-only">Sayfalar ve kategoriler arasında geçiş yapın.</SheetDescription>
        <div className="flex h-16 shrink-0 items-center border-b px-4">
          <BrandLogo />
        </div>
        <MenuBody close={() => onOpenChange(false)} guest={guest} />
      </SheetContent>
    </Sheet>
  )
}

/** Yalnız çekmece açıkken kurulur: her açılışta kategoriler kapalı başlar */
function MenuBody({ close, guest }: { close: () => void; guest: boolean }) {
  const { data: categories } = useCategoryOptions()
  const [openId, setOpenId] = useState<string | null>(null)

  return (
    <div className="space-y-4 p-4">
      {guest && (
        <Button asChild size="lg" className="h-11 w-full sm:hidden">
          <Link to="/kayit" onClick={close}>
            Kayıt Ol
          </Link>
        </Button>
      )}
      <nav aria-label="Sayfalar" className="space-y-0.5">
        <Link to="/" onClick={close} className={linkClass}>
          <HomeIcon className="size-4.5 text-muted-foreground" aria-hidden />
          Ana sayfa
        </Link>
        <Link to="/ilanlar" onClick={close} className={linkClass}>
          <LayoutGridIcon className="size-4.5 text-muted-foreground" aria-hidden />
          Tüm ilanlar
        </Link>
      </nav>

      {categories && categories.length > 0 && (
        <nav aria-label="Kategoriler" className="space-y-0.5 border-t pt-4">
          <p className="px-3 pb-1 text-xs text-muted-foreground">Kategoriler</p>
          {categories.map((c) => (
            <CategoryGroup
              key={c.id}
              category={c}
              open={openId === c.id}
              onToggle={() => setOpenId((id) => (id === c.id ? null : c.id))}
              close={close}
            />
          ))}
        </nav>
      )}

      <div className="space-y-2 border-t px-3 pt-3 text-xs text-muted-foreground">
        <div className="flex flex-wrap gap-x-4">
          <Link to="/kullanim-kosullari" onClick={close} className="py-3 hover:text-foreground hover:underline">
            Kullanım Koşulları
          </Link>
          <Link to="/aydinlatma-metni" onClick={close} className="py-3 hover:text-foreground hover:underline">
            Aydınlatma Metni
          </Link>
        </div>
        <p className="leading-relaxed">{BRAND.support}</p>
      </div>
    </div>
  )
}

function CategoryGroup({
  category,
  open,
  onToggle,
  close,
}: {
  category: CategoryOption
  open: boolean
  onToggle: () => void
  close: () => void
}) {
  const listId = useId()
  const label = (
    <>
      <CategoryIcon name={category.name} className="size-4.5 shrink-0 text-primary/70" />
      <span className="min-w-0 flex-1 break-words">{category.name}</span>
    </>
  )
  if (category.children.length === 0) {
    return (
      <Link to={searchHref({ kategori: category.id })} onClick={close} className={linkClass}>
        {label}
      </Link>
    )
  }
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={onToggle}
        className={linkClass}
      >
        {label}
        <ChevronDownIcon
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && (
        <ul id={listId} className="mb-1 ml-5 border-l pl-2.5 duration-150 animate-in fade-in-0 motion-reduce:animate-none">
          {category.children.map((child) => (
            <li key={child.id}>
              <Link to={searchHref({ kategori: child.id })} onClick={close} className={cn(linkClass, 'font-normal')}>
                <span className="min-w-0 break-words">{child.name}</span>
              </Link>
            </li>
          ))}
          <li>
            <Link to={searchHref({ kategori: category.id })} onClick={close} className={cn(linkClass, 'text-primary')}>
              <span className="min-w-0 break-words">Tüm {category.name} ilanları</span>
            </Link>
          </li>
        </ul>
      )}
    </div>
  )
}
