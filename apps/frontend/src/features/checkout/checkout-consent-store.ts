import { LEGAL_VERSION } from '@sepotto/shared'

/*
 * Sepetim'de verilen iki onay (Ön Bilgilendirme Formu, Mesafeli Satış Sözleşmesi) ödeme sayfasına taşınır (karar #84): ödeme
 * sayfasında onay kutusu yok, belgeler orada siparişe göre doldurulmuş hâliyle açılır. Onay bu sekmede (`sessionStorage`) ve
 * metin sürümüyle tutulur; sürüm değişmişse ya da sekme kapanmışsa yeniden Sepetim'de onaylanır. Sunucu da onayı ve sürümü
 * siparişle birlikte zorunlu tutar ve kaydeder.
 * Onay onu veren kullanıcıya bağlıdır: aynı sekmede başka hesaba geçilince geçmez, kullanıcı değişince
 * `lib/query-client.ts` onu siler.
 */
const KEY = 'sepotto:checkout-consent'

const value = (userId: string) => `${userId}|${LEGAL_VERSION}`

export function saveCheckoutConsent(userId: string) {
  try {
    sessionStorage.setItem(KEY, value(userId))
  } catch {
    /* depolama kapalıysa ödeme sayfası yeniden onay ister */
  }
}

export function hasCheckoutConsent(userId: string | undefined): boolean {
  try {
    return !!userId && sessionStorage.getItem(KEY) === value(userId)
  } catch {
    return false
  }
}

export function clearCheckoutConsent() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* yok say */
  }
}
