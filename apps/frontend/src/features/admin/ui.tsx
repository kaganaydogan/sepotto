import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { ITEM_CONDITION_LABELS, type ItemCondition } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { formatRelative } from '@/features/admin-users/format'

/*
 * Karar #93 · yönetim panelinin ortak dili: sitenin parçaları ve
 * renkleri, renkli zemin şeridi yok. Özet şeridi, durum etiketi, siteye açılan bağlantı (↗), ürün durumu etiketi ve sayarak gelen sayı.
 */

// ───────────────────────── Durum etiketi ─────────────────────────

export type Tone = 'info' | 'primary' | 'success' | 'warning' | 'danger' | 'muted'

const TONE: Record<Tone, string> = {
  info: 'bg-info-soft text-info-strong',
  primary: 'bg-accent text-primary',
  success: 'bg-success-soft text-success-strong',
  warning: 'bg-warning-soft text-warning-strong',
  danger: 'bg-destructive-soft text-destructive-strong',
  muted: 'bg-muted text-muted-foreground',
}

/** Renkli durum etiketi: "● Yayında". Renk değişince yumuşakça geçer (ör. iptal edilince). */
export function Pill({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'admin-pill-tag inline-flex h-5.5 items-center gap-1.5 rounded-full px-2 text-xs font-semibold whitespace-nowrap',
        TONE[tone],
        className,
      )}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current opacity-90" />
      {children}
    </span>
  )
}

/** Dikkat işareti: "3 gün gecikti", "İtiraz açık" */
export function Flag({ tone, children, className }: { tone: 'danger' | 'warning'; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-[5px] px-1.5 py-0.5 text-[0.75rem] leading-none font-bold whitespace-nowrap',
        tone === 'danger' ? 'bg-destructive-soft text-destructive-strong' : 'bg-warning-soft text-warning-strong',
        className,
      )}
    >
      {children}
    </span>
  )
}

/** Ürün durumu, sitedeki gibi: "Sıfır" / "İkinci el" */
export function CondTag({ condition, className }: { condition: ItemCondition | null; className?: string }) {
  if (!condition) return null
  return (
    <span
      className={cn(
        'inline-block rounded-[4px] px-1.5 py-px text-[0.6875rem] leading-4 font-semibold',
        condition === 'USED'
          ? 'bg-[oklch(0.95_0.02_85)] text-[oklch(0.45_0.06_80)] dark:bg-warning-soft dark:text-warning-strong'
          : 'bg-muted text-foreground/80',
        className,
      )}
    >
      {ITEM_CONDITION_LABELS[condition]}
    </span>
  )
}

// ───────────────────────── Siteye açılan bağlantı ─────────────────────────

/**
 * Sitedeki karşılığına yeni sekmede açılan bağlantı (ilan, satıcı sayfası, kategori): yanında küçük ↗, üzerine gelince kayar.
 * Yönetim içi bağlantılar normal `Link`tir.
 */
export function SiteLink({
  to,
  children,
  className,
  title,
}: {
  to: string
  children: React.ReactNode
  className?: string
  title?: string
}) {
  return (
    <a
      href={to}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      onClick={(e) => e.stopPropagation()}
      className={cn('admin-ext rounded-sm hover:text-primary hover:underline hover:underline-offset-2', className)}
    >
      {children}
      <span className="sr-only"> (sitede, yeni sekmede açılır)</span>
    </a>
  )
}

// ───────────────────────── Sayarak gelen sayı ─────────────────────────

/**
 * Sayı ilk görünüşte 0'dan, sonra değiştikçe eski değerden yenisine sayar (0,6 sn, yavaşlayarak). Değişince kısa bir vurgu alır.
 * Ekran okuyucu yalnız son değeri okur.
 */
export function CountUp({
  value,
  format = (n) => n.toLocaleString('tr-TR'),
  className,
  highlight = true,
}: {
  value: number
  format?: (n: number) => string
  className?: string
  /** Değişince sarımsı vurgu: canlı veride açık, kullanıcının kendi seçimiyle değişen sayıda kapalı (Raporlar) */
  highlight?: boolean
}) {
  const [shown, setShown] = useState(0)
  const [flash, setFlash] = useState(false)
  // Ekrandaki değer (animasyon yarıda kesilirse oradan devam eder) ve önceki hedef (değişince vurgu)
  const shownRef = useRef(0)
  const prevTarget = useRef<number | null>(null)

  useEffect(() => {
    const isUpdate = prevTarget.current !== null && prevTarget.current !== value
    prevTarget.current = value
    let flashTimer: ReturnType<typeof setTimeout> | undefined
    if (isUpdate) {
      setFlash(true)
      flashTimer = setTimeout(() => setFlash(false), 700)
    }
    const start = shownRef.current
    if (start === value) return () => clearTimeout(flashTimer)
    // "Hareketi azalt" açıksa sayı sayılmadan son değeriyle görünür
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shownRef.current = value
      setShown(value)
      return () => clearTimeout(flashTimer)
    }
    const t0 = performance.now()
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 600)
      const n = Math.round(start + (value - start) * (1 - Math.pow(1 - k, 3)))
      shownRef.current = n
      setShown(n)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(flashTimer)
    }
  }, [value])

  return (
    <span className={cn('tabular-nums', flash && highlight && 'admin-flash', className)}>
      <span aria-hidden>{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  )
}

// ───────────────────────── Özet şeridi ─────────────────────────

export interface KpiItem {
  key: string
  label: string
  /** Sayı (sayarak gelir) ya da hazır yazı ("4,6") */
  value: number | string
  /** Sayının yanındaki birim: "sipariş" */
  unit?: string
  note?: React.ReactNode
  tone?: 'danger' | 'warning'
  /** Tıklanınca süzülmüş liste */
  to?: string
  active?: boolean
}

/** Tek kutuda bölmeli özet sayılar: her bölme bir süzgeç ya da bilgi. */
export function KpiStrip({ items, className, label = 'Özet' }: { items: KpiItem[]; className?: string; label?: string }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'admin-kpis grid overflow-hidden rounded-xl border bg-card',
        'grid-cols-2 sm:grid-cols-3',
        items.length >= 5 ? 'xl:grid-cols-5' : items.length === 4 ? 'lg:grid-cols-4' : '',
        className,
      )}
    >
      {items.map((k) => {
        const body = (
          <>
            <span className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-muted-foreground">
              {k.tone && <i aria-hidden className={cn('size-1.75 rounded-full', k.tone === 'danger' ? 'bg-destructive' : 'bg-warning')} />}
              {k.label}
            </span>
            <strong
              className={cn(
                'mt-0.5 block text-2xl font-bold tracking-[-0.035em] text-brand-deep dark:text-foreground',
                // Sayıda yalnız 0'dan büyükse; yazı değerde (yüzde, puan) ton verildiyse her zaman
                k.tone === 'danger' &&
                  (typeof k.value !== 'number' || k.value > 0) &&
                  'text-destructive-strong dark:text-destructive-strong',
                k.tone === 'warning' && (typeof k.value !== 'number' || k.value > 0) && 'text-warning-strong dark:text-warning-strong',
              )}
            >
              {typeof k.value === 'number' ? <CountUp value={k.value} /> : k.value}
              {k.unit && <span className="ml-1">{k.unit}</span>}
            </strong>
            {k.note && <span className="mt-px block truncate text-xs text-muted-foreground">{k.note}</span>}
          </>
        )
        const cls = cn(
          'admin-kpi relative block min-w-0 px-4 py-3 text-left transition-colors',
          k.to && 'hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:outline-none',
          k.active && 'bg-muted/50 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary',
        )
        return k.to ? (
          <Link key={k.key} to={k.to} aria-current={k.active ? 'true' : undefined} className={cls}>
            {body}
          </Link>
        ) : (
          <div key={k.key} className={cls}>
            {body}
          </div>
        )
      })}
    </div>
  )
}

// ───────────────────────── Kart ─────────────────────────

/** Yönetim kartı: başlık şeridi + içerik. `aside`: sağda kısa bilgi ya da bağlantı. */
export function Card({
  title,
  icon: Icon,
  aside,
  badge,
  className,
  children,
  ...rest
}: {
  title: React.ReactNode
  icon?: React.ComponentType<{ className?: string }>
  aside?: React.ReactNode
  badge?: React.ReactNode
  className?: string
  children: React.ReactNode
} & Omit<React.ComponentProps<'section'>, 'title'>) {
  return (
    <section className={cn('min-w-0 overflow-hidden admin-box', className)} {...rest}>
      <header className="flex min-h-12 flex-wrap items-center gap-x-2.5 gap-y-1 border-b px-4 py-2.5">
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
        <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
        {badge}
        {aside && <div className="ml-auto flex items-center gap-2 text-[0.8125rem] text-muted-foreground">{aside}</div>}
      </header>
      {children}
    </section>
  )
}

// ───────────────────────── Sitedeki hâli ─────────────────────────

/**
 * Karar #93 · sitenin kendi parçasını yönetimde göstermek ("Alıcının ekranı", "Sitede nasıl görünecek"): basılamaz (inert). Sitenin
 * düzeni ekran genişliğine baktığı için geniş ekranda parça sitedeki genişlikte (`width`) çizilir ve kutuya sığacak kadar orantılı
 * küçültülür; dar ekranda site de telefon düzenindedir, olduğu gibi gösterilir. `address`: üstte tarayıcı çubuğu gibi adres.
 */
export function SiteFrame({
  caption,
  address,
  width = 980,
  children,
}: {
  caption: React.ReactNode
  address?: string
  width?: number
  children: React.ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setScale(window.matchMedia('(min-width: 64rem)').matches ? Math.min(1, el.clientWidth / width) : 0)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [width])
  return (
    <div className="admin-zoom bg-muted/50 p-3">
      <p className="mb-2.5 px-1 text-xs text-muted-foreground">{caption}</p>
      <div ref={box} className="overflow-hidden rounded-[0.625rem] border bg-card shadow-sm">
        {address && (
          <div aria-hidden className="flex h-7 items-center gap-1.5 border-b bg-muted/60 px-3">
            <i className="size-2 rounded-full bg-border" />
            <i className="size-2 rounded-full bg-border" />
            <i className="size-2 rounded-full bg-border" />
            <span className="ml-2.5 rounded-full bg-card px-2.5 text-[0.6875rem] leading-4.5 text-muted-foreground">{address}</span>
          </div>
        )}
        <div inert style={scale ? { width, zoom: scale } : undefined}>
          {children}
        </div>
      </div>
    </div>
  )
}

// ───────────────────────── Canlı göreli zaman ─────────────────────────

/** Bütün "… önce" yazıları için tek dakika saati (abone yoksa durur) */
let minute = Date.now()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null
function subscribe(fn: () => void) {
  listeners.add(fn)
  timer ??= setInterval(() => {
    minute = Date.now()
    listeners.forEach((l) => l())
  }, 60_000)
  return () => {
    listeners.delete(fn)
    if (listeners.size === 0 && timer) {
      clearInterval(timer)
      timer = null
    }
  }
}

/** Karar #93 · "12 dk önce": sayfa açık kaldıkça dakikada bir güncellenir */
export function Ago({ iso }: { iso: string }) {
  const now = useSyncExternalStore(subscribe, () => minute)
  return <>{formatRelative(iso, Math.max(now, Date.now()))}</>
}
