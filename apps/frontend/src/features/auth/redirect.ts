import { homePathFor, isStaff, type SessionUser } from '@sepotto/shared'

/** Korumalı sayfadan girişe yönlendirilirken taşınan bilgi: giriş sonrası oraya dönülür. */
export interface LoginRedirectState {
  from?: string
}

/**
 * Girişten sonra gidilecek adres (Yönlendirme).
 * Korumalı bir bağlantıdan gelindiyse oraya döner; yoksa rolün ana sayfasına gider:
 * üye → Ana Sayfa, yetkili → yönetim alanı.
 */
export function afterLoginPath(user: SessionUser, from: string | undefined): string {
  // Yalnız uygulama içi adres ("//site.com" gibi dış adreslere yönlendirme yapılmaz)
  const safeFrom = from?.startsWith('/') && !from.startsWith('//') ? from : undefined
  // Üye yönetim bağlantısından geldiyse oraya değil kendi ana sayfasına
  if (safeFrom && (isStaff(user.role) || !safeFrom.startsWith('/yonetim'))) return safeFrom
  return homePathFor(user.role)
}
