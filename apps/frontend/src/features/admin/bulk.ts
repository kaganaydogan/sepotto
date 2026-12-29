import { useState } from 'react'

/**
 * Karar #129 · listede çoklu seçim. Seçilen kaydın o anki hâli (sürümü) saklanır: liste kendiliğinden tazelenip kayıt değişirse eski
 * sürümle gönderilir ve sunucu "değişti" der (görülmeyen içeriğe karar verilmesin). Sekme ya da sayfa (`scope`) değişince sıfırlanır.
 */
export function useBulk<T>(scope: string, rows: { key: string; value: T; off?: boolean }[]) {
  const [state, setState] = useState<{ scope: string; picked: Map<string, T> }>({ scope, picked: new Map() })
  const picked = state.scope === scope ? state.picked : new Map<string, T>()
  const usable = rows.filter((r) => !r.off)
  // Listeden çıkan kayıt (başkası karar verdi) seçili sayılmaz
  const chosen = usable.filter((r) => picked.has(r.key)).map((r) => ({ key: r.key, value: picked.get(r.key)! }))
  const save = (next: Map<string, T>) => setState({ scope, picked: next })
  return {
    chosen,
    all: usable.length > 0 && chosen.length === usable.length,
    has: (key: string) => picked.has(key),
    toggle: (key: string, value: T) => {
      const next = new Map(picked)
      if (!next.delete(key)) next.set(key, value)
      save(next)
    },
    pickAll: () => save(new Map(usable.map((r) => [r.key, picked.get(r.key) ?? r.value]))),
    clear: () => save(new Map()),
  }
}
export type Bulk<T> = ReturnType<typeof useBulk<T>>
