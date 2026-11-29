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
  /** Üst alandaki kısa açıklama (2. adımda; yeni ilanda adıma göre kendi metni var: listing-editor.tsx › headingFor) */
  intro: string
  /** Ana düğme (3. adımda, alttaki çubukta) */
  submit: string
  /** Ara kayıt düğmesi; yayındaki ilanda yok */
  save: string | null
  /** Kayıt rozetindeki "kaydedildi" yazısı */
  saved: string
  /** Kaydedilmemiş değişiklik penceresindeki kaydet düğmesi */
  saveAndLeave: string | null
}

const DRAFT_TEXT = {
  submit: 'Onaya gönder',
  save: 'Taslak kaydet',
  saved: 'Taslak kaydedildi',
  saveAndLeave: 'Taslağı kaydet ve çık',
}

export const MODE_TEXT: Record<EditorMode, ModeText> = {
  new: {
    ...DRAFT_TEXT,
    intro: 'Üç adımda tamamlayın; kayıtlı taslak yazdıkça kendiliğinden kaydedilir, istediğiniz an sonra devam edebilirsiniz.',
  },
  draft: {
    ...DRAFT_TEXT,
    intro: 'Üç adımda tamamlayın; kayıtlı taslak yazdıkça kendiliğinden kaydedilir, istediğiniz an sonra devam edebilirsiniz.',
  },
  rejected: {
    intro: 'Moderatörün gerekçesine göre düzeltip yeniden onaya gönderin.',
    submit: 'Yeniden onaya gönder',
    save: 'Kaydet',
    saved: 'Kaydedildi',
    saveAndLeave: 'Kaydet ve çık',
  },
  inactive: {
    intro: 'İlan pasif: kimse görmüyor. Değişiklikleri kaydedin, hazır olunca yeniden yayına gönderin.',
    submit: 'Kaydet ve yayına gönder',
    save: 'Kaydet',
    saved: 'Kaydedildi',
    saveAndLeave: 'Kaydet ve çık',
  },
  published: {
    intro: 'Değişiklikleri kaydettiğinizde ilan yeniden moderatör onayına gider.',
    submit: 'Kaydet ve onaya gönder',
    save: null,
    saved: 'Yayındaki hâli',
    saveAndLeave: null,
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

/**
 * Kayıt durumu yazısı (alt çubukta): kaydedilmemiş değişiklik / son kayıt saati / henüz kaydedilmedi.
 * `published`: yayındaki ilanın düzenlemesi; değişiklik yoksa "ilan yayında, değişiklik yok".
 */
export function saveStatusText({
  dirty,
  savedAt,
  saving,
  savedLabel,
  published,
}: {
  dirty: boolean
  savedAt: Date | null
  saving: boolean
  savedLabel: string
  published: boolean
}): string {
  if (saving) return 'Kaydediliyor…'
  if (dirty) return 'Kaydedilmemiş değişiklikler var'
  if (published) return 'İlan yayında · değişiklik yok'
  if (savedAt) return `${savedLabel} · ${formatSavedAt(savedAt)}`
  return 'Henüz kaydedilmedi'
}

/** Bugün kaydedildiyse yalnız saat ("14:30"), daha önce kaydedildiyse tarih de ("11 Kas 23:26"). */
function formatSavedAt(d: Date): string {
  const time = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
  const today = new Date().toDateString() === d.toDateString()
  return today ? time : `${d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} ${time}`
}
