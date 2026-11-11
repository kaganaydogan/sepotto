import { Fragment } from 'react'
import { Link } from 'react-router'
import { ChevronLeftIcon, ChevronRightIcon, CircleAlertIcon } from 'lucide-react'
import { USER_STATUS_LABELS, type UserStatus } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** Kullanıcı yönetimi ekranlarının ortak küçük parçaları. */

const STATUS_STYLES: Record<UserStatus, { badge: string; dot: string }> = {
  PENDING: { badge: 'bg-amber-50 text-amber-800 ring-amber-600/20', dot: 'bg-amber-500' },
  ACTIVE: { badge: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20', dot: 'bg-emerald-500' },
  SUSPENDED: { badge: 'bg-red-50 text-red-800 ring-red-600/20', dot: 'bg-red-500' },
  REJECTED: { badge: 'bg-slate-100 text-slate-700 ring-slate-500/20', dot: 'bg-slate-400' },
}

export function UserStatusBadge({ status, className }: { status: UserStatus; className?: string }) {
  const s = STATUS_STYLES[status]
  return (
    <span
      className={cn(
        'inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        s.badge,
        className,
      )}
    >
      <span className={cn('size-1.5 rounded-full', s.dot)} aria-hidden />
      {USER_STATUS_LABELS[status]}
    </span>
  )
}

/** Konum yolu: Yönetim › Kullanıcılar › Ayşe Yılmaz. Sonuncusu bulunulan sayfa (bağlantısız). */
export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Konum">
      <ol className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        {items.map((item, i) => (
          <Fragment key={i}>
            {i > 0 && (
              <li aria-hidden>
                <ChevronRightIcon className="size-3.5" />
              </li>
            )}
            <li className="min-w-0">
              {item.to ? (
                <Link to={item.to} className="transition-colors hover:text-foreground">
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
}

/** Sayfa başlığı + açıklama + sağda isteğe bağlı düğmeler. */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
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
    <nav
      aria-label="Sayfalar"
      className={cn('flex flex-wrap items-center justify-between gap-3 text-sm', className)}
    >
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

function PageLink({
  to,
  disabled,
  label,
  children,
}: {
  to: string
  disabled: boolean
  label: string
  children: React.ReactNode
}) {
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

/** Boş liste / bulunamadı durumu: simge + başlık + açıklama + isteğe bağlı eylem. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  description?: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  )
}
