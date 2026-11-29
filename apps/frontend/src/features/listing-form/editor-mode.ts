import type { MyListing } from '@sepotto/shared'
import type { ResultNotice } from '@/features/my-listings/use-result-notice'

/**
 * Formun hangi amaçla açıldığı (İlan Ver, İlan Düzenle). Akış ve metinler buna göre değişir:
 * - new / draft: yeni ilan; "Taslak kaydet" + "Onaya gönder"
 * - rejected: moderatörün gerekçesine göre düzelt, yeniden gönder
 * - inactive: pasif ilan; kaydedilir, hazır olunca yeniden yayına gönderilir (kategorisi kapandıysa da düzeltilebilir)
 * - published: yayındaki ilan; ara kayıt YOK. "Kaydet ve onaya gönder" yeni hâli tek seferde kaydeder ve ilan
 *   yeniden onaya gider (karar #6, #49). Vazgeçilirse ilan olduğu gibi yayında kalır.
 */
export type EditorMode = 'new' | 'draft' | 'rejected' | 'inactive' | 'published'

export function editorModeOf(listing: MyListing | null): EditorMode {
  switch (listing?.status) {
    case undefined:
      return 'new'
    case 'REJECTED':
      return 'rejected'
    case 'INACTIVE':
      return 'inactive'
    case 'PUBLISHED':
      return 'published'
    default:
      return 'draft'
  }
}

interface ModeText {
  title: string
  intro: string
  /** Ana düğme (masaüstü / telefon) */
  submit: string
  submitShort: string
  /** Ara kayıt düğmesi; yayındaki ilanda yok */
  save: string | null
  /** Kayıt rozetindeki "kaydedildi" yazısı */
  saved: string
  /** Kaydedilmemiş değişiklik penceresindeki kaydet düğmesi */
  saveAndLeave: string | null
  /** Yeni ilan onaya gönderilince (durum ekranında gösterilen kısa bildirim) */
  success: string
}

const DRAFT_TEXT = {
  submit: 'Onaya gönder',
  submitShort: 'Onaya gönder',
  save: 'Taslak kaydet',
  saved: 'Taslak kaydedildi',
  saveAndLeave: 'Taslağı kaydet ve çık',
  success: 'İlanınız onaya gönderildi',
}

export const MODE_TEXT: Record<EditorMode, ModeText> = {
  new: {
    ...DRAFT_TEXT,
    title: 'İlan Ver',
    intro: 'Dört adımda tamamlayın; istediğiniz an taslak olarak kaydedip sonra devam edebilirsiniz.',
  },
  draft: {
    ...DRAFT_TEXT,
    title: 'Taslağı tamamla',
    intro: 'Dört adımda tamamlayın; istediğiniz an taslak olarak kaydedip sonra devam edebilirsiniz.',
  },
  rejected: {
    title: 'İlanı düzelt',
    intro: 'Moderatörün gerekçesine göre düzeltip yeniden onaya gönderin.',
    submit: 'Yeniden onaya gönder',
    submitShort: 'Gönder',
    save: 'Kaydet',
    saved: 'Kaydedildi',
    saveAndLeave: 'Kaydet ve çık',
    success: 'İlan yeniden onaya gönderildi',
  },
  inactive: {
    title: 'İlanı düzenle',
    intro: 'İlan pasif: kimse görmüyor. Değişiklikleri kaydedin, hazır olunca yeniden yayına gönderin.',
    submit: 'Kaydet ve yayına gönder',
    submitShort: 'Yayına gönder',
    save: 'Kaydet',
    saved: 'Kaydedildi',
    saveAndLeave: 'Kaydet ve çık',
    success: 'İlan onaya gönderildi',
  },
  published: {
    title: 'İlanı düzenle',
    intro: 'Değişiklikleri kaydettiğinizde ilan yeniden moderatör onayına gider.',
    submit: 'Kaydet ve onaya gönder',
    submitShort: 'Kaydet ve gönder',
    save: null,
    saved: 'Yayındaki hâli',
    saveAndLeave: null,
    success: 'Değişiklikler onaya gönderildi',
  },
}

/**
 * Düzenleme bitince İlanlarım'da kapatılana kadar duran sonuç şeridi: ne oldu, sırada ne var.
 * `sent`: onaya gönderildi mi, yoksa yalnız kaydedildi mi (pasif / reddedilen ilanda "Kaydet").
 */
export function resultNoticeFor(mode: EditorMode, listing: MyListing, sent: boolean): ResultNotice {
  const no = `İlan No ${listing.number}`
  const base = { listingId: listing.id }
  if (!sent) {
    return {
      ...base,
      title: `${no}: değişiklikler kaydedildi`,
      text:
        mode === 'inactive'
          ? 'İlan pasif kalmaya devam ediyor. Hazır olduğunuzda "Yeniden yayına al" ile onaya gönderebilirsiniz.'
          : 'Hazır olduğunuzda "Düzenle ve gönder" ile yeniden onaya gönderebilirsiniz.',
    }
  }
  switch (mode) {
    case 'published':
      return {
        ...base,
        title: `${no}: değişiklikler onaya gönderildi`,
        text: 'Moderatör onaylayınca ilan yeni hâliyle yeniden yayına girer. O zamana kadar listelerde görünmez.',
      }
    case 'inactive':
      return {
        ...base,
        title: `${no} onaya gönderildi`,
        text: 'Moderatör onaylayınca ilan yeniden yayına girer. Sonucu bu sayfadan takip edebilirsiniz.',
      }
    default:
      return {
        ...base,
        title: `${no} yeniden onaya gönderildi`,
        text: 'Moderatör inceleyince sonucu bu sayfadan takip edebilirsiniz.',
      }
  }
}
