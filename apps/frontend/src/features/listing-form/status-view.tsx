import { Link } from 'react-router'
import { CheckIcon, ClockIcon, HomeIcon, ImageIcon, ListIcon, PlusIcon } from 'lucide-react'
import { LISTING_STATUS_LABELS, formatPrice, type MyListing } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Onaya gönderilmiş (veya bu sayfadan artık düzenlenemeyen) ilan. Onay bekleyen ilanda ilanın yolculuğu
 * adım adım gösterilir: kullanıcı neyin olduğunu ve sırada ne olduğunu bilir.
 */
export function StatusView({ listing }: { listing: MyListing }) {
  const cover = listing.photos[0]
  const pending = listing.status === 'PENDING_REVIEW'

  return (
    <div className="mx-auto max-w-2xl py-4 sm:py-10">
      <div className="overflow-hidden rounded-2xl bg-card shadow-xs ring-1 ring-border">
        <div className={cn('px-6 pt-8 pb-6 text-center sm:px-10', pending && 'bg-gradient-to-b from-emerald-50 to-card')}>
          <span
            className={cn(
              'mx-auto grid size-16 place-items-center rounded-full ring-8',
              pending ? 'bg-emerald-600 text-white ring-emerald-100' : 'bg-muted text-muted-foreground ring-muted/50',
            )}
          >
            {pending ? <CheckIcon className="size-8" strokeWidth={2.5} aria-hidden /> : <ListIcon className="size-7" aria-hidden />}
          </span>
          <h1 className="mt-6 text-2xl font-bold tracking-tight">
            {pending ? 'İlanınız onaya gönderildi' : `Bu ilan "${LISTING_STATUS_LABELS[listing.status]}" durumunda`}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-muted-foreground">
            {pending
              ? 'Moderatör ilanınızı inceleyip yayına alacak. İnceleme sürerken ilan değiştirilemez.'
              : 'Bu durumdaki ilan bu sayfadan düzenlenemez. İlanlarım sayfasından işlem yapabilirsiniz.'}
          </p>
        </div>

        <div className="space-y-6 px-6 pb-8 sm:px-10">
          {/* İlan özeti */}
          <div className="flex items-center gap-4 rounded-xl p-3 ring-1 ring-border">
            <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">
              {cover ? (
                <img src={cover.thumbUrl} alt="" className="size-full object-cover" />
              ) : (
                <ImageIcon className="size-6 text-muted-foreground" aria-hidden />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="truncate text-xs text-muted-foreground">
                {listing.category ? `${listing.category.parentName} › ${listing.category.name}` : 'Kategori yok'}
              </p>
              <p className="truncate font-semibold">{listing.title}</p>
              <p className="font-bold text-primary">{formatPrice(listing.price, listing.currency)}</p>
              <p className="text-xs text-muted-foreground">İlan no {listing.number}</p>
            </div>
          </div>

          {pending && <Journey />}

          <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Button asChild variant="cta" size="lg" className="h-11 px-5">
              <Link to="/ilan-ver">
                <PlusIcon aria-hidden />
                Yeni ilan ver
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="h-11 px-5">
              <Link to="/ilanlarim">
                <ListIcon aria-hidden />
                İlanlarım
              </Link>
            </Button>
            <Button asChild variant="ghost" size="lg" className="h-11 px-5">
              <Link to="/">
                <HomeIcon aria-hidden />
                Ana sayfa
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

const STEPS = [
  { label: 'Taslak oluşturuldu', state: 'done' },
  { label: 'Onaya gönderildi', state: 'done' },
  { label: 'Moderatör incelemesi', state: 'current', note: 'Sonucu İlanlarım sayfasından takip edebilirsiniz.' },
  { label: 'Yayında', state: 'next', note: 'Onaylanınca bütün üyeler görebilir.' },
] as const

function Journey() {
  return (
    <ol aria-label="İlanın durumu" className="rounded-xl bg-muted/40 p-4 sm:p-5">
      {STEPS.map((s, i) => (
        <li key={s.label} className="relative flex gap-3 pb-4 last:pb-0">
          {i < STEPS.length - 1 && (
            <span
              aria-hidden
              className={cn('absolute top-7 bottom-0 left-3 w-px', s.state === 'done' ? 'bg-emerald-400' : 'bg-border')}
            />
          )}
          <span
            className={cn(
              'relative grid size-6 shrink-0 place-items-center rounded-full',
              s.state === 'done' && 'bg-emerald-600 text-white',
              s.state === 'current' && 'bg-amber-100 text-amber-700 ring-2 ring-amber-300',
              s.state === 'next' && 'bg-card text-muted-foreground ring-1 ring-border',
            )}
          >
            {s.state === 'done' ? (
              <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden />
            ) : s.state === 'current' ? (
              <ClockIcon className="size-3.5" aria-hidden />
            ) : (
              <span className="size-1.5 rounded-full bg-current" aria-hidden />
            )}
          </span>
          <div className="pt-0.5">
            <p className={cn('text-sm font-medium', s.state === 'next' && 'text-muted-foreground')}>
              {s.label}
              {s.state === 'current' && (
                <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                  Şu an burada
                </span>
              )}
              <span className="sr-only">
                {s.state === 'done' ? ' (tamamlandı)' : s.state === 'current' ? ' (devam ediyor)' : ' (sırada)'}
              </span>
            </p>
            {'note' in s && <p className="mt-0.5 text-xs text-muted-foreground">{s.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}
