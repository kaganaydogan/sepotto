import { useQuery } from '@tanstack/react-query'
import type { SessionUser } from '@sepotto/shared'
import { api, ApiRequestError, isServerUnavailable } from '@/lib/api'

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
    // Sekmeye her dönüşte oturum yeniden sorulur: başka sekmede çıkış yapıldıysa veya hesap
    // askıya alındıysa kullanıcı hemen giriş ekranına döner.
    refetchOnWindowFocus: 'always',
    // Sunucuya ulaşılamıyorsa (pnpm dev yeni açıldı, backend yeniden derleniyor) ~15 sn sabırla tekrar dene.
    // Bu sürede "Yükleniyor" görünür; kullanıcı yanlışlıkla giriş ekranına atılmaz.
    retry: (count, e) => (isServerUnavailable(e) ? count < 10 : count < 2 && !(e instanceof ApiRequestError && e.status < 500)),
    retryDelay: 1_500,
  })
}
