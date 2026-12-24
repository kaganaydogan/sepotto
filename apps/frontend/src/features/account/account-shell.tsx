import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { CircleAlertIcon } from 'lucide-react'
import { useMenuBand } from '@/app/layouts/menu-band'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/lib/document-title'
import { cn } from '@/lib/utils'
import './account.css'

/*
 * Karar #91 · Hesabım'ın ortak iskeleti: vitrin bandı (yol, başlık, bölüm sekmeleri) ve gövde. Hesabım'ın kendisi bandı büyük çizer
 * (`AccountBand` + kendi içeriği); alt sayfalar `AccountPage` kullanır. Siparişlerim / Satışlarım / İlanlarım da aynı bandı kullanır
 * (`components/list-page.tsx` › PageHead).
 */

export const ACCOUNT_SECTIONS = [
  { to: '/hesabim/bilgiler', label: 'Kişisel bilgiler' },
  { to: '/hesabim/guvenlik', label: 'Giriş ve güvenlik' },
  { to: '/hesabim/adresler', label: 'Adreslerim' },
  { to: '/hesabim/bildirimler', label: 'Bildirimler' },
  { to: '/hesabim/verilerim', label: 'Verilerim ve hesabım' },
  null,
  { to: '/hesabim/degerlendirmeler', label: 'Değerlendirmelerim' },
  { to: '/hesabim/sorular', label: 'Sorularım' },
  { to: '/hesabim/engellenenler', label: 'Engellediklerim' },
] as const

/** Bandın kendisi: kenardan kenara, üst menü kapsülü üstünde beyaz durur */
export function AccountBand({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLElement>(null)
  useMenuBand(ref)
  return (
    <section ref={ref} aria-label={label} className="account-band">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">{children}</div>
    </section>
  )
}

export function AccountCrumbs({ children }: { children?: ReactNode }) {
  return (
    <nav aria-label="Konum" className="text-[0.875rem] text-foreground/75">
      <ol className="flex flex-wrap items-center gap-2">
        {children ? (
          <>
            <li>
              <Link to="/hesabim" className="font-medium text-foreground hover:underline">
                Hesabım
              </Link>
            </li>
            <li aria-hidden>›</li>
            <li aria-current="page">{children}</li>
          </>
        ) : (
          <li>
            <Link to="/" className="hover:text-foreground hover:underline">
              Ana sayfa
            </Link>
          </li>
        )}
      </ol>
    </nav>
  )
}

/** Sekme kapsülünün son yeri: sayfa değişince yeni kapsül oradan kayarak gelir (sayfalar ayrı bileşen, konum bellekte tutulur) */
let lastPill: { x: number; w: number } | null = null

function SectionTabs({ counts }: { counts?: Partial<Record<string, number>> }) {
  const nav = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  // Kaymanın başlangıcı ilk çizimde alınır: etki iki kez çalışırsa (geliştirmede StrictMode) ikinci tur yeni yeri başlangıç sanmasın
  const from = useRef(lastPill)

  useLayoutEffect(() => {
    const box = nav.current
    const p = pill.current
    const current = box?.querySelector<HTMLElement>('[aria-current=page]')
    if (!box || !p || !current) return
    const place = (animate: boolean) => {
      const x = current.offsetLeft
      const w = current.offsetWidth
      if (!animate) p.style.transition = 'none'
      p.style.transform = `translateX(${x}px)`
      p.style.width = `${w}px`
      if (!animate) {
        void p.offsetWidth
        p.style.transition = ''
      }
      lastPill = { x, w }
    }
    const start = from.current
    if (start) {
      p.style.transition = 'none'
      p.style.transform = `translateX(${start.x}px)`
      p.style.width = `${start.w}px`
      void p.offsetWidth
      p.style.transition = ''
    }
    place(Boolean(start))
    current.scrollIntoView({ block: 'nearest', inline: 'center' })
    // Yazı tipi geç yüklenirse genişlik değişir: yeniden ölç. Yüklüyse ölçme: hemen çözülen söz kaymayı keserdi.
    if (document.fonts && document.fonts.status !== 'loaded') void document.fonts.ready.then(() => place(false))
    const onResize = () => place(false)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return (
    <div
      ref={nav}
      className="account-tabs -mx-4 mt-6 flex gap-1.5 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0"
      role="navigation"
      aria-label="Hesabım bölümleri"
    >
      <span ref={pill} aria-hidden className="account-tab-pill" />
      {ACCOUNT_SECTIONS.map((s, i) =>
        s ? (
          <NavLink
            key={s.to}
            to={s.to}
            viewTransition
            className={({ isActive }) =>
              cn(
                'relative z-[1] flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[0.92rem] whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                isActive ? 'font-semibold text-foreground' : 'text-foreground/75 hover:bg-card/60 hover:text-foreground',
              )
            }
          >
            {s.label}
            {counts?.[s.to] ? <span className="text-[0.82rem] font-semibold text-primary tabular-nums">{counts[s.to]}</span> : null}
          </NavLink>
        ) : (
          <span key={`sep-${i}`} aria-hidden className="my-2 w-px shrink-0 bg-foreground/15" />
        ),
      )}
    </div>
  )
}

/** Alt sayfa: ince bant (yol, başlık, sekmeler) + gövde. `aside` verilirse geniş ekranda sağ sütun. */
export function AccountPage({
  title,
  sub,
  aside,
  counts,
  children,
}: {
  title: string
  sub?: ReactNode
  aside?: ReactNode
  counts?: Partial<Record<string, number>>
  children: ReactNode
}) {
  useDocumentTitle(title)
  return (
    <>
      <AccountBand label="Hesabım başlığı">
        <div className="pt-6 sm:pt-8">
          <AccountCrumbs>{title}</AccountCrumbs>
          <h1
            tabIndex={-1}
            className="mt-2 text-[1.85rem] leading-[1.1] font-bold tracking-[-0.04em] break-words outline-none [view-transition-name:account-title] sm:text-[2.4rem]"
          >
            {title}
          </h1>
          {sub && <p className="mt-1.5 text-[0.95rem] text-foreground/80">{sub}</p>}
          <SectionTabs counts={counts} />
        </div>
      </AccountBand>
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-16 sm:px-6 sm:pt-8">
        {aside ? (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
            <div className="account-rise grid min-w-0 gap-6">{children}</div>
            <aside className="account-rise grid min-w-0 gap-6">{aside}</aside>
          </div>
        ) : (
          <div className="account-rise grid min-w-0 gap-6">{children}</div>
        )}
      </div>
    </>
  )
}

/** Beyaz kart (Satışlarım'daki kutu dili) */
export function Panel({
  title,
  tools,
  pad,
  className,
  children,
}: {
  title?: ReactNode
  tools?: ReactNode
  pad?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <section
      className={cn('min-w-0 rounded-2xl border bg-card', pad ? 'px-5 py-5 sm:px-7 sm:py-6' : 'px-5 pt-1.5 pb-1.5 sm:px-7', className)}
    >
      {title && (
        <div className={cn('flex flex-wrap items-baseline gap-x-3 gap-y-1', !pad && 'pt-4 sm:pt-5')}>
          <h2 className="text-[1.18rem] font-semibold tracking-[-0.02em]">{title}</h2>
          {tools && <div className="ml-auto flex items-center gap-4">{tools}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

/** Ayar satırı: etiket, değer, sağda altı çizili bağlantı */
export function Row({
  label,
  value,
  action,
  children,
  className,
}: {
  label: ReactNode
  value?: ReactNode
  action?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <li className={cn('flex items-start gap-5 border-b py-5 last:border-b-0', className)}>
      <div className="min-w-0 flex-1">
        <div className="text-[0.97rem] font-medium">{label}</div>
        {value !== undefined && <div className="mt-1 text-[0.94rem] break-words text-muted-foreground">{value}</div>}
        {children}
      </div>
      {action}
    </li>
  )
}

export const LINK =
  'shrink-0 rounded-sm text-[0.94rem] font-semibold whitespace-nowrap text-foreground underline decoration-foreground/35 underline-offset-[3px] outline-none hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40 disabled:no-underline'
export const LINK_RED = cn(LINK, 'text-destructive-strong decoration-destructive/40')

/** Yükleniyor iskeleti ve hata kutusu (her ekranda: yükleniyor, boş, hata) */
export function Skeleton({ rows = 3, height = 'h-24' }: { rows?: number; height?: string }) {
  return (
    <div role="status" aria-label="Yükleniyor" className="grid gap-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={cn('animate-pulse rounded-2xl bg-card ring-1 ring-border', height)} />
      ))}
    </div>
  )
}

export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-4 rounded-2xl border bg-card px-6 py-12 text-center">
      <CircleAlertIcon className="size-8 text-destructive" aria-hidden />
      <p className="max-w-md text-[0.95rem] text-foreground/85">{message}</p>
      <Button variant="outline" className="h-10 rounded-full px-5" onClick={onRetry}>
        Tekrar dene
      </Button>
    </div>
  )
}
