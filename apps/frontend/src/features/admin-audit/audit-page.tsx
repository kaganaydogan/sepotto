import { Link, useSearchParams } from 'react-router'
import {
  ClipboardCheckIcon,
  FlagIcon,
  FolderTreeIcon,
  HistoryIcon,
  MessageSquareIcon,
  PackageIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShieldIcon,
  UserIcon,
  XIcon,
  type LucideIcon,
} from 'lucide-react'
import { AUDIT_ACTION_LABELS, AUDIT_AREAS, AUDIT_AREA_LABELS, type AuditArea, type AuditItem } from '@sepotto/shared'
import { CsvButton } from '@/features/admin/csv-button'
import { Breadcrumb, EmptyState, LoadError, PageHeader, Pager } from '@/features/admin/page-parts'
import { ListSearch, StatusTabs } from '@/features/admin/list-parts'
import { dayKey, formatDateTime, formatDayHeading, formatTime } from '@/features/admin-users/format'
import { cn } from '@/lib/utils'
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
 * Karar #94 · Yönetim › İşlem geçmişi (yalnız Sistem Yöneticisi). Bütün yönetim işlemleri: kim, ne yaptı, neye, ne değişti, neden.
 * Günlere bölünür; geniş alanda tablo, dar alanda akış. Süzgeçler adreste (paylaşılabilir, yenilenince kalır). CSV aynı süzgeçlerle.
 */
export function AdminAuditPage() {
  const [params, setParams] = useSearchParams()
  const alan = AUDIT_AREAS.find((a) => a === params.get('alan'))
  const yapan = UUID.test(params.get('yapan') ?? '') ? params.get('yapan')! : undefined
  const hedef = UUID.test(params.get('hedef') ?? '') ? params.get('hedef')! : undefined
  const from = DAY.test(params.get('from') ?? '') ? params.get('from')! : undefined
  const to = DAY.test(params.get('to') ?? '') ? params.get('to')! : undefined
  const q = params.get('q')?.trim().slice(0, 100) || undefined
  const n = Number(params.get('sayfa'))
  const page = Number.isInteger(n) && n >= 1 ? n : 1

  const query = new URLSearchParams()
  for (const [k, v] of Object.entries({ alan, yapan, hedef, from, to, q })) if (v) query.set(k, v)
  const filters = query.toString()
  query.set('page', String(page))
  const audit = useAudit(query.toString())
  const groups = audit.data ? groupByDay(audit.data.items) : []
  const hedefName = hedef ? audit.data?.items[0]?.subject.label : undefined

  /** Süzgeç değişince ilk sayfaya dönülür */
  const update = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    next.delete('sayfa')
    setParams(next, { replace: true })
  }
  const hrefWith = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    next.delete('sayfa')
    const s = next.toString()
    return s ? `?${s}` : '?'
  }
  const hrefForPage = (p: number) => {
    const next = new URLSearchParams(params)
    if (p > 1) next.set('sayfa', String(p))
    else next.delete('sayfa')
    return `?${next}`
  }
  const filtered = !!(alan || yapan || hedef || from || to || q)

  return (
    <div className="space-y-5">
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'İşlem geçmişi' }]} />
      <PageHeader
        title="İşlem geçmişi"
        description={audit.data && <span className="tabular-nums">{audit.data.total.toLocaleString('tr-TR')} kayıt</span>}
      >
        <CsvButton
          path={`/admin/audit/export?${filters}`}
          disabled={!audit.data || audit.data.total === 0}
          truncatedMessage="İlk 5.000 kayıt indirildi. Tamamı için tarih aralığını daraltın."
        />
      </PageHeader>

      <StatusTabs
        label="Alan"
        tabs={[
          { key: 'tumu', label: 'Tümü', href: hrefWith({ alan: undefined }), active: !alan },
          ...AUDIT_AREAS.map((a) => ({ key: a, label: AUDIT_AREA_LABELS[a], href: hrefWith({ alan: a }), active: alan === a })),
        ]}
      />

      <section aria-label="İşlem kayıtları" className="@container overflow-hidden admin-box">
        <div className="flex flex-col gap-2 border-b px-3 py-3 @3xl:flex-row @3xl:items-center">
          <ListSearch
            key={q ?? ''}
            initial={q ?? ''}
            onSearch={(v) => update({ q: v || undefined })}
            label="Kayıtlarda ara"
            placeholder="Ad, e-posta, sipariş no, ilan adı ya da gerekçe"
          />
          {/* Dar alanda: kişi tam genişlikte, iki tarih yan yana tek satırda */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 @3xl:flex">
            <label className="sr-only" htmlFor="audit-actor">
              Yapan
            </label>
            <select
              id="audit-actor"
              value={yapan ?? ''}
              onChange={(e) => update({ yapan: e.target.value || undefined })}
              className="col-span-3 h-9 rounded-md border bg-card px-2.5 text-sm @3xl:max-w-52"
            >
              <option value="">Herkes</option>
              {audit.data?.actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <DateInput id="audit-from" label="Başlangıç" value={from} max={to} onChange={(v) => update({ from: v })} />
            <span aria-hidden className="text-muted-foreground">
              –
            </span>
            <DateInput id="audit-to" label="Bitiş" value={to} min={from} onChange={(v) => update({ to: v })} />
          </div>
        </div>
        {(hedef || filtered) && (
          <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2 text-sm">
            {hedef && (
              <Link
                to={hrefWith({ hedef: undefined })}
                className="inline-flex h-7 items-center gap-1.5 rounded-md bg-accent pr-2 pl-2.5 font-medium text-accent-foreground hover:bg-accent/80"
              >
                Yalnız: {hedefName ?? 'seçili kayıt'}
                <XIcon className="size-3.5" aria-hidden />
                <span className="sr-only">Süzgeci kaldır</span>
              </Link>
            )}
            {filtered && (
              <Link to="?" className="ml-auto text-sm font-medium text-primary hover:underline">
                Süzgeçleri temizle
              </Link>
            )}
          </div>
        )}

        {audit.isPending ? (
          <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 px-5 py-3.5">
                <span className="size-7 animate-pulse rounded-full bg-muted" />
                <span className="h-3.5 w-72 animate-pulse rounded bg-muted" />
              </li>
            ))}
          </ul>
        ) : audit.isError ? (
          <LoadError message={audit.error.message} onRetry={() => void audit.refetch()} />
        ) : audit.data.items.length === 0 ? (
          <EmptyState icon={HistoryIcon} title={filtered ? 'Süzgece uyan kayıt yok' : 'Henüz işlem yapılmadı'} />
        ) : (
          <div className={cn('transition-opacity', audit.isPlaceholderData && 'opacity-60')}>
            <AuditTable groups={groups} />
            <div className="@3xl:hidden">
              {groups.map((g) => (
                <section key={g.key} aria-label={g.heading}>
                  <h2 className="border-b bg-surface px-4 py-2 text-xs font-semibold">{g.heading}</h2>
                  <ul className="divide-y">
                    {g.items.map((i) => (
                      <FeedRow key={i.id} item={i} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
          <span className="flex items-center gap-1.5">
            <ShieldCheckIcon className="size-3.5 text-success" aria-hidden />
            Kayıtlar değiştirilemez ve silinemez.
          </span>
          {audit.data && audit.data.items.length > 0 && (
            <Pager page={page} pageSize={audit.data.pageSize} total={audit.data.total} hrefFor={hrefForPage} />
          )}
        </div>
      </section>
    </div>
  )
}

function DateInput({
  id,
  label,
  value,
  min,
  max,
  onChange,
}: {
  id: string
  label: string
  value?: string
  min?: string
  max?: string
  onChange: (v: string | undefined) => void
}) {
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type="date"
        value={value ?? ''}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="h-9 w-full min-w-0 rounded-md border bg-card px-2 text-sm tabular-nums @3xl:w-auto"
      />
    </>
  )
}

function AuditTable({ groups }: { groups: ReturnType<typeof groupByDay> }) {
  return (
    <table className="hidden w-full text-sm @3xl:table">
      <caption className="sr-only">İşlem geçmişi</caption>
      <thead>
        <tr className="border-b bg-surface text-left text-xs text-muted-foreground">
          <th scope="col" className="w-20 px-5 py-2 font-medium">
            Saat
          </th>
          <th scope="col" className="px-3 py-2 font-medium">
            İşlem
          </th>
          <th scope="col" className="px-3 py-2 font-medium">
            Konu
          </th>
          <th scope="col" className="px-3 py-2 font-medium">
            Yapan
          </th>
          <th scope="col" className="w-[30%] px-3 py-2 pr-5 font-medium">
            Gerekçe
          </th>
        </tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g.key} className="divide-y border-b last:border-b-0">
          <tr>
            <th scope="colgroup" colSpan={5} className="px-5 pt-3 pb-1.5 text-left text-xs font-semibold">
              {g.heading}
            </th>
          </tr>
          {g.items.map((i) => (
            <TableRow key={i.id} item={i} />
          ))}
        </tbody>
      ))}
    </table>
  )
}

function ActionCell({ item: i }: { item: AuditItem }) {
  const Icon = i.area ? AREA_ICON[i.area] : HistoryIcon
  return (
    <>
      <span className="inline-flex items-center gap-2 font-medium">
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {AUDIT_ACTION_LABELS[i.action] ?? i.action}
      </span>
      {i.detail && <span className="mt-0.5 block text-xs break-words text-muted-foreground">{i.detail}</span>}
    </>
  )
}

function Subject({ item: i }: { item: AuditItem }) {
  if (!i.subject.label) return <span className="text-muted-foreground">—</span>
  return i.subject.href ? (
    <Link to={i.subject.href} className="font-medium break-words hover:underline hover:underline-offset-3">
      {i.subject.label}
    </Link>
  ) : (
    <span className="font-medium break-words">{i.subject.label}</span>
  )
}

function TableRow({ item: i }: { item: AuditItem }) {
  return (
    <tr className="admin-row align-top">
      <td className="px-5 py-3 whitespace-nowrap tabular-nums">
        <time dateTime={i.at} title={formatDateTime(i.at)}>
          {formatTime(i.at)}
        </time>
      </td>
      <td className="max-w-72 px-3 py-3">
        <ActionCell item={i} />
      </td>
      <td className="max-w-56 px-3 py-3">
        <Subject item={i} />
      </td>
      <td className="px-3 py-3 whitespace-nowrap">{i.actor.name}</td>
      <td className="px-3 py-3 pr-5">
        {i.reason ? (
          <p className="line-clamp-3 break-words whitespace-pre-line text-foreground/90" title={i.reason}>
            {i.reason}
          </p>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
    </tr>
  )
}

function FeedRow({ item: i }: { item: AuditItem }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-4 py-3 text-sm">
      <div className="min-w-0">
        <ActionCell item={i} />
        <p className="mt-1">
          <Subject item={i} />
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{i.actor.name}</p>
        {i.reason && (
          <blockquote className="mt-1.5 border-l-2 pl-2.5 break-words whitespace-pre-line text-foreground/90">{i.reason}</blockquote>
        )}
      </div>
      <time dateTime={i.at} title={formatDateTime(i.at)} className="text-xs text-muted-foreground tabular-nums">
        {formatTime(i.at)}
      </time>
    </li>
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

/** "Bugün · 1 Aralık Salı", "Dün · 30 Kasım Pazartesi" ya da "28 Kasım 2026 Cumartesi" */
const dayName = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'Europe/Istanbul' })
function dayHeading(iso: string) {
  const h = formatDayHeading(iso)
  return h === 'Bugün' || h === 'Dün' ? `${h} · ${dayName.format(new Date(iso))}` : h
}
