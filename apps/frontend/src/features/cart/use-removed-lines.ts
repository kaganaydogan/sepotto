import { useCallback, useEffect, useState } from 'react'

/**
 * Kaldırılan satırın yerinde 5 sn kalan iz (Favorilerim'deki geri almayla aynı süre; kullanıcı: 8 sn uzundu): "… sepetten çıkarıldı
 * · Geri al" (karar #83). Bildirim yerine satırın kendi yerinde: kullanıcı neyin kalktığını gördüğü yerde geri alır.
 * Her izin bitiş anı kayıtta durur; tek zamanlayıcı en yakın bitişe kurulur. Böylece bileşen yeniden kurulsa da (React'ın
 * geliştirmedeki çift kurulumu) süre kaybolmaz.
 */
export interface RemovedLine {
  number: number
  title: string
  quantity: number
  /** Sepetteki sırası: iz kaldırılan satırın yerinde durur */
  index: number
  kind: 'removed' | 'saved'
  /** Satıcı grubu (sepet sayfasında iz kendi satıcısının altında durur) */
  group?: string
  /** Satıcının adı ve diğer ilan sayısı: satıcının son ürünü kalkınca da grup başlığı yazılabilsin */
  groupName?: string
  groupOthers?: number
}

export const UNDO_MS = 5000

export function useRemovedLines() {
  const [removed, setRemoved] = useState<(RemovedLine & { until: number })[]>([])
  const drop = useCallback((number: number) => setRemoved((r) => r.filter((x) => x.number !== number)), [])
  const add = useCallback((line: RemovedLine) => {
    setRemoved((r) => [...r.filter((x) => x.number !== line.number), { ...line, until: Date.now() + UNDO_MS }])
  }, [])
  /** Bütün izleri siler (boş sepete geçilince: orada "Geri al" gösterilmez) */
  const clear = useCallback(() => setRemoved((r) => (r.length ? [] : r)), [])
  useEffect(() => {
    if (!removed.length) return
    const next = Math.min(...removed.map((r) => r.until))
    const id = window.setTimeout(() => setRemoved((r) => r.filter((x) => x.until > Date.now())), Math.max(0, next - Date.now()) + 20)
    return () => window.clearTimeout(id)
  }, [removed])
  return { removed, add, drop, clear }
}
