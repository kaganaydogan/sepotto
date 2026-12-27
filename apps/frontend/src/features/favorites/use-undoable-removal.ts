import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { RemoveFavoritesInput } from '@sepotto/shared'
import { api, ApiRequestError } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import { BEFORE_LOGOUT, type BeforeLogoutDetail } from '@/features/auth/use-logout'
import { FAVORITES_KEY, setFavoriteLocal } from './queries'

/** Geri alma süresi; fare bildirimin üstündeyken süre durur (sonner) */
const UNDO_MS = 5_000

const REMOVE_PATH = '/my/favorites/remove'

/**
 * Favorilerim'de çıkarma (karar #79): satır hemen kalkar, "Geri al" bildirimi çıkar; silme isteği bildirim kapanınca
 * (süre dolunca ya da kullanıcı kapatınca) gönderilir. Böylece geri alınan favori eklenme anını ve fiyatını, listedeki
 * yerini korur (yeniden eklenseydi ikisi de değişirdi).
 * - Her çıkarma TEK istekle gider (`POST /my/favorites/remove`, "Hepsini çıkar" da): istek sınırına takılmaz, ya hepsi ya hiçbiri.
 * - İstek, çıkarmanın BAŞLATILDIĞI hesabın kimliğini taşır: o arada aynı tarayıcıda başka hesaba geçildiyse sunucu hiçbir şeyi
 *   silmez (eski sekmenin bekleyen işlemi yeni hesabın favorisine dokunamaz).
 * - Sayfadan çıkılırsa bekleyenler hemen gönderilir; çıkış yapılırken (`BEFORE_LOGOUT`) hem bekleyenler hem de yolda olanlar
 *   beklenir (oturum kapandıktan sonra varan istek reddedilirdi); sekme kapanırsa `keepalive` ile (tarayıcı isteği sayfa
 *   kapansa da yollar). İstek yine de ulaşmazsa favori listede kalır: kullanıcı veri kaybetmez, yalnız tekrar çıkarır.
 * - Silme başarısız olursa satır geri gelir ve nedeni söylenir.
 * Bekleyenler bileşenin içinde (`useRef`) tutulur, modül değişkeninde değil (kullanıcı değişince kalmasın).
 */
export function useUndoableRemoval() {
  const qc = useQueryClient()
  const { data: me } = useMe()
  const [hidden, setHidden] = useState<ReadonlySet<number>>(() => new Set())
  const pending = useRef(new Map<string, RemoveFavoritesInput>())
  /** Gönderilmiş ama yanıtı gelmemiş silmeler (çıkış bunları da bekler) */
  const inFlight = useRef(new Set<Promise<void>>())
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

  const send = useCallback(
    async (job: RemoveFavoritesInput) => {
      try {
        await api(REMOVE_PATH, { method: 'POST', body: job })
      } catch (e) {
        if (e instanceof ApiRequestError && e.code === 'SESSION_CHANGED') {
          // Başka hesaba geçilmiş: bu sayfa eski hesabın; hiçbir şey silinmedi, ekran yeni hesapla baştan kurulacak
          toast.error(e.message)
          return
        }
        show(job.numbers, true)
        setFavoriteLocal(qc, job.numbers, true)
        toast.error('Favorilerden çıkarılamadı. Bağlantınızı kontrol edip tekrar deneyin.')
        return
      }
      // Liste sunucudan yeniden gelince gizleme listesi temizlenir (silinenler artık listede yok)
      await qc.invalidateQueries({ queryKey: FAVORITES_KEY })
      show(job.numbers, true)
    },
    [qc, show],
  )

  /** Bekleyen işi gönderir (geri alındıysa ya da zaten gönderildiyse bir şey yapmaz); yolda olanlar listesine girer */
  const commit = useCallback(
    (id: string): Promise<void> => {
      const job = pending.current.get(id)
      if (!job) return Promise.resolve()
      pending.current.delete(id)
      const request = send(job)
      inFlight.current.add(request)
      void request.finally(() => inFlight.current.delete(request))
      return request
    },
    [send],
  )

  const undo = useCallback(
    (id: string) => {
      const job = pending.current.get(id)
      if (!job) return
      pending.current.delete(id)
      show(job.numbers, true)
      setFavoriteLocal(qc, job.numbers, true)
    },
    [qc, show],
  )

  /** `numbers` listeden çıkar; `message` bildirimde yazar ("… favorilerden çıkarıldı.") */
  const remove = useCallback(
    (numbers: number[], message: string) => {
      if (numbers.length === 0 || !me) return
      const id = `favori-cikar-${++seq.current}`
      pending.current.set(id, { numbers, userId: me.id })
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
    [commit, me, qc, show, undo],
  )

  useEffect(() => {
    const map = pending.current
    const sent = inFlight.current
    // Sekme kapanıyor: bekleyenler tarayıcıya teslim edilir (yanıt beklenmez)
    const onPageHide = () => {
      for (const job of map.values()) {
        void fetch(`/api/v1${REMOVE_PATH}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(job),
          keepalive: true,
        }).catch(() => {})
      }
      map.clear()
    }
    // Çıkış yapılıyor: bekleyenler oturum açıkken gönderilir; çıkış bunları ve zaten yolda olanları bekler
    const onBeforeLogout = (e: Event) => {
      const { wait } = (e as CustomEvent<BeforeLogoutDetail>).detail
      wait.push(...sent)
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
