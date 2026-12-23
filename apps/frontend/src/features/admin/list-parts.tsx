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
 * Durum sekmeleri (karar #93): sitedeki kapsül; gri zeminde seçili sekme beyaz hap, sekme değişince hap kayarak gider. Gerçek
 * bağlantılar (yeni sekmede açılabilir, adres paylaşılabilir). Sığmazsa yana kayar: sağda devamı varken kenar solar.
 */
export function StatusTabs({ label, tabs }: { label: string; tabs: StatusTab[] }) {
  const navRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const pillRef = useRef<HTMLSpanElement>(null)
  const [more, setMore] = useState(false)
  const activeKey = tabs.find((t) => t.active)?.key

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

  // Seçili hap: ilk çizimde yerinde, sekme değişince kayarak; genişlik değişirse (yazı tipi, sayı) yeniden ölçülür
  const placed = useRef(false)
  const shownSpot = useRef('')
  useLayoutEffect(() => {
    const list = listRef.current
    const pill = pillRef.current
    if (!list || !pill) return
    const place = (animate: boolean) => {
      // Bağlantının konumu li'ye göre: ölçü li'den (ul'a göre) alınır
      const on = list.querySelector<HTMLElement>('[aria-current=page]')?.closest('li')
      if (!on) {
        pill.style.opacity = '0'
        return
      }
      const jump = !animate || !placed.current
      if (jump) pill.style.transition = 'none'
      pill.style.opacity = '1'
      pill.style.width = `${on.offsetWidth}px`
      pill.style.transform = `translateX(${on.offsetLeft}px)`
      if (jump) {
        void pill.offsetWidth
        pill.style.transition = ''
        placed.current = true
      }
      // Dar ekranda seçili sekme kesik kalmasın: sekme ya da yeri (sayılar gelince) değişince görünür yere kayar (kişinin kendi kaydırması bozulmaz)
      const nav = navRef.current
      const spot = `${activeKey}:${on.offsetLeft}:${on.offsetWidth}`
      if (nav && (!animate || shownSpot.current !== spot)) {
        shownSpot.current = spot
        const left = on.offsetLeft - 16
        const right = on.offsetLeft + on.offsetWidth + 16 - nav.clientWidth
        if (nav.scrollLeft > left) nav.scrollLeft = left
        else if (nav.scrollLeft < right) nav.scrollLeft = right
      }
    }
    place(true)
    // Gözlem başlarken bir kez hemen çağrılır: o çağrı kaymayı kesmesin
    let started = false
    const ro = new ResizeObserver(() => {
      if (started) place(false)
      started = true
    })
    ro.observe(list)
    return () => ro.disconnect()
  }, [activeKey, tabs])

  return (
    <nav
      ref={navRef}
      aria-label={label}
      data-more={more || undefined}
      className="max-w-full overflow-x-auto [scrollbar-width:none] data-more:[mask-image:linear-gradient(to_right,black_80%,transparent)]"
    >
      <ul ref={listRef} className="admin-tabs relative flex w-max gap-0.5 rounded-full bg-muted p-1">
        <span ref={pillRef} aria-hidden className="admin-tabs-pill absolute top-1 left-0 h-9 rounded-full bg-card md:h-8" />
        {tabs.map((t) => (
          <li key={t.key} className="relative">
            <Link
              to={t.href}
              aria-current={t.active ? 'page' : undefined}
              className={cn(
                // Tablet ve yan menülü dizüstünde yedi sekme tek satıra sığsın diye yatay boşluk daralır
                'flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[0.8125rem] font-medium whitespace-nowrap transition-colors md:h-8 md:gap-1 md:px-2 2xl:gap-1.5 2xl:px-3.5',
                'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                t.active ? 'font-semibold text-foreground' : 'text-foreground/70 hover:text-foreground',
              )}
            >
              {t.label}
              {t.count !== undefined && (
                <span
                  className={cn(
                    'text-xs font-semibold tabular-nums',
                    t.active ? 'text-foreground/70' : 'text-muted-foreground',
                    t.attention && t.count > 0 && 'text-warning-strong',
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

/**
 * Listede açık olan tarih süzgeci (karar #94: rapordaki sayıdan gelinir): "Kayıt: 23 Kasım – 22 Aralık 2026 ×". Arama satırının altında
 * kendi satırında durur; basınca süzgeç kalkar.
 */
export function DayFilterRow({ label, days, clearHref }: { label: string; days: string | undefined; clearHref: string }) {
  if (!days) return null
  return (
    <div className="admin-rise border-b px-3 py-2">
      <Link
        to={clearHref}
        className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-md bg-accent py-1 pr-2 pl-2.5 text-[0.8125rem] font-medium text-accent-foreground transition-colors hover:bg-accent/80"
      >
        <span className="min-w-0 break-words">
          {label}: {days}
        </span>
        <XIcon className="size-3.5 shrink-0" aria-hidden />
        <span className="sr-only">Tarih süzgecini kaldır</span>
      </Link>
    </div>
  )
}
