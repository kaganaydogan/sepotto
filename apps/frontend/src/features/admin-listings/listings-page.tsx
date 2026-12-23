import { Link, useLocation } from 'react-router'
import { ClipboardCheckIcon, ImageIcon } from 'lucide-react'
import {
  ADMIN_LISTING_SORTS,
  ITEM_CONDITION_LABELS,
  LISTING_STATUS_LABELS,
  defaultListingSort,
  formatPrice,
  type AdminListingListItem,
  type AdminListingSort,
  type ListingStatus,
  type ModerationStatus,
} from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { useCategoryOptions } from '@/features/catalog/queries'
import { useCan } from '@/features/admin/can'
import { readDayRange } from '@/features/admin/days'
import { SelectBox } from '@/features/admin/desk'
import { DayRange, DeskSearch, GoCell, ListDesk, SortBox, useListParams } from '@/features/admin/desk-list'
import { Breadcrumb } from '@/features/admin/page-parts'
import { Pill, SiteLink, type Tone } from '@/features/admin/ui'
import { formatDateTime } from '@/features/admin-users/format'
import { shortDayTime } from '@/features/admin-orders/parts'
import { useAdminListings, usePendingQueue } from './queries'
import { waitInfo, type WaitLevel } from './wait'

/** URL'deki sekme adı ↔ ilan durumu. "tumu" → taslak ve silinmiş dışındaki hepsi. */
const TABS: { slug: string; status: ModerationStatus | undefined; label: string }[] = [
  { slug: 'bekleyen', status: 'PENDING_REVIEW', label: 'Onay bekleyen' },
  { slug: 'yayinda', status: 'PUBLISHED', label: 'Yayında' },
  { slug: 'reddedilen', status: 'REJECTED', label: 'Reddedilen' },
  { slug: 'kaldirilan', status: 'REMOVED', label: 'Kaldırılan' },
  { slug: 'pasif', status: 'INACTIVE', label: 'Pasif' },
  { slug: 'tamamlanan', status: 'COMPLETED', label: 'Tamamlanan' },
  { slug: 'tumu', status: undefined, label: 'Tümü' },
]
const SORTS: Record<AdminListingSort, string> = { yeni: 'En yeni', eski: 'En eski', ucuz: 'En düşük fiyat', pahali: 'En yüksek fiyat' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Bozuk kimlik sunucuya gönderilmez (400 yerine filtresiz liste)
const uuidOf = (v: string | null) => (v && UUID.test(v) ? v : undefined)

/** Detaydan "İlanlar"a dönülünce aynı sekme/arama/sayfa açılsın diye listenin adresi taşınır. */
export interface ListingListState {
  listSearch: string
}

/** Yönetim › İlanlar: onay kuyruğu ve bütün ilanlar (`listing.view`). */
export function AdminListingsPage() {
  const { params, page, hrefWith, hrefForPage, go } = useListParams()
  const location = useLocation()
  const tab = TABS.find((t) => t.slug === params.get('durum')) ?? TABS[0]
  const q = params.get('ara')?.trim() ?? ''
  const categoryId = uuidOf(params.get('kategori'))
  // Kullanıcı detayındaki "İlanları": yalnız o hesabın ilanları (?sahip=<hesap kimliği>)
  const ownerId = uuidOf(params.get('sahip'))
  const days = readDayRange(params)
  const sort = ADMIN_LISTING_SORTS.find((s) => s === params.get('sirala'))

  const listings = useAdminListings({ q, status: tab.status, categoryId, ownerId, from: days.from, to: days.to, sort, page })
  const counts = listings.data?.counts
  const ownerName = ownerId ? listings.data?.items.find((l) => l.owner.id === ownerId)?.owner.name : undefined
  const filtered = !!q || !!categoryId || !!ownerId || !!days.label

  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'İlanlar' }]} />
      <ListDesk
        title="İlanlar"
        tabsLabel="İlan durumu"
        tabs={TABS.map((t) => ({
          key: t.slug,
          label: t.label,
          href: hrefWith({ durum: t === TABS[0] ? null : t.slug }),
          active: t === tab,
          count: counts && (t.status ? counts[t.status] : Object.values(counts).reduce((a, b) => a + b, 0)),
        }))}
        tools={
          <>
            <DeskSearch
              value={q}
              onSearch={(v) => go({ ara: v })}
              label="Başlık, ilan numarası veya ilan sahibi ile ara"
              placeholder="Başlık, no ya da satıcı"
            />
            <CategoryFilter value={categoryId ?? ''} onChange={(id) => go({ kategori: id })} />
            <DayRange label="Onaya geldiği gün" from={days.from} to={days.to} onChange={(bas, bit) => go({ bas, bit })} />
            <StartReview />
          </>
        }
        sort={<SortBox value={sort} fallback={defaultListingSort(tab.status)} options={SORTS} onChange={(v) => go({ sirala: v })} />}
        chips={[
          ...(ownerId ? [{ key: 'sahip', label: `Satıcı: ${ownerName ?? 'seçili hesap'}`, href: hrefWith({ sahip: null }) }] : []),
          ...(days.label ? [{ key: 'gun', label: `Onaya geliş: ${days.label}`, href: hrefWith({ bas: null, bit: null }) }] : []),
        ]}
        clearHref={filtered ? hrefWith({ ara: null, kategori: null, sahip: null, bas: null, bit: null }) : undefined}
        query={listings}
        empty={tab.status === 'PENDING_REVIEW' ? 'Onay bekleyen ilan yok' : `"${tab.label}" durumunda ilan yok`}
        emptyIcon={ClipboardCheckIcon}
        unit="ilan"
        page={page}
        hrefForPage={hrefForPage}
      >
        <ListingTable items={listings.data?.items ?? []} listSearch={location.search} pendingTab={tab.status === 'PENDING_REVIEW'} />
      </ListDesk>
    </>
  )
}

/** "İncelemeye başla": kuyruğun (kendi ilanı dışındaki) en eski ilanı; karar veremeyene görünmez */
function StartReview() {
  const may = useCan()
  const queue = usePendingQueue()
  const meId = useMe().data?.id
  const first = queue.data?.items.find((l) => l.owner.id !== meId)
  if (!first || !may('listing.review')) return null
  return (
    <Link to={`/yonetim/ilanlar/${first.id}`} className="dk-btn" data-kind="main">
      <ClipboardCheckIcon aria-hidden />
      İncelemeye başla
    </Link>
  )
}

/** Kategori seçimi: ana kategori (altındakiler dahil) veya tek alt kategori. Değişince hemen uygulanır. */
function CategoryFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const options = useCategoryOptions().data ?? []
  return (
    <SelectBox aria-label="Kategoriye göre filtrele" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Bütün kategoriler</option>
      {options.map((root) => (
        <optgroup key={root.id} label={root.name}>
          <option value={root.id}>{root.name} (tümü)</option>
          {root.children.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </optgroup>
      ))}
    </SelectBox>
  )
}

const STATUS_TONE: Partial<Record<ListingStatus, Tone>> = {
  PUBLISHED: 'success',
  PENDING_REVIEW: 'warning',
  REJECTED: 'danger',
  REMOVED: 'danger',
  COMPLETED: 'info',
}
export function ListingStatusPill({ status }: { status: ListingStatus }) {
  return <Pill tone={STATUS_TONE[status] ?? 'muted'}>{LISTING_STATUS_LABELS[status]}</Pill>
}

/** Bekleme süresinin rengi: 1 günü geçen uyarı, 2 günü geçen kırmızı */
export const WAIT_CLASS: Record<WaitLevel, string | undefined> = { fresh: undefined, late: 'dk-warnish', overdue: 'dk-soon' }

/** Satıcının altındaki tek satır: askıdaki hesap, kaldırılmış / reddedilmiş ilan geçmişi ya da şehir */
function OwnerNote({ l }: { l: AdminListingListItem }) {
  const { status, past } = l.owner
  if (status === 'SUSPENDED') return <small className="dk-soon">Hesabı askıda</small>
  if (past.removed > 0) return <small className="dk-soon">{past.removed} ilanı kaldırılmış</small>
  if (past.rejected > 0) return <small className="dk-warnish">{past.rejected} ilanı reddedilmiş</small>
  return <small>{l.city ?? l.owner.email}</small>
}

function ListingTable({ items, listSearch, pendingTab }: { items: AdminListingListItem[]; listSearch: string; pendingTab: boolean }) {
  const state: ListingListState = { listSearch }
  const meId = useMe().data?.id
  return (
    <table className="dk-table">
      <thead>
        <tr>
          <th>İlan</th>
          <th className="dk-hide-1">Kategori</th>
          <th className="dk-num">Fiyat</th>
          <th>Satıcı</th>
          <th>{pendingTab ? 'Bekliyor' : 'Son işlem'}</th>
          {!pendingTab && <th>Durum</th>}
          <th />
        </tr>
      </thead>
      <tbody>
        {items.map((l) => {
          const wait = l.status === 'PENDING_REVIEW' ? waitInfo(l.updatedAt) : null
          const [root, ...rest] = (l.categoryPath ?? '').split(' › ')
          const facts = [l.condition && ITEM_CONDITION_LABELS[l.condition], l.brand, l.photoCount > 0 && `${l.photoCount} fotoğraf`]
          return (
            <tr key={l.id} className="dk-row">
              <td className="dk-main-item dk-two dk-full">
                <span className="dk-item">
                  <ListingThumb url={l.coverThumbUrl} />
                  <span>
                    <Link to={`/yonetim/ilanlar/${l.id}`} state={state} data-row>
                      <b title={l.title}>{l.title || 'Başlıksız ilan'}</b>
                    </Link>
                    <small>
                      {[`No ${l.number}`, ...facts.filter(Boolean)].join(', ')}
                      {l.owner.id === meId && <em className="dk-tag">Sizin ilanınız</em>}
                    </small>
                  </span>
                </span>
              </td>
              <td className="dk-hide-1 dk-hide-2 dk-two">
                {rest.length > 0 ? rest.join(' › ') : root || '—'}
                {rest.length > 0 && <small>{root}</small>}
              </td>
              <td className="dk-num">
                <b>{formatPrice(l.price, l.currency)}</b>
              </td>
              <td className="dk-two">
                <span className="dk-cut block">
                  <SiteLink to={`/satici/${l.owner.handle}`} title="Satıcı sayfasını sitede aç">
                    {l.owner.name}
                  </SiteLink>
                </span>
                <OwnerNote l={l} />
              </td>
              <td className="dk-two" title={formatDateTime(l.updatedAt)}>
                {wait ? (
                  <>
                    <b className={WAIT_CLASS[wait.level]}>{wait.label}</b>
                    <small>{shortDayTime(l.updatedAt)}</small>
                  </>
                ) : (
                  <time dateTime={l.updatedAt}>{shortDayTime(l.updatedAt)}</time>
                )}
              </td>
              {!pendingTab && (
                <td>
                  <ListingStatusPill status={l.status} />
                </td>
              )}
              <GoCell />
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function ListingThumb({ url }: { url: string | null }) {
  return (
    <span className="dk-thumb">{url ? <img src={url} alt="" loading="lazy" /> : <ImageIcon aria-hidden />}</span>
  )
}
