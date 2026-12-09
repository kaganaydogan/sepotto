import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useMe } from '@/features/auth/use-me'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { bumpCartBadge, flyToCart } from './cart-fly'
import { openCartDrawer } from './cart-drawer-store'
import { cartError, useAddToCart } from './queries'

/**
 * "Sepete ekle" akışı (karar #83): sunucu onaylayınca ürün fotoğrafı sepete uçar, rozet yaylanır, yan panel açılır. Sepet
 * sayfasındayken (boş sepetteki favoriler) panel açılmaz: sayfa zaten sepetin kendisi, dolu sepete döner. Hata olursa
 * nedeni söylenir (stok bitti, ilan kalktı, sınır). Misafir girişe gider ve aynı sayfaya döner; ürün kendiliğinden EKLENMEZ
 * (bağlantıyla birinin sepetine ürün ekletilemesin; Favoriler'deki kural).
 */
export function useAddToCartFlow() {
  const { data: me, isPending: mePending } = useMe()
  const add = useAddToCart()
  const navigate = useNavigate()
  const location = useLocation()

  const run = (number: number, quantity: number, source?: HTMLElement | null, onAdded?: () => void) => {
    if (mePending || add.isPending) return
    if (!me) {
      const state: LoginRedirectState = { from: location.pathname + location.search }
      void navigate('/giris', { state })
      return
    }
    add.mutate(
      { number, quantity },
      {
        onSuccess: () => {
          onAdded?.()
          const onCartPage = location.pathname === '/sepetim'
          void flyToCart(source).then(() => {
            bumpCartBadge()
            if (!onCartPage) openCartDrawer(number)
          })
        },
        onError: (e) =>
          toast.error(cartError(e, 'Ürün sepete eklenemedi. Bağlantınızı kontrol edip tekrar deneyin.'), { id: `cart-add-${number}` }),
      },
    )
  }
  return { add: run, pending: add.isPending, pendingNumber: add.isPending ? add.variables?.number : undefined }
}
