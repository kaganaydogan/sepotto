import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { SearchIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/**
 * Yönetim listelerinin ortak parçaları (karar #75, #78): İlanlar ve Kullanıcılar aynı sekme, arama, durum ve klavye dilini
 * kullanır. Ekranın kendine özgü sütunları kendi dosyasındadır.
 */

export interface StatusTab {
  key: string
  label: string
  href: string
  active: boolean
  count?: number
  /** Sayı bekleyen iş mi (renkli yazılır): onay bekleyen ilan. Doğrulama bekleyen kayıt yöneticinin işi değil (#62), düz kalır. */
  attention?: boolean
}

/**
 * Durum sekmeleri (görünüm C, karar #80: hap; seçili olan beyaz, kalın yazılı ve koyu kenarlı): gerçek bağlantılar (yeni sekmede
 * açılabilir, adres paylaşılabilir). Telefonda yana kayar: sağda devamı varken kenar solar, sona gelince solma kalkar (son sekme
 * tam kontrastla okunur); tablet ve üstünde sığmayan alta iner.
 */
export function StatusTabs({ label, tabs }: { label: string; tabs: StatusTab[] }) {
  const navRef = useRef<HTMLElement>(null)
  const [more, setMore] = useState(false)
  // Boyamadan önce ölç: solma ilk karede doğru (sonradan belirip titremesin)
  useLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const update = () => setMore(nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(nav)
    if (nav.firstElementChild) ro.observe(nav.firstElementChild)
    nav.addEventListener('scroll', update, { passive: true })
    return () => {
      ro.disconnect()
      nav.removeEventListener('scroll', update)
    }
  }, [])

  return (
    <nav
      ref={navRef}
      aria-label={label}
      data-more={more || undefined}
      className="overflow-x-auto p-1 [scrollbar-width:none] max-md:data-more:[mask-image:linear-gradient(to_right,black_80%,transparent)]"
    >
      <ul className="flex w-max min-w-full gap-1.5 md:w-auto md:flex-wrap">
        {tabs.map((t) => (
          <li key={t.key}>
            <Link
              to={t.href}
              aria-current={t.active ? 'page' : undefined}
              className={cn(
                'flex h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors md:h-9',
                'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                t.active
                  ? 'admin-pill font-semibold text-foreground'
                  : 'text-muted-foreground hover:bg-sidebar-accent hover:text-foreground',
              )}
            >
              {t.label}
              {t.count !== undefined && (
                <span
                  className={cn(
                    'text-xs tabular-nums',
                    t.active ? 'text-foreground' : 'text-muted-foreground',
                    t.attention && t.count > 0 && 'font-semibold text-warning-strong',
                  )}
                >
                  {t.count}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Arama kutusu: Enter ya da "Ara" ile uygulanır, "×" temizler. Değer adreste durur (sayfa yenilense de kalır). */
export function ListSearch({
  initial,
  onSearch,
  label,
  placeholder,
}: {
  initial: string
  onSearch: (value: string) => void
  label: string
  placeholder: string
}) {
  const [value, setValue] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSearch(value.trim())
  }
  return (
    <form role="search" onSubmit={submit} className="flex flex-1 gap-2">
      <div className="relative flex-1">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="text"
          enterKeyHint="search"
          aria-label={label}
          placeholder={placeholder}
          value={value}
          maxLength={100}
          onChange={(e) => setValue(e.target.value)}
          className="h-9 bg-card pr-9 pl-9"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              setValue('')
              onSearch('')
            }}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <XIcon className="size-4" aria-hidden />
            <span className="sr-only">Aramayı temizle</span>
          </button>
        )}
      </div>
      <Button type="submit" variant="outline" className="h-9 px-4">
        Ara
      </Button>
    </form>
  )
}

/** Durum: renkli nokta + düz yazı (rozet yok; renk yalnız anlam taşıyınca, karar #75). `dot`: bg-success gibi. */
export function StatusText({ dot, label, className }: { dot: string; label: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm whitespace-nowrap', className)}>
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', dot)} />
      {label}
    </span>
  )
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded border border-b-2 bg-card px-1 font-sans text-[0.6875rem] font-semibold text-muted-foreground">
      {children}
    </kbd>
  )
}

/** Listenin altındaki kısayol ipucu; yalnız ince işaretçili (fare) cihazda görünür. */
export function RowKeysHint({ opens }: { opens: string }) {
  return (
    <p className="mt-2 hidden items-center gap-1.5 text-xs text-muted-foreground pointer-fine:flex">
      Bir satırdayken <Kbd>J</Kbd>
      <Kbd>K</Kbd> satırlar arasında gezer · <Kbd>Enter</Kbd> {opens}
    </p>
  )
}
