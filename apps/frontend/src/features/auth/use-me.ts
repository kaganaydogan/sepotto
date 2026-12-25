import { useQuery } from '@tanstack/react-query'
import { isHalfSession, type SessionUser } from '@sepotto/shared'
import { api, ApiRequestError, isServerUnavailable } from '@/lib/api'

export const ME_QUERY_KEY = ['me'] as const

/** Karar #110: ikinci adımı eksik oturum site için girilmemiş sayılır */
const signedIn = (me: SessionUser | null) => (me && !isHalfSession(me.twoFactor) ? me : null)
const asIs = (me: SessionUser | null) => me

/** Oturumdaki kullanıcı; oturum yoksa ya da doğrulama kodu bekleniyorsa null. */
export const useMe = () => useSession(signedIn)

/** Kod bekleyen oturum dahil. Yalnız giriş ekranlarının yönlendirmesi kullanır. */
export const useRawSession = () => useSession(asIs)

function useSession(select: (me: SessionUser | null) => SessionUser | null) {
  return useQuery({
    select,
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
    // Son deneme başarısızsa yeni bir bileşenin ekrana gelmesi yeniden istek göndermez (`retryOnMount`). TanStack Query 5'te verisi
    // olmayan sorgu yeniden denenirken "yükleniyor"a döner; yükleme bitince ekrana gelen ve oturumu soran parçalar (üst menü) her gelişte yeni istek
    // açıp sorguyu yine "yükleniyor"a çeviriyordu: istek döngüsü, ekranda sonsuz yükleme. Yeniden deneme: "Tekrar dene", sekmeye dönüş.
    retryOnMount: false,
    // Sunucuya ulaşılamıyorsa (pnpm dev yeni açıldı, backend yeniden derleniyor) ~15 sn sabırla tekrar dene.
    // Bu sürede "Yükleniyor" görünür; kullanıcı yanlışlıkla giriş ekranına atılmaz.
    retry: (count, e) => (isServerUnavailable(e) ? count < 10 : count < 2 && !(e instanceof ApiRequestError && e.status < 500)),
    retryDelay: 1_500,
  })
}
