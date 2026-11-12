import { useLocation, useNavigate } from 'react-router'

/**
 * Formdan İlanlarım'a dönünce gösterilen sonuç şeridi. Köşedeki kısa bildirim birkaç saniyede kayboluyor
 * ve kaçırılabiliyordu; bu şerit kullanıcı kapatana ya da başka sekmeye geçene kadar durur.
 * Bilgi adres durumunda (router state) taşınır: başka sayfaya gidip gelince tekrar çıkmaz.
 */
export interface ResultNotice {
  /** Hangi ilan: kartı vurgulamak için */
  listingId: string
  title: string
  text: string
}

export function useResultNotice() {
  const location = useLocation()
  const navigate = useNavigate()
  const notice = (location.state as { notice?: ResultNotice } | null)?.notice ?? null
  // Kapat: aynı adreste kal, yalnız şerit bilgisini sil (geri tuşunda da yeniden çıkmaz)
  const dismiss = () => void navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  return { notice, dismiss }
}
