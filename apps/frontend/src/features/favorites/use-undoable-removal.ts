import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { BEFORE_LOGOUT, type BeforeLogoutDetail } from '@/features/auth/use-logout'
import { FAVORITES_KEY, setFavoriteLocal } from './queries'

/** Geri alma süresi; fare bildirimin üstündeyken süre durur (sonner) */
const UNDO_MS = 5_000

const deletePath = (number: number) => `/my/favorites/${number}`

/**
 * Favorilerim'de çıkarma (karar #79): satır hemen kalkar, "Geri al" bildirimi çıkar; silme isteği bildirim kapanınca
 * (süre dolunca ya da kullanıcı kapatınca) gönderilir. Böylece geri alınan favori eklenme anını ve fiyatını, listedeki
 * yerini korur (yeniden eklenseydi ikisi de değişirdi).
 * - Sayfadan çıkılırsa ya da çıkış yapılırsa (oturum kapanmadan önce, `BEFORE_LOGOUT`) bekleyenler hemen gönderilir; sekme kapanırsa `keepalive` ile (tarayıcı isteği sayfa kapansa da
 *   yollar). İstek yine de ulaşmazsa favori listede kalır: kullanıcı veri kaybetmez, yalnız tekrar çıkarır.
 * - Silme başarısız olursa satır geri gelir ve nedeni söylenir.
 * Bekleyenler bileşenin içinde (`useRef`) tutulur, modül değişkeninde değil (kullanıcı değişince kalmasın).
 */
export function useUndoableRemoval() {
  const qc = useQueryClient()
  const [hidden, setHidden] = useState<ReadonlySet<number>>(() => new Set())
  const pending = useRef(new Map<string, number[]>())
  const seq = useRef(0)

  const show = useCallback((numbers: number[], visible: boolean) => {
    setHidden((old) => {
      const next = new Set(old)
      for (const n of numbers) {
        if (visible) next.delete(n)
        else next.add(n)
      }
      return next
    })
  }, [])

  const commit = useCallback(
    async (id: string) => {
      const numbers = pending.current.get(id)
      if (!numbers) return // geri alındı ya da zaten gönderildi
      pending.current.delete(id)
      const results = await Promise.allSettled(numbers.map((n) => api(deletePath(n), { method: 'DELETE' })))
      const failed = numbers.filter((_, i) => results[i].status === 'rejected')
      if (failed.length > 0) {
        show(failed, true)
        setFavoriteLocal(qc, failed, true)
        toast.error('Favorilerden çıkarılamadı. Bağlantını kontrol edip tekrar dene.')
      }
      // Liste sunucudan yeniden gelince gizleme listesi temizlenir (silinenler artık listede yok)
      await qc.invalidateQueries({ queryKey: FAVORITES_KEY })
      show(
        numbers.filter((n) => !failed.includes(n)),
        true,
      )
    },
    [qc, show],
  )

  const undo = useCallback(
    (id: string) => {
      const numbers = pending.current.get(id)
      if (!numbers) return
      pending.current.delete(id)
      show(numbers, true)
      setFavoriteLocal(qc, numbers, true)
    },
    [qc, show],
  )

  /** `numbers` listeden çıkar; `message` bildirimde yazar ("… favorilerden çıkarıldı.") */
  const remove = useCallback(
    (numbers: number[], message: string) => {
      if (numbers.length === 0) return
      const id = `favori-cikar-${++seq.current}`
      pending.current.set(id, numbers)
      show(numbers, false)
      // Öteki kalpler (aynı ilanın kartı) de hemen boşalır
      setFavoriteLocal(qc, numbers, false)
      toast(message, {
        id,
        duration: UNDO_MS,
        action: { label: 'Geri al', onClick: () => undo(id) },
        onAutoClose: () => void commit(id),
        onDismiss: () => void commit(id),
      })
    },
    [commit, qc, show, undo],
  )

  useEffect(() => {
    const map = pending.current
    // Sekme kapanıyor: bekleyenler tarayıcıya teslim edilir (yanıt beklenmez)
    const onPageHide = () => {
      for (const numbers of map.values()) {
        for (const n of numbers) {
          void fetch(`/api/v1${deletePath(n)}`, { method: 'DELETE', credentials: 'same-origin', keepalive: true }).catch(() => {})
        }
      }
      map.clear()
    }
    // Çıkış yapılıyor: bekleyen silmeler oturum açıkken gönderilir, çıkış onları bekler
    const onBeforeLogout = (e: Event) => {
      const { wait } = (e as CustomEvent<BeforeLogoutDetail>).detail
      for (const id of [...map.keys()]) {
        wait.push(commit(id))
        toast.dismiss(id)
      }
    }
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener(BEFORE_LOGOUT, onBeforeLogout)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener(BEFORE_LOGOUT, onBeforeLogout)
      // Sayfadan çıkıldı: geri alma fırsatı bitti, bekleyenler hemen gönderilir ve bildirimleri kapanır
      for (const id of [...map.keys()]) {
        void commit(id)
        toast.dismiss(id)
      }
    }
  }, [commit])

  return { hidden, remove }
}
