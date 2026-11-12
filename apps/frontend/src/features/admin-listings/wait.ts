/**
 * Onay bekleme süresi: moderatör kuyrukta neyin geciktiğini bir bakışta görsün.
 * 1 günü geçen sarı, 2 günü geçen kırmızı gösterilir (hedef: her ilan 1 iş günü içinde karara bağlanır).
 */
export type WaitLevel = 'fresh' | 'late' | 'overdue'

const HOUR = 60 * 60 * 1000

export function waitInfo(iso: string, now = Date.now()): { label: string; level: WaitLevel } {
  const ms = Math.max(0, now - new Date(iso).getTime())
  const minutes = Math.floor(ms / 60_000)
  const hours = Math.floor(ms / HOUR)
  const days = Math.floor(ms / (24 * HOUR))
  const label = minutes < 1 ? 'az önce' : minutes < 60 ? `${minutes} dk` : hours < 24 ? `${hours} sa` : `${days} gün`
  const level: WaitLevel = hours >= 48 ? 'overdue' : hours >= 24 ? 'late' : 'fresh'
  return { label, level }
}
