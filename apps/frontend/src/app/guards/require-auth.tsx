import { Link, Navigate, Outlet, useLocation } from 'react-router'
import { ShieldAlertIcon } from 'lucide-react'
import { can, homePathFor, type Permission } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { Button } from '@/components/ui/button'
import { ServerUnavailable } from './server-unavailable'

/**
 * Korumalı rotalar için. Bu yalnız arayüz kolaylığıdır;
 * asıl yetki kontrolü backend'de (SessionGuard / RolesGuard) yapılır.
 *
 * - Oturum yoksa → Giriş Yap (girişten sonra bu sayfaya geri dönülür)
 * - Yetki yoksa → "erişim yetkiniz yok" ekranı (karar #104 · yönetim sayfası `permission` ile, yalnız yöneticiye açık olan `adminOnly` ile)
 * - Aynı sekmede kullanıcı değişirse sayfa baştan kurulur (key): öncekinin yazıp kaydetmediği metin kalmaz (karar #55)
 */
export function RequireAuth({ permission, adminOnly }: { permission?: Permission; adminOnly?: boolean }) {
  const { data: me, isPending, isError, isFetching, refetch } = useMe()
  const location = useLocation()

  if (isPending) return <p className="p-6 text-muted-foreground">Yükleniyor…</p>
  // Oturum bilinemiyor (sunucuya ulaşılamadı): giriş ekranına atma
  if (isError && me === undefined) return <ServerUnavailable onRetry={() => void refetch()} retrying={isFetching} />
  if (!me) {
    const state: LoginRedirectState = { from: location.pathname + location.search }
    return <Navigate to="/giris" replace state={state} />
  }
  if ((permission && !can(me, permission)) || (adminOnly && me.role !== 'ADMIN')) return <Forbidden homePath={homePathFor(me.role)} />
  return <Outlet key={me.id} />
}

export function Forbidden({ homePath }: { homePath: string }) {
  return (
    <div className="mx-auto max-w-md space-y-4 py-10 text-center" role="alert">
      <ShieldAlertIcon className="mx-auto size-10 text-destructive" aria-hidden />
      <h1 className="text-xl font-semibold">Bu sayfaya erişim yetkiniz yok</h1>
      <p className="text-muted-foreground">
        Bu alan yalnız yetkili hesaplara açıktır. Bir yanlışlık olduğunu düşünüyorsanız yöneticiye başvurun.
      </p>
      <Button asChild>
        <Link to={homePath}>Ana sayfaya dön</Link>
      </Button>
    </div>
  )
}
