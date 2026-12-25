import { Navigate, Outlet, useLocation } from 'react-router'
import { isHalfSession } from '@sepotto/shared'
import { useRawSession } from '@/features/auth/use-me'
import { TWO_FACTOR_PATH, afterLoginPath, type LoginRedirectState } from '@/features/auth/redirect'
import { ServerUnavailable } from './server-unavailable'

/**
 * Yalnız oturumu olmayanların göreceği sayfalar (Kayıt Ol, Giriş Yap).
 * Oturum açıksa (veya giriş az önce başarılı olduysa) kullanıcı rolüne göre yönlendirilir.
 * Girişten sonraki yönlendirme de buradan yapılır; tek yerde durur.
 */
export function GuestOnly() {
  const { data: me, isPending, isError, isFetching, refetch } = useRawSession()
  const location = useLocation()

  if (isPending) return <p className="p-6 text-muted-foreground">Yükleniyor…</p>
  if (isError && me === undefined) return <ServerUnavailable onRetry={() => void refetch()} retrying={isFetching} />
  if (me && isHalfSession(me.twoFactor)) {
    // Karar #110 · şifre doğru, kod bekleniyor. Kayıt Ol açık kalır; Giriş Yap kaldığı adıma götürür
    return location.pathname === '/kayit' ? <Outlet /> : <Navigate to={TWO_FACTOR_PATH} replace state={location.state} />
  }
  if (me) {
    const from = (location.state as LoginRedirectState | null)?.from
    return <Navigate to={afterLoginPath(me, from)} replace />
  }
  return <Outlet />
}
