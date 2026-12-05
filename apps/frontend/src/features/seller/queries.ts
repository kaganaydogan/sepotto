import { useInfiniteQuery } from '@tanstack/react-query'
import { isSellerHandle, nextSearchPage, type SellerPage } from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'

/** Satıcı sayfasının adresi (karar #81) */
export const sellerHref = (handle: string) => `/satici/${handle}`

/** Önbellek anahtarı: yayındaki ilanlar değişince (`refreshPublicListings`) satıcı sayfası da yeniden istenir */
export const SELLER_PAGE_KEY = 'seller-page'

/**
 * Yanıtın biçimi çalışma anında denetlenir (kurallar: özel biçimli yanıtı çağıran denetler): satıcısı ya da sayfalaması eksik
 * yanıt sayfayı çökertmesin, `INVALID_RESPONSE` olsun; sayfa "yeniden dene" ile toparlanır.
 */
function isSellerPage(body: unknown): body is SellerPage {
  const b = body as Partial<Record<keyof SellerPage, Record<string, unknown>>> | null
  const s = b?.seller
  const l = b?.listings
  return (
    !!s &&
    !!l &&
    ['handle', 'displayName', 'initials', 'memberSince'].every((k) => typeof s[k] === 'string') &&
    typeof s.listingCount === 'number' &&
    typeof s.emailVerified === 'boolean' &&
    Array.isArray(l.items) &&
    [l.total, l.page, l.pageSize].every((n) => typeof n === 'number' && Number.isFinite(n))
  )
}

/**
 * Karar #81 · satıcı sayfası: GET /sellers/:handle sayfa sayfa ("Daha fazla göster" sonrakini ekler). Biçimi bozuk adres API'ye
 * hiç sorulmaz (sayfa doğrudan "Satıcı bulunamadı" der). Kullanıcı değişince bellek sıfırlanır (lib/query-client.ts): kartlardaki
 * "Sizin ilanınız" yeni hesaba göre gelir. Aynı oturumda ilan kaldırılınca, tükenince ya da hesap askıya alınınca
 * `refreshPublicListings` bunu da yeniletir.
 */
export function useSellerPage(handle: string | undefined) {
  return useInfiniteQuery({
    queryKey: [SELLER_PAGE_KEY, handle],
    queryFn: async ({ pageParam }) => {
      const body: unknown = await api(`/sellers/${handle}?page=${pageParam}`)
      if (!isSellerPage(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    initialPageParam: 1,
    getNextPageParam: (last) => nextSearchPage(last.listings),
    enabled: isSellerHandle(handle),
    staleTime: 30_000,
  })
}
