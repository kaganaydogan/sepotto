import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigation } from 'react-router'
import { SearchIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/lib/document-title'
import { cn } from '@/lib/utils'
import { FIELD } from './list-page-styles'
import { AccountBand } from '@/features/account/account-shell'

/*
 * Hesap listelerinin sayfa iskeleti (Siparişlerim, Satışlarım, İlanlarım; Favorilerim'in başlık ve süzgeç düzeni, karar #79 → #86):
 * konum yolu, başlık + tek satır özet, sağda arama; geniş ekranda sol sütunda sekmeler, dar ekranda yana kayan sekme çizgisi.
 */

export function PageHead({
  crumbs,
  title,
  sub,
  tools,
  band,
}: {
  crumbs: ReactNode
  title: string
  sub?: ReactNode
  tools?: ReactNode
  /** Karar #91 · hesap sayfaları (Siparişlerim, Satışlarım, İlanlarım): Hesabım'daki vitrin bandı; rota `fullBleed`, gövde kendi kapsayıcısında */
  band?: boolean
}) {
  useDocumentTitle(title)
  if (band) {
    return (
      <AccountBand label={`${title} başlığı`}>
        <div className="flex flex-wrap items-end justify-between gap-x-7 gap-y-4 pt-6 pb-7 sm:pt-8 sm:pb-8">
          <div className="min-w-0">
            <nav aria-label="Konum" className="text-[0.875rem] text-foreground/75">
              <ol className="flex flex-wrap items-center gap-2">
                <li>
                  <Link to="/hesabim" className="font-medium text-foreground hover:underline">
                    Hesabım
                  </Link>
                </li>
                {crumbs}
              </ol>
            </nav>
            <h1
              tabIndex={-1}
              className="mt-2 text-[1.85rem] leading-[1.1] font-bold tracking-[-0.04em] break-words outline-none sm:text-[2.4rem]"
            >
              {title}
            </h1>
            <p className="mt-1.5 min-h-[1.5em] text-[0.95rem] text-foreground/80">{sub}</p>
          </div>
          {tools && <div className="flex w-full items-center gap-2.5 lg:w-auto">{tools}</div>}
        </div>
      </AccountBand>
    )
  }
  return (
    // <header> değil: sayfanın içindeki başlık alanı, site üst menüsüyle (banner) karışmasın
    <div className="flex flex-wrap items-end justify-between gap-x-7 gap-y-4 pt-2 pb-4.5 sm:pt-1">
      <div className="min-w-0">
        <nav aria-label="Konum" className="text-[0.84rem] text-muted-foreground">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li>
              <Link to="/" className="hover:text-foreground hover:underline">
                Ana sayfa
              </Link>
            </li>
            {crumbs}
          </ol>
        </nav>
        <h1
          tabIndex={-1}
          className="mt-1.5 text-[1.75rem] leading-tight font-bold tracking-[-0.035em] break-words outline-none sm:text-[2.125rem]"
        >
          {title}
        </h1>
        {/* Özet satırının yeri baştan ayrılır: veri gelince sayfa kaymaz */}
        <p className="mt-1 min-h-[1.5em] text-[0.94rem] text-muted-foreground">{sub}</p>
      </div>
      {tools && <div className="flex w-full items-center gap-2.5 lg:w-auto">{tools}</div>}
    </div>
  )
}

export function Crumb({ to, children }: { to?: string; children: ReactNode }) {
  return (
    <>
      <li aria-hidden>›</li>
      {to ? (
        <li>
          <Link to={to} className="hover:text-foreground hover:underline">
            {children}
          </Link>
        </li>
      ) : (
        <li aria-current="page">{children}</li>
      )}
    </>
  )
}

/**
 * Arama kutusu: yazdıkça değil, kısa bir duraksamadan sonra adrese yazar (her harfte sunucuya istek gitmesin). Adres dışarıdan
 * değişirse (geri tuşu) kutu ona uyar.
 */
export function ListSearch({
  value,
  label,
  placeholder,
  onChange,
}: {
  value: string
  label: string
  placeholder: string
  onChange: (v: string) => void
}) {
  const [text, setText] = useState(value)
  const [synced, setSynced] = useState(value)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  // Başka sayfaya geçilirken (kodu inerken) bekleyen arama yazılmaz: açılmakta olan sayfayı iptal ederdi
  const { pathname } = useLocation()
  const next = useNavigation().location?.pathname
  useEffect(() => {
    if (next !== undefined && next !== pathname) clearTimeout(timer.current)
  }, [next, pathname])
  if (value !== synced) {
    setSynced(value)
    if (value.trim() !== text.trim()) setText(value)
  }
  const push = (v: string, now = false) => {
    clearTimeout(timer.current)
    if (now) return onChange(v)
    timer.current = setTimeout(() => window.location.pathname === pathname && onChange(v), 350)
  }
  return (
    <label className={cn(FIELD, 'min-w-0 flex-1 px-3 lg:w-[19rem] lg:flex-none')}>
      <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="sr-only">{label}</span>
      <input
        type="search"
        value={text}
        placeholder={placeholder}
        maxLength={100}
        onChange={(e) => {
          setText(e.target.value)
          push(e.target.value)
        }}
        onKeyDown={(e) => e.key === 'Enter' && push(text, true)}
        className="h-full min-w-0 flex-1 bg-transparent text-[0.94rem] outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      {text && (
        <button
          type="button"
          aria-label="Aramayı temizle"
          onClick={() => {
            setText('')
            push('', true)
          }}
          className="-mr-1.5 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <XIcon className="size-4" aria-hidden />
        </button>
      )}
    </label>
  )
}

export interface TabOption<T extends string> {
  slug: T
  label: string
  count: number
  /** Sekmenin önündeki uyarı noktası (bugün / süresi geçen / düzeltme bekleyen) */
  dot?: 'warn' | 'err'
}

const TAB_ITEM = cn(
  'flex shrink-0 items-center justify-between gap-2.5 border-b-2 border-transparent pt-2.5 pb-2.75 text-left text-[0.94rem] whitespace-nowrap text-foreground/80 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
  'aria-pressed:border-foreground aria-pressed:font-semibold aria-pressed:text-foreground aria-[current=page]:border-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground',
  'lg:w-full lg:border-b lg:border-b-border lg:px-0.5 lg:py-3 lg:aria-pressed:border-b-border lg:aria-[current=page]:border-b-border',
)

/**
 * Geniş ekranda sol sütun, dar ekranda yana kayan sekme çizgisi (aynı öğeler). `hrefFor` verilirse sekmeler bağlantıdır
 * (`aria-current`), verilmezse düğme (`aria-pressed`).
 */
export function TabList<T extends string>({
  tabs,
  value,
  onChange,
  hrefFor,
  label = 'Göster',
}: {
  tabs: TabOption<T>[]
  value: T
  onChange?: (v: T) => void
  hrefFor?: (v: T) => string
  label?: string
}) {
  const body = (t: TabOption<T>) => (
    <>
      <span className="flex items-center gap-2">
        {t.dot && <i aria-hidden className={cn('size-1.75 rounded-full', t.dot === 'err' ? 'bg-destructive' : 'bg-warning')} />}
        {t.label}
      </span>
      <span
        className={cn('text-[0.84rem] font-normal text-muted-foreground tabular-nums', value === t.slug && 'font-semibold text-primary')}
      >
        {t.count}
      </span>
    </>
  )
  const box = cn(
    // Telefonda yana kayar, tablette alta iner (kurallar › Dar yer), geniş ekranda sol sütun
    'relative -mx-4 mb-4 flex gap-x-5.5 overflow-x-auto border-b px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6 md:flex-wrap md:overflow-visible [&::-webkit-scrollbar]:hidden',
    'lg:sticky lg:top-[calc(var(--header-space)+1.25rem)] lg:mx-0 lg:mb-0 lg:block lg:overflow-visible lg:border-t lg:border-b-0 lg:px-0',
  )
  return (
    <aside aria-label="Süzgeç">
      {hrefFor ? (
        <nav aria-label={label} className={box}>
          {tabs.map((t) => (
            <Link
              key={t.slug}
              to={hrefFor(t.slug)}
              preventScrollReset
              aria-current={value === t.slug ? 'page' : undefined}
              className={TAB_ITEM}
            >
              {body(t)}
            </Link>
          ))}
        </nav>
      ) : (
        <div role="group" aria-label={label} className={box}>
          {tabs.map((t) => (
            <button key={t.slug} type="button" aria-pressed={value === t.slug} onClick={() => onChange?.(t.slug)} className={TAB_ITEM}>
              {body(t)}
            </button>
          ))}
        </div>
      )}
    </aside>
  )
}

export function LoadError({ what, onRetry, busy }: { what: string; onRetry: () => void; busy: boolean }) {
  return (
    <div
      role="alert"
      className="mt-2 flex flex-wrap items-center gap-3 rounded-md bg-destructive-soft px-4 py-3.5 text-destructive-strong ring-1 ring-destructive/20"
    >
      <TriangleAlertIcon className="size-5 shrink-0 text-destructive" aria-hidden />
      <p className="min-w-0 flex-1">
        <b className="font-semibold">{what} yüklenemedi.</b> Bağlantınızı kontrol edip yeniden deneyin.
      </p>
      <Button variant="outline" onClick={onRetry} disabled={busy}>
        Yeniden dene
      </Button>
    </div>
  )
}

/** Boş ekran: küçük çizim + tek başlık + tek düğme */
export function EmptyState({ title, action, to }: { title: string; action: string; to: string }) {
  return (
    <div className="flex flex-col items-center px-4 pt-14 pb-20 text-center">
      <svg width="150" height="120" viewBox="0 0 150 120" fill="none" aria-hidden>
        <rect x="30" y="34" width="90" height="70" rx="8" className="fill-accent stroke-primary" strokeWidth="2" />
        <path d="M52 34v-6a23 23 0 0 1 46 0v6" className="stroke-primary" strokeWidth="2" strokeLinecap="round" />
        <path d="M58 66h34M58 80h22" stroke="#61BDB3" strokeWidth="4" strokeLinecap="round" />
      </svg>
      <h2 className="mt-5.5 mb-4.5 max-w-full text-[1.375rem] break-words font-semibold tracking-[-0.02em]">{title}</h2>
      <Link
        to={to}
        className="flex h-11 items-center rounded-full bg-foreground px-6 text-[0.94rem] font-semibold text-background hover:bg-primary"
      >
        {action}
      </Link>
    </div>
  )
}

export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.ceil(total / pageSize)
  if (pages <= 1) return null
  return (
    <nav aria-label="Sayfalar" className="mt-6 flex items-center justify-center gap-3 text-sm">
      <Button variant="outline" className="rounded-full" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Önceki
      </Button>
      <span className="text-muted-foreground tabular-nums">
        {page} / {pages}
      </span>
      <Button variant="outline" className="rounded-full" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Sonraki
      </Button>
    </nav>
  )
}
