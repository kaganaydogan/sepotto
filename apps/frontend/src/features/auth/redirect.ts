import { homePathFor, isStaff, type SessionUser } from '@sepotto/shared'

/** Karar #110 · girişin ikinci adımı ve kurulumu */
export const TWO_FACTOR_PATH = '/giris/dogrulama'
export const TWO_FACTOR_SETUP_PATH = '/iki-adimli-giris'

/** Giriş Yap ekranına yönlendirilirken taşınan bilgi. */
export interface LoginRedirectState {
  /** Korumalı sayfadan gelindiyse o sayfa: giriş sonrası oraya dönülür. */
  from?: string
  /** Şifre az önce yenilendi: "yeni şifrenizle giriş yapın" mesajı gösterilir. */
  passwordChanged?: boolean
  /** Giriş Yap ile Kayıt Ol arasında geçerken yazılmış e-posta: yeniden yazılmasın */
  email?: string
}

/**
 * Girişten sonra gidilecek adres (Yönlendirme).
 * Korumalı bir bağlantıdan gelindiyse oraya döner; yoksa rolün ana sayfasına gider:
 * üye → Ana Sayfa, yetkili → yönetim alanı.
 */
export function afterLoginPath(user: SessionUser, from: string | undefined): string {
  const safeFrom = sameOriginPath(from)
  // Üye yönetim bağlantısından geldiyse oraya değil kendi ana sayfasına
  if (safeFrom && (isStaff(user.role) || !safeFrom.startsWith('/yonetim'))) return safeFrom
  return homePathFor(user.role)
}

/**
 * Yalnız bu sitenin içindeki bir adres kabul edilir. "//site.com" ve "/\site.com" gibi
 * tarayıcının başka siteye çevirdiği biçimler reddedilir.
 */
function sameOriginPath(path: string | undefined): string | undefined {
  if (!path?.startsWith('/')) return undefined
  const url = new URL(path, window.location.origin)
  return url.origin === window.location.origin ? url.pathname + url.search : undefined
}
