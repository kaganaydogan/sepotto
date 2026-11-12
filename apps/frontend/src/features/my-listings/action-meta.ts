import type { ListingStatus, OwnerAction } from '@sepotto/shared'

/**
 * İlanlarım'daki işlemlerin metinleri. Her işlem önce sonucunu açıklayan bir pencere açar (görev: "önce sonucu
 * açıkla"); kullanıcı ne olacağını okumadan geri dönüşü olmayan bir işlem yapmaz.
 */
export interface ActionMeta {
  /** Karttaki düğme */
  label: string
  title: string
  /** Penceredeki "ne olacak" maddeleri */
  points: string[]
  /** İsteğe bağlı ipucu (daha uygun bir işlem varsa) */
  tip?: string
  confirm: string
  success: string
  destructive?: boolean
}

export function actionMeta(action: OwnerAction, status: ListingStatus): ActionMeta {
  switch (action) {
    case 'DEACTIVATE':
      return {
        label: 'Pasife al',
        title: 'İlan pasife alınsın mı?',
        points: [
          'İlan ana sayfada, aramada ve ilan sayfasında görünmez olur.',
          'Bilgileri ve fotoğrafları silinmez; "Pasif" sekmesinde durur.',
          'İstediğiniz zaman yeniden yayına alabilirsiniz. İlan bu sırada yeniden moderatör onayından geçer.',
        ],
        confirm: 'Pasife al',
        success: 'İlan pasife alındı. Artık listelerde görünmüyor.',
      }
    case 'COMPLETE':
      return {
        label: 'Tamamlandı',
        title: 'İlan tamamlandı olarak işaretlensin mi?',
        points: [
          'Satış, devir veya kiralama gerçekleştiyse bu işlemi kullanın.',
          'İlan listelerden kalkar ve "Tamamlanan" sekmesinde saklanır.',
          'Bu işlem geri alınamaz: tamamlanan ilan yeniden yayına alınamaz.',
        ],
        confirm: 'Tamamlandı olarak işaretle',
        success: 'İlan tamamlandı olarak işaretlendi.',
      }
    case 'SUBMIT':
      return status === 'INACTIVE'
        ? {
            label: 'Yeniden yayına al',
            title: 'İlan yeniden yayına alınsın mı?',
            points: [
              'İlan moderatör onayına gönderilir; onaylanınca yeniden görünür.',
              'İnceleme sürerken ilan değiştirilemez.',
              'İlanın ilk yayın tarihi korunur.',
            ],
            tip: 'Fiyatı, fotoğrafları veya başka bir bilgiyi değiştirmek istiyorsanız önce "Düzenle"yi kullanın.',
            confirm: 'Onaya gönder',
            success: 'İlan onaya gönderildi. Onaylanınca yeniden yayına girecek.',
          }
        : {
            label: 'Yeniden onaya gönder',
            title: 'İlan yeniden onaya gönderilsin mi?',
            points: ['İlan moderatör onayına gönderilir.', 'İnceleme sürerken ilan değiştirilemez.'],
            confirm: 'Onaya gönder',
            success: 'İlan onaya gönderildi.',
          }
    case 'DELETE':
      return {
        label: 'Sil',
        title: 'İlan silinsin mi?',
        points: [
          ...DELETE_EFFECT[status],
          'İlan İlanlarım sayfasından kaldırılır ve başka hiçbir yerde görünmez.',
          'Bu işlem geri alınamaz.',
        ],
        tip: DELETE_TIP[status],
        confirm: 'Evet, ilanı sil',
        success: 'İlan silindi.',
        destructive: true,
      }
  }
}

/** Silmenin bu duruma özel sonucu (listenin başında gösterilir). */
const DELETE_EFFECT: Record<ListingStatus, string[]> = {
  DRAFT: ['Taslağa yazdığınız bilgiler ve yüklediğiniz fotoğraflar kaybolur.'],
  PENDING_REVIEW: ['İlan onay kuyruğundan çıkar; moderatör incelemesi iptal olur.'],
  PUBLISHED: ['İlan hemen yayından kalkar.'],
  REJECTED: ['Düzeltip yeniden gönderme imkânı kalmaz.'],
  INACTIVE: [],
  COMPLETED: [],
  REMOVED: [],
  DELETED: [],
}

const DELETE_TIP: Partial<Record<ListingStatus, string>> = {
  PUBLISHED: 'Satış tamamlandıysa "Tamamlandı" işaretleyin; yalnız geçici olarak gizlemek istiyorsanız "Pasife al" kullanın.',
  INACTIVE: 'Satış tamamlandıysa silmek yerine "Tamamlandı" olarak işaretleyebilirsiniz.',
}
