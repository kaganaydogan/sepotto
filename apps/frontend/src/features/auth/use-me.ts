import { useQuery } from '@tanstack/react-query'
import type { Role } from '@sepotto/shared'
import { api, ApiRequestError } from '@/lib/api'

export interface Me {
  id: string
  email: string
  firstName: string
  lastName: string
  role: Role
}

/** Oturumdaki kullanıcı; oturum yoksa null. */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api<Me>('/auth/me')
      } catch (e) {
        if (e instanceof ApiRequestError && e.status === 401) return null
        throw e
      }
    },
  })
}
