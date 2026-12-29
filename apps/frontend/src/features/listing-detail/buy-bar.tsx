import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatPrice, type ListingDetail } from '@sepotto/shared'
import { AddToCartButton, useBuyQuantity, type BuyQuantity } from '@/features/cart/add-to-cart'

/**
 * Telefon ve tablette sabit satın alma çubuğu (karar #130): sayfadaki "Sepete ekle" yukarıda kalınca fiyat ve düğme ekranın altına
 * gelir, düğme yeniden görününce gider. Alt menünün yerini alır (karar #68: sayfanın kendi alt çubuğu varken menü gizlenir). Yazı
 * yazılırken çekilir. Geniş ekranda yok: satın alma kutusu zaten yerinde kalır.
 */
export function BuyBar({ listing: l, quantity: { pick, setPick } }: { listing: ListingDetail; quantity: BuyQuantity }) {
  const qty = useBuyQuantity(l, pick)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const main = document.querySelector('[data-buy-main]')
    if (!main) return
    // Ekranın altı da "görünür" sayılır: düğmeyi hiç göstermeden aşağıdaki bölüme atlanınca da çubuk gelsin
    const watch = new IntersectionObserver(([e]) => setShown(!e.isIntersecting && e.boundingClientRect.top < 0), {
      rootMargin: '0px 0px 100000px 0px',
    })
    watch.observe(main)
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    if (!shown) return
    document.documentElement.dataset.buybar = ''
    return () => void delete document.documentElement.dataset.buybar
  }, [shown])

  return createPortal(
    <section
      aria-label="Satın al"
      inert={!shown}
      data-shown={shown || undefined}
      className="detail-buybar fixed inset-x-0 bottom-0 z-20 flex items-center gap-4 border-t bg-card px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:px-6 lg:hidden print:hidden"
    >
      <p className="min-w-0 flex-1">
        <span className="block truncate text-[0.8125rem] text-muted-foreground max-[20em]:hidden">{l.title}</span>
        <b className="block text-[1.2rem] leading-tight font-bold tracking-[-0.03em] tabular-nums">
          {qty > 1 && <span className="font-semibold text-muted-foreground">{qty} × </span>}
          {formatPrice(l.price, l.currency)}
        </b>
      </p>
      <AddToCartButton listing={l} quantity={qty} onAdded={() => setPick(1)} goWhenFull className="flex-1" />
    </section>,
    document.body,
  )
}
