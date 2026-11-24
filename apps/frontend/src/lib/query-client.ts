import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import type { SessionUser } from '@sepotto/shared'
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

/**
 * Bu sekmedeki kullanıcı değişince (oturum kapandı ya da başka sekmede başka hesapla girildi) önceki kullanıcının
 * bellekteki verisi silinir: ilanları, taslakları, "Sizin ilanınız" etiketi sonraki kullanıcıya görünmez (evde
 * ortak bilgisayar). Çıkış Yap zaten sayfayı yeniler; bu, çıkış düğmesinden geçmeyen yollar içindir.
 */
let currentUserId: string | null = null
const isPrivate = (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== ME_QUERY_KEY[0]

queryClient.getQueryCache().subscribe((event) => {
  if (event.type !== 'updated' || isPrivate(event.query)) return
  const me = event.query.state.data as SessionUser | null | undefined
  if (me === undefined) return // henüz bilinmiyor (yükleniyor ya da sunucuya ulaşılamadı): kullanıcı değişti sayılmaz
  const previous = currentUserId
  currentUserId = me?.id ?? null
  if (previous === null || previous === currentUserId) return
  // Yeni kullanıcı varsa açık sayfanın verisi onun oturumuyla yeniden istenir; yoksa yalnız silinir
  if (me) void queryClient.resetQueries({ predicate: isPrivate })
  else queryClient.removeQueries({ predicate: isPrivate })
})
