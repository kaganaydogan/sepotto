import type { OwnerTabStatus } from '@sepotto/shared'

/** İlanlarım sekmeleri. URL'deki ad ↔ ilan durumu (`?durum=yayinda`). "Tümü" varsayılan: silinmiş dışındaki hepsi. */
export interface Tab {
  slug: string | null
  status: OwnerTabStatus | undefined
  label: string
  /** Sekme boşken gösterilen cümle */
  empty: string
}

export const TABS: Tab[] = [
  { slug: null, status: undefined, label: 'Tümü', empty: '' },
  { slug: 'yayinda', status: 'PUBLISHED', label: 'Yayında', empty: 'Yayında ilanınız yok.' },
  { slug: 'onay-bekleyen', status: 'PENDING_REVIEW', label: 'Onay bekleyen', empty: 'Onay bekleyen ilanınız yok.' },
  { slug: 'taslak', status: 'DRAFT', label: 'Taslak', empty: 'Yarım kalmış taslağınız yok.' },
  { slug: 'reddedilen', status: 'REJECTED', label: 'Reddedilen', empty: 'Düzeltme bekleyen ilanınız yok.' },
  { slug: 'pasif', status: 'INACTIVE', label: 'Pasif', empty: 'Pasife aldığınız ilan yok.' },
  { slug: 'tamamlanan', status: 'COMPLETED', label: 'Tamamlanan', empty: 'Tamamlandı olarak işaretlediğiniz ilan yok.' },
  { slug: 'kaldirilan', status: 'REMOVED', label: 'Kaldırılan', empty: 'Yayından kaldırılan ilanınız yok.' },
]

export const tabOf = (status: OwnerTabStatus): Tab => TABS.find((t) => t.status === status) ?? TABS[0]
