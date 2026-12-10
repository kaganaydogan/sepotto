import { LEGAL_VERSION } from '@sepotto/shared'

/*
 * Sepetim'de verilen iki onay (Ön Bilgilendirme Formu, Mesafeli Satış Sözleşmesi) ödeme sayfasına taşınır (karar #84): ödeme
 * sayfasında onay kutusu yok, belgeler orada siparişe göre doldurulmuş hâliyle açılır. Onay bu sekmede (`sessionStorage`) ve
 * metin sürümüyle tutulur; sürüm değişmişse ya da sekme kapanmışsa yeniden Sepetim'de onaylanır. Sunucu da onayı ve sürümü
 * siparişle birlikte zorunlu tutar ve kaydeder.
 */
const KEY = 'sepotto:checkout-consent'

export function saveCheckoutConsent() {
  try {
    sessionStorage.setItem(KEY, LEGAL_VERSION)
  } catch {
    /* depolama kapalıysa ödeme sayfası yeniden onay ister */
  }
}

export function hasCheckoutConsent(): boolean {
  try {
    return sessionStorage.getItem(KEY) === LEGAL_VERSION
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
