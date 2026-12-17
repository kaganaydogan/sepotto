import { useState } from 'react'
import { Link } from 'react-router'
import { CheckIcon, Loader2Icon, ShoppingCartIcon } from 'lucide-react'
import type { ListingDetail } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useCart } from './queries'
import { QuantityStepper } from './quantity-stepper'
import { useAddToCartFlow } from './use-add-to-cart-flow'

/** Galeride o an görünen fotoğraf (geniş ekranda sahne, telefonda şeritteki): sepete bu uçar */
function galleryPhoto(): HTMLElement | null {
  const stage = document.querySelector<HTMLElement>('[data-stage] img')
  if (stage?.getClientRects().length) return stage
  const strip = [...document.querySelectorAll<HTMLElement>('[aria-label="Fotoğraflar, yana kaydırın"] img')]
  return (
    strip.find((i) => {
      const r = i.getBoundingClientRect()
      return r.width > 0 && r.left > -r.width / 2 && r.left < r.width / 2
    }) ?? null
  )
}

/**
 * İlan Detay'ın "Sepete ekle"si (karar #83). Stok 2 ve üstüyse yanında adet (sepettekiyle birlikte stoğu aşamaz). Ekleyince kısa
 * bir an "Sepete eklendi"; altında "Sepetinde N adet · Sepete git". Stoğun tamamı sepetteyse düğme bunu söyler. Misafir de ekler (sepeti tarayıcıda).
 */
export function AddToCart({ listing: l, children }: { listing: ListingDetail; children?: React.ReactNode }) {
  const { data: cart } = useCart()
  const flow = useAddToCartFlow()
  const [pick, setPick] = useState(1)
  const [justAdded, setJustAdded] = useState(false)
  const have = cart?.lines.find((x) => x.number === l.number)?.quantity ?? 0
  const left = Math.max(0, l.stock - have)
  const qty = Math.min(pick, Math.max(1, left))
  const full = left <= 0
  const busy = flow.pendingNumber === l.number

  return (
    <div className="space-y-2.5">
      {/* Çok büyük yazıda adet, düğme ve favori tek satıra sığmazsa alta iner */}
      <div className="flex flex-wrap gap-2">
        {l.stock > 1 && !full && <QuantityStepper size="lg" value={qty} max={left} label={l.title} onChange={setPick} disabled={busy} />}
        <Button
          size="lg"
          className={cn('h-12 min-w-0 flex-1 basis-[6rem] text-[0.97rem] font-semibold', justAdded && 'bg-success-strong hover:bg-success-strong')}
          disabled={full || busy}
          aria-busy={busy || undefined}
          onClick={() =>
            flow.add(l.number, qty, galleryPhoto(), () => {
              setPick(1)
              setJustAdded(true)
              window.setTimeout(() => setJustAdded(false), 1600)
            })
          }
        >
          {busy ? (
            <>
              <Loader2Icon className="animate-spin" aria-hidden />
              <span className="sr-only">Ekleniyor</span>
            </>
          ) : justAdded ? (
            <>
              <CheckIcon aria-hidden />
              Sepete eklendi
            </>
          ) : full ? (
            l.stock > 1 ? (
              'Stoktaki tümü sepetinizde'
            ) : (
              <>
                <CheckIcon aria-hidden />
                Sepette
              </>
            )
          ) : (
            <>
              <ShoppingCartIcon aria-hidden />
              Sepete ekle
            </>
          )}
        </Button>
        {children}
      </div>
      {have > 0 && (
        <p className="flex items-center gap-2 text-sm font-semibold text-success-strong">
          <CheckIcon className="size-4" aria-hidden />
          Sepetinizde {have} adet
          <Link to="/sepetim" className="ml-auto text-primary underline decoration-primary/30 underline-offset-3 hover:decoration-current">
            Sepete git
          </Link>
        </p>
      )}
    </div>
  )
}
