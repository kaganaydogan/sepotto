import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import type { FavoriteListResponse, FavoriteNumbersResponse } from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { pingFavoritesIcon } from './favorites-icon-ping'

/*
 * Favoriler (karar #79). Kalplerin hepsi (İlan Ara, Ana Sayfa, İlan Detay, Favorilerim) aynı kaynaktan okur:
 * oturumdaki kullanıcının favori ilan numaraları. Biri değişince ötekiler de değişir. Kullanıcı değişince bu önbellek
 * `query-client.ts` tarafından silinir (ortak bilgisayar).
 */
export const FAVORITES_KEY = ['favorites'] as const
const NUMBERS_KEY = [...FAVORITES_KEY, 'numbers'] as const
export const FAVORITE_LIST_KEY = [...FAVORITES_KEY, 'list'] as const

/** Favori ilan numaraları; yalnız oturum açıkken istenir (misafirde boş) */
export function useFavoriteNumbers() {
  const { data: me } = useMe()
  return useQuery({
    queryKey: NUMBERS_KEY,
    queryFn: async () => {
      const body: unknown = await api('/my/favorites/numbers')
      const numbers = (body as Partial<FavoriteNumbersResponse> | null)?.numbers
      // Biçim çalışma anında denetlenir: bozuk yanıt "hiç favori yok" sayılırsa kalpler yanlış yönde istek gönderirdi
      if (!Array.isArray(numbers) || !numbers.every(Number.isInteger)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return numbers
    },
    enabled: !!me,
    staleTime: 60_000,
  })
}

/** Favorilerim listesi (bütün liste tek seferde; arama, süzme ve sıralama tarayıcıda) */
export function useFavoriteList() {
  return useQuery({
    queryKey: FAVORITE_LIST_KEY,
    queryFn: async () => {
      const body: unknown = await api('/my/favorites')
      // Biçim çalışma anında denetlenir: bozuk yanıt boş liste sanılmasın ("Favori listeniz boş" yanlış olurdu), hata ekranına gitsin
      if (!isFavoriteList(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    // Detaydan geri dönünce liste önbellekten hemen çizilir (kaydırma konumu korunur), arka planda tazelenir
    staleTime: 0,
  })
}

/** `GET /my/favorites` yanıtının biçimi: her öğede en az numara ve yayında mı bilgisi */
function isFavoriteList(body: unknown): body is FavoriteListResponse {
  const b = body as Partial<FavoriteListResponse> | null
  return (
    typeof b?.limit === 'number' &&
    Array.isArray(b.items) &&
    b.items.every((f) => typeof f === 'object' && f !== null && Number.isInteger(f.number) && typeof f.available === 'boolean')
  )
}

/**
 * Kalplerin durumunu sunucuyu beklemeden değiştirir (iyimser güncelleme ve geri alma). Numaralar henüz hiç okunmadıysa
 * (ör. doğrudan Favorilerim açıldı) hiçbir şey yazılmaz: eksik bir liste taze veri sayılıp öteki favorilerin kalbini boş
 * göstermesin; kalpler ilk açıldığında numaralar sunucudan gelir.
 */
export function setFavoriteLocal(qc: QueryClient, numbers: number[], on: boolean) {
  qc.setQueryData<number[]>(NUMBERS_KEY, (old) =>
    old === undefined ? undefined : on ? [...old, ...numbers.filter((n) => !old.includes(n))] : old.filter((n) => !numbers.includes(n)),
  )
}

const setLocal = (qc: QueryClient, number: number, on: boolean) => setFavoriteLocal(qc, [number], on)

function failureMessage(error: unknown, adding: boolean): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 'LISTING_NOT_FOUND') return 'Bu ilan artık yayında değil.'
    if (error.code === 'FAVORITES_LIMIT' || error.code === 'OWN_LISTING') return error.message
  }
  return adding
    ? 'Favorilere eklenemedi. Bağlantınızı kontrol edip tekrar deneyin.'
    : 'Favorilerden çıkarılamadı. Bağlantınızı kontrol edip tekrar deneyin.'
}

/**
 * Bir ilanın favori durumu ve değiştirme işlemi.
 * - Kalp tıklanınca hemen dolar/boşalır; sunucu reddederse eski hâline döner ve nedeni söylenir (yanlış başarı gösterilmez:
 *   "eklendi" bildirimi sunucu onayından sonra çıkar).
 * - Aynı ilanın istekleri sırayla gider (`scope`): art arda tıklamada son tıklama geçerli olur, istekler yarışmaz. Hata olunca
 *   eski hâle dönmek ve sunucudan yeniden okumak yalnız sıradaki SON istekte yapılır: arkadan gelen tıklamanın iyimser
 *   durumunu ezmesin, yeniden okuma o istek sunucuya varmadan dönmesin.
 * - Numaralar bilinmeden kalbe basılırsa istek gitmez (hangi işlemin istendiği bilinmez): yükleniyorsa bir şey yapılmaz, okunamadıysa
 *   söylenir ve yeniden okunur.
 * - Misafir giriş sayfasına gider, girişten sonra aynı sayfaya döner. Favoriye kendiliğinden EKLENMEZ: ekleme isteği adrese
 *   konsaydı, başkasının hazırladığı bir bağlantı kullanıcının listesine ilan ekletebilirdi.
 */
export function useFavorite(number: number) {
  const { data: me, isPending: mePending } = useMe()
  const { data: numbers, isError: numbersFailed, refetch: refetchNumbers } = useFavoriteNumbers()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()

  const mutationKey = ['favorite', number]
  /** Bu ilan için sırada başka istek var mı (çalışan istek de sayılır) */
  const lastInLine = () => qc.isMutating({ mutationKey }) <= 1

  const mutation = useMutation({
    mutationKey,
    scope: { id: `favorite-${number}` },
    mutationFn: (add: boolean) => api(`/my/favorites/${number}`, { method: add ? 'PUT' : 'DELETE' }),
    onMutate: async (add) => {
      // Yoldaki eski bir okuma iyimser durumu ezmesin
      await qc.cancelQueries({ queryKey: NUMBERS_KEY })
      setLocal(qc, number, add)
    },
    onError: (error, add) => {
      if (lastInLine()) setLocal(qc, number, !add)
      toast.error(failureMessage(error, add), { id: `favorite-${number}` })
    },
    onSuccess: (_data, add) => {
      if (!add) return
      pingFavoritesIcon()
      // Sabit kimlik: art arda eklemede bildirimler üst üste yığılmaz, yenisi eskisinin yerine geçer
      // Sağ altta, 3 sn (bilinçli karar): üstteki menüyü ve sepet bildirimini kapatmasın
      toast.success('Favorilerinize eklendi.', {
        id: 'favorite-added',
        position: 'bottom-right',
        duration: 3000,
        action: { label: 'Favorilerim', onClick: () => void navigate('/favorilerim') },
      })
    },
    onSettled: (_data, error) => {
      void qc.invalidateQueries({ queryKey: FAVORITE_LIST_KEY })
      // Hata varsa sunucudaki gerçek durum okunur; sıradaki son istek bitince (öncekiler onu ezmesin)
      if (error && lastInLine()) void qc.invalidateQueries({ queryKey: NUMBERS_KEY })
    },
  })

  const toggle = () => {
    if (mePending) return
    if (me && numbers === undefined) {
      if (numbersFailed) {
        toast.error('Favorileriniz yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.', { id: 'favorite-numbers' })
        void refetchNumbers()
      }
      return
    }
    if (!me) {
      const state: LoginRedirectState = { from: location.pathname + location.search }
      void navigate('/giris', { state })
      return
    }
    mutation.mutate(!(numbers ?? []).includes(number))
  }

  return { on: !!me && (numbers ?? []).includes(number), toggle }
}
