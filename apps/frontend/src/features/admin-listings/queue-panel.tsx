import { Link } from 'react-router'
import { CheckCircle2Icon, ChevronRightIcon, ImageIcon } from 'lucide-react'
import { formatPrice } from '@sepotto/shared'
import { LoadError, Panel, PanelLink } from '@/features/admin/page-parts'
import { formatDateTime } from '@/features/admin-users/format'
import { Button } from '@/components/ui/button'
import { WaitBadge } from './parts'
import { CondTag } from '@/features/admin/ui'
import { useMe } from '@/features/auth/use-me'
import { usePendingQueue } from './queries'

/** Panelde gösterilen bekleyen ilan sayısı. Tamamı İlanlar ekranında. */
const QUEUE_PREVIEW = 5

/**
 * Genel bakış: onay kuyruğunun başı (ilk gönderilen en üstte). Moderatör ve yönetici görür.
 * "İncelemeye başla" kuyruğun (kendi ilanı dışındaki) en eski ilanını açar; karardan sonra sıradaki ilana geçilir (karar #75).
 */
export function ListingQueuePanel() {
  const queue = usePendingQueue()
  const total = queue.data?.total ?? 0
  const items = queue.data?.items.slice(0, QUEUE_PREVIEW) ?? []
  // Kendi ilanına karar verilemez (sunucu 403 OWN_LISTING): "İncelemeye başla" başkasının en eski ilanını açar
  const { data: me } = useMe()
  const first = queue.data?.items.find((l) => l.owner.id !== me?.id)

  return (
    <Panel
      title="Onay bekleyen ilanlar"
      count={total}
      hint="hedef 1 iş günü"
      aria-label="Onay bekleyen ilanlar"
      action={
        first && (
          <Button asChild size="sm">
            <Link to={`/yonetim/ilanlar/${first.id}`}>
              İncelemeye başla <ChevronRightIcon aria-hidden />
            </Link>
          </Button>
        )
      }
      footer={
        items.length > 0 && (
          <>
            <span>{total > items.length ? `En eski ${items.length} ilan · toplam ${total}` : 'İlk gönderilen en üstte'}</span>
            <PanelLink to="/yonetim/ilanlar">Bütün kuyruk</PanelLink>
          </>
        )
      }
    >
      {queue.isPending ? (
        <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <span className="size-11 animate-pulse rounded-sm bg-muted" />
              <span className="h-3.5 w-48 animate-pulse rounded bg-muted" />
            </li>
          ))}
        </ul>
      ) : queue.isError ? (
        <LoadError message={queue.error.message} onRetry={() => void queue.refetch()} />
      ) : items.length === 0 ? (
        <p className="flex items-center gap-2.5 px-4 py-4 text-sm text-muted-foreground sm:px-5">
          <CheckCircle2Icon className="size-4 text-success" aria-hidden />
          Onay bekleyen ilan yok.
        </p>
      ) : (
        <ul className="divide-y">
          {items.map((l) => (
            <li key={l.id}>
              <Link
                to={`/yonetim/ilanlar/${l.id}`}
                className="admin-row group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] sm:px-5"
              >
                <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted ring-1 ring-border">
                  {l.coverThumbUrl ? (
                    <img src={l.coverThumbUrl} alt="" loading="lazy" className="size-full object-cover" />
                  ) : (
                    <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{l.title}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="truncate">
                      No {l.number} · {l.categoryPath ?? 'Kategorisiz'} · {l.owner.name}
                    </span>
                    <CondTag condition={l.condition} className="shrink-0" />
                  </span>
                  {l.owner.past.removed + l.owner.past.rejected > 0 && (
                    <span className="block truncate text-xs font-medium text-destructive-strong">{pastText(l.owner.past)}</span>
                  )}
                </span>
                <span className="hidden text-right font-semibold whitespace-nowrap tabular-nums sm:block">
                  {formatPrice(l.price, l.currency)}
                </span>
                <span className="hidden min-w-28 text-right sm:block">
                  <WaitBadge since={l.updatedAt} className="ml-auto" />
                  <span className="block text-xs text-muted-foreground tabular-nums">{formatDateTime(l.updatedAt)}</span>
                </span>
                <ChevronRightIcon
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/** Satıcının geçmişi (karar #75): tekrarlayan ihlal kuyrukta da görünsün */
function pastText(past: { rejected: number; removed: number }) {
  const parts = []
  if (past.removed) parts.push(`${past.removed} ilanı kaldırılmış`)
  if (past.rejected) parts.push(`${past.rejected} ilanı reddedilmiş`)
  return parts.join(', ')
}
