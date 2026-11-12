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
    // Tek bakışta görülsün: dizüstü (≈650 px) ve telefonda kart kaydırmadan sığar
    <div className="mx-auto max-w-2xl sm:-mt-2">
      <div className="overflow-hidden rounded-2xl bg-card shadow-xs ring-1 ring-border">
        <div className={cn('px-5 pt-5 pb-4 text-center sm:px-10', pending && 'bg-gradient-to-b from-emerald-50 to-card')}>
          <span
            className={cn(
              'mx-auto grid size-12 place-items-center rounded-full ring-6',
              pending ? 'bg-emerald-600 text-white ring-emerald-100' : 'bg-muted text-muted-foreground ring-muted/50',
            )}
          >
            {pending ? <CheckIcon className="size-6" strokeWidth={2.5} aria-hidden /> : <ListIcon className="size-6" aria-hidden />}
          </span>
          <h1 className="mt-4 text-xl font-bold tracking-tight sm:text-2xl">
            {pending ? 'İlanınız onaya gönderildi' : `Bu ilan "${LISTING_STATUS_LABELS[listing.status]}" durumunda`}
          </h1>
          <p className="mx-auto mt-1.5 max-w-xl text-sm text-balance text-muted-foreground sm:text-base">
            {pending
              ? 'Moderatör ilanınızı inceleyip yayına alacak. İnceleme sürerken ilan değiştirilemez.'
              : 'Bu durumdaki ilan bu sayfadan düzenlenemez. İlanlarım sayfasından işlem yapabilirsiniz.'}
          </p>
        </div>

        <div className="space-y-4 px-5 pb-5 sm:px-10">
          {/* İlan özeti */}
          <div className="flex items-center gap-3 rounded-xl p-2.5 ring-1 ring-border">
            <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">
              {cover ? (
                <img src={cover.thumbUrl} alt="" className="size-full object-cover" />
              ) : (
                <ImageIcon className="size-6 text-muted-foreground" aria-hidden />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-muted-foreground">
                {listing.category ? `${listing.category.parentName} › ${listing.category.name}` : 'Kategori yok'}
                {' · '}İlan no {listing.number}
              </p>
              <p className="truncate font-semibold">{listing.title}</p>
              <p className="font-bold text-primary">{formatPrice(listing.price, listing.currency)}</p>
            </div>
          </div>

          {listing.status === 'REMOVED' && listing.statusReason && (
            <div className="rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-sm text-red-950">
              <p className="font-medium">Yayından kaldırılma gerekçesi</p>
              <p className="mt-1 break-words whitespace-pre-line">{listing.statusReason}</p>
              <p className="mt-2 text-xs text-red-900/80">Kaldırılan ilan yeniden onaya gönderilemez.</p>
            </div>
          )}

          {pending && <Journey />}

          {/* Telefonda: ana eylem tam genişlik, diğer ikisi yan yana */}
          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:justify-center">
            <Button asChild variant="cta" size="lg" className="col-span-2 h-11 px-5">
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
  { label: 'Taslak', state: 'done' },
  { label: 'Onaya gönderildi', state: 'done' },
  { label: 'Moderatör incelemesi', state: 'current' },
  { label: 'Yayında', state: 'next' },
] as const

/** İlanın yolculuğu: yatay adım çizgisi (dikey liste ekranı uzatıyordu) + şu anki adımın açıklaması. */
function Journey() {
  return (
    <div className="rounded-xl bg-muted/40 px-3 pt-4 pb-3 sm:px-5">
      <ol aria-label="İlanın durumu" className="grid grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.label} className="relative flex flex-col items-center gap-1.5 px-1 text-center">
            {/* Adımları birleştiren çizgi: bu adımın ortasından sonrakinin ortasına */}
            {i < STEPS.length - 1 && (
              <span
                aria-hidden
                className={cn(
                  'absolute top-3 left-1/2 h-0.5 w-full',
                  s.state === 'done' ? 'bg-emerald-400' : 'bg-border',
                )}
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
            <span
              className={cn(
                'text-xs leading-tight font-medium',
                s.state === 'next' && 'text-muted-foreground',
                s.state === 'current' && 'text-amber-800',
              )}
            >
              {s.label}
              <span className="sr-only">
                {s.state === 'done' ? ' (tamamlandı)' : s.state === 'current' ? ' (şu an burada)' : ' (sırada)'}
              </span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 border-t pt-2.5 text-center text-xs text-muted-foreground">
        Onaylanınca bütün üyeler görebilir. Sonucu İlanlarım sayfasından takip edebilirsiniz.
      </p>
    </div>
  )
}
