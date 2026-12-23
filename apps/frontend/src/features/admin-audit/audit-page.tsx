import { Fragment, useState } from 'react'
import { Link } from 'react-router'
import {
  ClipboardCheckIcon,
  FlagIcon,
  FolderTreeIcon,
  HistoryIcon,
  LockIcon,
  MessageSquareIcon,
  PackageIcon,
  SettingsIcon,
  ShieldIcon,
  UserIcon,
  type LucideIcon,
} from 'lucide-react'
import { AUDIT_ACTION_LABELS, AUDIT_AREAS, AUDIT_AREA_LABELS, type AuditArea, type AuditItem } from '@sepotto/shared'
import { useCan } from '@/features/admin/can'
import { CsvButton } from '@/features/admin/csv-button'
import { dayRangeLabel } from '@/features/admin/days'
import { SelectBox } from '@/features/admin/desk'
import { DayRange, DeskSearch, ListDesk, useListParams } from '@/features/admin/desk-list'
import { Breadcrumb } from '@/features/admin/page-parts'
import { dayKey, formatDateTime, formatDayHeading, formatTime } from '@/features/admin-users/format'
import { useAudit } from './queries'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

const AREA_ICON: Record<AuditArea, LucideIcon> = {
  hesap: UserIcon,
  rol: ShieldIcon,
  ilan: ClipboardCheckIcon,
  sikayet: FlagIcon,
  siparis: PackageIcon,
  kategori: FolderTreeIcon,
  icerik: MessageSquareIcon,
  ayar: SettingsIcon,
}

/**
 * Karar #94, #105 · Yönetim › İşlem geçmişi (`audit.view`). Bütün yönetim işlemleri: kim, ne yaptı, neye, ne değişti, neden. Günlere
 * bölünür; seçili kaydın bütün ayrıntısı sağda. Süzgeçler adreste (paylaşılabilir). CSV aynı süzgeçlerle.
 */
export function AdminAuditPage() {
  const { params, page, hrefWith, hrefForPage, go } = useListParams()
  const may = useCan()
  const read = (key: string, re: RegExp) => (re.test(params.get(key) ?? '') ? params.get(key)! : undefined)
  const alan = AUDIT_AREAS.find((a) => a === params.get('alan'))
  const yapan = read('yapan', UUID)
  const hedef = read('hedef', UUID)
  const from = read('from', DAY)
  const to = read('to', DAY)
  const q = params.get('q')?.trim().slice(0, 100) || undefined

  const query = new URLSearchParams()
  for (const [k, v] of Object.entries({ alan, yapan, hedef, from, to, q })) if (v) query.set(k, v)
  const filters = query.toString()
  query.set('page', String(page))
  const audit = useAudit(query.toString())
  const items = audit.data?.items ?? []
  const [pickedId, setPickedId] = useState<string>()
  const picked = items.find((i) => i.id === pickedId) ?? items[0]
  const filtered = !!(yapan || hedef || from || to || q)

  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'İşlem geçmişi' }]} />
      <ListDesk
        title="İşlem geçmişi"
        tabsLabel="Alan"
        tabs={[
          { key: 'tumu', label: 'Tümü', href: hrefWith({ alan: null }), active: !alan },
          ...AUDIT_AREAS.map((a) => ({ key: a, label: AUDIT_AREA_LABELS[a], href: hrefWith({ alan: a }), active: alan === a })),
        ]}
        tools={
          <>
            <DeskSearch value={q ?? ''} onSearch={(v) => go({ q: v })} label="Kayıtlarda ara" placeholder="Kişi, konu, gerekçe" />
            <SelectBox aria-label="Yapan" value={yapan ?? ''} onChange={(e) => go({ yapan: e.target.value })}>
              <option value="">Herkes</option>
              {audit.data?.actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </SelectBox>
            <DayRange label="İşlem günü" from={from} to={to} onChange={(f, t) => go({ from: f, to: t })} />
            {may('audit.export') && (
              <CsvButton
                path={`/admin/audit/export?${filters}`}
                disabled={!audit.data || audit.data.total === 0}
                truncatedMessage="İlk 5.000 kayıt indirildi. Tamamı için tarih aralığını daraltın."
              />
            )}
          </>
        }
        chips={[
          ...(hedef ? [{ key: 'hedef', label: `Konu: ${items[0]?.subject.label ?? 'seçili kayıt'}`, href: hrefWith({ hedef: null }) }] : []),
          ...(from && to ? [{ key: 'gun', label: dayRangeLabel(from, to), href: hrefWith({ from: null, to: null }) }] : []),
        ]}
        clearHref={filtered || alan ? '?' : undefined}
        query={audit}
        empty="Henüz işlem yapılmadı"
        emptyIcon={HistoryIcon}
        unit="kayıt"
        page={page}
        hrefForPage={hrefForPage}
        side={picked && <Detail item={picked} />}
      >
        <table className="dk-table">
          <caption className="sr-only">İşlem geçmişi</caption>
          <thead>
            <tr>
              <th>Saat</th>
              <th>İşlem</th>
              <th>Konu</th>
              <th>Yapan</th>
            </tr>
          </thead>
          <tbody>
            {groupByDay(items).map((g) => (
              <Fragment key={g.key}>
                <tr className="dk-dayrow">
                  <th scope="colgroup" colSpan={4}>
                    {g.heading}
                  </th>
                </tr>
                {g.items.map((i) => (
                  <Row key={i.id} item={i} on={i === picked} onPick={() => setPickedId(i.id)} />
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </ListDesk>
    </>
  )
}

const actionLabel = (i: AuditItem) => AUDIT_ACTION_LABELS[i.action] ?? i.action

/** Satır seçilince ayrıntısı sağda; dar ekranda ayrıntı satırın içinde */
function Row({ item: i, on, onPick }: { item: AuditItem; on: boolean; onPick: () => void }) {
  const Icon = i.area ? AREA_ICON[i.area] : HistoryIcon
  return (
    <tr className="dk-row dk-log" data-on={on || undefined}>
      <td className="dk-zero tabular-nums dk-hide-2">
        <time dateTime={i.at} title={formatDateTime(i.at)}>
          {formatTime(i.at)}
        </time>
      </td>
      <td className="dk-full">
        <button type="button" data-row aria-pressed={on} onClick={onPick} onFocus={onPick}>
          <Icon aria-hidden />
          <b>{actionLabel(i)}</b>
        </button>
      </td>
      <td className="dk-two dk-wrap dk-full">
        <Subject item={i} />
        {i.detail && <small>{i.detail}</small>}
        {i.reason && <small className="dk-narrow">{i.reason}</small>}
      </td>
      <td>
        {i.actor.name}
        <span className="dk-zero hidden max-md:inline">, {formatTime(i.at)}</span>
      </td>
    </tr>
  )
}

function Subject({ item: i }: { item: AuditItem }) {
  if (!i.subject.label) return <span className="dk-zero">—</span>
  return i.subject.href ? <Link to={i.subject.href}>{i.subject.label}</Link> : <span>{i.subject.label}</span>
}

function Detail({ item: i }: { item: AuditItem }) {
  return (
    <aside className="dk-side dk-wide-only" aria-label="Seçili kayıt" aria-live="polite">
      <header>
        <h2>{actionLabel(i)}</h2>
      </header>
      <div key={i.id} className="dk-side-body">
        {i.detail && <Fact label="Değişiklik" text={i.detail} strong />}
        {i.reason && <Fact label="Gerekçe" text={i.reason} />}
        <dl className="dk-facts">
          <dt>Konu</dt>
          <dd>
            <Subject item={i} />
          </dd>
          <dt>Yapan</dt>
          <dd>{i.actor.name}</dd>
          <dt>Alan</dt>
          <dd>{i.area ? AUDIT_AREA_LABELS[i.area] : '—'}</dd>
          <dt>Zaman</dt>
          <dd>{formatDateTime(i.at)}</dd>
        </dl>
        <p className="dk-lock px-4 py-3">
          <LockIcon aria-hidden />
          Kayıt değiştirilemez ve silinemez
        </p>
      </div>
    </aside>
  )
}

function Fact({ label, text, strong }: { label: string; text: string; strong?: boolean }) {
  return (
    <div className="dk-fact" data-strong={strong || undefined}>
      <small>{label}</small>
      <p>{text}</p>
    </div>
  )
}

/** Kayıtları gün başlıkları altında toplar (liste zaten en yeniden eskiye sıralı gelir) */
function groupByDay(items: AuditItem[]) {
  const groups: { key: string; heading: string; items: AuditItem[] }[] = []
  for (const i of items) {
    const key = dayKey(i.at)
    const last = groups.at(-1)
    if (last?.key === key) last.items.push(i)
    else groups.push({ key, heading: dayHeading(i.at), items: [i] })
  }
  return groups
}

/** "Bugün, 1 Aralık Salı", "Dün, 30 Kasım Pazartesi" ya da "28 Kasım 2026 Cumartesi" */
const dayName = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'Europe/Istanbul' })
function dayHeading(iso: string) {
  const h = formatDayHeading(iso)
  return h === 'Bugün' || h === 'Dün' ? `${h}, ${dayName.format(new Date(iso))}` : h
}
