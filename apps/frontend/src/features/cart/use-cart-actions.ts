import { toast } from 'sonner'
import type { CartLine } from '@sepotto/shared'
import { cartError, useAddToCart, useRemoveFromCart, useSaveForLater } from './queries'
import { useRemovedLines, type RemovedLine } from './use-removed-lines'

/**
 * Sepet satırının işlemleri; sepet sayfası ve yan panel aynısını kullanır. Kaldırma ve "Favorilere taşı" sunucu onaylayınca
 * satırın yerinde "Geri al" izi bırakır; geri alma aynı adetle yeniden ekler (bu arada stok azaldıysa nedeni söylenir).
 */
export function useCartActions() {
  const { removed, add: mark, drop, clear } = useRemovedLines()
  const remove = useRemoveFromCart()
  const save = useSaveForLater()
  const restore = useAddToCart()
  const busy = (n: number) =>
    (remove.isPending && remove.variables === n) ||
    (save.isPending && save.variables === n) ||
    (restore.isPending && restore.variables?.number === n)

  const removeLine = (line: CartLine, index: number, onDone?: () => void) =>
    remove.mutate(line.number, {
      onSuccess: () => {
        mark({ number: line.number, title: line.title, quantity: line.quantity, index, kind: 'removed', ...groupOf(line) })
        onDone?.()
      },
      onError: (e) => toast.error(cartError(e, 'Ürün sepetten çıkarılamadı. Bağlantınızı kontrol edip tekrar deneyin.')),
    })

  const saveLine = (line: CartLine, index: number, onDone?: () => void) =>
    save.mutate(line.number, {
      onSuccess: () => {
        mark({ number: line.number, title: line.title, quantity: line.quantity, index, kind: 'saved', ...groupOf(line) })
        onDone?.()
      },
      onError: (e) => toast.error(cartError(e, 'Ürün favorilere taşınamadı. Bağlantınızı kontrol edip tekrar deneyin.')),
    })

  const undo = (r: RemovedLine, onDone?: () => void) =>
    restore.mutate(
      { number: r.number, quantity: r.quantity },
      {
        onSuccess: () => {
          drop(r.number)
          onDone?.()
        },
        onError: (e) => {
          drop(r.number)
          toast.error(cartError(e, 'Ürün sepete geri eklenemedi.'))
        },
      },
    )

  return { removed, removeLine, saveLine, undo, busy, clear }
}

const groupOf = (l: CartLine) => ({ group: l.seller.handle, groupName: l.seller.displayName, groupOthers: l.seller.otherListings })

/** Satırlar ve izler birlikte, sepetteki sırasıyla (iz, kaldırılan satırın yerinde) */
export function withRemoved<T extends { number: number }>(lines: T[], removed: RemovedLine[]): ({ line: T } | { gone: RemovedLine })[] {
  const out: ({ line: T } | { gone: RemovedLine })[] = lines
    .filter((l) => !removed.some((r) => r.number === l.number))
    .map((line) => ({ line }))
  for (const r of [...removed].sort((a, b) => a.index - b.index)) out.splice(Math.min(r.index, out.length), 0, { gone: r })
  return out
}
