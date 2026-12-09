import { Link } from 'react-router'
import { CheckIcon, Loader2Icon, ShoppingCartIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCart } from './queries'
import { useAddToCartFlow } from './use-add-to-cart-flow'

/**
 * Favorilerim satırındaki "Sepete ekle" (karar #83). Sepetteyse "Sepette (2)" olur ve sepete götürür.
 * Fotoğraf satırın kendi fotoğrafından sepete uçar.
 */
export function FavoriteCartButton({ number, title, className }: { number: number; title: string; className?: string }) {
  const { data: cart } = useCart()
  const flow = useAddToCartFlow()
  const inCart = cart?.lines.find((l) => l.number === number)
  const base =
    'inline-flex h-10 items-center justify-center gap-2 rounded-md px-3.5 text-[0.88rem] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
  if (inCart) {
    return (
      <Link
        to="/sepetim"
        aria-label={`Sepette, ${inCart.quantity} adet: ${title}. Sepete git`}
        className={cn(base, 'bg-primary/10 text-primary hover:bg-primary/15', className)}
      >
        <CheckIcon className="size-4" aria-hidden />
        Sepette ({inCart.quantity})
      </Link>
    )
  }
  const busy = flow.pendingNumber === number
  return (
    <button
      type="button"
      aria-label={`Sepete ekle: ${title}`}
      disabled={busy}
      onClick={(e) => flow.add(number, 1, e.currentTarget.closest('li')?.querySelector('img'))}
      className={cn(base, 'border border-input bg-card hover:border-foreground disabled:opacity-70', className)}
    >
      {busy ? <Loader2Icon className="size-4 animate-spin" aria-hidden /> : <ShoppingCartIcon className="size-4" aria-hidden />}
      Sepete ekle
    </button>
  )
}
