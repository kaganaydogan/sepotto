import { useQuery } from '@tanstack/react-query'
import type { CategoryOption } from '@sepotto/shared'
import { api } from '@/lib/api'

/**
 * Aktif kategoriler (ana → alt). Üst menü, ana sayfa, arama ve ilan formu kullanır; herkese açıktır (karar #63).
 */
export function useCategoryOptions() {
  return useQuery({
    queryKey: ['categories', 'options'],
    queryFn: () => api<CategoryOption[]>('/categories', { expect: 'array' }),
    // Kategoriler seyrek değişir; her sayfa geçişinde yeniden sorulmasın
    staleTime: 5 * 60_000,
  })
}

/** İlan Ara sayfasının adresi. Filtreler URL'de tutulur. */
export function searchHref(params: { q?: string; kategori?: string }) {
  const sp = new URLSearchParams()
  if (params.q?.trim()) sp.set('q', params.q.trim())
  if (params.kategori) sp.set('kategori', params.kategori)
  const qs = sp.toString()
  return qs ? `/ilanlar?${qs}` : '/ilanlar'
}
