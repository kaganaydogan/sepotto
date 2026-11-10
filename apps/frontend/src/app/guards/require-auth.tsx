import { Navigate, Outlet, useLocation } from 'react-router'
import type { Role } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'

/**
 * Korumalı rotalar için. Bu yalnız arayüz kolaylığıdır;
 * asıl yetki kontrolü backend'de (SessionGuard / RolesGuard) yapılır.
 */
export function RequireAuth({ roles }: { roles?: Role[] }) {
  const { data: me, isPending } = useMe()
  const location = useLocation()

  if (isPending) return <p className="p-6 text-muted-foreground">Yükleniyor…</p>
  if (!me) return <Navigate to="/giris" replace state={{ from: location.pathname }} />
  if (roles && !roles.includes(me.role)) return <Navigate to="/" replace />
  return <Outlet />
}
