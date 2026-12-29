import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, ClipboardListIcon, SearchIcon, SearchXIcon, XIcon } from 'lucide-react'
import { isIsoDay } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { SelectBox } from './desk'
import { EmptyState, LoadError } from './page-parts'
import { useRowKeys } from './use-row-keys'

/**
 * Yönetim listelerinin iskeleti (karar #105): İlanlar, Şikâyetler, Siparişler, Kullanıcılar ve İşlem geçmişi aynı düzende. Üstte başlık +
 * arama + süzgeçler, altında durum sekmeleri, kendi içinde kayan tablo ve altta sayfalar. Bütün süzgeçler adreste durur.
 */

type Changes = Record<string, string | null | undefined>

/** Adresteki süzgeçler: `hrefWith({ durum: 'aktif' })` ötekileri korur, ilk sayfaya döner */
export function useListParams() {
  const [params, setParams] = useSearchParams()
  const [home] = useState(useLocation().pathname)
  const n = Number(params.get('sayfa'))
  const hrefWith = (changes: Changes) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    if (!('sayfa' in changes)) next.delete('sayfa')
    return `?${next}`
  }
  return {
    params,
    // "?sayfa=abc" veya "-3" gibi bozuk değerler 1. sayfa sayılır
    page: Number.isInteger(n) && n >= 1 ? n : 1,
    hrefWith,
    hrefForPage: (p: number) => hrefWith({ sayfa: p > 1 ? String(p) : null }),
    go: (changes: Changes) => {
      // Başka ekrana geçildi, liste birazdan kalkacak: gecikmeli arama yeni ekranın adresine yazılmasın
      if (window.location.pathname === home) setParams(hrefWith(changes), { replace: true })
    },
  }
}

export interface DeskTab {
  key: string
  label: string
  href: string
  active: boolean
  count?: number
}

export function DeskTabs({ label, tabs, state, replace }: { label: string; tabs: DeskTab[]; state?: unknown; replace?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  const active = tabs.find((t) => t.active)?.key
  // Sayılar sonradan gelip sekmeleri genişletir: yer yeniden hesaplansın
  const counted = tabs.some((t) => t.count !== undefined)
  // Dar ekranda sekmeler yana kayar: seçili olan görünür yerde dursun
  useLayoutEffect(() => {
    const nav = ref.current
    const on = nav?.querySelector<HTMLElement>('[aria-current]')
    if (nav && on) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - 24
  }, [active, counted])
  return (
    // Sığmayan sekmeler varken sağ kenar solar, sona gelince solma kalkar (karar #80)
    <nav ref={ref} className="dk-tabs scroll-fade-e scroll-fade-e-8" aria-label={label}>
      {tabs.map((t) => (
        <Link key={t.key} to={t.href} state={state} replace={replace} aria-current={t.active ? 'page' : undefined}>
          {t.label}
          {t.count !== undefined && <span>{t.count.toLocaleString('tr-TR')}</span>}
        </Link>
      ))}
    </nav>
  )
}

/** Arama: yazdıkça süzer (kısa bir duraklamadan sonra), Enter hemen uygular. Değer adreste durur. */
export function DeskSearch({
  value,
  onSearch,
  label,
  placeholder,
}: {
  value: string
  onSearch: (v: string) => void
  label: string
  placeholder: string
}) {
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  const [sent, setSent] = useState(value)
  // Adres dışarıdan değişirse (geri tuşu, "Temizle") kutu da değişir; kendi gönderdiğimiz değer yazılanı ezmez
  if (value !== seen) {
    setSeen(value)
    if (value !== sent) {
      setSent(value)
      setText(value)
    }
  }
  const send = (v: string) => {
    if (v === sent) return
    setSent(v)
    onSearch(v)
  }
  const later = useEffectEvent(() => send(text.trim()))
  useEffect(() => {
    const t = setTimeout(later, 350)
    return () => clearTimeout(t)
  }, [text])
  return (
    <form
      role="search"
      className="dk-search"
      onSubmit={(e) => {
        e.preventDefault()
        send(text.trim())
      }}
    >
      <SearchIcon aria-hidden />
      <input
        type="text"
        enterKeyHint="search"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        maxLength={100}
        onChange={(e) => setText(e.target.value)}
      />
      {text && (
        <button
          type="button"
          aria-label="Aramayı temizle"
          onClick={() => {
            setText('')
            send('')
          }}
        >
          <XIcon aria-hidden />
        </button>
      )}
    </form>
  )
}

/** Tarih aralığı: iki gün kutusu tek parça */
export function DayRange({
  label,
  from,
  to,
  onChange,
}: {
  /** "Kayıt günü": hangi günün süzüldüğü */
  label: string
  from?: string
  to?: string
  onChange: (from: string | null, to: string | null) => void
}) {
  const val = (v: string) => (isIsoDay(v) ? v : null)
  return (
    <span className="dk-days dk-input" role="group" aria-label={label} title={label}>
      <CalendarIcon aria-hidden />
      <input
        type="date"
        aria-label="Başlangıç günü"
        data-empty={!from || undefined}
        value={from ?? ''}
        max={to}
        onChange={(e) => onChange(val(e.target.value), to ?? null)}
      />
      <i aria-hidden>–</i>
      <input
        type="date"
        aria-label="Bitiş günü"
        data-empty={!to || undefined}
        value={to ?? ''}
        min={from}
        onChange={(e) => onChange(from ?? null, val(e.target.value))}
      />
    </span>
  )
}

/** Sıralama kutusu; ekranın kendi varsayılanı seçilince adresten kalkar */
export function SortBox<T extends string>({
  value,
  fallback,
  options,
  onChange,
}: {
  value: T | undefined
  fallback: T
  options: Record<T, string>
  onChange: (v: T | null) => void
}) {
  return (
    <SelectBox
      aria-label="Sırala"
      value={value ?? fallback}
      onChange={(e) => onChange(e.target.value === fallback ? null : (e.target.value as T))}
    >
      {Object.entries<string>(options).map(([key, label]) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </SelectBox>
  )
}

export interface DeskChip {
  key: string
  label: React.ReactNode
  /** Bu süzgeci kaldıran adres */
  href: string
}

interface ListQuery {
  isPending: boolean
  isError: boolean
  isPlaceholderData: boolean
  error: Error | null
  refetch: () => unknown
  data?: { items: unknown[]; total: number; pageSize: number }
}

export function ListDesk({
  title,
  tools,
  strip,
  tabs,
  tabsLabel,
  sort,
  chips = [],
  clearHref,
  query,
  empty,
  emptyIcon = ClipboardListIcon,
  unit,
  page,
  hrefForPage,
  foot,
  side,
  bulk,
  children,
}: {
  title: string
  /** Başlığın sağında: arama, süzgeçler, asıl düğme */
  tools: React.ReactNode
  /** Sekmelerin üstünde özet sayılar */
  strip?: React.ReactNode
  tabs: DeskTab[]
  tabsLabel: string
  sort?: React.ReactNode
  chips?: DeskChip[]
  /** Bütün süzgeçleri kaldıran adres; süzgeç yoksa boş */
  clearHref?: string
  query: ListQuery
  /** Süzgeç yokken boş listede yazan */
  empty: string
  emptyIcon?: React.ComponentType<{ className?: string; strokeWidth?: number }>
  /** "ilan", "kişi": alttaki sayının birimi */
  unit: string
  page: number
  hrefForPage: (p: number) => string
  foot?: React.ReactNode
  /** Sağ bölme (seçili kaydın ayrıntısı) */
  side?: React.ReactNode
  /** Seçim varken alttaki sayfalama satırının yerine geçen toplu işlem çubuğu (karar #129) */
  bulk?: React.ReactNode
  children: React.ReactNode
}) {
  const body = useRef<HTMLDivElement>(null)
  useRowKeys(body)
  // Sayfa ya da süzgeç değişince liste baştan görünür
  const place = `${tabs.find((t) => t.active)?.key}:${page}`
  useEffect(() => {
    body.current?.scrollTo({ top: 0 })
  }, [place])
  const { data } = query
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  return (
    <div className={cn('dk dk-topped', side ? 'dk-main-side' : 'dk-single')}>
      <header className="dk-top">
        <div className="dk-head dk-tools">
          <h1>{title}</h1>
          {tools}
        </div>
        {strip}
        <div className="dk-tabrow">
          <DeskTabs label={tabsLabel} tabs={tabs} />
          {sort && <div className="dk-filter">{sort}</div>}
        </div>
        {chips.length > 0 && (
          <div className="dk-chips">
            {chips.map((c) => (
              <Link key={c.key} to={c.href}>
                <span>{c.label}</span>
                <XIcon aria-hidden />
                <span className="sr-only">Süzgeci kaldır</span>
              </Link>
            ))}
            {clearHref && chips.length > 1 && <Link to={clearHref}>Temizle</Link>}
          </div>
        )}
      </header>
      <section className="dk-main" aria-label={`${title} listesi`}>
        <div ref={body} className="dk-body" data-stale={query.isPlaceholderData || undefined}>
          {query.isPending ? (
            <Skeleton />
          ) : !data ? (
            <LoadError message={query.error?.message ?? ''} onRetry={() => void query.refetch()} />
          ) : data.items.length > 0 ? (
            children
          ) : page > 1 ? (
            <EmptyState icon={emptyIcon} title="Bu sayfada kayıt yok">
              <Link to={hrefForPage(1)} className="dk-btn">
                İlk sayfaya dön
              </Link>
            </EmptyState>
          ) : clearHref ? (
            <EmptyState icon={SearchXIcon} title="Sonuç bulunamadı">
              <Link to={clearHref} className="dk-btn">
                Süzgeçleri temizle
              </Link>
            </EmptyState>
          ) : (
            <EmptyState icon={emptyIcon} title={empty} />
          )}
        </div>
        {bulk}
        {!bulk && data && data.total > 0 && (
          <footer className="dk-foot">
            <span>
              {data.total.toLocaleString('tr-TR')} {unit}
            </span>
            {foot}
            {pages > 1 && (
              <nav aria-label="Sayfalar">
                <PageLink to={hrefForPage(page - 1)} off={page <= 1} label="Önceki sayfa">
                  <ChevronLeftIcon aria-hidden />
                </PageLink>
                <span>
                  {page}/{pages}
                </span>
                <PageLink to={hrefForPage(page + 1)} off={page >= pages} label="Sonraki sayfa">
                  <ChevronRightIcon aria-hidden />
                </PageLink>
              </nav>
            )}
          </footer>
        )}
      </section>
      {side}
    </div>
  )
}

function PageLink({ to, off, label, children }: { to: string; off: boolean; label: string; children: React.ReactNode }) {
  return off ? (
    <button type="button" className="dk-btn" data-icon data-size="sm" disabled aria-label={label}>
      {children}
    </button>
  ) : (
    <Link to={to} className="dk-btn" data-icon data-size="sm" aria-label={label}>
      {children}
    </Link>
  )
}

function Skeleton() {
  return (
    <ul className="dk-skeleton" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 9 }, (_, i) => (
        <li key={i}>
          <i />
          <span />
          <span />
        </li>
      ))}
    </ul>
  )
}

/** Satırın sonundaki ok: satırın tamamı tıklanır */
export function GoCell() {
  return (
    <td className="dk-go">
      <ChevronRightIcon aria-hidden />
    </td>
  )
}
