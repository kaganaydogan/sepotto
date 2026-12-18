import { useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { ArrowDownUpIcon, CalendarIcon, FilterXIcon, PackageIcon, SearchXIcon, XIcon } from 'lucide-react'
import {
  ADMIN_ORDER_ATTENTION,
  ADMIN_ORDER_SORTS,
  ADMIN_ORDER_STAGES,
  istanbulDay,
  type AdminOrderAttention,
  type AdminOrderSort,
  type AdminOrderStage,
  type AdminPackageRow,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Breadcrumb, EmptyState, Freshness, LoadError, PageHeader, Pager } from '@/features/admin/page-parts'
import { ListSearch, StatusTabs } from '@/features/admin/list-parts'
import { useRowKeys } from '@/features/admin/use-row-keys'
import { Flag, KpiStrip } from '@/features/admin/ui'
import { useAdminUser } from '@/features/admin-users/queries'
import { formatDateTime } from '@/features/admin-users/format'
import { ItemThumb, PackageStatusPill, actorLabel, calDay, shortDayTime, tl } from './parts'
import { useAdminOrders, useAdminOrdersSummary } from './queries'

const ATTENTION_LABELS: Record<AdminOrderAttention, string> = {
  gecikme: 'Kargo süresi geçen',
  itiraz: 'İade itirazı',
  askida: 'Satıcısı askıda',
}
const STAGE_LABELS: Record<AdminOrderStage, string> = {
  'kargo-bekleyen': 'Kargo bekleyen',
  kargoda: 'Kargoda',
  teslim: 'Teslim edildi',
  iade: 'İade',
  iptal: 'İptal',
}
const SORT_LABELS: Record<AdminOrderSort, string> = { yeni: 'En yeni', eski: 'En eski', gecikme: 'En geç kalan' }
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const pad = (n: number) => String(n).padStart(2, '0')
const todayIso = () => {
  const d = istanbulDay(new Date())
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`
}
const todayLabel = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Istanbul' })

/** Detaydan "Siparişler"e dönülünce aynı süzgeç / sayfa açılsın diye listenin adresi taşınır */
export interface OrderListState {
  listSearch: string
}

/**
 * Karar #92, #93 · Yönetim › Siparişler (yalnız yönetici). Üstte ilgi bekleyenlerin özeti (tıklanınca süzer), kartta aşama sekmeleri,
 * arama ve süzgeçler, paket başına sık tablo. Satır paket başınadır: müdahale pakete yapılır.
 */
export function AdminOrdersPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const queryClient = useQueryClient()
  const pick = <T extends string>(key: string, list: readonly T[]) => list.find((v) => v === params.get(key))
  const dikkat = pick('dikkat', ADMIN_ORDER_ATTENTION)
  const asama = pick('asama', Object.keys(ADMIN_ORDER_STAGES) as AdminOrderStage[])
  const sirala = pick('sirala', ADMIN_ORDER_SORTS)
  const q = params.get('ara')?.trim() ?? ''
  const kullanici = params.get('kullanici') ?? undefined
  const from = DAY_RE.test(params.get('bas') ?? '') ? params.get('bas')! : undefined
  const to = DAY_RE.test(params.get('bit') ?? '') ? params.get('bit')! : undefined
  const page = toPage(params.get('sayfa'))
  const orders = useAdminOrders({ q, asama, sirala, dikkat, kullanici, from, to, page })
  const summary = useAdminOrdersSummary()
  const refreshing = useIsFetching({ queryKey: ['admin-orders'] }) > 0
  const [now] = useState(() => new Date())
  const today = todayIso()
  const filtered = !!q || !!kullanici || !!from || !!to || !!dikkat

  const hrefWith = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    if (!('sayfa' in changes)) next.delete('sayfa')
    return `?${next}`
  }
  const clearAll = hrefWith({ ara: null, kullanici: null, bas: null, bit: null, dikkat: null })
  const hrefForPage = (p: number) => hrefWith({ sayfa: p > 1 ? String(p) : null })
  const s = summary.data
  const waiting = s ? s.attention.gecikme + s.attention.itiraz + s.attention.askida : null
  const stages = orders.data?.stages
  const todayOnly = from === today && to === today

  return (
    <div className="space-y-5">
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Siparişler' }]} />
      <PageHeader
        title="Siparişler"
        description={
          <span className="first-letter:uppercase">
            {todayLabel.format(now)}
            {waiting !== null && (waiting > 0 ? ` · ${waiting} sipariş ilgi bekliyor` : ' · ilgi bekleyen sipariş yok')}
          </span>
        }
      >
        <Freshness
          updatedAt={Math.max(orders.dataUpdatedAt, summary.dataUpdatedAt)}
          refreshing={refreshing}
          onRefresh={() => void queryClient.invalidateQueries({ queryKey: ['admin-orders'] })}
        />
      </PageHeader>

      {s && (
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
              note: s.dueToday > 0 ? `Son günü bugün olan: ${s.dueToday}` : undefined,
              to: hrefWith({ asama: asama === 'kargo-bekleyen' && !dikkat ? null : 'kargo-bekleyen', dikkat: null }),
              active: asama === 'kargo-bekleyen' && !dikkat,
            },
            {
              key: 'gecikme',
              label: ATTENTION_LABELS.gecikme,
              value: s.attention.gecikme,
              tone: 'danger',
              note: s.cancelTomorrow > 0 ? `Yarın kendiliğinden iptal: ${s.cancelTomorrow}` : undefined,
              to: hrefWith({ dikkat: dikkat === 'gecikme' ? null : 'gecikme', asama: null }),
              active: dikkat === 'gecikme',
            },
            {
              key: 'itiraz',
              label: ATTENTION_LABELS.itiraz,
              value: s.attention.itiraz,
              tone: 'warning',
              note: s.nextDecideDay ? `En geç ${calDay(s.nextDecideDay)} karar` : undefined,
              to: hrefWith({ dikkat: dikkat === 'itiraz' ? null : 'itiraz', asama: null }),
              active: dikkat === 'itiraz',
            },
            {
              key: 'askida',
              label: ATTENTION_LABELS.askida,
              value: s.attention.askida,
              tone: 'danger',
              note: 'Kargoya verilmemiş paket',
              to: hrefWith({ dikkat: dikkat === 'askida' ? null : 'askida', asama: null }),
              active: dikkat === 'askida',
            },
          ]}
        />
      )}

      <section aria-label="Sipariş listesi" className="overflow-hidden admin-box">
        <div className="px-3 pt-3">
          <StatusTabs
            label="Siparişin aşaması"
            tabs={[
              { key: 'tumu', label: 'Tümü', href: hrefWith({ asama: null }), active: !asama, count: stages?.tumu },
              ...(Object.keys(STAGE_LABELS) as AdminOrderStage[]).map((st) => ({
                key: st,
                label: STAGE_LABELS[st],
                href: hrefWith({ asama: st }),
                active: asama === st,
                count: stages?.[st],
              })),
            ]}
          />
        </div>

        <div className="flex flex-col gap-2 border-b px-3 py-3 lg:flex-row lg:items-center">
          <ListSearch
            key={q}
            initial={q}
            onSearch={(value) => setParams(hrefWith({ ara: value || null }))}
            label="Sipariş numarası, alıcı ya da satıcı adı, e-posta, kargo takip numarası ile ara"
            placeholder="Sipariş no, ad, e-posta ya da takip no"
          />
          <div className="flex flex-wrap items-center gap-2">
            <DateRange from={from} to={to} onChange={(f, t) => setParams(hrefWith({ bas: f, bit: t }))} />
            <SortSelect
              value={sirala ?? (dikkat === 'gecikme' ? 'gecikme' : 'yeni')}
              onChange={(v) => setParams(hrefWith({ sirala: v === 'yeni' ? null : v }))}
            />
          </div>
        </div>

        {(dikkat || kullanici || from || to) && (
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-[0.8125rem]">
            {dikkat && <Chip label={ATTENTION_LABELS[dikkat]} clearHref={hrefWith({ dikkat: null })} />}
            {kullanici && <UserChip id={kullanici} clearHref={hrefWith({ kullanici: null })} />}
            {(from || to) && (
              <Chip
                label={todayOnly ? 'Bugün' : `${from ? calDay(from) : '…'} – ${to ? calDay(to) : '…'}`}
                clearHref={hrefWith({ bas: null, bit: null })}
              />
            )}
            {filtered && (
              <Link to={clearAll} className="ml-auto inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                <FilterXIcon className="size-3.5" aria-hidden /> Temizle
              </Link>
            )}
          </div>
        )}

        {orders.isPending ? (
          <ListSkeleton />
        ) : orders.isError ? (
          <LoadError message={orders.error.message} onRetry={() => void orders.refetch()} />
        ) : orders.data.items.length === 0 ? (
          page > 1 ? (
            <EmptyState icon={PackageIcon} title="Bu sayfada kayıt yok">
              <Button asChild variant="outline" size="sm">
                <Link to={hrefForPage(1)}>İlk sayfaya dön</Link>
              </Button>
            </EmptyState>
          ) : filtered || asama ? (
            <EmptyState icon={SearchXIcon} title="Bu süzgeçte sipariş yok">
              <Button asChild variant="outline" size="sm">
                <Link to={hrefWith({ ara: null, kullanici: null, bas: null, bit: null, dikkat: null, asama: null })}>
                  Süzgeçleri temizle
                </Link>
              </Button>
            </EmptyState>
          ) : (
            <EmptyState icon={PackageIcon} title="Henüz sipariş yok" />
          )
        ) : (
          <div className={cn('transition-opacity', orders.isPlaceholderData && 'opacity-60')}>
            <OrderTable items={orders.data.items} listSearch={location.search} />
            <Pager
              page={page}
              pageSize={orders.data.pageSize}
              total={orders.data.total}
              hrefFor={hrefForPage}
              className="border-t px-4 py-2.5"
            />
          </div>
        )}
      </section>
    </div>
  )
}

const FIELD =
  'h-9 rounded-md border border-input bg-card text-[0.8125rem] shadow-xs outline-none focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50'

/** Tarih aralığı: iki gün kutusu tek parça */
function DateRange({ from, to, onChange }: { from?: string; to?: string; onChange: (from: string | null, to: string | null) => void }) {
  const val = (v: string) => (DAY_RE.test(v) ? v : null)
  return (
    <div className={cn('flex items-center gap-1.5 px-2', FIELD)}>
      <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type="date"
        aria-label="Başlangıç günü"
        value={from ?? ''}
        max={to}
        onChange={(e) => onChange(val(e.target.value), to ?? null)}
        className={cn('w-[7.4rem] bg-transparent tabular-nums outline-none', !from && 'text-muted-foreground')}
      />
      <span aria-hidden className="text-muted-foreground">
        –
      </span>
      <input
        type="date"
        aria-label="Bitiş günü"
        value={to ?? ''}
        min={from}
        onChange={(e) => onChange(from ?? null, val(e.target.value))}
        className={cn('w-[7.4rem] bg-transparent tabular-nums outline-none', !to && 'text-muted-foreground')}
      />
    </div>
  )
}

function SortSelect({ value, onChange }: { value: AdminOrderSort; onChange: (v: AdminOrderSort) => void }) {
  return (
    <label className={cn('flex items-center gap-1.5 px-2.5', FIELD)}>
      <ArrowDownUpIcon className="size-3.5 text-muted-foreground" aria-hidden />
      <span className="sr-only">Sırala</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as AdminOrderSort)}
        className="h-full cursor-pointer bg-transparent outline-none"
      >
        {ADMIN_ORDER_SORTS.map((v) => (
          <option key={v} value={v}>
            {SORT_LABELS[v]}
          </option>
        ))}
      </select>
    </label>
  )
}

function Chip({ label, clearHref }: { label: React.ReactNode; clearHref: string }) {
  return (
    <span className="admin-rise inline-flex items-center gap-1 rounded-full bg-accent py-0.5 pr-1 pl-2.5 font-medium text-primary">
      {label}
      <Link to={clearHref} className="rounded-full p-0.5 hover:bg-primary/10">
        <XIcon className="size-3.5" aria-hidden />
        <span className="sr-only">Süzgeci kaldır</span>
      </Link>
    </span>
  )
}

/** Kullanıcı detayından gelinmişse: kimin siparişleri olduğu */
function UserChip({ id, clearHref }: { id: string; clearHref: string }) {
  const user = useAdminUser(id)
  const name = user.data ? `${user.data.firstName} ${user.data.lastName}` : 'Seçili kullanıcı'
  return <Chip label={<>Alıcı ya da satıcı: {name}</>} clearHref={clearHref} />
}

function OrderTable({ items, listSearch }: { items: AdminPackageRow[]; listSearch: string }) {
  const state: OrderListState = { listSearch }
  const list = useRef<HTMLTableSectionElement>(null)
  useRowKeys(list)
  return (
    <table className="w-full border-collapse text-[0.8125rem]">
      <thead className="max-lg:hidden">
        <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
          <th className="px-4 py-2 font-medium">Sipariş</th>
          <th className="px-3 py-2 font-medium">Ürün</th>
          <th className="px-3 py-2 font-medium">Alıcı</th>
          <th className="px-3 py-2 font-medium">Satıcı</th>
          <th className="px-3 py-2 text-right font-medium">Tutar</th>
          <th className="px-3 py-2 font-medium">Durum</th>
          <th className="px-4 py-2 font-medium">Kargo</th>
        </tr>
      </thead>
      <tbody ref={list}>
        {items.map((r) => (
          <OrderRow key={r.id} r={r} state={state} />
        ))}
      </tbody>
    </table>
  )
}

/** Satır: sipariş numarası satırın tamamını kaplayan bağlantıdır (kişi adları kendi bağlantısıyla üstte kalır) */
function OrderRow({ r, state }: { r: AdminPackageRow; state: OrderListState }) {
  const href = `/yonetim/siparisler/${r.orderNumber}#paket-${r.id}`
  const late = r.lateDays !== null
  const disputed = r.dispute === 'OPEN'
  const unshipped = r.status === 'PLACED' || r.status === 'PREPARING'
  const sellerOff = r.seller.status !== 'ACTIVE' && unshipped
  return (
    <tr
      className={cn(
        'admin-row border-b transition-colors last:border-b-0 hover:bg-muted/40',
        'max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:gap-x-3 max-lg:gap-y-1.5 max-lg:px-4 max-lg:py-3',
        late && 'shadow-[inset_3px_0_0_var(--destructive)]',
        disputed && !late && 'shadow-[inset_3px_0_0_var(--warning)]',
      )}
    >
      <td className="px-4 py-2.5 align-middle whitespace-nowrap max-lg:hidden">
        <Link
          to={href}
          state={state}
          data-row
          className="font-semibold tabular-nums outline-none after:absolute after:inset-0 hover:text-primary focus-visible:text-primary"
        >
          {r.orderNumber}
        </Link>
        <time dateTime={r.createdAt} title={formatDateTime(r.createdAt)} className="block text-xs text-muted-foreground">
          {shortDayTime(r.createdAt)}
        </time>
      </td>
      <td className="min-w-0 px-3 py-2.5 align-middle max-lg:col-start-1 max-lg:row-start-1 max-lg:p-0">
        <div className="flex min-w-0 items-center gap-2.5">
          <ItemThumb url={r.thumbUrl} className="size-9" />
          <div className="min-w-0">
            <p className="max-w-[16rem] truncate font-medium max-lg:max-w-none">{r.title}</p>
            <p className="text-xs text-muted-foreground">
              {r.itemCount} ürün
              <span className="lg:hidden">
                {' '}
                ·{' '}
                <Link to={href} state={state} className="tabular-nums after:absolute after:inset-0">
                  {r.orderNumber}
                </Link>
              </span>
            </p>
            <p className="truncate text-xs text-muted-foreground lg:hidden">
              {r.buyer.fullName} → {r.seller.fullName}
            </p>
          </div>
        </div>
      </td>
      <td className="px-3 py-2.5 align-middle whitespace-nowrap max-lg:hidden">
        <Person p={r.buyer} />
      </td>
      <td className="px-3 py-2.5 align-middle whitespace-nowrap max-lg:hidden">
        <Person p={r.seller} />
      </td>
      <td className="px-3 py-2.5 text-right align-middle whitespace-nowrap max-lg:col-start-2 max-lg:row-start-1 max-lg:p-0">
        <b className="font-semibold tabular-nums">{tl(r.paidTotal)}</b>
      </td>
      <td className="px-3 py-2.5 align-middle max-lg:col-start-1 max-lg:row-start-2 max-lg:p-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <PackageStatusPill status={r.status} />
          {disputed && <Flag tone="warning">İtiraz</Flag>}
          {sellerOff && <Flag tone="danger">Satıcı {r.seller.status === 'SUSPENDED' ? 'askıda' : 'pasif'}</Flag>}
        </div>
      </td>
      <td className="px-4 py-2.5 align-middle whitespace-nowrap max-lg:col-start-2 max-lg:row-start-2 max-lg:p-0 max-lg:text-right max-lg:text-xs">
        {late ? (
          <span className="font-semibold text-destructive-strong">
            {calDay(r.shipBy)} · {r.lateDays} gün gecikti
          </span>
        ) : unshipped ? (
          <span className="text-muted-foreground">Son gün {calDay(r.shipBy)}</span>
        ) : (
          <span className="text-muted-foreground">
            {actorLabel(r.lastEvent.actor)} · {shortDayTime(r.lastEvent.at)}
          </span>
        )}
      </td>
    </tr>
  )
}

function Person({ p }: { p: AdminPackageRow['buyer'] }) {
  return (
    <span className="block max-w-[10rem] truncate" title={p.fullName}>
      <Link to={`/yonetim/kullanicilar/${p.id}`} className="relative z-[1] hover:text-primary hover:underline">
        {p.fullName}
      </Link>
      {p.status !== 'ACTIVE' && (
        <span className="block text-xs font-semibold text-destructive-strong">{p.status === 'SUSPENDED' ? 'Askıda' : 'Hesap kapalı'}</span>
      )}
    </span>
  )
}

function ListSkeleton() {
  return (
    <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3">
          <span className="size-9 animate-pulse rounded-md bg-muted" />
          <span className="flex-1 space-y-2">
            <span className="block h-3.5 w-56 animate-pulse rounded bg-muted" />
            <span className="block h-3 w-36 animate-pulse rounded bg-muted/70" />
          </span>
        </li>
      ))}
    </ul>
  )
}

function toPage(value: string | null): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 ? n : 1
}
