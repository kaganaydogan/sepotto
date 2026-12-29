import { Link, useLocation } from 'react-router'
import { PackageIcon } from 'lucide-react'
import {
  ADMIN_ORDER_ATTENTION,
  ADMIN_ORDER_SORTS,
  ADMIN_ORDER_STAGES,
  defaultOrderSort,
  isoDayOf,
  type AdminOrderAttention,
  type AdminOrderSort,
  type AdminOrderStage,
  type AdminPackageRow,
} from '@sepotto/shared'
import { readDayRange, shortDay } from '@/features/admin/days'
import { fullName } from '@/features/admin/desk'
import { DayRange, DeskSearch, GoCell, ListDesk, SortBox, useListParams, type DeskChip } from '@/features/admin/desk-list'
import { Breadcrumb } from '@/features/admin/page-parts'
import { ORDER_STAGE_ROWS } from '@/features/admin/status-rows'
import { Flag, KpiStrip } from '@/features/admin/ui'
import { useAdminUser } from '@/features/admin-users/queries'
import { formatDateTime } from '@/features/admin-users/format'
import { ItemThumb, PackageStatusPill, actorLabel, shortDayTime, tl } from './parts'
import { useAdminOrders, useAdminOrdersSummary } from './queries'

const ATTENTION_LABELS: Record<AdminOrderAttention, string> = {
  gecikme: 'Kargo süresi geçen',
  itiraz: 'Karar bekleyen',
  askida: 'Satıcısı askıda',
}
const SORT_LABELS: Record<AdminOrderSort, string> = { yeni: 'En yeni', eski: 'En eski', gecikme: 'En geç kalan' }

/** Detaydan "Siparişler"e dönülünce aynı süzgeç / sayfa açılsın diye listenin adresi taşınır */
export interface OrderListState {
  listSearch: string
}

/**
 * Karar #92 · Yönetim › Siparişler (`order.view`). Üstte ilgi bekleyenlerin özeti (tıklanınca süzer), altında aşama sekmeleri ve paket
 * başına tablo.
 */
export function AdminOrdersPage() {
  const { params, page, hrefWith, hrefForPage, go } = useListParams()
  const location = useLocation()
  const pick = <T extends string>(key: string, list: readonly T[]) => list.find((v) => v === params.get(key))
  const dikkat = pick('dikkat', ADMIN_ORDER_ATTENTION)
  const asama = pick('asama', Object.keys(ADMIN_ORDER_STAGES) as AdminOrderStage[])
  const sirala = pick('sirala', ADMIN_ORDER_SORTS)
  const q = params.get('ara')?.trim() ?? ''
  const kullanici = params.get('kullanici') ?? undefined
  const { from, to, label: dayLabel } = readDayRange(params)
  const orders = useAdminOrders({ q, asama, sirala, dikkat, kullanici, from, to, page })
  const s = useAdminOrdersSummary().data
  const stages = orders.data?.stages
  const today = isoDayOf(new Date())
  const todayOnly = from === today && to === today
  const chips: DeskChip[] = [
    ...(dikkat ? [{ key: 'dikkat', label: ATTENTION_LABELS[dikkat], href: hrefWith({ dikkat: null }) }] : []),
    ...(kullanici ? [{ key: 'kisi', label: <UserName id={kullanici} />, href: hrefWith({ kullanici: null }) }] : []),
    ...(dayLabel ? [{ key: 'gun', label: todayOnly ? 'Bugün' : dayLabel, href: hrefWith({ bas: null, bit: null }) }] : []),
  ]
  const filtered = !!q || chips.length > 0

  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Siparişler' }]} />
      <ListDesk
        title="Siparişler"
        tabsLabel="Siparişin aşaması"
        tabs={[
          { key: 'tumu', label: 'Tümü', href: hrefWith({ asama: null }), active: !asama, count: stages?.tumu },
          ...ORDER_STAGE_ROWS.map((r) => ({
            key: r.key,
            label: r.label,
            href: hrefWith({ asama: r.slug }),
            active: asama === r.key,
            count: stages?.[r.key],
          })),
        ]}
        strip={
          s && (
            <KpiStrip
              items={[
                {
                  key: 'bugun',
                  label: 'Bugün',
                  value: s.today.orders,
                  unit: 'sipariş',
                  note: s.today.orders > 0 ? `${tl(s.today.total)} ödendi` : undefined,
                  to: todayOnly ? hrefWith({ bas: null, bit: null }) : hrefWith({ bas: today, bit: today, dikkat: null }),
                  active: todayOnly,
                },
                {
                  key: 'bekleyen',
                  label: 'Kargo bekleyen',
                  value: s.toShip,
                  note: s.dueToday > 0 ? `Son günü bugün: ${s.dueToday}` : undefined,
                  to: hrefWith({ asama: asama === 'kargo-bekleyen' && !dikkat ? null : 'kargo-bekleyen', dikkat: null }),
                  active: asama === 'kargo-bekleyen' && !dikkat,
                },
                {
                  key: 'gecikme',
                  label: ATTENTION_LABELS.gecikme,
                  value: s.attention.gecikme,
                  tone: 'danger',
                  note: s.cancelTomorrow > 0 ? `Yarın iptal olacak: ${s.cancelTomorrow}` : undefined,
                  to: hrefWith({ dikkat: dikkat === 'gecikme' ? null : 'gecikme', asama: null }),
                  active: dikkat === 'gecikme',
                },
                {
                  key: 'itiraz',
                  label: ATTENTION_LABELS.itiraz,
                  value: s.attention.itiraz,
                  tone: 'warning',
                  note: s.nextDecideDay ? `Son gün ${shortDay(s.nextDecideDay)}` : undefined,
                  to: hrefWith({ dikkat: dikkat === 'itiraz' ? null : 'itiraz', asama: null }),
                  active: dikkat === 'itiraz',
                },
                {
                  key: 'askida',
                  label: ATTENTION_LABELS.askida,
                  value: s.attention.askida,
                  tone: 'danger',
                  note: s.attention.askida > 0 ? 'Kargoya verilmemiş' : undefined,
                  to: hrefWith({ dikkat: dikkat === 'askida' ? null : 'askida', asama: null }),
                  active: dikkat === 'askida',
                },
              ]}
            />
          )
        }
        tools={
          <>
            <DeskSearch
              value={q}
              onSearch={(v) => go({ ara: v })}
              label="Sipariş numarası, alıcı ya da satıcı adı, e-posta, kargo takip numarası ile ara"
              placeholder="No, kişi, takip no"
            />
            <DayRange label="Sipariş günü" from={from} to={to} onChange={(bas, bit) => go({ bas, bit })} />
          </>
        }
        sort={<SortBox value={sirala} fallback={defaultOrderSort(dikkat)} options={SORT_LABELS} onChange={(v) => go({ sirala: v })} />}
        chips={chips}
        clearHref={
          filtered || asama ? hrefWith({ ara: null, kullanici: null, bas: null, bit: null, dikkat: null, asama: null }) : undefined
        }
        query={orders}
        empty="Henüz sipariş yok"
        emptyIcon={PackageIcon}
        unit="paket"
        page={page}
        hrefForPage={hrefForPage}
      >
        <OrderTable items={orders.data?.items ?? []} listSearch={location.search} />
      </ListDesk>
    </>
  )
}

/** Kullanıcı detayından gelinmişse: kimin siparişleri olduğu */
function UserName({ id }: { id: string }) {
  const user = useAdminUser(id).data
  return <>Alıcı ya da satıcı: {user ? fullName(user) : 'seçili kullanıcı'}</>
}

function OrderTable({ items, listSearch }: { items: AdminPackageRow[]; listSearch: string }) {
  const state: OrderListState = { listSearch }
  return (
    <table className="dk-table">
      <thead>
        <tr>
          <th>Sipariş</th>
          <th className="dk-hide-1">Alıcı</th>
          <th>Satıcı</th>
          <th className="dk-num">Tutar</th>
          <th>Durum</th>
          <th>Kargo</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {items.map((r) => (
          <OrderRow key={r.id} r={r} state={state} />
        ))}
      </tbody>
    </table>
  )
}

/** Satır paket başınadır: müdahale pakete yapılır */
function OrderRow({ r, state }: { r: AdminPackageRow; state: OrderListState }) {
  const late = r.lateDays !== null
  const disputed = r.dispute === 'OPEN'
  const unshipped = r.status === 'PLACED' || r.status === 'PREPARING'
  const sellerOff = r.seller.status !== 'ACTIVE' && unshipped
  return (
    <tr className="dk-row" data-mark={late || sellerOff ? 'red' : disputed ? 'gold' : undefined}>
      <td className="dk-main-item dk-two dk-full">
        <span className="dk-item">
          <ItemThumb url={r.thumbUrl} className="size-9.5 rounded-[5px] ring-0" />
          <span>
            <Link to={`/yonetim/siparisler/${r.orderNumber}#paket-${r.id}`} state={state} data-row aria-label={`${r.orderNumber}, ${r.title}`}>
              <b>{r.title}</b>
            </Link>
            <small title={formatDateTime(r.createdAt)}>
              {r.orderNumber}, {shortDayTime(r.createdAt)}
              {r.itemCount > 1 && `, ${r.itemCount} ürün`}
            </small>
          </span>
        </span>
      </td>
      <td className="dk-hide-1 dk-hide-2 dk-two">
        <Person p={r.buyer} />
      </td>
      <td className="dk-two">
        <Person p={r.seller} />
      </td>
      <td className="dk-num">
        <b>{tl(r.paidTotal)}</b>
      </td>
      <td>
        <span className="inline-flex items-center gap-1.5">
          <PackageStatusPill status={r.status} />
          {disputed && <Flag tone="warning">Karar bekliyor</Flag>}
        </span>
      </td>
      <td className="dk-two">
        {late ? (
          <>
            <b className="dk-soon">{r.lateDays} gün gecikti</b>
            <small>Son gün {shortDay(r.shipBy)} idi</small>
          </>
        ) : unshipped ? (
          <>
            Son gün {shortDay(r.shipBy)}
            <small>{shortDayTime(r.lastEvent.at)}</small>
          </>
        ) : r.status === 'SHIPPED' && r.carrier ? (
          <>
            {r.carrier}
            <small>{r.trackingNo}</small>
          </>
        ) : (
          <>
            {shortDayTime(r.lastEvent.at)}
            <small>{r.carrier ?? actorLabel(r.lastEvent.actor)}</small>
          </>
        )}
      </td>
      <GoCell />
    </tr>
  )
}

function Person({ p }: { p: AdminPackageRow['buyer'] }) {
  return (
    <>
      <span className="dk-cut block" title={p.fullName}>
        <Link to={`/yonetim/kullanicilar/${p.id}`}>{p.fullName}</Link>
      </span>
      {p.status !== 'ACTIVE' && <small className="dk-soon">{p.status === 'SUSPENDED' ? 'Hesabı askıda' : 'Hesabı kapalı'}</small>}
    </>
  )
}
