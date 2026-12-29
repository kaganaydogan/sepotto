import { useState } from 'react'
import { Link } from 'react-router'
import {
  CheckCircle2Icon,
  ClipboardCheckIcon,
  FlagIcon,
  KeyRoundIcon,
  ScaleIcon,
  TruckIcon,
  UserXIcon,
  type LucideIcon,
} from 'lucide-react'
import { ACCOUNT_REQUEST_LABELS, REPORT_REASON_LABELS, formatPrice, permissionLabel, type AdminOrderAttention } from '@sepotto/shared'
import { useAdminListings } from '@/features/admin-listings/queries'
import { waitInfo, type WaitLevel } from '@/features/admin-listings/wait'
import { useAdminOrders } from '@/features/admin-orders/queries'
import { caseHref, useReportCases } from '@/features/admin-reports/queries'
import { usePermissionRequests } from '@/features/admin-staff/queries'
import { useAdminUsers } from '@/features/admin-users/queries'
import { formatDateTime } from '@/features/admin-users/format'
import { useMe } from '@/features/auth/use-me'
import { useCan } from './can'
import { useStaffInbox } from './inbox'
import { EmptyState, LoadError } from './page-parts'

type Kind = 'ilan' | 'sikayet' | 'siparis' | 'hesap' | 'yetki'

interface Work {
  key: string
  kind: Kind
  icon: LucideIcon
  label: string
  title: string
  note: string
  /** "2 gün", "1 gün gecikti" */
  wait: string
  level: WaitLevel
  /** Bekleme başlangıcı: aynı aciliyette eski olan üstte */
  since: string
  href: string
  action: string
}

const KINDS: { key: Kind; label: string; list: string; all: string }[] = [
  { key: 'ilan', label: 'İlan', list: '/yonetim/ilanlar', all: 'Bütün kuyruk' },
  { key: 'sikayet', label: 'Şikâyet', list: '/yonetim/sikayetler', all: 'Bütün açık şikâyetler' },
  { key: 'siparis', label: 'Sipariş', list: '/yonetim/siparisler', all: 'Bütün siparişler' },
  { key: 'hesap', label: 'Hesap', list: '/yonetim/kullanicilar?durum=tumu&talep=1', all: 'Bütün hesap talepleri' },
  { key: 'yetki', label: 'Yetki', list: '/yonetim/roller?gorunum=istekler', all: 'Bütün yetki istekleri' },
]
const LEVEL_ORDER: Record<WaitLevel, number> = { overdue: 0, late: 1, fresh: 2 }
const LEVEL_CLASS: Record<WaitLevel, string | undefined> = { overdue: 'dk-soon', late: 'dk-warnish', fresh: undefined }

const ORDER_WORK: Record<AdminOrderAttention, { label: string; icon: LucideIcon; action: string }> = {
  askida: { label: 'Satıcısı askıda', icon: TruckIcon, action: 'Aç' },
  gecikme: { label: 'Kargo gecikti', icon: TruckIcon, action: 'Aç' },
  itiraz: { label: 'Karar bekleyen', icon: ScaleIcon, action: 'Karar ver' },
}

const orderParams = (dikkat: AdminOrderAttention) => ({
  q: '',
  asama: undefined,
  sirala: undefined,
  dikkat,
  kullanici: undefined,
  from: undefined,
  to: undefined,
  page: 1,
})

/** Bütün alanların bekleyen işi. Kişinin göremediği alan hiç sorulmaz; sayılar menüdeki ve zildekiyle aynı kaynaktan. */
function useWork() {
  const may = useCan()
  const meId = useMe().data?.id
  const inbox = useStaffInbox().data
  const orders = may('order.view') && (inbox?.orders?.attention ?? 0) > 0
  const listings = useAdminListings({ q: '', status: 'PENDING_REVIEW', page: 1 }, may('listing.view'))
  const cases = useReportCases({ status: 'OPEN', type: undefined, q: '', page: 1 }, may('report.view'))
  const suspended = useAdminOrders(orderParams('askida'), orders)
  const late = useAdminOrders(orderParams('gecikme'), orders)
  const disputes = useAdminOrders(orderParams('itiraz'), orders)
  const accounts = useAdminUsers({ q: '', status: undefined, openRequest: true, page: 1 }, may('user.view'))
  const requests = usePermissionRequests(true, !!inbox?.permissionRequests)

  const items: Work[] = []
  for (const l of listings.data?.items ?? []) {
    const { label, level } = waitInfo(l.updatedAt)
    items.push({
      key: `ilan:${l.id}`,
      kind: 'ilan',
      icon: ClipboardCheckIcon,
      label: 'İlan onayı',
      title: l.title || 'Başlıksız ilan',
      note: `${l.owner.id === meId ? 'Sizin ilanınız' : l.owner.name}, ${formatPrice(l.price, l.currency)}`,
      wait: label,
      level,
      since: l.updatedAt,
      href: `/yonetim/ilanlar/${l.id}`,
      action: 'İncele',
    })
  }
  for (const c of cases.data?.items ?? []) {
    const { label, level } = waitInfo(c.firstAt)
    const reason = c.reasons[0] ? REPORT_REASON_LABELS[c.reasons[0].reason] : 'Şikâyet'
    items.push({
      key: `sikayet:${c.type}:${c.targetId}:${c.subject.person.id}`,
      kind: 'sikayet',
      icon: FlagIcon,
      label: 'Şikâyet',
      title: c.type === 'CONVERSATION' ? c.subject.person.name : c.subject.title,
      note: c.reporters > 1 ? `${reason}, ${c.reporters} kişi` : reason,
      wait: label,
      level: c.priority ? 'overdue' : level,
      since: c.firstAt,
      href: caseHref(c.type, c.targetId, c.subject.person.id),
      action: 'İncele',
    })
  }
  // Bir paket birden çok nedenle dikkat isteyebilir: ilk nedeniyle bir kez yazılır
  const seen = new Set<string>()
  for (const [why, page] of [
    ['askida', suspended.data],
    ['itiraz', disputes.data],
    ['gecikme', late.data],
  ] as const) {
    for (const p of page?.items ?? []) {
      if (seen.has(p.id)) continue
      seen.add(p.id)
      const { label, icon, action } = ORDER_WORK[why]
      const wait = waitInfo(p.lastEvent.at)
      items.push({
        key: `siparis:${p.id}`,
        kind: 'siparis',
        icon,
        label,
        title: p.title,
        note: `${p.orderNumber}, ${why === 'itiraz' ? `alıcı ${p.buyer.fullName}` : `satıcı ${p.seller.fullName}`}`,
        wait: p.lateDays ? `${p.lateDays} gün gecikti` : wait.label,
        level: why === 'itiraz' ? wait.level : 'overdue',
        since: p.lastEvent.at,
        href: `/yonetim/siparisler/${p.orderNumber}#paket-${p.id}`,
        action,
      })
    }
  }
  for (const u of accounts.data?.items ?? []) {
    const since = u.openRequestAt ?? u.createdAt
    const { label, level } = waitInfo(since)
    items.push({
      key: `hesap:${u.id}`,
      kind: 'hesap',
      icon: UserXIcon,
      label: u.openRequest ? ACCOUNT_REQUEST_LABELS[u.openRequest] : 'Hesap talebi',
      title: `${u.firstName} ${u.lastName}`,
      note: u.email,
      wait: label,
      level,
      since,
      href: `/yonetim/kullanicilar/${u.id}`,
      action: 'Aç',
    })
  }
  for (const r of requests.data ?? []) {
    const { label, level } = waitInfo(r.createdAt)
    items.push({
      key: `yetki:${r.id}`,
      kind: 'yetki',
      icon: KeyRoundIcon,
      label: 'Yetki isteği',
      title: `${r.user.firstName} ${r.user.lastName}`,
      note: r.permissions.map(permissionLabel).join(', '),
      wait: label,
      level,
      since: r.createdAt,
      href: '/yonetim/roller?gorunum=istekler',
      action: 'Karar ver',
    })
  }
  items.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.since.localeCompare(b.since))

  const totals: Record<Kind, number | null> = {
    ilan: may('listing.view') ? (inbox?.listings?.pending ?? listings.data?.total ?? 0) : null,
    sikayet: may('report.view') ? (inbox?.reports?.open ?? cases.data?.total ?? 0) : null,
    siparis: may('order.view') ? (inbox?.orders?.attention ?? 0) : null,
    hesap: may('user.view') ? (accounts.data?.total ?? 0) : null,
    yetki: inbox?.permissionRequests ? inbox.permissionRequests.open : null,
  }
  const queries = [listings, cases, suspended, late, disputes, accounts, requests]
  return {
    items,
    totals,
    pending: !inbox || queries.some((q) => q.isLoading),
    failed: queries.find((q) => q.isError && !q.data),
  }
}

/** Genel bakış › Bekleyen işler (karar #105): bütün alanların işi tek kuyrukta, en acil üstte; türüne göre daraltılır */
export function WorkQueue() {
  const { items, totals, pending, failed } = useWork()
  const [picked, setPicked] = useState<Kind | null>(null)
  const kinds = KINDS.filter((k) => totals[k.key] !== null)
  const kind = kinds.find((k) => k.key === picked)
  const shown = kind ? items.filter((i) => i.kind === kind.key) : items
  const total = kinds.reduce((sum, k) => sum + (totals[k.key] ?? 0), 0)

  return (
    <section className="dk-main" aria-label="Bekleyen işler">
      <header className="dk-head">
        <div>
          <h2>Bekleyen işler</h2>
        </div>
        {kinds.length > 1 && (
          <div className="dk-seg" role="group" aria-label="İşin türü">
            <button type="button" aria-pressed={!kind} onClick={() => setPicked(null)}>
              Hepsi <i>{total}</i>
            </button>
            {kinds.map((k) => (
              <button key={k.key} type="button" aria-pressed={k === kind} onClick={() => setPicked(k.key)}>
                {k.label} <i>{totals[k.key]}</i>
              </button>
            ))}
          </div>
        )}
      </header>
      <div className="dk-body">
        {failed && <LoadError message={failed.error?.message ?? ''} onRetry={() => void failed.refetch()} />}
        {shown.length > 0 ? (
          <table className="dk-table" key={kind?.key ?? 'hepsi'}>
            <thead>
              <tr>
                <th>İş</th>
                <th>Konu</th>
                <th>Bekliyor</th>
                <th>
                  <span className="sr-only">Eylem</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((w) => (
                <tr key={w.key} className="dk-row dk-work">
                  <td className="dk-hide-2">
                    <span>
                      <w.icon aria-hidden />
                      {w.label}
                    </span>
                  </td>
                  <td className="dk-two dk-wrap dk-full">
                    <Link to={w.href} data-row>
                      <b>{w.title}</b>
                    </Link>
                    <small>
                      <span className="md:hidden">{w.label}, </span>
                      {w.note}
                    </small>
                  </td>
                  <td title={formatDateTime(w.since)}>
                    <b className={LEVEL_CLASS[w.level]}>{w.wait}</b>
                  </td>
                  <td>
                    <Link to={w.href} className="dk-btn" data-size="sm" tabIndex={-1} aria-hidden>
                      {w.action}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : pending ? (
          <ul className="dk-skeleton" aria-busy="true" aria-label="Yükleniyor">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i}>
                <i />
                <span />
                <span />
              </li>
            ))}
          </ul>
        ) : (
          !failed && <EmptyState icon={CheckCircle2Icon} title={kinds.length > 0 ? 'Bekleyen iş yok' : 'Rolünüzde iş alanı yok'} />
        )}
      </div>
      {kind && shown.length > 0 && (
        <footer className="dk-foot">
          <span>{totals[kind.key]} iş</span>
          <Link to={kind.list}>{kind.all}</Link>
        </footer>
      )}
    </section>
  )
}
