import { useQuery } from '@tanstack/react-query'
import type { SessionUser } from '@sepotto/shared'
import { api, ApiRequestError } from '@/lib/api'

export const ME_QUERY_KEY = ['me'] as const

/** Oturumdaki kullanıcı; oturum yoksa null. */
export function useMe() {
  return useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: async () => {
      try {
        return await api<SessionUser>('/auth/me')
      } catch (e) {
        if (e instanceof ApiRequestError && e.status === 401) return null
        throw e
      }
    },
  })
}
