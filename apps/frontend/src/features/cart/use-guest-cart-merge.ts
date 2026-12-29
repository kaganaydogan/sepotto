import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { CartCountResponse } from '@sepotto/shared'
import { api, ApiRequestError } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import { CART_KEY } from './queries'
import { guestCart } from './guest-cart-store'

let running = false

/**
 * Girişte misafir sepetini hesaba aktarır (karar #83 değişikliği): sunucu her ürünü ekleme kurallarından geçirir, aynı ürün varsa
 * büyük adeti alır (`/my/cart/merge`). Başarılıysa tarayıcıdaki sepet silinir. Bağlantı hatasında yerinde kalır, sonraki açılışta
 * yeniden denenir; sunucu isteği reddederse (bozuk kayıt) silinir. Sitede tek yerde çağrılır (`cart-drawer.tsx`).
 */
export function useGuestCartMerge() {
  const { data: me } = useMe()
  const qc = useQueryClient()
  useEffect(() => {
    if (!me || running) return
    const items = guestCart.items()
    if (!items.length) return
    running = true
    api<CartCountResponse>('/my/cart/merge', { method: 'POST', body: { items } })
      .then(() => guestCart.clear())
      .catch((e: unknown) => {
        if (e instanceof ApiRequestError && e.status === 400) guestCart.clear()
      })
      .finally(async () => {
        running = false
        // Aktarma sürerken başlamış okuma eski (boş) sepeti getirebilir: ilk okuması süren sorguyu yenileme çağrısı iptal etmez
        await qc.cancelQueries({ queryKey: CART_KEY })
        void qc.invalidateQueries({ queryKey: CART_KEY })
      })
  }, [me, qc])
}
