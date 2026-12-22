import type { StatisticsMetric } from '@sepotto/shared'

/** Adresteki ölçü (`?olcu=`) ve ölçünün açtığı yönetim listesi */
export const METRIC_SLUGS: Record<StatisticsMetric, string> = {
  members: 'uye',
  listings: 'ilan',
  orders: 'siparis',
  revenue: 'tutar',
  reports: 'sikayet',
}

/** Rapordaki sayının açtığı liste: aynı gün aralığıyla süzülmüş */
export function listHref(list: 'users' | 'listings' | 'orders' | 'reports', from: string, to: string, extra: Record<string, string> = {}) {
  const base = {
    users: ['/yonetim/kullanicilar', { durum: 'tumu' }],
    listings: ['/yonetim/ilanlar', { durum: 'tumu' }],
    orders: ['/yonetim/siparisler', {}],
    reports: ['/yonetim/sikayetler', { durum: 'tumu' }],
  } as const
  const [path, defaults] = base[list]
  return `${path}?${new URLSearchParams({ ...defaults, ...extra, bas: from, bit: to })}`
}
export const METRIC_LIST: Record<StatisticsMetric, 'users' | 'listings' | 'orders' | 'reports'> = {
  members: 'users',
  listings: 'listings',
  orders: 'orders',
  revenue: 'orders',
  reports: 'reports',
}

export const number = (n: number) => n.toLocaleString('tr-TR')
export const metricValue = (metric: StatisticsMetric, n: number) => (metric === 'revenue' ? `${number(Math.round(n))}\u00a0TL` : number(n))
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)
export const sumOf = (days: { [K in StatisticsMetric]: number }[], metric: StatisticsMetric) => days.reduce((sum, d) => sum + d[metric], 0)
