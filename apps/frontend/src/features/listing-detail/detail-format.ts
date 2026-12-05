import { cityByName, type CalendarDay, type ItemCondition } from '@sepotto/shared'
import { readFilters, searchPageHref, withFilter, type SearchFilters } from '@/features/search/search-params'

/** İlan Detay'ın düz yardımcıları (bileşen dosyası yalnız bileşen dışa aktarır: hızlı yenileme bozulmasın) */

/** Aramanın tek bir süzgeçle açılmış adresi (marka, şehir, durum bağlantıları) */
export const searchWith = (change: Partial<SearchFilters>) => searchPageHref(withFilter(readFilters(new URLSearchParams()), change))
export const cityHref = (city: string) => {
  const c = cityByName(city)
  return c ? searchWith({ sehir: c.code }) : null
}
export const conditionHref = (c: ItemCondition) => searchWith({ durum: c })

/** rem → px, sayfanın gerçek kök yazı boyutuyla (tarayıcıda büyük yazı seçiliyse 16 değil; çubuk da ona göre aşağıdadır) */
const rem = (v: string) => parseFloat(v) * (v.trim().endsWith('rem') ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 : 1)

/**
 * Sayfa içi bölüme yumuşak kaydırma (karar #81): bölüm çubuğu ve fiyatın altındaki "Taksit seçenekleri" gibi bağlantılar aynı yolu
 * kullanır. Aşağı kayınca üst menü gizlenir, yukarı kayınca geri gelir: çubuğun kaydırma SONUNDAKİ yeri hesaba katılır. Odak bölüm
 * başlığına geçer (klavye ve ekran okuyucu oradan devam eder); adres geçmişe yeni kayıt eklenmeden güncellenir.
 */
export function jumpToSection(id: string): boolean {
  const target = document.getElementById(id)
  const nav = document.querySelector<HTMLElement>('.detail-jump')
  if (!target || !nav) return false
  const css = getComputedStyle(nav)
  const down = target.getBoundingClientRect().top > nav.getBoundingClientRect().bottom
  const barTop = rem(css.getPropertyValue(down ? '--jump-hidden' : '--jump-shown') || '0')
  const top = window.scrollY + target.getBoundingClientRect().top - barTop - nav.offsetHeight - 16
  window.scrollTo({ top, behavior: 'smooth' })
  const heading = target.querySelector<HTMLElement>('h2')
  if (heading) {
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  }
  history.replaceState(history.state, '', `#${id}`)
  return true
}

const asDate = (d: CalendarDay) => new Date(Date.UTC(d.year, d.month - 1, d.day))
const dayMonth = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const weekday = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', timeZone: 'UTC' })

/** "7 Aralık Pazartesi" (kargoya verme günü; karar #81) */
export const formatShipDay = (d: CalendarDay) => `${dayMonth.format(asDate(d))} ${weekday.format(asDate(d))}`

/** "8–10 Aralık" ya da ay değişirse "30 Aralık – 2 Ocak" (tahmini teslim aralığı) */
export function formatDayRange(from: CalendarDay, to: CalendarDay): string {
  if (from.year === to.year && from.month === to.month) return `${from.day}–${dayMonth.format(asDate(to))}`
  return `${dayMonth.format(asDate(from))} – ${dayMonth.format(asDate(to))}`
}

/**
 * Stok yazısı (karar #74): 5 ve üstü "Stokta", 2–4 "Son N adet", 1 "Son 1 adet", 0 "Tükendi". Alıcıyı sıkıştıran
 * baskı ("acele edin") yazılmaz; az kalan stok yalnız sakin bir uyarı rengiyle söylenir.
 */
export function stockStatus(stock: number): { tone: 'ok' | 'low' | 'out'; label: string } {
  if (stock <= 0) return { tone: 'out', label: 'Tükendi' }
  if (stock < 5) return { tone: 'low', label: `Son ${stock} adet` }
  return { tone: 'ok', label: 'Stokta' }
}

