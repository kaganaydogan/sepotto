import { useSyncExternalStore } from 'react'

/**
 * Yan panelin durumu (karar #83: eklenince açılan sepet paneli). Panel sitede tek yerde kurulur (AppLayout); ekleyen her yer
 * (İlan Detay, Favorilerim, boş sepet) yalnız `openCartDrawer(no)` der.
 */
let state: { open: boolean; number: number | null } = { open: false, number: null }
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function openCartDrawer(number: number) {
  state = { open: true, number }
  emit()
}
export function closeCartDrawer() {
  if (!state.open) return
  state = { ...state, open: false }
  emit()
}
export function useCartDrawer() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  )
}
