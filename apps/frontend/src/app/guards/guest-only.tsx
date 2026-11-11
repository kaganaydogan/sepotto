import { Navigate, Outlet } from 'react-router'
import { useMe } from '@/features/auth/use-me'

/** Yalnız oturumu olmayanların göreceği sayfalar (Kayıt Ol, Giriş Yap). Oturum açıksa ana sayfaya gönderir. */
export function GuestOnly() {
  const { data: me, isPending } = useMe()

  if (isPending) return <p className="p-6 text-muted-foreground">Yükleniyor…</p>
  if (me) return <Navigate to="/" replace />
  return <Outlet />
}
