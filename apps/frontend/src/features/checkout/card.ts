import { TEST_CARDS, cardBrandOf, luhnValid, testCardOf, type CardBrand } from '@sepotto/shared'

/*
 * Kart (karar #84). Her şey tarayıcıda olur: kart numarası, son kullanma tarihi ve güvenlik kodu sunucuya GİTMEZ, hiçbir
 * yere kaydedilmez. Yalnız bilinen test kartları kabul edilir; gerçek bir numara "yalnız test kartları geçer" hatasıyla reddedilir.
 */

export interface CardFields {
  number: string
  holder: string
  expiry: string
  cvc: string
}
export const EMPTY_CARD: CardFields = { number: '', holder: '', expiry: '', cvc: '' }

export const digitsOf = (s: string) => s.replace(/\D/g, '')
/** "4242424242424242" → "4242 4242 4242 4242" */
export const groupDigits = (d: string) => d.replace(/(\d{4})(?=\d)/g, '$1 ')

/*
 * Banka adı, yalnız tanıtım içindir (ürün kararı, 2026-12-09): gerçek bir BIN listesi (bankaların numara aralıkları) herkese
 * açık değil ve kaynağı belirsiz bir liste kullanılmadı. Kartın ilk 6 hanesinden bu listeden bir banka SEÇİLİR: aynı numara her
 * seferinde aynı bankayı gösterir, ama gerçek bankayla ilgisi yoktur. Logolar kullanılmaz (bankaların markası), yalnız ad yazılır.
 */
const BANKS = [
  'Ziraat Bankası',
  'Akbank',
  'Garanti BBVA',
  'İş Bankası',
  'Yapı Kredi',
  'VakıfBank',
  'Halkbank',
  'QNB',
  'DenizBank',
  'TEB',
  'ING',
  'Kuveyt Türk',
] as const

export interface CardBank {
  name: string
  kind: 'Kredi kartı' | 'Banka kartı'
}

/** İlk 6 haneden (yoksa null) tanıtım bankası ve kart türü; FNV-1a özeti: komşu numaralar farklı bankaya düşer */
export function bankFor(digits: string): CardBank | null {
  if (digits.length < 6) return null
  let h = 0x811c9dc5
  for (const ch of digits.slice(0, 6)) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return { name: BANKS[h % BANKS.length], kind: (h >>> 8) % 3 === 0 ? 'Banka kartı' : 'Kredi kartı' }
}

export const brandOf = (digits: string): CardBrand | null => cardBrandOf(digits)

export type CardCheck =
  | { ok: true; digits: string; brand: CardBrand; declined: boolean }
  | { ok: false; field: keyof CardFields; message: string }
  | { ok: false; field: 'number'; message: string; notTest: true }

/** Alanların biçimi, son kullanma tarihi (bugünden sonra) ve kartın test kartı olup olmadığı */
export function checkCard(c: CardFields, now = new Date()): CardCheck {
  const digits = digitsOf(c.number)
  if (digits.length !== 16) return { ok: false, field: 'number', message: 'Kart numarası 16 hane olmalı.' }
  if (!luhnValid(digits)) return { ok: false, field: 'number', message: 'Kart numarası geçerli değil; haneleri kontrol edin.' }
  if (c.holder.trim().length < 3) return { ok: false, field: 'holder', message: 'Kart sahibinin adını yazın.' }
  const m = /^(\d{2})\/(\d{2})$/.exec(c.expiry)
  const month = m ? Number(m[1]) : 0
  const valid = !!m && month >= 1 && month <= 12 && new Date(2000 + Number(m[2]), month, 1) > now
  if (!valid) return { ok: false, field: 'expiry', message: 'Son kullanma tarihi geçerli değil.' }
  if (!/^\d{3}$/.test(c.cvc)) return { ok: false, field: 'cvc', message: 'Güvenlik kodu 3 hane olmalı.' }
  const test = testCardOf(digits)
  if (!test) return { ok: false, field: 'number', message: 'Bu tanıtım sitesinde yalnız test kartları geçer.', notTest: true }
  return { ok: true, digits, brand: test.brand, declined: test.result === 'DECLINED' }
}

export { TEST_CARDS }
