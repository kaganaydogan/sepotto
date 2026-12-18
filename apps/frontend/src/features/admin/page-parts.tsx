import { Fragment } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { ChevronLeftIcon, ChevronRightIcon, CircleAlertIcon, RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatTime } from '@/features/admin-users/format'
import { useCrumbSlot } from './chrome'

/** Yönetim ekranlarının ortak parçaları: konum yolu, sayfa başlığı, sayfalama, hata ve boş durum. */

/**
 * Konum yolu: Yönetim / Kullanıcılar / Ayşe Yılmaz. Sonuncusu bulunulan sayfa (bağlantısız).
 * Yönetim iskeletinde üst çubuğa taşınır (karar #78); orada dar ekranda yer yoksa sayfanın başında bir üst sayfaya
 * "‹ Kullanıcılar" geri bağlantısı görünür (yalnız alt sayfalarda: üst sayfaların yolu yan menüdedir).
 */
export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  const slot = useCrumbSlot()
  const trail = (
    <nav aria-label="Konum" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        {items.map((item, i) => (
          <Fragment key={i}>
            {i > 0 && (
              <li aria-hidden className="text-muted-foreground/70">
                /
              </li>
            )}
            <li className={cn('min-w-0', i < items.length - 1 && 'shrink-0')}>
              {item.to ? (
                <Link to={item.to} className="rounded-sm transition-colors hover:text-foreground hover:underline hover:underline-offset-3">
                  {item.label}
                </Link>
              ) : (
                <span aria-current="page" className="block truncate font-medium text-foreground">
                  {item.label}
                </span>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  )
  if (!slot) return trail
  const parent = items.length > 2 ? items.findLast((item) => item.to) : undefined
  return (
    <>
      {createPortal(trail, slot)}
      {parent?.to && (
        <Link
          to={parent.to}
          className="-ml-1 inline-flex items-center gap-1 rounded-sm px-1 text-sm text-muted-foreground transition-colors hover:text-foreground md:hidden"
        >
          <ChevronLeftIcon className="size-4" aria-hidden />
          {parent.label}
        </Link>
      )}
    </>
  )
}

/**
 * Sayfa başlığı (karar #93): sitenin büyük, sıkı, koyu petrol başlığı + kısa durum satırı + sağda isteğe bağlı düğmeler.
 * `description` düz yazı ya da parçalı içerik (ör. "4 ilan bekliyor · en eskisi 17 gün").
 */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 space-y-1">
        <h1 className="text-[1.75rem] leading-[1.08] font-bold tracking-[-0.04em] break-words text-brand-deep dark:text-foreground">
          {title}
        </h1>
        {description && <div className="text-[0.84rem] text-foreground/75">{description}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

/**
 * Önceki / Sonraki sayfa bağlantıları. Sayfa numarası URL'de durur (`?sayfa=2`),
 * böylece geri tuşu ve bağlantı paylaşımı doğru çalışır.
 */
export function Pager({
  page,
  pageSize,
  total,
  hrefFor,
  className,
}: {
  page: number
  pageSize: number
  total: number
  hrefFor: (page: number) => string
  className?: string
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)

  return (
    <nav aria-label="Sayfalar" className={cn('flex flex-wrap items-center justify-between gap-3 text-sm', className)}>
      <p className="text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">
          {from}–{to}
        </span>{' '}
        / <span className="tabular-nums">{total}</span> kayıt
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground tabular-nums">
            Sayfa {page}/{pages}
          </span>
          <PageLink to={hrefFor(page - 1)} disabled={page <= 1} label="Önceki sayfa">
            <ChevronLeftIcon />
          </PageLink>
          <PageLink to={hrefFor(page + 1)} disabled={page >= pages} label="Sonraki sayfa">
            <ChevronRightIcon />
          </PageLink>
        </div>
      )}
    </nav>
  )
}

function PageLink({ to, disabled, label, children }: { to: string; disabled: boolean; label: string; children: React.ReactNode }) {
  if (disabled) {
    return (
      <Button variant="outline" size="icon" disabled aria-label={label}>
        {children}
      </Button>
    )
  }
  return (
    <Button asChild variant="outline" size="icon">
      <Link to={to} aria-label={label}>
        {children}
      </Link>
    </Button>
  )
}

/** Yükleme hatası: mesaj + yeniden dene. */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="flex size-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <CircleAlertIcon className="size-5" aria-hidden />
      </span>
      <div className="space-y-1">
        <p className="font-medium">Veriler yüklenemedi</p>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Tekrar dene
      </Button>
    </div>
  )
}

/** Boş ekran (karar #93, sitenin boş ekran dili): büyük yumuşak daire içinde çizgi simge + tek başlık + varsa tek düğme. */
export function EmptyState({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  title: string
  children?: React.ReactNode
}) {
  return (
    <div className="admin-rise flex flex-col items-center gap-4 px-6 py-14 text-center">
      <span aria-hidden className="grid size-18 place-items-center rounded-full bg-accent">
        <Icon className="size-8 text-primary" strokeWidth={1.4} />
      </span>
      <p className="text-[1.05rem] font-semibold tracking-[-0.01em]">{title}</p>
      {children}
    </div>
  )
}

/**
 * Yönetim bölümü (karar #75, #78, #80): gri zeminde beyaz kutu, hafif gölge, 10 px köşe (`admin-box`); başlık + sayı + kısa açıklama, sağda tek eylem.
 * `count` bekleyen iş sayısıdır (petrol); `quietCount` bilgi amaçlıdır (gri), iş beklemediğini gösterir.
 */
export function Panel({
  title,
  count,
  quietCount = false,
  hint,
  action,
  footer,
  className,
  children,
  ...rest
}: {
  title: string
  count?: number
  quietCount?: boolean
  hint?: string
  action?: React.ReactNode
  footer?: React.ReactNode
  className?: string
  children: React.ReactNode
} & Omit<React.ComponentProps<'section'>, 'title'>) {
  return (
    <section className={cn('min-w-0 overflow-hidden admin-box', className)} {...rest}>
      <header className="flex min-h-12 items-center justify-between gap-3 border-b px-4 py-2.5">
        {/* Başlığın adı yalnız başlık + sayı (ekran okuyucu "Onay bekleyen ilanlar 3" okur); açıklama başlığın dışında */}
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h2 className="flex items-baseline gap-x-2 text-[0.9375rem] font-semibold">
            {title}
            {count !== undefined && count > 0 && (
              <span className={cn('tabular-nums', quietCount ? 'text-muted-foreground' : 'text-primary')}>{count}</span>
            )}
          </h2>
          {hint && <span className="hidden text-xs text-muted-foreground sm:inline">{hint}</span>}
        </div>
        {action}
      </header>
      {children}
      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t px-4 py-2.5 text-sm text-muted-foreground">
          {footer}
        </div>
      )}
    </section>
  )
}

/** Bölümün sağ üstündeki / altındaki bağlantı: "Tümü ›" */
export function PanelLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex shrink-0 items-center gap-0.5 rounded-sm text-sm font-medium whitespace-nowrap text-primary hover:underline hover:underline-offset-3"
    >
      {children}
      <ChevronRightIcon className="size-4" aria-hidden />
    </Link>
  )
}

/**
 * Verinin tazeliği (Stripe'tan, karar #78): ne zaman güncellendiği hep görünür, elle yenilenebilir. Veri zaten 30 sn'de bir ve
 * sekmeye dönünce kendiliğinden yenilenir; bu satır bunu kullanıcıya söyler.
 */
export function Freshness({ updatedAt, refreshing, onRefresh }: { updatedAt: number; refreshing: boolean; onRefresh: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className="size-1.5 rounded-full bg-success" aria-hidden />
      <span>
        {refreshing ? 'Güncelleniyor…' : updatedAt ? `Güncellendi ${formatTime(new Date(updatedAt).toISOString())}` : 'Yükleniyor…'}
      </span>
      <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-primary" onClick={onRefresh} disabled={refreshing}>
        <RefreshCwIcon className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden />
        Yenile
      </Button>
    </p>
  )
}
