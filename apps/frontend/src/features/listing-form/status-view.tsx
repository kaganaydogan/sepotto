import { Link } from 'react-router'
import { ListIcon } from 'lucide-react'
import { ITEM_CONDITION_LABELS, LISTING_STATUS_LABELS, type MyListing } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { AnimatedHeading, EditorTopBar } from './editor-shell'
import { ListingCardFace, type CardContent } from './live-card'

/**
 * Bu sayfadan düzenlenemeyen ilan. Onay bekleyen ilanda (az önce gönderildi ya da sonradan açıldı) tek ekranlık,
 * kaydırmasız bitiş sahnesi: onay işareti çizilir, ilanın kartı süzülür, sırada ne olduğu yazar (yeni tasarım).
 * Diğer durumlarda (tamamlanan, kaldırılan) kısa açıklama ve İlanlarım bağlantısı.
 */
export function StatusView({ listing }: { listing: MyListing }) {
  return listing.status === 'PENDING_REVIEW' ? <SubmittedScene listing={listing} /> : <LockedView listing={listing} />
}

function cardOf(l: MyListing): CardContent {
  return {
    coverUrl: l.photos[0]?.thumbUrl ?? null,
    rootName: l.category?.parentName ?? null,
    categoryName: l.category?.name ?? null,
    price: l.price,
    title: l.title,
    conditionLabel: l.condition ? ITEM_CONDITION_LABELS[l.condition] : null,
    meta: [l.city, l.brand].filter(Boolean).join(' · '),
  }
}

const JOURNEY = [
  { title: 'Moderatör incelemesi', text: 'Şu an burada · genellikle 1 gün' },
  { title: 'Yayında', text: 'Aramada ve kategoride görünür' },
  { title: 'Size bildirim', text: 'Sonucu İlanlarım sayfasında görürsünüz' },
]

function SubmittedScene({ listing }: { listing: MyListing }) {
  return (
    <section className="lf-band flex flex-1 flex-col">
      <div className="lf-glow" aria-hidden />
      <div className="lf-glow lf-glow-b" aria-hidden />
      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 sm:px-6">
        <EditorTopBar />
        <div className="grid flex-1 grid-cols-1 items-center gap-8 py-[clamp(1rem,4vh,3.5rem)] lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-14">
          <div className="min-w-0">
            <svg viewBox="0 0 72 72" className="lf-draw size-11 fill-none stroke-cta sm:size-14" aria-hidden>
              <circle cx="36" cy="36" r="34" strokeWidth="3" />
              <path d="m23 37 9 9 17-19" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="mt-[clamp(0.75rem,2.5vh,1.25rem)] inline-flex items-center gap-2 text-[0.72rem] font-semibold tracking-[0.14em] text-white/70 uppercase">
              <i className="lf-pulse size-[0.45rem] rounded-full bg-cta" aria-hidden />
              İlan ver · Tamamlandı
            </p>
            <AnimatedHeading heading={[['İlanınız', 'onaya'], ['gönderildi.*']]} delayMs={250} />
            <p className="lf-in mt-3 text-[0.95rem] text-white/70 [--lf-delay:500ms]">
              İlan no <b className="font-semibold text-white">{listing.number}</b> · <span className="break-words">{listing.title}</span>
            </p>
            <ol aria-label="İlanın durumu" className="mt-[clamp(1.25rem,4.5vh,2.25rem)] grid max-w-[40rem] grid-cols-3">
              {JOURNEY.map((s, i) => (
                <li key={s.title} style={{ '--lf-n': i, '--lf-delay': '1000ms' } as React.CSSProperties} className="lf-in relative pt-7 pr-2 sm:pr-4" aria-current={i === 0 ? 'step' : undefined}>
                  {i < JOURNEY.length - 1 && <span aria-hidden className="absolute top-[0.55rem] right-1 left-6 h-0.5 bg-white/16" />}
                  <i
                    aria-hidden
                    className={cn('absolute top-0 left-0 size-[1.15rem] rounded-full border-2', i === 0 ? 'lf-pulse border-cta bg-cta' : 'border-white/35')}
                  />
                  <b className="block text-[0.78rem] leading-tight font-semibold sm:text-[0.9rem]">{s.title}</b>
                  <span className="mt-0.5 block text-[0.78rem] text-white/60 max-sm:hidden">{s.text}</span>
                  <span className="sr-only">{i === 0 ? ' (şu an burada)' : ' (sırada)'}</span>
                </li>
              ))}
            </ol>
            <p className="lf-in mt-4 text-[0.8rem] text-white/55 [--lf-delay:1700ms]">
              Düzeltme istenirse nedeni İlanlarım'da yazar; düzeltip yeniden gönderebilirsiniz.
            </p>
            <div className="lf-in mt-[clamp(1.25rem,4vh,2rem)] flex gap-2.5 [--lf-delay:1200ms] max-sm:[&>*]:flex-1">
              <Button asChild variant="cta" size="lg" className="h-11 rounded-full px-6">
                <Link to="/ilanlarim?durum=onay-bekleyen">İlanlarıma git</Link>
              </Button>
              <Button asChild size="lg" variant="ghost" className="h-11 rounded-full border border-white/30 px-6 text-white hover:border-white hover:bg-white/8 hover:text-white">
                <Link to="/ilan-ver">Yeni ilan ver</Link>
              </Button>
            </div>
          </div>
          {/* Gönderilen ilanın kartı süzülerek gelir; telefonda yer kaplamasın diye yok (başlık yukarıda yazar) */}
          <div className="lf-arrive [perspective:1400px] max-lg:hidden" aria-hidden>
            <div className="lf-float" style={{ transform: 'rotateY(-10deg) rotateX(6deg)' }}>
              <ListingCardFace card={cardOf(listing)} badge="Onay bekliyor" label={null} />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function LockedView({ listing }: { listing: MyListing }) {
  return (
    <div className="flex flex-1 flex-col">
      <section className="lf-band pb-28">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
          <EditorTopBar />
        </div>
      </section>
      <div className="mx-auto -mt-20 w-full max-w-2xl px-4 pb-12 sm:px-6">
        <div className="lf-in rounded-lg bg-card p-5 lf-soft ring-1 ring-border sm:p-8">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Bu ilan “{LISTING_STATUS_LABELS[listing.status]}” durumunda</h1>
          <p className="mt-1.5 text-muted-foreground">Bu durumdaki ilan bu sayfadan düzenlenemez. İlanlarım sayfasından işlem yapabilirsiniz.</p>
          <div className="mt-5 max-w-sm">
            <ListingCardFace card={cardOf(listing)} label={`İlan no ${listing.number}`} />
          </div>
          {listing.status === 'REMOVED' && listing.statusReason && (
            <div className="mt-5 rounded-md bg-destructive-soft px-4 py-3 text-sm text-destructive-strong ring-1 ring-destructive/20">
              <p className="font-semibold">Yayından kaldırılma gerekçesi</p>
              <p className="mt-1 break-words whitespace-pre-line">{listing.statusReason}</p>
              <p className="mt-2 text-xs">Kaldırılan ilan yeniden onaya gönderilemez.</p>
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-2.5">
            <Button asChild size="lg" className="h-11 rounded-full px-5">
              <Link to="/ilanlarim">
                <ListIcon aria-hidden />
                İlanlarım
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="h-11 rounded-full px-5">
              <Link to="/ilan-ver">Yeni ilan ver</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
