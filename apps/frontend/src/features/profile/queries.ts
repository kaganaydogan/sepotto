import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { MyProfile, UpdateProfileInput } from '@sepotto/shared'
import { api } from '@/lib/api'
import { refreshPublicListings } from '@/features/search/queries'

/** Profilim. Kişiye özel veri: kullanıcı değişince `lib/query-client.ts` bunu da siler (#55). */
export const PROFILE_KEY = ['my-profile'] as const

export function useMyProfile() {
  return useQuery({
    queryKey: PROFILE_KEY,
    queryFn: () => api<MyProfile>('/my/profile'),
    // İlan sayıları başka ekranlarda (İlanlarım, moderatör onayı) değişir: sayfa her açılışta sunucuya sorar,
    // elde eski veri varsa yenilenirken ekranda kalır.
    staleTime: 0,
  })
}

/** Telefon + görünürlük kaydı. Yanıt yeni profildir; satıcı özeti (İlan Detay) de eski telefonu göstermesin. */
export function useUpdateProfile() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateProfileInput) => api<MyProfile>('/my/profile', { method: 'PATCH', body }),
    onSuccess: (profile) => {
      queryClient.setQueryData(PROFILE_KEY, profile)
      refreshPublicListings(queryClient)
    },
  })
}
