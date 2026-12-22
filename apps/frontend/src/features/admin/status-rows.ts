import type { AdminOrderStage, ModerationStatus, ReportStatus } from '@sepotto/shared'

/**
 * Durum dağılımlarının satırları (Genel bakış ve Raporlar aynı ad, sıra ve renkle): `slug` ilgili listenin adresindeki değer.
 */
export interface StatusRow<K extends string> {
  key: K
  label: string
  slug: string
  swatch: string
}

export const LISTING_ROWS: StatusRow<ModerationStatus>[] = [
  { key: 'PUBLISHED', label: 'Yayında', slug: 'yayinda', swatch: 'bg-success' },
  { key: 'PENDING_REVIEW', label: 'Onay bekleyen', slug: 'bekleyen', swatch: 'bg-warning' },
  { key: 'REJECTED', label: 'Reddedilen', slug: 'reddedilen', swatch: 'bg-destructive' },
  { key: 'REMOVED', label: 'Kaldırılan', slug: 'kaldirilan', swatch: 'bg-foreground/55' },
  { key: 'INACTIVE', label: 'Pasif', slug: 'pasif', swatch: 'bg-muted-foreground/45' },
  { key: 'COMPLETED', label: 'Tamamlanan', slug: 'tamamlanan', swatch: 'bg-info' },
]

export const ORDER_STAGE_ROWS: StatusRow<AdminOrderStage>[] = [
  { key: 'kargo-bekleyen', label: 'Kargo bekleyen', slug: 'kargo-bekleyen', swatch: 'bg-warning' },
  { key: 'kargoda', label: 'Kargoda', slug: 'kargoda', swatch: 'bg-info' },
  { key: 'teslim', label: 'Teslim edildi', slug: 'teslim', swatch: 'bg-success' },
  { key: 'iade', label: 'İade', slug: 'iade', swatch: 'bg-muted-foreground/55' },
  { key: 'iptal', label: 'İptal', slug: 'iptal', swatch: 'bg-destructive' },
]

export const CASE_ROWS: StatusRow<ReportStatus>[] = [
  { key: 'OPEN', label: 'Açık', slug: 'acik', swatch: 'bg-warning' },
  { key: 'ACTIONED', label: 'İşlem yapıldı', slug: 'islem-yapilan', swatch: 'bg-success' },
  { key: 'CLOSED', label: 'Kapatıldı', slug: 'kapatilan', swatch: 'bg-muted-foreground/50' },
]
