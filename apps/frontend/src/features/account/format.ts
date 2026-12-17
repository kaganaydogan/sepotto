/** Hesabım'daki tarih ve telefon yazımı (İstanbul saati) */
const DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'Europe/Istanbul' })
const DAY_YEAR = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })
const TIME = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' })

const sameYear = (d: Date) => d.getFullYear() === new Date().getFullYear()

/** "14 Aralık" (bu yıl) ya da "14 Aralık 2025"; `withYear` her zaman yılla */
export function dateShort(iso: string, withYear = false): string {
  const d = new Date(iso)
  return withYear || !sameYear(d) ? DAY_YEAR.format(d) : DAY.format(d)
}

const dayKey = (d: Date) => DAY_YEAR.format(d)

/** "Bugün 09:12", "Dün 21:40", "12 Kasım" */
export function when(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const yesterday = new Date(now.getTime() - 86_400_000)
  if (dayKey(d) === dayKey(now)) return `Bugün ${TIME.format(d)}`
  if (dayKey(d) === dayKey(yesterday)) return `Dün ${TIME.format(d)}`
  return dateShort(iso)
}

/** "2 saat önce etkin" gibi kısa süre */
export function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000))
  if (minutes < 5) return 'şu an'
  if (minutes < 60) return `${minutes} dakika önce`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} saat önce`
  const days = Math.round(hours / 24)
  return days < 30 ? `${days} gün önce` : dateShort(iso)
}

/** "05000002790" → "0500 000 27 90"; başka biçimler olduğu gibi */
export function phoneText(phone: string | null): string {
  if (!phone) return ''
  const d = phone.replace(/\D/g, '')
  return d.length === 11 ? `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}` : phone
}
