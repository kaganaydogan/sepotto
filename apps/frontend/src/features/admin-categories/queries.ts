import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  AdminCategoryDetail,
  AdminCategoryTree,
  CreateCategoryInput,
  CreateFieldInput,
  UpdateFieldInput,
} from '@sepotto/shared'
import { api } from '@/lib/api'
import { refreshPublicListings } from '@/features/search/queries'

/** Kategori yönetimi API çağrıları. Bütün anahtarlar ['admin-categories', ...] altında. */
const KEY = ['admin-categories'] as const
const BASE = '/admin/categories'
const path = (...parts: string[]) => [BASE, ...parts.map(encodeURIComponent)].join('/')

export function useCategoryTree() {
  return useQuery({
    queryKey: [...KEY, 'tree'],
    queryFn: () => api<AdminCategoryTree>(BASE),
  })
}

export function useCategoryDetail(id: string) {
  return useQuery({
    queryKey: [...KEY, 'detail', id],
    queryFn: () => api<AdminCategoryDetail>(path(id)),
  })
}

/** Bütün kategori işlemleri güncel detayı döner: önbelleğe yazılır, liste ve ilan verirken görülen liste yenilenir. */
function useCategoryMutation<TVars>(request: (vars: TVars) => Promise<AdminCategoryDetail>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: request,
    onSuccess: (detail) => {
      queryClient.setQueryData([...KEY, 'detail', detail.id], detail)
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'tree'] })
      // Üst kategorinin detayı (alt kategori listesi) ve taşımada eski üst kategori de güncellensin
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'detail'], predicate: (q) => q.queryKey[2] !== detail.id })
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
      // Kategori adı kartlarda, durumu ilanın görünürlüğünde (karar #69): ana sayfa, arama ve ilan sayfası eski kalmasın (#55)
      refreshPublicListings(queryClient)
    },
  })
}

export const useCreateCategory = () =>
  useCategoryMutation((body: CreateCategoryInput) => api<AdminCategoryDetail>(BASE, { method: 'POST', body }))

export const useRenameCategory = () =>
  useCategoryMutation(({ id, name }: { id: string; name: string }) =>
    api<AdminCategoryDetail>(path(id), { method: 'PATCH', body: { name } }),
  )

export const useMoveCategory = () =>
  useCategoryMutation(({ id, parentId }: { id: string; parentId: string }) =>
    api<AdminCategoryDetail>(path(id, 'move'), { method: 'POST', body: { parentId } }),
  )

export const useReorderCategory = () =>
  useCategoryMutation(({ id, direction }: { id: string; direction: 'up' | 'down' }) =>
    api<AdminCategoryDetail>(path(id, 'reorder'), { method: 'POST', body: { direction } }),
  )

/** Karar #94 · taksit sınırı (0–12; null = sınır yok) */
export const useSetInstallments = () =>
  useCategoryMutation(({ id, maxInstallments }: { id: string; maxInstallments: number | null }) =>
    api<AdminCategoryDetail>(path(id, 'installments'), { method: 'PATCH', body: { maxInstallments } }),
  )

export const useSetCategoryActive = () =>
  useCategoryMutation(({ id, active }: { id: string; active: boolean }) =>
    api<AdminCategoryDetail>(path(id, active ? 'activate' : 'deactivate'), { method: 'POST' }),
  )

export const useCreateField = (categoryId: string) =>
  useCategoryMutation((body: CreateFieldInput) =>
    api<AdminCategoryDetail>(path(categoryId, 'fields'), { method: 'POST', body }),
  )

export const useUpdateField = (categoryId: string) =>
  useCategoryMutation(({ fieldId, ...body }: UpdateFieldInput & { fieldId: string }) =>
    api<AdminCategoryDetail>(path(categoryId, 'fields', fieldId), { method: 'PATCH', body }),
  )

export const useReorderField = (categoryId: string) =>
  useCategoryMutation(({ fieldId, direction }: { fieldId: string; direction: 'up' | 'down' }) =>
    api<AdminCategoryDetail>(path(categoryId, 'fields', fieldId, 'reorder'), { method: 'POST', body: { direction } }),
  )

export const useSetFieldActive = (categoryId: string) =>
  useCategoryMutation(({ fieldId, active }: { fieldId: string; active: boolean }) =>
    api<AdminCategoryDetail>(path(categoryId, 'fields', fieldId, active ? 'activate' : 'deactivate'), {
      method: 'POST',
    }),
  )

/** Kayıt başka bir yöneticinin işlemiyle değiştiyse (409/404) güncel hâli göstermek için. */
export function useRefreshCategories() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: KEY })
}
