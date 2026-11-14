/** Tarihler her zaman Türkiye saatiyle gösterilir (sunucu/tarayıcı saat dilimi ne olursa olsun). */
const TZ = 'Europe/Istanbul'

const dateTime = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ })
const dateOnly = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: TZ })
const longDate = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long', timeZone: TZ })
const timeOnly = new Intl.DateTimeFormat('tr-TR', { timeStyle: 'short', timeZone: TZ })
/** Gün anahtarı: "2026-11-11" (gruplama için; en-CA biçimi YYYY-MM-DD verir) */
const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TZ })

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))
export const formatDate = (iso: string) => dateOnly.format(new Date(iso))
export const formatTime = (iso: string) => timeOnly.format(new Date(iso))
export const dayKey = (iso: string | Date) => dayKeyFormat.format(new Date(iso))

const relative = new Intl.RelativeTimeFormat('tr', { numeric: 'auto' })
/** 2 gün ve fazlası için sayıyla: "auto" biçimi 2 gün önceye eski bir söyleyişle "evvelsi gün" diyor */
const relativeNumeric = new Intl.RelativeTimeFormat('tr', { numeric: 'always' })

/** "3 dakika önce", "dün", "5 gün önce" — bekleyen başvurunun ne kadar süredir beklediğini göstermek için. */
export function formatRelative(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 60) return 'az önce'
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (abs < 86_400) return relative.format(Math.round(seconds / 3600), 'hour')
  if (abs < 30 * 86_400) {
    const days = Math.round(seconds / 86_400)
    return (Math.abs(days) >= 2 ? relativeNumeric : relative).format(days, 'day')
  }
  return formatDate(iso)
}

/** Gün başlığı: "Bugün", "Dün" veya "9 Kasım 2026 Pazartesi" */
export function formatDayHeading(iso: string, now = new Date()): string {
  const key = dayKey(iso)
  if (key === dayKey(now)) return 'Bugün'
  if (key === dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return 'Dün'
  return longDate.format(new Date(iso))
}
