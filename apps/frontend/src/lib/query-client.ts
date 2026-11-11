import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { ApiRequestError } from './api'
import { ME_QUERY_KEY } from '@/features/auth/use-me'

/**
 * Herhangi bir istek "oturum yok" (401 UNAUTHENTICATED) dönerse oturum sunucuda kapanmıştır
 * (süresi doldu, çıkış başka sekmede yapıldı, hesap askıya alındı). Kullanıcı bilgisi silinir;
 * RequireAuth bunu görüp giriş ekranına yönlendirir.
 */
function onApiError(error: unknown) {
  if (error instanceof ApiRequestError && error.code === 'UNAUTHENTICATED') {
    queryClient.setQueryData(ME_QUERY_KEY, null)
  }
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: onApiError }),
  mutationCache: new MutationCache({ onError: onApiError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // 4xx hatalarında tekrar deneme (yetki yok, bulunamadı...); ağ hatalarında 2 kez dene
      retry: (count, error) => !(error instanceof ApiRequestError && error.status < 500) && count < 2,
    },
  },
})
