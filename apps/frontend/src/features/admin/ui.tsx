import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { createPortal } from 'react-dom'
import { MonitorIcon, SmartphoneIcon } from 'lucide-react'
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

/** Renkli durum etiketi: "Yayında". Renk değişince yumuşakça geçer (ör. iptal edilince). */
export function Pill({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'admin-pill-tag inline-flex h-5.5 items-center rounded-[5px] px-2 text-xs font-semibold whitespace-nowrap',
        TONE[tone],
        className,
      )}
    >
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

/** Bitişik özet sayılar (karar #105): her bölme bir süzgeç ya da bilgi. Ton yalnız sayı 0'dan büyükken (yazı değerde her zaman). */
export function KpiStrip({ items, label = 'Özet' }: { items: KpiItem[]; label?: string }) {
  return (
    <div role="group" aria-label={label} className="dk-kpis">
      {items.map((k) => {
        const body = (
          <>
            <span>{k.label}</span>
            <strong data-tone={typeof k.value !== 'number' || k.value > 0 ? k.tone : undefined}>
              {typeof k.value === 'number' ? <CountUp value={k.value} /> : k.value}
              {k.unit && <small>{k.unit}</small>}
            </strong>
            <small>{k.note ?? '\u00a0'}</small>
          </>
        )
        return k.to ? (
          <Link key={k.key} to={k.to} aria-current={k.active ? 'true' : undefined}>
            {body}
          </Link>
        ) : (
          <div key={k.key}>{body}</div>
        )
      })}
    </div>
  )
}

// ───────────────────────── Kart ─────────────────────────

// ───────────────────────── Sitedeki hâli ─────────────────────────

/**
 * Karar #93 · sitenin kendi parçasını yönetimde göstermek ("Alıcının ekranı", "Sitede nasıl görünecek"): basılamaz (inert). Sitenin
 * düzeni ekran genişliğine baktığı için geniş ekranda parça sitedeki genişlikte (`width`) çizilir ve kutuya sığacak kadar orantılı
 * küçültülür; dar ekranda site de telefon düzenindedir, olduğu gibi gösterilir. `address`: üstte tarayıcı çubuğu gibi adres.
 * `phones`: geniş ekranda "Bilgisayar / Telefon" düğmeleri çıkar.
 */
export function SiteFrame({
  caption,
  address,
  width = 980,
  phones = false,
  children,
}: {
  caption: React.ReactNode
  address?: string
  width?: number
  phones?: boolean
  children: React.ReactNode
}) {
  const [phone, setPhone] = useState(false)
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
      <div className="mb-2.5 flex items-center gap-3 px-1">
        <p className="flex-1 text-xs text-muted-foreground">{caption}</p>
        {phones && scale > 0 && (
          <div className="dk-seg" role="group" aria-label="Ekran">
            <button type="button" aria-pressed={!phone} onClick={() => setPhone(false)}>
              <MonitorIcon className="size-3.5" aria-hidden />
              Bilgisayar
            </button>
            <button type="button" aria-pressed={phone} onClick={() => setPhone(true)}>
              <SmartphoneIcon className="size-3.5" aria-hidden />
              Telefon
            </button>
          </div>
        )}
      </div>
      <div
        ref={box}
        className="mx-auto overflow-hidden rounded-[0.625rem] border bg-card shadow-sm transition-[max-width] duration-300 ease-out"
        style={{ maxWidth: phone && scale > 0 ? PHONE_WIDTH + 2 : '100%' }}
      >
        {address && (
          <div aria-hidden className="flex h-7 items-center gap-1.5 border-b bg-muted/60 px-3">
            <i className="size-2 rounded-full bg-border" />
            <i className="size-2 rounded-full bg-border" />
            <i className="size-2 rounded-full bg-border" />
            <span className="ml-2.5 rounded-full bg-card px-2.5 text-[0.6875rem] leading-4.5 text-muted-foreground">{address}</span>
          </div>
        )}
        {phone && scale > 0 ? (
          <PhoneScreen>{children}</PhoneScreen>
        ) : (
          <div inert style={scale ? { width, zoom: scale } : undefined}>
            {children}
          </div>
        )}
      </div>
    </div>
  )
}

const PHONE_WIDTH = 390

/**
 * Sitenin telefon düzeni ekran genişliğine bağlıdır; geniş ekranda görmek için içerik 390 px'lik bir çerçevenin içine çizilir (aynı
 * React ağacı, sitenin kendi stilleriyle). Dışarıdan adres açılmaz; içindekilere basılamaz.
 */
function PhoneScreen({ children }: { children: React.ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [body, setBody] = useState<HTMLElement | null>(null)
  const [height, setHeight] = useState(640)
  // Bazı tarayıcılar boş çerçevenin belgesini yüklenince yeniler: içerik yeni belgeye kurulur
  const [loads, setLoads] = useState(0)
  useEffect(() => {
    const doc = frame.current?.contentDocument
    if (!doc) return
    // Tema çerçeve açıkken değişirse içi de değişir
    const theme = () => (doc.documentElement.className = document.documentElement.className)
    theme()
    const mo = new MutationObserver(theme)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    doc.documentElement.lang = 'tr'
    doc.head.replaceChildren(...[...document.head.querySelectorAll('style, link[rel=stylesheet]')].map((n) => doc.importNode(n, true)))
    const root = doc.createElement('div')
    root.inert = true
    doc.body.replaceChildren(root)
    doc.body.style.overflow = 'hidden'
    const ro = new ResizeObserver(() => setHeight(Math.ceil(root.getBoundingClientRect().height)))
    ro.observe(root)
    setBody(root)
    return () => {
      ro.disconnect()
      mo.disconnect()
    }
  }, [loads])
  return (
    <>
      <iframe
        ref={frame}
        title="Telefonda görünümü"
        tabIndex={-1}
        className="block border-0"
        style={{ width: PHONE_WIDTH, height }}
        onLoad={() => {
          if (body && body.ownerDocument !== frame.current?.contentDocument) setLoads((n) => n + 1)
        }}
      />
      {body && createPortal(children, body)}
    </>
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

/** Klavye tuşu */
export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded border border-b-2 bg-card px-1 font-sans text-[0.6875rem] font-semibold text-muted-foreground">
      {children}
    </kbd>
  )
}
