import { Link } from 'react-router'
import { CalendarDaysIcon, StoreIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StarIcon } from '@/features/reviews/stars'
import { formatRating } from '@/features/reviews/rating-format'
import { useAddToCartFlow } from '@/features/cart/use-add-to-cart-flow'
import { monthYear, tl } from './format'
import { ListingThumb, PersonAvatar } from './parts'
import type { ThreadModel } from './thread'

/** Sağ sütun (geniş ekranda, ⓘ ile açılıp kapanır): ilan, karşı taraf ve güvenlik ipuçları */
export function ThreadSide({ model }: { model: ThreadModel }) {
  const { listing, other, role } = model
  const cart = useAddToCartFlow()
  const canBuy = role === 'buyer' && listing.canBuy
  return (
    <aside className="msg-side" aria-label="Ayrıntılar">
      <div>
        <h3>İlan</h3>
        <div className="msg-card">
          <ListingThumb url={listing.thumbUrl} />
          <div className="px-3.5 pt-3 pb-3.5">
            <p className="text-sm leading-snug font-semibold">{listing.title}</p>
            {listing.price !== null && <p className="mt-1.5 text-xl font-bold tracking-[-0.02em] tabular-nums">{tl(listing.price)}</p>}
            <div className="mt-3 grid gap-2">
              {canBuy && (
                <Button
                  variant="cta"
                  className="h-10 rounded-full"
                  disabled={cart.pending}
                  onClick={(e) => cart.add(listing.number, 1, e.currentTarget.closest('.msg-card')?.querySelector('img'))}
                >
                  Sepete ekle
                </Button>
              )}
              {listing.open && (
                <Button asChild variant="outline" className="h-10 rounded-full">
                  <Link to={`/ilan/${listing.number}`}>İlana git</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div>
        <h3>{role === 'buyer' ? 'Satıcı' : 'Alıcı'}</h3>
        <div className="flex items-center gap-3">
          <PersonAvatar name={other.name} initials={other.initials} />
          <div className="min-w-0">
            <p className="font-semibold">{other.name}</p>
            {role === 'buyer' && (
              <p className="flex items-center gap-1 text-[0.78125rem] text-muted-foreground">
                {other.rating ? (
                  <>
                    <StarIcon className="size-3 text-rating" />
                    <b className="font-semibold text-foreground">{formatRating(other.rating.average)}</b>· {other.rating.count}{' '}
                    değerlendirme
                  </>
                ) : (
                  'Henüz değerlendirme yok'
                )}
              </p>
            )}
          </div>
        </div>
        <ul className="mt-3 grid gap-2 text-[0.8125rem] text-foreground/85">
          <li className="flex items-center gap-2">
            <CalendarDaysIcon className="size-4 text-muted-foreground" aria-hidden />
            {monthYear(other.memberSince)} tarihinden beri üye
          </li>
          {other.sellerHandle && (
            <li>
              <Link to={`/satici/${other.sellerHandle}`} className="flex items-center gap-2 font-medium text-primary hover:underline">
                <StoreIcon className="size-4" aria-hidden />
                Satıcının sayfası
              </Link>
            </li>
          )}
        </ul>
      </div>

      <div>
        <h3>Güvenlik</h3>
        <ol className="msg-tips">
          <li>
            <i>1</i>Ödemeyi yalnız Sepotto'dan yapın: iade ve itiraz yalnız buradaki siparişte geçerli.
          </li>
          <li>
            <i>2</i>Kimlik, kart ya da şifre bilgisi isteyeni engelleyin.
          </li>
          <li>
            <i>3</i>Ürün ilandakinden farklı çıkarsa Siparişlerim'den iade isteyin.
          </li>
        </ol>
      </div>
    </aside>
  )
}
