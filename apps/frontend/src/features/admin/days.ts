import { isIsoDay } from '@sepotto/shared'

/** Türkiye günü ("2026-12-22") yazıları ve listelerin adresindeki gün aralığı (`bas`, `bit`) */

const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', ...options })
  return (day: string) => f.format(new Date(`${day}T00:00:00Z`))
}
/** "22 Ara" */
export const shortDay = format({ day: 'numeric', month: 'short' })
/** "22 Aralık" */
export const longDay = format({ day: 'numeric', month: 'long' })
/** "22 Aralık Salı" */
export const weekdayDay = format({ day: 'numeric', month: 'long', weekday: 'long' })
/** "Ara" */
export const shortMonth = format({ month: 'short' })
/** "Aralık 2026" */
export const longMonth = format({ month: 'long', year: 'numeric' })
const fullDay = format({ day: 'numeric', month: 'long', year: 'numeric' })
/** "22 Ara 2026" */
export const formatDay = format({ day: 'numeric', month: 'short', year: 'numeric' })

/** "23 Kasım – 22 Aralık 2026" (yıl farklıysa iki yanda da) */
export function dayRangeLabel(from: string, to: string): string {
  if (from === to) return fullDay(to)
  return `${from.slice(0, 4) === to.slice(0, 4) ? longDay(from) : fullDay(from)} – ${fullDay(to)}`
}

/** Listenin adresindeki gün aralığı; bozuk ya da ters aralık yok sayılır */
export function readDayRange(params: URLSearchParams): { from?: string; to?: string; label?: string } {
  const read = (key: string) => {
    const value = params.get(key) ?? ''
    return isIsoDay(value) ? value : undefined
  }
  const from = read('bas')
  const to = read('bit')
  if (from && to && from > to) return {}
  if (from && to) return { from, to, label: dayRangeLabel(from, to) }
  if (from) return { from, label: `${fullDay(from)} ve sonrası` }
  if (to) return { to, label: `${fullDay(to)} ve öncesi` }
  return {}
}
