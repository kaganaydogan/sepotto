import { useState } from 'react'
import { Link } from 'react-router'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { activityVerb } from '@sepotto/shared'
import { usePendingQueue } from '@/features/admin-listings/queries'
import { tl } from '@/features/admin-orders/parts'
import { useAdminOrdersSummary } from '@/features/admin-orders/queries'
import { RecentPanel } from '@/features/admin-statistics/recent-panel'
import { useAdminSummary } from '@/features/admin-users/queries'
import { formatDateTime } from '@/features/admin-users/format'
import { useMe } from '@/features/auth/use-me'
import { cn } from '@/lib/utils'
import { useActivity } from './activity'
import { useCan } from './can'
import { INBOX_KEY, useStaffInbox, waitingCount } from './inbox'
import { Breadcrumb, Freshness, LoadError } from './page-parts'
import { LISTING_ROWS } from './status-rows'
import { Ago, KpiStrip, type KpiItem } from './ui'
import { WorkQueue } from './work-queue'

const TZ = 'Europe/Istanbul'
const todayFormat = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ })

/** Saate göre karşılama (Türkiye saati) */
function greeting(now: Date): string {
  const h = Number(new Intl.DateTimeFormat('tr-TR', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ }).format(now))
  if (h >= 5 && h < 12) return 'Günaydın'
  if (h >= 12 && h < 18) return 'İyi günler'
  if (h >= 18 && h < 23) return 'İyi akşamlar'
  return 'İyi geceler'
}

/** Genel bakışın verisi bu sorgulardan: "Yenile" hepsini tazeler, "Güncellendi" en son gelen veriyi gösterir. */
const HOME_KEYS = [
  'admin-users',
  'admin-listings',
  'admin-reports',
  'admin-orders',
  'admin-activity',
  'admin-statistics',
  'admin-staff',
  INBOX_KEY[0],
]

/**
 * Yönetim › Genel bakış (karar #78, #105): özet sayılar (her biri süzülmüş listeye götürür), bütün bekleyen işler tek kuyrukta, sağda son 14
 * gün, ilanların dağılımı ve son işlemler. Kişi yalnız görebildiği alanları görür (karar #104).
 */
export function AdminHomePage() {
  const { data: me } = useMe()
  const [now] = useState(() => new Date())
  const inbox = useStaffInbox().data
  const may = useCan()
  const orders = useAdminOrdersSummary(may('order.view')).data
  const users = useAdminSummary(may('user.view')).data
  const queryClient = useQueryClient()
  const mine = (q: { queryKey: readonly unknown[] }) => HOME_KEYS.some((k) => q.queryKey[0] === k)
  const refreshing = useIsFetching({ predicate: mine }) > 0
  const updatedAt = Math.max(
    0,
    ...queryClient
      .getQueryCache()
      .findAll({ predicate: mine })
      .map((q) => q.state.dataUpdatedAt),
  )
  if (!me) return null
  const waiting = inbox ? waitingCount(inbox) : null
  const oldest = inbox?.listings?.oldestPendingAt
  const oldestDays = oldest ? Math.floor((now.getTime() - new Date(oldest).getTime()) / 86_400_000) : 0

  const kpis: KpiItem[] = []
  if (may('listing.view')) {
    kpis.push({
      key: 'ilan',
      label: 'Onay bekleyen ilan',
      value: inbox?.listings?.pending ?? 0,
      tone: 'warning',
      note: oldest ? (oldestDays > 0 ? `En eskisi ${oldestDays} gündür` : 'En eskisi bugün geldi') : undefined,
      to: '/yonetim/ilanlar',
    })
  }
  if (may('report.view')) {
    kpis.push({ key: 'sikayet', label: 'Açık şikâyet', value: inbox?.reports?.open ?? 0, tone: 'warning', to: '/yonetim/sikayetler' })
  }
  if (may('order.view')) {
    kpis.push(
      {
        key: 'gecikme',
        label: 'Kargo gecikti',
        value: orders?.attention.gecikme ?? 0,
        tone: 'danger',
        note: orders && orders.cancelTomorrow > 0 ? `Yarın iptal olacak: ${orders.cancelTomorrow}` : undefined,
        to: '/yonetim/siparisler?dikkat=gecikme',
      },
      {
        key: 'itiraz',
        label: 'Karar bekleyen',
        value: orders?.attention.itiraz ?? 0,
        tone: 'warning',
        note: orders && orders.attention.itiraz > 0 ? 'İade ve ulaşmayan paket' : undefined,
        to: '/yonetim/siparisler?dikkat=itiraz',
      },
      {
        key: 'bugun',
        label: 'Bugünkü sipariş',
        value: orders?.today.orders ?? 0,
        note: orders && orders.today.orders > 0 ? `${tl(orders.today.total)} ödendi` : undefined,
        to: '/yonetim/siparisler',
      },
    )
  }
  if (may('user.view')) {
    kpis.push({
      key: 'uye',
      label: 'Son 7 gün yeni üye',
      value: users?.newThisWeek ?? 0,
      note: users && users.counts.PENDING > 0 ? `${users.counts.PENDING} doğrulama bekliyor` : undefined,
      to: '/yonetim/kullanicilar?durum=tumu',
    })
  }

  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Genel bakış' }]} />
      <div className="dk dk-topped dk-main-side">
        <header className="dk-top">
          <div className="dk-head">
            <div>
              <h1>
                {greeting(now)}, {me.firstName}
              </h1>
              <p>
                {todayFormat.format(now)}
                {waiting !== null && (waiting > 0 ? `, ${waiting} iş bekliyor` : ', bekleyen iş yok')}
              </p>
            </div>
            <Freshness
              updatedAt={updatedAt}
              refreshing={refreshing}
              onRefresh={() => void Promise.all(HOME_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })))}
            />
          </div>
          {kpis.length > 0 && <KpiStrip items={kpis} />}
        </header>
        <WorkQueue />
        <aside className="dk-side dk-home-side" aria-label="Platformun durumu">
          <div className="dk-side-body">
            {may('statistics.view') && <RecentPanel />}
            {may('listing.view') && <ListingsPanel />}
            <ActivityPanel showAll={may('audit.view')} />
          </div>
        </aside>
      </div>
    </>
  )
}

/** İlanların duruma göre dağılımı; her satır o sekmeyi açar */
function ListingsPanel() {
  const queue = usePendingQueue()
  const counts = queue.data?.counts
  const sum = counts ? LISTING_ROWS.reduce((a, r) => a + counts[r.key], 0) : 0
  return (
    <section aria-label="İlanlar">
      <h3 className="dk-band">
        İlanlar {counts && <span>{sum.toLocaleString('tr-TR')}</span>}
        <Link to="/yonetim/ilanlar?durum=tumu">Tümü</Link>
      </h3>
      {queue.isError && !counts ? (
        <LoadError message={queue.error.message} onRetry={() => void queue.refetch()} />
      ) : (
        <>
          {counts && sum > 0 && (
            <div className="dk-share" aria-hidden>
              {LISTING_ROWS.filter((r) => counts[r.key] > 0).map((r) => (
                <span key={r.key} className={cn('admin-fill', r.swatch)} style={{ flexGrow: counts[r.key] }} />
              ))}
            </div>
          )}
          <ul className="dk-counts" aria-busy={!counts || undefined}>
            {LISTING_ROWS.map((r) => (
              <li key={r.key}>
                <Link to={r.key === 'PENDING_REVIEW' ? '/yonetim/ilanlar' : `/yonetim/ilanlar?durum=${r.slug}`}>
                  <i className={r.swatch} aria-hidden />
                  {r.label}
                  <b>{counts ? counts[r.key].toLocaleString('tr-TR') : ''}</b>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

/** Karar #93 · bütün yönetim işlemleri tek akışta; kişi yalnız görebildiği alanların işlemlerini görür */
function ActivityPanel({ showAll }: { showAll: boolean }) {
  const feed = useActivity()
  return (
    <section aria-label="Son işlemler">
      <h3 className="dk-band">
        Son işlemler
        {showAll && <Link to="/yonetim/islem-gecmisi">Tümü</Link>}
      </h3>
      {feed.isError && !feed.data ? (
        <LoadError message={feed.error.message} onRetry={() => void feed.refetch()} />
      ) : feed.data?.length === 0 ? (
        <p className="dk-empty">Henüz işlem yapılmadı</p>
      ) : (
        <ul className="dk-acted" aria-busy={!feed.data || undefined}>
          {feed.data?.map((a) => {
            const body = (
              <>
                <b>{a.actor}</b> {a.subject} {activityVerb(a.action)}
                <time dateTime={a.at} title={formatDateTime(a.at)}>
                  <Ago iso={a.at} />
                </time>
              </>
            )
            return <li key={a.id}>{a.href ? <Link to={a.href}>{body}</Link> : <span>{body}</span>}</li>
          })}
        </ul>
      )}
    </section>
  )
}
