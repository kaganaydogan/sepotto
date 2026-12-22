import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import type { SessionUser } from '@sepotto/shared'
import { ApiRequestError } from './api'
import { ME_QUERY_KEY } from '@/features/auth/use-me'
import { clearCheckoutConsent } from '@/features/checkout/checkout-consent-store'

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
 * Bu sekmedeki kullanıcı değişince (giriş yapıldı, oturum kapandı ya da başka sekmede başka hesapla girildi) bellekteki
 * veri silinir: önceki kullanıcının ilanları, taslakları, "Sizin ilanınız" etiketi ve satıcı telefonları sonrakine
 * görünmez (ortak bilgisayar). Misafirken yüklenen sayfalar da girişten sonra yeni kullanıcıya göre yeniden istenir
 * (karar #63). Açık sayfanın verisi hemen yeniden istenir; oturum isteyen sayfalar kapandığı için istenmez.
 * Aynı kişinin rolü değişince de silinir: rolü düşürülen yöneticide kişi ve sipariş verisi kalmaz (karar #96).
 * `undefined`: oturum henüz bilinmiyor (sayfa yeni açıldı); ilk bilgi "değişiklik" sayılmaz.
 */
let currentUserId: string | null | undefined
let currentRole: string | undefined
const isPrivate = (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== ME_QUERY_KEY[0]

queryClient.getQueryCache().subscribe((event) => {
  if (event.type !== 'updated' || isPrivate(event.query)) return
  const me = event.query.state.data as SessionUser | null | undefined
  if (me === undefined) return // henüz bilinmiyor (yükleniyor ya da sunucuya ulaşılamadı): kullanıcı değişti sayılmaz
  const previous = currentUserId
  const previousRole = currentRole
  currentUserId = me?.id ?? null
  currentRole = me?.role
  if (previous === undefined || (previous === currentUserId && previousRole === currentRole)) return
  void queryClient.resetQueries({ predicate: isPrivate })
  // Önceki kullanıcının ödeme onayı da gider; onay zaten kullanıcıya bağlı, bu ikinci kilit
  if (previous !== currentUserId) clearCheckoutConsent()
})
