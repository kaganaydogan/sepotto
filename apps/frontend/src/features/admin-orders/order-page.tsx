import { useId, useState } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import {
  AlertTriangleIcon,
  BellIcon,
  CheckIcon,
  CircleXIcon,
  MapPinIcon,
  PackageCheckIcon,
  PackageXIcon,
  PhoneIcon,
  ReceiptTextIcon,
  ScaleIcon,
  ShieldCheckIcon,
  StickyNoteIcon,
  UndoIcon,
  type LucideIcon,
} from 'lucide-react'
import {
  AUTO_DELIVER_DAYS,
  CARRIERS,
  ITEM_CONDITION_LABELS,
  BUYER_PHONE_STATUSES,
  PACKAGE_STATUS_LABELS,
  carrierName,
  notificationTitle,
  orderNumberSchema,
  reasonLabel,
  type AddressSnapshot,
  type AdminOrderDetail,
  type AdminPackageView,
  type BuyerPackageView,
  type Carrier,
  type PackageStatus,
  type SaleListItem,
} from '@sepotto/shared'
import { useCan } from '@/features/admin/can'
import { DeskButton, FieldNote, useDeskDialogs } from '@/features/admin/desk'
import { Band, DetailState, DoneBar, PersonPanel } from '@/features/admin/desk-detail'
import { DeskTabs } from '@/features/admin/desk-list'
import { Breadcrumb } from '@/features/admin/page-parts'
import { SiteFrame, SiteLink } from '@/features/admin/ui'
import { formatDateTime } from '@/features/admin-users/format'
import { listingHref } from '@/features/search/search-params'
import { phoneText } from '@/features/account/format'
import { BuyerPackage } from '@/features/orders/my-orders-page'
import { SaleBox } from '@/features/orders/my-sales-page'
import { AdminActionDialog, type AdminActionKind } from './action-dialog'
import { ItemThumb, PackageStatusPill, actorLabel, calDay, calDayWeekday, shortDayTime, tl } from './parts'
import { useAddOrderNote, useAdminOrder } from './queries'
import type { OrderListState } from './orders-page'

const noop = () => {}

/**
 * Karar #92, #105 · sipariş detayı: üstte durum ve günü gelen işler, ortada paketin aşamaları, ürünleri, geçmişi ve notlar (sekmelerde
 * alıcının ve satıcının ekranı), sağda alıcı, satıcı ve ödeme. Birden çok paketli siparişte paketler sekme olur (`#paket-…`).
 */
export function AdminOrderPage() {
  const { number = '' } = useParams()
  const listSearch = (useLocation().state as OrderListState | null)?.listSearch
  const safeSearch = typeof listSearch === 'string' && listSearch.startsWith('?') ? listSearch : ''
  const listHref = `/yonetim/siparisler${safeSearch}`
  const valid = orderNumberSchema.safeParse(number).success
  return (
    <>
      <Breadcrumb
        items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Siparişler', to: listHref }, { label: valid ? number : 'Sipariş' }]}
      />
      {valid ? (
        <OrderLoader key={number} number={number} listHref={listHref} />
      ) : (
        <DetailState error="missing" missing="Sipariş bulunamadı" backHref={listHref} backLabel="Siparişlere dön" />
      )}
    </>
  )
}

function OrderLoader({ number, listHref }: { number: string; listHref: string }) {
  const o = useAdminOrder(number)
  if (o.data) return <Order o={o.data} />
  return (
    <DetailState
      error={o.error}
      retry={() => void o.refetch()}
      missing="Sipariş bulunamadı"
      backHref={listHref}
      backLabel="Siparişlere dön"
    />
  )
}

const isUnshipped = (s: PackageStatus) => s === 'PLACED' || s === 'PREPARING'
const VIEWS = [
  { key: null, label: 'Paket' },
  { key: 'alici', label: 'Alıcının ekranı' },
  { key: 'satici', label: 'Satıcının ekranı' },
] as const

function Order({ o }: { o: AdminOrderDetail }) {
  const may = useCan()
  const { hash, state } = useLocation()
  const [params] = useSearchParams()
  const dialogs = useDeskDialogs()
  // Yazılan not, başka görünüme ya da pakete bakıp dönünce durur
  const [note, setNote] = useState('')
  const single = o.packages.length === 1
  const p = o.packages.find((x) => hash === `#paket-${x.id}`) ?? o.packages.find((x) => x.lateDays !== null || openDispute(x)) ?? o.packages[0]!
  const view = VIEWS.find((v) => v.key === params.get('gorunum'))?.key ?? null
  const act = (kind: AdminActionKind) =>
    dialogs.show((close) => <AdminActionDialog number={o.number} kind={kind} pkg={p} onClose={close} />)
  const context = <Context o={o} p={p} />

  return (
    <div className="dk dk-main-side dk-topped dk-order" data-detail>
      <div className="dk-top">
        <header className="dk-head">
          <ItemThumb url={p.items[0]?.coverThumbUrl ?? null} className="dk-head-thumb" />
          <div>
            <h1 className="tabular-nums">{o.number}</h1>
            <p>
              <PackageStatusPill status={p.status} />
              <span>
                {shortDayTime(o.createdAt)}, {o.buyer.fullName} aldı, {p.seller.fullName} sattı
              </span>
            </p>
          </div>
          <div className="dk-head-acts">
            {p.can.cancel && (
              <DeskButton className="dk-red" onClick={() => act('cancel')}>
                <PackageXIcon aria-hidden /> Paketi iptal et
              </DeskButton>
            )}
            {p.can.deliver && (
              <DeskButton onClick={() => act('deliver')}>
                <PackageCheckIcon aria-hidden /> Teslim edildi say
              </DeskButton>
            )}
            {p.can.decide && (
              <DeskButton kind="main" onClick={() => act('decide')}>
                <ScaleIcon aria-hidden /> İtirazı karara bağla
              </DeskButton>
            )}
          </div>
        </header>
        <Glance o={o} p={p} single={single} />
        {!single && (
          <div className="dk-tabrow">
            <DeskTabs
              label="Paketler"
              tabs={o.packages.map((x, i) => ({
                key: x.id,
                label: `Paket ${i + 1}, ${x.seller.fullName}`,
                href: `?${params}#paket-${x.id}`,
                active: x.id === p.id,
              }))}
              state={state}
              replace
            />
          </div>
        )}
        <div className="dk-tabrow">
          <DeskTabs
            label="Görünüm"
            tabs={VIEWS.map((v) => ({
              key: v.key ?? 'paket',
              label: v.label,
              href: `${v.key ? `?gorunum=${v.key}` : '?'}#paket-${p.id}`,
              active: v.key === view,
            }))}
            state={state}
            replace
          />
        </div>
      </div>
      <section className="dk-main" aria-label="Sipariş">
        {o.conflict && (
          <p className="dk-lock px-4 py-3">
            <ShieldCheckIcon aria-hidden />
            Bu siparişin tarafısınız; işlemi ve notu başka bir yönetici yapar
          </p>
        )}
        {isUnshipped(p.status) && p.seller.status !== 'ACTIVE' && (
          <DoneBar
            tone="warn"
            text={`Satıcının hesabı ${p.seller.status === 'SUSPENDED' ? 'askıda' : 'kapalı'}; paket kargoya verilemez.`}
          />
        )}
        <div className="dk-body">
          {view === 'alici' ? (
            <SiteFrame key="alici" caption={`${o.buyer.fullName} Siparişlerim'de bunu görüyor`}>
              <BuyerPackage p={asBuyerView(p)} onAction={noop} />
            </SiteFrame>
          ) : view === 'satici' ? (
            <SiteFrame key="satici" caption={`${p.seller.fullName} Satışlarım'da bunu görüyor`}>
              <SaleBox s={asSaleItem(o, p)} busy={false} onPrepare={noop} onAction={noop} />
            </SiteFrame>
          ) : (
            <div key={p.id} className="dk-order-body">
              <Track p={p} />
              <Statements p={p} />
              <Lines p={p} />
              <History o={o} canNote={!o.conflict && may('order.note')} note={note} onNote={setNote} />
            </div>
          )}
          <div className="dk-narrow dk-context">{context}</div>
        </div>
      </section>
      <aside className="dk-side dk-wide-only" aria-label="Alıcı, satıcı ve ödeme">
        <div className="dk-side-body dk-flush">{context}</div>
      </aside>
      {dialogs.host}
    </div>
  )
}

/** Satıcının herkese görünen adı: "Ayşe Y." */
const displayName = (full: string) => {
  const [first, ...rest] = full.trim().split(/\s+/)
  const last = rest.at(-1)
  return last ? `${first} ${last.charAt(0).toLocaleUpperCase('tr')}.` : (first ?? '')
}

function asBuyerView(p: AdminPackageView): BuyerPackageView {
  return { ...p, seller: { handle: p.seller.handle ?? '', displayName: displayName(p.seller.fullName) } }
}

function asSaleItem(o: AdminOrderDetail, p: AdminPackageView): SaleListItem {
  const a = o.shippingAddress
  return {
    ...p,
    orderNumber: o.number,
    createdAt: o.createdAt,
    buyer: {
      fullName: a.fullName,
      neighborhood: a.neighborhood,
      line: a.line,
      district: a.district,
      city: a.city,
      phone: BUYER_PHONE_STATUSES.includes(p.status) ? a.phone : null,
    },
  }
}

/** Karar bekleyen itiraz */
const openDispute = (p: AdminPackageView) => (p.dispute?.opened && !p.dispute.opened.decision ? p.dispute.opened : null)

/** Para iadesi anı: iptal ya da iade edildiyse */
function refundOf(p: AdminPackageView): string | null {
  if (p.status === 'CANCELLED') return p.cancel?.at ?? null
  if (p.status === 'RETURNED') return p.returnedAt
  return null
}

// ───────────────────────── Bir bakışta ─────────────────────────

function Glance({ o, p, single }: { o: AdminOrderDetail; p: AdminPackageView; single: boolean }) {
  const pay = o.payment
  const dispute = openDispute(p)
  const cells: { k: string; v: React.ReactNode; note?: React.ReactNode; bad?: boolean }[] = [
    {
      k: single ? 'Tutar' : 'Paketin tutarı',
      v: tl(p.paidTotal),
      note: single ? (pay.installments > 1 ? `${pay.installments} taksit` : 'tek çekim') : `siparişte ${tl(pay.installmentTotal)}`,
    },
  ]
  if (isUnshipped(p.status)) {
    cells.push({
      k: 'Kargoya son gün',
      v: calDay(p.shipBy),
      note: p.lateDays !== null ? `${p.lateDays} gün gecikti` : undefined,
      bad: p.lateDays !== null,
    })
    if (p.autoCancelDay) cells.push({ k: 'Kendiliğinden iptal', v: calDay(p.autoCancelDay), note: 'gün bitince' })
  }
  if (p.carrier && p.trackingNo) {
    const url = CARRIERS[p.carrier as Carrier]?.trackingUrl
    cells.push({
      k: 'Kargo',
      v: carrierName(p.carrier),
      note: url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="admin-ext" title="Kargo firmasının sitesinde aç">
          {p.trackingNo}
          <span className="sr-only"> (kargo firmasının sitesinde açılır)</span>
        </a>
      ) : (
        p.trackingNo
      ),
    })
  }
  if (dispute) cells.push({ k: 'Karar için son gün', v: calDay(dispute.decideDay), note: 'sonra alıcı haklı sayılır' })
  else if (p.status === 'RETURN_REQUESTED' && p.returnRequest)
    cells.push({ k: 'Satıcının yanıtı için son gün', v: calDay(p.returnRequest.autoApproveDay), note: 'sonra iade onaylanır' })
  else if (p.status === 'DELIVERED' && p.returnDeadline && !p.returnRequest)
    cells.push({ k: new Date(p.returnDeadline) > new Date() ? 'İade süresi sonu' : 'İade süresi doldu', v: shortDayTime(p.returnDeadline) })
  cells.push({ k: 'Ödeme', v: [pay.cardBrand, pay.cardBank].filter(Boolean).join(', ') || 'Kart', note: `•••• ${pay.cardLast4}` })
  return (
    <dl className="dk-glance">
      {cells.map((c) => (
        <div key={c.k}>
          <dt>{c.k}</dt>
          <dd>
            <b className={c.bad ? 'dk-soon' : undefined}>{c.v}</b>
            {c.note && <span>{c.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

// ───────────────────────── Aşamalar ─────────────────────────

interface Step {
  key: string
  label: string
  state: 'done' | 'now' | 'next' | 'bad' | 'warn'
  note?: string
  late?: boolean
}

const ROAD: PackageStatus[] = ['PLACED', 'PREPARING', 'SHIPPED', 'DELIVERED']

function stepsOf(p: AdminPackageView): Step[] {
  const at = (s: PackageStatus) => p.events.find((e) => e.status === s)?.at
  const step = (s: PackageStatus, state: Step['state']): Step => {
    const when = at(s)
    return { key: s, label: PACKAGE_STATUS_LABELS[s], state, note: when && shortDayTime(when) }
  }
  if (p.status === 'CANCELLED') {
    return [
      ...ROAD.filter((s) => at(s)).map((s) => step(s, 'done')),
      { key: 'end', label: PACKAGE_STATUS_LABELS.CANCELLED, state: 'bad', note: p.cancel ? shortDayTime(p.cancel.at) : undefined },
    ]
  }
  const reached = ROAD.indexOf(p.status)
  const last = reached === -1 ? ROAD.length : reached
  const steps = ROAD.map((s, i): Step => {
    if (i < last) return step(s, 'done')
    if (i === last) return step(s, s === 'DELIVERED' ? 'done' : 'now')
    if (s === 'SHIPPED') return { ...step(s, 'next'), note: `Son gün ${calDay(p.shipBy)}`, late: p.lateDays !== null }
    return { ...step(s, 'next'), note: undefined }
  })
  const dispute = openDispute(p)
  const r = p.returnRequest
  if (dispute) steps.push({ key: 'end', label: 'İade itirazı', state: 'warn', note: `Karar son günü ${calDay(dispute.decideDay)}` })
  else if (p.status === 'RETURN_REQUESTED') steps.push({ key: 'end', label: PACKAGE_STATUS_LABELS.RETURN_REQUESTED, state: 'warn', note: r ? shortDayTime(r.at) : undefined })
  else if (p.status === 'RETURNED') steps.push({ key: 'end', label: PACKAGE_STATUS_LABELS.RETURNED, state: 'done', note: p.returnedAt ? shortDayTime(p.returnedAt) : undefined })
  else if (r?.rejectedAt) steps.push({ key: 'end', label: 'İade reddedildi', state: 'bad', note: shortDayTime(r.rejectedAt) })
  return steps
}

function Track({ p }: { p: AdminPackageView }) {
  return (
    <ol className="dk-track" aria-label="Paketin aşamaları">
      {stepsOf(p).map((s) => (
        <li key={s.key} data-state={s.state} aria-current={s.state === 'now' || s.state === 'warn' ? 'step' : undefined}>
          <i aria-hidden />
          <b>{s.label}</b>
          {s.note && <small className={s.late ? 'dk-soon' : undefined}>{s.note}</small>}
        </li>
      ))}
    </ol>
  )
}

// ───────────────────────── Tarafların sözü ─────────────────────────

/** İptalin nedeni; iade isteği, satıcının reddi, alıcının itirazı ve karar yan yana */
function Statements({ p }: { p: AdminPackageView }) {
  const r = p.returnRequest
  const d = p.dispute?.opened
  const cards: { title: string; lead?: string; text?: string | null; at?: string | null; mark?: boolean }[] = []
  if (p.cancel)
    cards.push({
      title: `${p.cancel.by === 'SYSTEM' ? 'Kendiliğinden' : actorLabel(p.cancel.by)} iptal etti`.replace('Kendiliğinden iptal etti', 'Kendiliğinden iptal edildi'),
      lead: reasonLabel(p.cancel.reason),
      text: p.cancel.note,
      at: p.cancel.at,
    })
  if (r) cards.push({ title: 'Alıcının iade isteği', lead: reasonLabel(r.reason), text: r.note, at: r.at })
  if (r?.rejectReason) cards.push({ title: 'Satıcının reddi', text: r.rejectReason, at: r.rejectedAt })
  if (d) cards.push({ title: 'Alıcının itirazı', text: d.note ?? 'Açıklama yazmadı', at: d.at, mark: !d.decision })
  if (d?.decision)
    cards.push({
      title: d.decision.by === 'SYSTEM' ? 'Süresinde karar verilmedi' : "Sepotto'nun kararı",
      lead: d.decision.outcome === 'BUYER' ? 'Alıcı haklı bulundu' : 'Satıcı haklı bulundu',
      text: d.decision.note,
      at: d.decision.at,
    })
  if (cards.length === 0) return null
  return (
    <div className="dk-says">
      {cards.map((c) => (
        <section key={c.title} data-mark={c.mark || undefined}>
          <h3>{c.title}</h3>
          {c.lead && <b>{c.lead}</b>}
          {c.text && <p>{c.text}</p>}
          {c.at && <small>{shortDayTime(c.at)}</small>}
        </section>
      ))}
    </div>
  )
}

// ───────────────────────── Ürünler ve tutar ─────────────────────────

function Lines({ p }: { p: AdminPackageView }) {
  const extra = p.paidTotal - p.itemsTotal - p.shippingFee
  const refundAt = refundOf(p)
  return (
    <table className="dk-lines">
      <thead>
        <tr>
          <th scope="col">Ürün</th>
          <th scope="col">Birim fiyat</th>
          <th scope="col">Adet</th>
          <th scope="col">Tutar</th>
        </tr>
      </thead>
      <tbody>
        {p.items.map((i) => (
          <tr key={i.id}>
            <td>
              <div className="dk-item">
                <ItemThumb url={i.coverThumbUrl} className="size-10" />
                <span>
                  <SiteLink to={listingHref(i.listingNo)} title="İlanı sitede aç">
                    <b>{i.title}</b>
                  </SiteLink>
                  <small>
                    No {i.listingNo}
                    {i.condition && `, ${ITEM_CONDITION_LABELS[i.condition]}`}
                  </small>
                </span>
              </div>
            </td>
            <td>{tl(i.unitPrice)}</td>
            <td>{i.quantity}</td>
            <td>
              <b>{tl(i.unitPrice * i.quantity)}</b>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <Sum label="Kargo" value={p.shippingFee > 0 ? tl(p.shippingFee) : 'Ücretsiz'} />
        {extra > 0 && <Sum label="Vade farkı payı" value={tl(extra)} />}
        <Sum label="Alıcının ödediği" value={tl(p.paidTotal)} strong />
        {refundAt && <Sum label={`Karta iade edildi, ${shortDayTime(refundAt)}`} value={`−${tl(p.paidTotal)}`} />}
      </tfoot>
    </table>
  )
}

function Sum({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr data-strong={strong || undefined}>
      <th scope="row" colSpan={3}>
        {label}
      </th>
      <td>{value}</td>
    </tr>
  )
}

// ───────────────────────── Geçmiş + notlar + bildirimler ─────────────────────────

type Kind = 'ok' | 'bad' | 'warn' | 'note' | 'mail'
type Entry = { at: string; text: string; sub?: string; kind: Kind; id: string }

const NOTICE_TO = { BUYER: 'Alıcıya', SELLER: 'Satıcıya' } as const

function eventText(
  status: PackageStatus,
  actor: AdminPackageView['events'][number]['actor'],
  prev: PackageStatus | undefined,
  firstShip: boolean,
  carrier: string | null,
  trackingNo: string | null,
  reason: string | null,
): { text: string; sub?: string; kind: Kind } {
  const sub = reason ? reasonLabel(reason) : undefined
  switch (status) {
    case 'PLACED':
      return { text: 'Alıcı sipariş verdi', kind: 'ok' }
    case 'PREPARING':
      return { text: 'Satıcı hazırlamaya başladı', kind: 'ok' }
    case 'SHIPPED':
      return {
        text: firstShip ? 'Satıcı kargoya verdi' : 'Satıcı takip numarasını düzeltti',
        sub: `${carrierName(carrier) ?? ''} ${trackingNo ?? ''}`.trim() || undefined,
        kind: 'ok',
      }
    case 'DELIVERED':
      if (actor === 'SELLER') return { text: 'Satıcı iadeyi reddetti', kind: 'bad' }
      return {
        text:
          actor === 'SYSTEM'
            ? `Kargodan ${AUTO_DELIVER_DAYS} gün sonra teslim edildi sayıldı`
            : actor === 'PLATFORM'
              ? 'Sepotto teslim edildi saydı'
              : 'Alıcı teslim aldı',
        kind: 'ok',
      }
    case 'CANCELLED':
      return { text: actor === 'SYSTEM' ? 'Kendiliğinden iptal edildi' : `${actorLabel(actor)} iptal etti`, sub, kind: 'bad' }
    case 'RETURN_REQUESTED':
      return { text: 'Alıcı iade istedi', sub, kind: 'warn' }
    case 'RETURNED':
      return {
        text:
          prev === 'DELIVERED'
            ? actor === 'PLATFORM'
              ? 'Sepotto itirazı alıcı lehine karara bağladı; iade edildi'
              : 'İtiraz süresinde karara bağlanmadı; alıcı lehine iade edildi'
            : actor === 'SYSTEM'
              ? 'Satıcı yanıt vermedi; iade kendiliğinden onaylandı'
              : 'Satıcı iadeyi onayladı',
        kind: 'warn',
      }
  }
}

const mailState = (n: AdminPackageView['notices'][number]) =>
  `${
    n.emailedAt ? 'E-posta gitti' : n.emailPending ? 'E-posta sırada' : n.emailFailed ? 'E-posta gönderilemedi' : 'E-posta tercihi kapalı'
  }, ${n.read ? 'okundu' : 'okunmadı'}`

function entriesOf(o: AdminOrderDetail): Entry[] {
  const multi = o.packages.length > 1
  const rows: Entry[] = []
  o.packages.forEach((p, pi) => {
    const tag = multi ? `Paket ${pi + 1}: ` : ''
    let prev: PackageStatus | undefined
    let shipped = false
    p.events.forEach((e, ei) => {
      const row = eventText(e.status, e.actor, prev, e.status === 'SHIPPED' && !shipped, e.carrier, e.trackingNo, e.reason)
      if (e.status === 'SHIPPED') shipped = true
      rows.push({ ...row, id: `${p.id}-e${ei}`, at: e.at, text: tag + row.text })
      prev = e.status
    })
    // Kargolama süresi geçti: son günün ertesi günü 00:00 (Türkiye)
    if (p.lateDays !== null) {
      const at = new Date(`${p.shipBy}T00:00:00+03:00`)
      at.setUTCDate(at.getUTCDate() + 1)
      rows.push({
        id: `${p.id}-late`,
        at: at.toISOString(),
        text: `${tag}Kargolama süresi geçti`,
        sub: `Son gün ${calDayWeekday(p.shipBy)}`,
        kind: 'bad',
      })
    }
    const d = p.dispute?.opened
    if (d) {
      rows.push({ id: `${p.id}-d`, at: d.at, text: `${tag}Alıcı Sepotto'ya itiraz etti`, kind: 'warn' })
      if (d.decision?.outcome === 'SELLER') {
        rows.push({ id: `${p.id}-dd`, at: d.decision.at, text: `${tag}Sepotto itirazı satıcı lehine karara bağladı`, kind: 'ok' })
      }
    }
    p.notices.forEach((n, ni) => {
      rows.push({
        id: `${p.id}-n${ni}`,
        at: n.at,
        text: `${tag}${NOTICE_TO[n.to]} bildirim: ${notificationTitle(n.type)}`,
        sub: mailState(n),
        kind: 'mail',
      })
    })
  })
  o.notes.forEach((n) => rows.push({ id: `note-${n.id}`, at: n.at, text: `${n.author} not ekledi`, sub: n.text, kind: 'note' }))
  return rows.sort((a, b) => b.at.localeCompare(a.at))
}

const KIND_ICON: Record<Kind, LucideIcon> = { ok: CheckIcon, bad: CircleXIcon, warn: UndoIcon, note: StickyNoteIcon, mail: BellIcon }

interface NoteDraft {
  note: string
  onNote: React.Dispatch<React.SetStateAction<string>>
}

function History({ o, canNote, note, onNote }: { o: AdminOrderDetail; canNote: boolean } & NoteDraft) {
  const [fresh, setFresh] = useState<string | null>(null)
  return (
    <Band title="Geçmiş ve notlar">
      {canNote && <NoteComposer number={o.number} note={note} onNote={onNote} onAdded={(id) => setFresh(`note-${id}`)} />}
      <ol className="dk-story">
        {entriesOf(o).map((r) => {
          const Icon = r.id.endsWith('-late') ? AlertTriangleIcon : KIND_ICON[r.kind]
          return (
            <li key={r.id} data-kind={r.kind} className={fresh === r.id ? 'admin-new' : undefined}>
              <Icon aria-hidden />
              <div>
                <b>{r.text}</b>
                {r.sub && <p>{r.sub}</p>}
              </div>
              <time dateTime={r.at} title={formatDateTime(r.at)}>
                {shortDayTime(r.at)}
              </time>
            </li>
          )
        })}
      </ol>
    </Band>
  )
}

function NoteComposer({ number, note, onNote, onAdded }: { number: string; onAdded: (id: string) => void } & NoteDraft) {
  const [error, setError] = useState<string>()
  const add = useAddOrderNote(number)
  const uid = useId()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const t = note.trim()
    if (!t) {
      setError('Notu yazın')
      return
    }
    setError(undefined)
    try {
      // Yanıt gelmeden başka görünüme geçilse de not kutusu boşalır
      const added = await add.mutateAsync(t)
      onNote((now) => (now.trim() === t ? '' : now))
      onAdded(added.id)
      toast.success('Not eklendi')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Not eklenemedi')
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="dk-notebox">
      <div>
        <textarea
          rows={1}
          className="dk-input"
          aria-label="Not"
          value={note}
          maxLength={1000}
          placeholder="Ekip için not yazın"
          onChange={(e) => onNote(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? `${uid}-hata` : undefined}
        />
        <FieldNote id={`${uid}-hata`} error={error} />
      </div>
      <DeskButton type="submit" disabled={add.isPending}>
        {add.isPending ? 'Ekleniyor…' : 'Not ekle'}
      </DeskButton>
    </form>
  )
}

// ───────────────────────── Sağ bölme ─────────────────────────

const pct = (r: number | null) => (r === null ? '—' : `%${Math.round(r * 100)}`)

function Context({ o, p }: { o: AdminOrderDetail; p: AdminPackageView }) {
  const may = useCan()
  const user = (id: string) => (may('user.view') ? `/yonetim/kullanicilar/${id}` : undefined)
  const b = o.buyer
  const s = p.seller
  const c = s.card
  return (
    <>
      <PersonPanel
        title="Alıcı"
        person={{ name: b.fullName, email: b.email, status: b.status, memberSince: b.memberSince }}
        href={user(b.id)}
        stats={[
          { label: 'Sipariş', value: b.orders },
          { label: 'İade', value: b.returns },
        ]}
        links={[{ label: 'Siparişleri', to: `/yonetim/siparisler?kullanici=${b.id}` }]}
      >
        <ul className="dk-contact">
          <li>
            <PhoneIcon aria-hidden />
            <span>{phoneText(o.shippingAddress.phone)}</span>
          </li>
          <li>
            <MapPinIcon aria-hidden />
            <Address a={o.shippingAddress} label="Teslimat adresi" />
          </li>
          <li>
            <ReceiptTextIcon aria-hidden />
            {o.billingAddress || o.invoice ? (
              <div>
                {o.invoice && (
                  <p>
                    <b>{o.invoice.companyName}</b>
                    <br />
                    VKN {o.invoice.taxNumber}, {o.invoice.taxOffice}
                  </p>
                )}
                {o.billingAddress ? <Address a={o.billingAddress} label="Fatura adresi" /> : <p>Fatura adresi aynı</p>}
              </div>
            ) : (
              <span>Fatura adresi aynı</span>
            )}
          </li>
        </ul>
      </PersonPanel>
      <PersonPanel
        title="Satıcı"
        aside={<span>son 90 gün, {c.sales} satış</span>}
        person={{ name: s.fullName, email: s.email, status: s.status }}
        href={user(s.id)}
        stats={[
          { label: 'Zamanında', value: pct(c.onTimeRate), bad: c.onTimeRate !== null && c.onTimeRate < 0.9 },
          { label: 'İptal', value: c.cancels, bad: true },
          { label: 'İade', value: pct(c.returnRate), bad: c.returnRate !== null && c.returnRate > 0.2 },
        ]}
        links={[
          { label: 'Siparişleri', to: `/yonetim/siparisler?kullanici=${s.id}` },
          ...(s.handle ? [{ label: 'Satıcı sayfası', to: `/satici/${s.handle}`, site: true }] : []),
        ]}
      >
        {s.phone && (
          <ul className="dk-contact">
            <li>
              <PhoneIcon aria-hidden />
              <span>{phoneText(s.phone)}</span>
            </li>
          </ul>
        )}
      </PersonPanel>
      <Payment o={o} />
    </>
  )
}

function Payment({ o }: { o: AdminOrderDetail }) {
  const refunded = o.packages.filter((p) => refundOf(p)).reduce((n, p) => n + p.paidTotal, 0)
  const pay = o.payment
  const rows: [string, React.ReactNode][] = [
    ['Taksit', pay.installments > 1 ? `${pay.installments} taksit` : 'Tek çekim'],
    ['Ürünler', tl(pay.itemsTotal)],
    ['Kargo', pay.shippingTotal > 0 ? tl(pay.shippingTotal) : 'Ücretsiz'],
  ]
  if (pay.installmentTotal > pay.total) rows.push(['Vade farkı', tl(pay.installmentTotal - pay.total)])
  rows.push(['Ödenen', <b key="odenen">{tl(pay.installmentTotal)}</b>])
  if (refunded > 0) rows.push(['İade edilen', <b key="iade">{tl(refunded)}</b>])
  rows.push(['Sözleşme', `${o.legalVersion} sürümü`])
  return (
    <Band title="Ödeme">
      <dl className="dk-facts">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt>{k}</dt>
            <dd className="tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </Band>
  )
}

function Address({ a, label }: { a: AddressSnapshot; label: string }) {
  return (
    <address aria-label={label} title={`${label}: ${a.title}`}>
      <b>{a.fullName}</b>
      <br />
      {a.neighborhood} {a.line}
      <br />
      {a.district} / {a.city}
    </address>
  )
}
