import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { ArrowRightIcon, ImageIcon, SearchIcon, XIcon } from 'lucide-react'
import { foldForSearch, formatPrice, type CategoryOption, type SearchListingItem } from '@sepotto/shared'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { searchHref, useCategoryOptions } from '@/features/catalog/queries'
import { useListingPreview } from '@/features/search/queries'
import { listingHref } from '@/features/search/search-params'
import { cn } from '@/lib/utils'
import './site-search.css'

/** Yazarken her harfte istek gitmesin (ms); öneri için en az iki harf */
const TYPING_DELAY = 250
const MIN_LETTERS = 2

/**
 * Üst menüdeki arama → İlan Ara. Kapalıyken küçük bir kutudur; tıklayınca (ya da "/" tuşuyla) odak modu açılır:
 * kutu ortaya doğru büyür, sayfa kararır ve öneriler çıkar (geçişler: site-search.css). Telefonda kutu yerinde kalır,
 * öneriler altında açılır. İlan Ara'dayken kutu aranan kelimeyle dolu gelir ve yeni arama seçili filtreleri korur.
 * Önceki aramalar saklanmaz (ortak bilgisayar, karar #55).
 */
export function SiteSearch({
  wide,
  open,
  onOpenChange,
  className,
}: {
  /** Geniş ekran: kutu üst menü satırında durur ve açılınca ortaya büyür */
  wide: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  className?: string
}) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const onSearchPage = pathname === '/ilanlar'
  const initial = onSearchPage ? (params.get('q') ?? '') : ''
  const [q, setQ] = useState(initial)
  const slotRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const close = useCallback(() => {
    onOpenChange(false)
    setQ(initial)
  }, [onOpenChange, initial])

  // Kutunun yeri: kapalıyken satırdaki boşluğu (slot) doldurur, açıkken satırın ortasındadır
  const place = useCallback(() => {
    const form = formRef.current
    const row = slotRef.current?.parentElement
    if (!wide || !form || !row || !slotRef.current) return
    if (!form.style.width) {
      // İlk yerleşim: kutu tam genişlikten küçülerek gelmesin
      form.dataset.still = ''
      requestAnimationFrame(() => delete form.dataset.still)
    }
    const rowBox = row.getBoundingClientRect()
    const slot = slotRef.current.getBoundingClientRect()
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
    // İki yanda logoya yer kalır
    const width = open ? Math.min(45 * rem, rowBox.width - 14 * rem) : slot.width
    form.style.width = `${width}px`
    form.style.left = `${open ? (rowBox.width - width) / 2 : slot.left - rowBox.left}px`
  }, [wide, open])

  useLayoutEffect(place, [place])
  useEffect(() => {
    const form = formRef.current
    const row = slotRef.current?.parentElement
    if (!wide || !form || !row) return
    // Ekran boyu ya da komşular değişince kutu yerine oturur; bu sırada kayma efekti oynamaz
    const observer = new ResizeObserver(() => {
      form.dataset.still = ''
      place()
      requestAnimationFrame(() => delete form.dataset.still)
    })
    observer.observe(row)
    for (const child of row.children) observer.observe(child)
    return () => observer.disconnect()
  }, [wide, place])

  // Dışarı tıklama ve Esc kapatır
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!formRef.current?.contains(e.target as Node)) close()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault() // Firefox yazıyı kendisi de siler; o değişiklik kapanan kutuyu yeniden açardı (karar #117)
      inputRef.current?.focus() // odak önerilerdeyse kaybolmasın
      close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, close])

  // "/" kısayolu (yazı alanında ya da pencere açıkken çalışmaz)
  useEffect(() => {
    if (!wide) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.altKey || e.metaKey) return
      const target = e.target as HTMLElement
      if (target.isContentEditable || target.closest('input, textarea, select, [role="dialog"], [role="menu"]')) return
      if (document.querySelector('[role="dialog"]') || !inputRef.current?.checkVisibility()) return
      e.preventDefault()
      inputRef.current.focus()
      onOpenChange(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [wide, onOpenChange])

  const submit = () => {
    const text = q.trim()
    if (!open && !text) {
      inputRef.current?.focus()
      onOpenChange(true)
      return
    }
    onOpenChange(false)
    inputRef.current?.blur()
    if (!onSearchPage) return navigate(searchHref({ q }))
    const next = new URLSearchParams(params)
    next.delete('sayfa')
    if (text) next.set('q', text)
    else next.delete('q')
    const qs = next.toString()
    return navigate(qs ? `/ilanlar?${qs}` : '/ilanlar')
  }

  /** Yukarı/aşağı ok: kutudan önerilere, öneriler arasında, ilk öneriden kutuya */
  const onArrow = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (!open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    const links = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-suggestion]')]
    const at = links.indexOf(document.activeElement as HTMLElement)
    if (at < 0 && e.key === 'ArrowUp') return
    e.preventDefault()
    const next = at + (e.key === 'ArrowDown' ? 1 : -1)
    if (next < 0) inputRef.current?.focus()
    else links[Math.min(next, links.length - 1)]?.focus()
  }

  return (
    <div ref={slotRef} className={className}>
      <form
        ref={formRef}
        role="search"
        data-open={open || undefined}
        data-wide={wide || undefined}
        className="site-search"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onKeyDown={onArrow}
        onBlur={(e) => {
          // Klavyeyle aramanın dışına çıkılınca kapanır
          if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close()
        }}
      >
        <div className="site-search-box">
          <button type="submit" aria-label="Ara" className="site-search-submit">
            <SearchIcon aria-hidden />
          </button>
          {!q && <SearchHint />}
          <input
            ref={inputRef}
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              onOpenChange(true)
            }}
            onFocus={(e) => {
              // Klavyeyle (Tab) gelince kutu kendiliğinden büyümez; tıklayınca, yazınca ya da "/" ile büyür
              if (!e.target.matches(':focus-visible')) onOpenChange(true)
            }}
            onClick={() => onOpenChange(true)}
            aria-label="İlanlarda ara"
            autoComplete="off"
            maxLength={100}
            className="site-search-input"
          />
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            aria-label={q ? 'Yazıyı temizle' : 'Aramayı kapat'}
            className="site-search-close"
            onClick={() => {
              if (!q) return close()
              setQ('')
              inputRef.current?.focus()
            }}
          >
            <XIcon className="size-4" aria-hidden />
          </button>
        </div>
        <div className="site-search-panel" inert={!open}>
          <Suggestions q={q.trim()} open={open} onPick={close} onSubmit={() => void submit()} />
        </div>
      </form>
    </div>
  )
}

/** Kutu boşken sırayla değişen örnek ("Bisiklet ara"): gerçek alt kategorilerden. Ekran okuyucu görmez, kutunun adı sabittir. */
function SearchHint() {
  const { data: categories } = useCategoryOptions()
  const hints = categories?.flatMap((c) => c.children.slice(0, 2)).map((c) => `${c.name} ara`) ?? []
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 3200)
    return () => clearInterval(timer)
  }, [])
  const text = hints.length > 0 ? hints[tick % hints.length] : 'İlan ara'
  return (
    <span className="site-search-hint" aria-hidden>
      <span key={text}>{text}</span>
    </span>
  )
}

/** Sunucudaki aramayla aynı katlama: "ELEKTRONIK" yazan "Elektronik" önerisini görür (karar #69) */
const lower = foldForSearch

function Suggestions({ q, open, onPick, onSubmit }: { q: string; open: boolean; onPick: () => void; onSubmit: () => void }) {
  const { data: categories } = useCategoryOptions()
  const [typed, setTyped] = useState(q)
  useEffect(() => {
    const timer = setTimeout(() => setTyped(q), TYPING_DELAY)
    return () => clearTimeout(timer)
  }, [q])
  const searching = q.length >= MIN_LETTERS
  const listings = useListingPreview({ q: searching ? typed : '' }, open && (!searching || typed.length >= MIN_LETTERS))
  // Yanıt yazılana yetişene kadar eski öneri gösterilmez (başka kelimenin sonucu sanılmasın)
  const ready = !!listings.data && (!searching || typed === q)
  const items = ready ? listings.data.items.slice(0, searching ? 4 : 3) : []
  const matches = q ? matchCategories(categories ?? [], q) : []

  return (
    <>
      {!q && categories && categories.length > 0 && (
        <section aria-label="Kategorilerde gez" className="px-4 pt-4 pb-1">
          <p className="px-2 pb-2 text-xs text-muted-foreground">Kategorilerde gez</p>
          <ul className="flex flex-wrap gap-2 px-1 pb-2">
            {categories.map((c) => (
              <li key={c.id} className="min-w-0">
                <Link
                  data-suggestion
                  to={searchHref({ kategori: c.id })}
                  onClick={onPick}
                  className="flex min-h-9 items-center gap-2 rounded-full bg-primary/6 px-3.5 py-1.5 text-sm font-medium transition-colors outline-none hover:bg-primary hover:text-primary-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <CategoryIcon name={c.name} className="size-4 shrink-0" />
                  <span className="min-w-0 break-words">{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {matches.length > 0 && (
        <section aria-label="Kategoriler" className="px-3 pt-3">
          <p className="px-3 pb-1 text-xs text-muted-foreground">Kategoriler</p>
          {matches.map((m) => (
            <Link key={m.id} data-suggestion to={searchHref({ kategori: m.id })} onClick={onPick} className={rowClass}>
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/6 text-primary">
                <CategoryIcon name={m.main} className="size-5" />
              </span>
              <span className="min-w-0 leading-snug">
                <Highlight text={m.name} q={q} />
                <span className="block text-xs text-muted-foreground">{m.name === m.main ? 'Ana kategori' : `${m.main} içinde`}</span>
              </span>
            </Link>
          ))}
        </section>
      )}

      {(!q || searching) && (
        <section aria-label={q ? 'İlanlar' : 'Yeni eklenenler'} className="px-3 pt-3 pb-2">
          <p className="px-3 pb-1 text-xs text-muted-foreground">{q ? 'İlanlar' : 'Yeni eklenenler'}</p>
          {listings.isError ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">Öneriler yüklenemedi.</p>
          ) : !ready ? (
            <div aria-hidden>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 p-2">
                  <span className="size-11 animate-pulse rounded-lg bg-muted" />
                  <span className="h-4 w-1/2 animate-pulse rounded bg-muted" />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              {q ? 'Bu kelimeyle eşleşen ilan yok.' : 'Henüz yayında ilan yok.'}
            </p>
          ) : (
            items.map((l) => <ListingRow key={l.id} listing={l} q={q} onPick={onPick} />)
          )}
        </section>
      )}

      <div className="flex items-center justify-between gap-4 border-t px-6 py-3 text-sm">
        <span className="hidden text-xs text-muted-foreground lg:pointer-fine:block">
          <Key>↑</Key> <Key>↓</Key> gez · <Key>Esc</Key> kapat
        </span>
        {/* Enter ile aynı iş: İlan Ara'dayken seçili filtreler korunur */}
        <button
          type="button"
          data-suggestion
          onClick={onSubmit}
          className="ml-auto flex min-w-0 items-center gap-1.5 rounded-md py-1 font-semibold text-primary outline-none hover:underline hover:underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="truncate">{q ? `“${q}” için tüm sonuçlar` : 'Tüm ilanlar'}</span>
          <ArrowRightIcon className="size-4 shrink-0" aria-hidden />
        </button>
      </div>
    </>
  )
}

const rowClass =
  'flex items-center gap-3 rounded-xl p-2 text-sm transition-colors outline-none hover:bg-primary/6 focus-visible:bg-primary/8 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset'

function ListingRow({ listing: l, q, onPick }: { listing: SearchListingItem; q: string; onPick: () => void }) {
  return (
    <Link data-suggestion to={listingHref(l.number)} onClick={onPick} className={rowClass}>
      <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        {l.coverThumbUrl ? (
          <img src={l.coverThumbUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
        ) : (
          <ImageIcon className="size-5" aria-hidden />
        )}
      </span>
      <span className="min-w-0 flex-1 leading-snug">
        <span className="line-clamp-1 break-all">
          <Highlight text={l.title} q={q} />
        </span>
        {l.categoryPath && <span className="block truncate text-xs text-muted-foreground">{l.categoryPath}</span>}
      </span>
      <span className="shrink-0 font-semibold text-primary">{formatPrice(l.price, l.currency)}</span>
    </Link>
  )
}

/** Aranan parçayı koyu gösterir (Türkçe küçük harfle eşleşir) */
function Highlight({ text, q }: { text: string; q: string }) {
  const at = q ? lower(text).indexOf(lower(q)) : -1
  // Küçültünce boyu değişen harf varsa (ör. "İ" birleşik yazılmışsa) yanlış yeri boyama
  if (at < 0 || lower(text).length !== text.length) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-transparent font-semibold text-primary">{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  )
}

function Key({ children }: { children: string }) {
  return <kbd className="rounded border bg-muted px-1.5 font-sans text-[0.7rem]">{children}</kbd>
}

/** Adı yazılanla eşleşen ana ve alt kategoriler (en çok 3); adı onunla başlayan önce gelir */
function matchCategories(categories: CategoryOption[], q: string) {
  const needle = lower(q)
  return categories
    .flatMap((c) => [c, ...c.children].map((x) => ({ id: x.id, name: x.name, main: c.name })))
    .filter((x) => lower(x.name).includes(needle))
    .sort((a, b) => Number(lower(b.name).startsWith(needle)) - Number(lower(a.name).startsWith(needle)))
    .slice(0, 3)
}

/** Üst menünün altındaki sayfa karartması. Arama açıkken koyu ve bulanık, kategori panelinde hafif. */
export function SearchShade({ open }: { open: boolean }) {
  return <div aria-hidden data-state={open ? 'open' : 'closed'} className={cn('site-search-shade', open && 'is-open')} />
}
