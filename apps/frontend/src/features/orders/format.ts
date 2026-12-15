import { formatPrice, istanbulDay, parseIsoDay } from '@sepotto/shared'

/** Tarihler Türkiye saatiyle; takvim günleri ("2026-12-15") saat diliminden bağımsız */
const TZ = 'Europe/Istanbul'
const dayMonthF = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: TZ })
const dayMonthYearF = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })
const timeF = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: TZ })
const calDayF = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const calWeekdayF = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', timeZone: 'UTC' })

/** "15 Aralık" */
export const dayMonth = (iso: string) => dayMonthF.format(new Date(iso))
/** "15 Aralık 2026" */
export const dayMonthYear = (iso: string) => dayMonthYearF.format(new Date(iso))
/** "15 Aralık, 14:42" */
export const dayTime = (iso: string) => `${dayMonth(iso)}, ${timeF.format(new Date(iso))}`

const calDate = (day: string) => {
  const d = parseIsoDay(day)
  return new Date(Date.UTC(d.year, d.month - 1, d.day))
}
/** Takvim günü: "15 Aralık" */
export const calDay = (day: string) => calDayF.format(calDate(day))
/** Takvim günü: "15 Aralık Salı" */
export const calDayWeekday = (day: string) => `${calDayF.format(calDate(day))} ${calWeekdayF.format(calDate(day))}`

/** Takvim günü bugünden kaç gün sonra (Türkiye günüyle; geçmişte eksi) */
export function daysFromToday(day: string, now = new Date()): number {
  const t = istanbulDay(now)
  return Math.round((calDate(day).getTime() - Date.UTC(t.year, t.month - 1, t.day)) / 86_400_000)
}

export const tl = (n: number) => formatPrice(n, 'TRY')
