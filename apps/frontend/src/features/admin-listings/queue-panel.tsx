import { Link } from 'react-router'
import { ArrowRightIcon, CheckCircle2Icon, ChevronRightIcon, ImageIcon } from 'lucide-react'
import { formatPrice } from '@sepotto/shared'
import { EmptyState, LoadError } from '@/features/admin/page-parts'
import { WaitBadge } from './parts'
import { useAdminListings } from './queries'

/** Panelde gösterilen bekleyen ilan sayısı. Tamamı İlanlar ekranında. */
const QUEUE_PREVIEW = 5

/**
 * Yönetim paneli: onay kuyruğunun başı (ilk gönderilen en üstte). Moderatör ve yönetici görür.
 * Veri İlanlar ekranındaki "Onay bekleyen" sekmesiyle aynı uçtan gelir; sayılar birbirini tutar.
 */
export function ListingQueuePanel() {
  const queue = useAdminListings({ q: '', status: 'PENDING_REVIEW', page: 1 })
  const total = queue.data?.total ?? 0
  const items = queue.data?.items.slice(0, QUEUE_PREVIEW) ?? []

  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <h2 className="flex min-w-0 items-center gap-2 font-semibold">
          Onay bekleyen ilanlar
          {total > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-px text-xs font-semibold text-amber-800 tabular-nums">
              {total}
            </span>
          )}
        </h2>
        {total > 0 && (
          <Link
            to="/yonetim/ilanlar"
            className="flex shrink-0 items-center gap-1 text-sm font-medium whitespace-nowrap text-primary hover:underline"
          >
            Kuyruğa git <ArrowRightIcon className="size-3.5" aria-hidden />
          </Link>
        )}
      </header>

      {queue.isPending ? (
        <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="flex items-center gap-3 px-5 py-3.5">
              <span className="size-12 animate-pulse rounded-lg bg-muted" />
              <span className="h-3.5 w-48 animate-pulse rounded bg-muted" />
            </li>
          ))}
        </ul>
      ) : queue.isError ? (
        <LoadError message={queue.error.message} onRetry={() => void queue.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={CheckCircle2Icon}
          title="Onay bekleyen ilan yok"
          description="Üyeler ilan gönderdiğinde burada, ilk gelen en üstte sıralanır."
        />
      ) : (
        <>
          <ul className="divide-y">
            {items.map((l) => (
              <li key={l.id}>
                <Link
                  to={`/yonetim/ilanlar/${l.id}`}
                  className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:outline-none sm:px-5"
                >
                  <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted ring-1 ring-border">
                    {l.coverThumbUrl ? (
                      <img src={l.coverThumbUrl} alt="" loading="lazy" className="size-full object-cover" />
                    ) : (
                      <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{l.title}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {formatPrice(l.price, l.currency)} · {l.owner.name}
                    </span>
                  </span>
                  <WaitBadge since={l.updatedAt} className="hidden sm:inline-flex" />
                  <ChevronRightIcon
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </Link>
              </li>
            ))}
          </ul>
          {total > items.length && (
            <p className="border-t px-5 py-3 text-xs text-muted-foreground">
              En eski {items.length} ilan gösteriliyor; toplam {total}.
            </p>
          )}
        </>
      )}
    </section>
  )
}
