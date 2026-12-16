import { formatPrice, istanbulDay } from '@sepotto/shared'

/** Saatler ve günler Türkiye saatiyle */
const TZ = 'Europe/Istanbul'
const timeF = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: TZ })
const weekdayF = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', timeZone: TZ })
const shortDayF = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: TZ })
const longDayF = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: TZ })
const longDayYearF = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })
const monthYearF = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: TZ })

export const clock = (iso: string) => timeF.format(new Date(iso))
export const monthYear = (iso: string) => monthYearF.format(new Date(iso))
export const tl = (n: number) => formatPrice(n, 'TRY')

/** Türkiye günü anahtarı ("2026-12-15"): mesajları günlere ayırır */
export function dayKey(iso: string): string {
  const d = istanbulDay(new Date(iso))
  return `${d.year}-${d.month}-${d.day}`
}

/** Bugünden kaç gün önce (Türkiye günüyle) */
function daysAgo(iso: string, now = new Date()): number {
  const a = istanbulDay(new Date(iso))
  const b = istanbulDay(now)
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000)
}

/** Listede: bugün saat, dün "Dün", bu hafta gün adı, daha eskisi "12 Ara" */
export function listTime(iso: string, now = new Date()): string {
  const n = daysAgo(iso, now)
  if (n <= 0) return clock(iso)
  if (n === 1) return 'Dün'
  if (n < 7) return weekdayF.format(new Date(iso))
  return shortDayF.format(new Date(iso))
}

/** Yazışmadaki gün ayıracı: "Bugün", "Dün", "12 Aralık Cuma"; geçen yıldan "12 Aralık 2025" */
export function dayLabel(iso: string, now = new Date()): string {
  const n = daysAgo(iso, now)
  if (n <= 0) return 'Bugün'
  if (n === 1) return 'Dün'
  return istanbulDay(new Date(iso)).year === istanbulDay(now).year ? longDayF.format(new Date(iso)) : longDayYearF.format(new Date(iso))
}

/** Kişinin baş harf rozetinin rengi: adından türer, her açılışta aynı kalır */
const AVATAR_COLORS = ['#0b7271', '#6d5bd0', '#c2410c', '#0f766e', '#be185d', '#1d4ed8']
export function avatarColor(seed: string): string {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

/** Yazarken uyarı: site dışı ödeme (IBAN, havale, EFT) ve iletişim bilgisi. Karar vermez, mesaj yine gider. */
// Ekli yazım da yakalanır ("havaleyle", "IBAN'ımı", "İBAN"); "eft" yalnız tek başına (başka kelimenin başı olmasın)
const PAYMENT = /\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b|(?<!\p{L})(?:[iİı]ban|havale|eft(?!\p{L}))/iu
export function paymentWarning(text: string): boolean {
  return PAYMENT.test(text)
}
