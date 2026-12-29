import { Link, useLocation } from 'react-router'
import { FlagIcon } from 'lucide-react'
import {
  REPORT_REASON_LABELS,
  REPORT_STATUS_LABELS,
  REPORT_TARGET_LABELS,
  type ReportCaseItem,
  type ReportStatus,
  type ReportTarget,
} from '@sepotto/shared'
import { useBulk, type Bulk } from '@/features/admin/bulk'
import { BulkBar, BulkDialog, PickCell, PickHead } from '@/features/admin/bulk-parts'
import { useMe } from '@/features/auth/use-me'
import { useCan } from '@/features/admin/can'
import { readDayRange } from '@/features/admin/days'
import { DeskButton, SelectBox, useDeskDialogs } from '@/features/admin/desk'
import { DayRange, DeskSearch, GoCell, ListDesk, useListParams } from '@/features/admin/desk-list'
import { Breadcrumb } from '@/features/admin/page-parts'
import { Flag, Pill, type Tone } from '@/features/admin/ui'
import { formatDateTime } from '@/features/admin-users/format'
import { WAIT_CLASS } from '@/features/admin-listings/listings-page'
import { waitInfo } from '@/features/admin-listings/wait'
import { shortDayTime } from '@/features/admin-orders/parts'
import { CaseThumb, URGENT_REASONS } from './parts'
import { caseHref, useBulkClose, useReportCases } from './queries'

type TabStatus = ReportStatus | 'ALL'
const TABS: { slug: string; status: TabStatus }[] = [
  { slug: 'acik', status: 'OPEN' },
  { slug: 'kapatilan', status: 'CLOSED' },
  { slug: 'islem-yapilan', status: 'ACTIONED' },
  { slug: 'tumu', status: 'ALL' },
]
const tabLabel = (status: TabStatus) => (status === 'ALL' ? 'Tümü' : REPORT_STATUS_LABELS[status])
const EMPTY_TITLE: Record<TabStatus, string> = {
  OPEN: 'Açık şikâyet yok',
  CLOSED: `${REPORT_STATUS_LABELS.CLOSED} şikâyet yok`,
  ACTIONED: `${REPORT_STATUS_LABELS.ACTIONED} şikâyet yok`,
  ALL: 'Şikâyet yok',
}
const TYPES: { slug: string; type: ReportTarget }[] = [
  { slug: 'ilan', type: 'LISTING' },
  { slug: 'degerlendirme', type: 'REVIEW' },
  { slug: 'soru', type: 'QUESTION' },
  { slug: 'mesaj', type: 'CONVERSATION' },
]

/** Detaydan "Şikâyetler"e dönülünce aynı sekme / arama / sayfa açılsın diye listenin adresi taşınır */
export interface CaseListState {
  listSearch: string
}

/**
 * Karar #90 · Yönetim › Şikâyetler (`report.view`). Aynı içeriğe gelen şikâyetler tek satırda (vaka). Öncelikli ve en çok bekleyen üstte;
 * satırın tamamı vakayı açar.
 */
export function AdminReportsPage() {
  const { params, page, hrefWith, hrefForPage, go } = useListParams()
  const location = useLocation()
  const may = useCan()
  const tab = TABS.find((t) => t.slug === params.get('durum')) ?? TABS[0]
  const type = TYPES.find((t) => t.slug === params.get('tur'))
  const q = params.get('ara')?.trim() ?? ''
  const days = readDayRange(params)
  const cases = useReportCases({ status: tab.status, type: type?.type, q, from: days.from, to: days.to, page })
  // "İncelemeye başla": açık vakaların ilki (öncelikli ve en çok bekleyen)
  const first = useReportCases({ status: 'OPEN', type: undefined, q: '', from: undefined, to: undefined, page: 1 }).data?.items[0]
  const counts = cases.data?.counts
  const filtered = !!q || !!type || !!days.label
  // Toplu kapatma (karar #129): yalnız açık dosyalarda; kişi kendisi hakkındakini seçemez
  const meId = useMe().data?.id
  const items = cases.data?.items ?? []
  const bulk = useBulk(`${tab.slug}:${page}`, items.map((c) => ({ key: caseKey(c), value: c.lastAt, off: c.subject.person.id === meId })))
  const canPick = tab.status === 'OPEN' && may('report.decide')
  const dialogs = useDeskDialogs()
  const close = useBulkClose()
  const closeChosen = () => {
    const chosen = items.flatMap((c) => {
      const upTo = bulk.chosen.find((b) => b.key === caseKey(c))?.value
      return upTo ? [{ c, upTo }] : []
    })
    dialogs.show((done) => (
      <BulkDialog
        title={`${chosen.length} şikâyeti kapat`}
        description="Seçilen şikâyetler aynı gerekçeyle kapatılır, içerik kalır."
        records={chosen.map(({ c }) => ({ key: caseKey(c), label: caseName(c) }))}
        reason="Yalnız yönetim görür"
        note="İçerikler yayında kalır, şikâyet edenlere bildirim gider."
        submitLabel="Gerekçeyle kapat"
        doneText={(n) => `${n} şikâyet dosyası kapatıldı.`}
        run={async (reason = '') => {
          const r = await close.mutateAsync({
            items: chosen.map(({ c, upTo }) => ({ type: c.type, targetId: c.targetId, personId: c.subject.person.id, upTo })),
            reason,
          })
          bulk.clear()
          return r
        }}
        onClose={done}
      />
    ))
  }

  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Şikâyetler' }]} />
      <ListDesk
        title="Şikâyetler"
        tabsLabel="Şikâyet durumu"
        tabs={TABS.map((t) => ({
          key: t.slug,
          label: tabLabel(t.status),
          href: hrefWith({ durum: t === TABS[0] ? null : t.slug }),
          active: t === tab,
          count: counts && (t.status === 'ALL' ? counts.OPEN + counts.CLOSED + counts.ACTIONED : counts[t.status]),
        }))}
        tools={
          <>
            <DeskSearch
              value={q}
              onSearch={(v) => go({ ara: v })}
              label="İlan başlığı, ilan numarası veya şikâyet edilen kişi ile ara"
              placeholder="İlan, no ya da kişi"
            />
            <SelectBox aria-label="Türe göre filtrele" value={type?.slug ?? ''} onChange={(e) => go({ tur: e.target.value })}>
              <option value="">Bütün türler</option>
              {TYPES.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {REPORT_TARGET_LABELS[t.type]}
                </option>
              ))}
            </SelectBox>
            <DayRange label="Şikâyet günü" from={days.from} to={days.to} onChange={(bas, bit) => go({ bas, bit })} />
            {first && may('report.decide') && (
              <Link to={caseHref(first.type, first.targetId, first.subject.person.id)} className="dk-btn" data-kind="main">
                <FlagIcon aria-hidden />
                İncelemeye başla
              </Link>
            )}
          </>
        }
        chips={days.label ? [{ key: 'gun', label: `Şikâyet: ${days.label}`, href: hrefWith({ bas: null, bit: null }) }] : []}
        clearHref={filtered ? hrefWith({ ara: null, tur: null, bas: null, bit: null }) : undefined}
        query={cases}
        empty={EMPTY_TITLE[tab.status]}
        emptyIcon={FlagIcon}
        unit="şikâyet dosyası"
        page={page}
        hrefForPage={hrefForPage}
        bulk={
          canPick &&
          bulk.chosen.length > 0 && (
            <BulkBar bulk={bulk} unit="şikâyet">
              <DeskButton size="sm" kind="main" onClick={closeChosen}>
                Gerekçeyle kapat
              </DeskButton>
            </BulkBar>
          )
        }
      >
        <CaseTable items={items} tab={tab.status} listSearch={location.search} bulk={canPick ? bulk : undefined} meId={meId} />
      </ListDesk>
      {dialogs.host}
    </>
  )
}

/** Sekmede çoğul ("Kapatılan"), tek vakada sonuç */
const STATUS_NAME: Record<ReportStatus, string> = { OPEN: 'Açık', CLOSED: 'Kapatıldı', ACTIONED: 'İşlem yapıldı' }
const STATUS_TONE: Record<ReportStatus, Tone> = { OPEN: 'warning', CLOSED: 'muted', ACTIONED: 'danger' }
export function CaseStatusPill({ status }: { status: ReportStatus }) {
  return <Pill tone={STATUS_TONE[status]}>{STATUS_NAME[status]}</Pill>
}

function subjectLine(c: ReportCaseItem): string {
  if (c.type === 'REVIEW') return `Değerlendirme, No ${c.subject.listingNumber}`
  if (c.type === 'QUESTION') return `Soru, No ${c.subject.listingNumber}`
  if (c.type === 'CONVERSATION') return `Mesaj, ${c.subject.title}`
  return `İlan, No ${c.subject.listingNumber}`
}

const caseKey = (c: ReportCaseItem) => `${c.type}:${c.targetId}:${c.subject.person.id}`
const caseName = (c: ReportCaseItem) => (c.type === 'CONVERSATION' ? c.subject.person.name : c.subject.title)

function CaseTable({
  items,
  tab,
  listSearch,
  bulk,
  meId,
}: {
  items: ReportCaseItem[]
  tab: TabStatus
  listSearch: string
  bulk?: Bulk<string>
  meId?: string
}) {
  const state: CaseListState = { listSearch }
  return (
    <table className="dk-table dk-tight">
      <thead>
        <tr>
          {bulk && <PickHead bulk={bulk} />}
          <th>Konu</th>
          <th>Neden</th>
          <th className="dk-hide-1">Şikâyet eden</th>
          <th>Şikâyet edilen</th>
          <th>{tab === 'OPEN' ? 'Bekliyor' : tab === 'ALL' ? 'Süre / karar' : 'Karar'}</th>
          {tab === 'ALL' && <th>Durum</th>}
          <th />
        </tr>
      </thead>
      <tbody>
        {items.map((c) => {
          const wait = waitInfo(c.firstAt)
          return (
            <tr
              key={`${c.type}:${c.targetId}:${c.subject.person.id}:${c.resolvedAt ?? ''}`}
              className="dk-row"
              data-mark={c.priority ? 'red' : undefined}
              data-on={bulk?.has(caseKey(c)) || undefined}
            >
              {bulk && (
                <PickCell
                  label={caseName(c)}
                  checked={bulk.has(caseKey(c))}
                  off={c.subject.person.id === meId}
                  onChange={() => bulk.toggle(caseKey(c), c.lastAt)}
                />
              )}
              <td className="dk-main-item dk-two dk-full">
                <span className="dk-item">
                  <CaseThumb type={c.type} url={c.subject.thumbUrl} />
                  <span>
                    <Link to={caseHref(c.type, c.targetId, c.subject.person.id)} state={state} data-row>
                      <b>{caseName(c)}</b>
                    </Link>
                    <small>{c.subject.excerpt ? `“${c.subject.excerpt}”` : subjectLine(c)}</small>
                  </span>
                </span>
              </td>
              <td className="dk-full dk-reasons">
                {c.reasons.slice(0, 2).map((r) => (
                  <span key={r.reason} className={`block ${URGENT_REASONS.includes(r.reason) ? 'dk-soon' : ''}`}>
                    {REPORT_REASON_LABELS[r.reason]}
                    {r.count > 1 && <b className="tabular-nums"> ×{r.count}</b>}
                  </span>
                ))}
                {c.reasons.length > 2 && <small>+{c.reasons.length - 2} neden</small>}
              </td>
              <td className="dk-hide-1 dk-hide-2 dk-two tabular-nums">
                {c.reporters} kişi
                {c.reports > c.reporters && <small>{c.reports} şikâyet</small>}
              </td>
              <td className="dk-two">
                <span className="dk-cut block">{c.subject.person.name}</span>
                {c.subject.person.status === 'SUSPENDED' ? (
                  <small className="dk-soon">Hesabı askıda</small>
                ) : (
                  <small className="dk-cut">{c.subject.person.email}</small>
                )}
              </td>
              <td className="dk-two">
                {c.resolvedAt ? (
                  <>
                    <span className="dk-cut block">{c.resolvedBy ?? 'Kendiliğinden'}</span>
                    <small title={formatDateTime(c.resolvedAt)}>{shortDayTime(c.resolvedAt)}</small>
                  </>
                ) : (
                  <>
                    <b className={WAIT_CLASS[wait.level]}>{wait.label}</b>
                    <small title={formatDateTime(c.firstAt)}>{c.priority ? <Flag tone="danger">Öncelikli</Flag> : shortDayTime(c.firstAt)}</small>
                  </>
                )}
              </td>
              {tab === 'ALL' && (
                <td>
                  <CaseStatusPill status={c.status} />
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
