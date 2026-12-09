import { useSyncExternalStore } from 'react'
import { CART_LIMIT, CART_QUANTITY_MAX, type GuestCartItem } from '@sepotto/shared'

/*
 * Misafir sepeti (karar #83 değişikliği, 2026-12-09): giriş yapmamış kullanıcının sepeti bu tarayıcıda, yalnız ilan numarası ve
 * adet olarak durur. Fiyat ve toplamı sunucu hesaplar (`/cart/preview`); stok sınırı da orada uygulanır (fazla adet stoğa iner).
 * Girişte `/my/cart/merge` ile hesaba aktarılır ve buradan silinir (`use-guest-cart-merge.ts`). Öbür sekmeler `storage`
 * olayıyla aynı sepeti görür. Bozuk ya da elle değiştirilmiş kayıt sessizce düzeltilir (sunucu yine sıkı şemayla denetler).
 */
const KEY = 'sepotto-guest-cart'
const listeners = new Set<() => void>()
let cache: GuestCartItem[] | null = null

function read(): GuestCartItem[] {
  if (cache) return cache
  let items: GuestCartItem[] = []
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (Array.isArray(raw)) {
      const seen = new Set<number>()
      items = raw
        .filter(
          (i): i is GuestCartItem =>
            typeof i === 'object' &&
            i !== null &&
            Number.isInteger(i.number) &&
            i.number > 0 &&
            Number.isInteger(i.quantity) &&
            i.quantity >= 1 &&
            !seen.has(i.number) &&
            !!seen.add(i.number),
        )
        .map((i) => ({ number: i.number, quantity: Math.min(i.quantity, CART_QUANTITY_MAX) }))
        .slice(0, CART_LIMIT)
    }
  } catch {
    items = []
  }
  cache = items
  return items
}

function write(items: GuestCartItem[]) {
  cache = items
  try {
    if (items.length) localStorage.setItem(KEY, JSON.stringify(items))
    else localStorage.removeItem(KEY)
  } catch {
    // Gizli pencere / kota: sepet bu sayfa açık kaldıkça bellekte durur
  }
  listeners.forEach((l) => l())
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    cache = null
    listeners.forEach((l) => l())
  })
}

export const guestCart = {
  items: read,
  /** Ekler (sepettekine eklenir); yeni sonuç adedini döner. Sınır: satır başına 999, en çok 50 farklı ürün. */
  add(number: number, quantity: number): number {
    const items = read()
    const current = items.find((i) => i.number === number)
    if (!current && items.length >= CART_LIMIT) throw new Error(`Sepete en çok ${CART_LIMIT} farklı ürün ekleyebilirsiniz.`)
    const next = Math.min((current?.quantity ?? 0) + quantity, CART_QUANTITY_MAX)
    write(current ? items.map((i) => (i.number === number ? { ...i, quantity: next } : i)) : [...items, { number, quantity: next }])
    return next
  },
  set(number: number, quantity: number) {
    write(read().map((i) => (i.number === number ? { ...i, quantity: Math.min(Math.max(quantity, 1), CART_QUANTITY_MAX) } : i)))
  },
  remove(numbers: number[]) {
    write(read().filter((i) => !numbers.includes(i.number)))
  },
  clear() {
    write([])
  },
  count: () => read().reduce((a, i) => a + i.quantity, 0),
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Misafir sepetinin satırları (değişince bileşen yeniden çizilir) */
export function useGuestCartItems(): GuestCartItem[] {
  return useSyncExternalStore(subscribe, read, () => [])
}
