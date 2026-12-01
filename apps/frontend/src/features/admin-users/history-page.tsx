import { Link, useSearchParams } from 'react-router'
import { CircleDotIcon, HistoryIcon, ShieldCheckIcon, XIcon } from 'lucide-react'
import { USER_AUDIT_LABELS, type UserAuditEntry } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { ACTION_META, actionFromAudit } from './action-meta'
import { dayKey, formatDateTime, formatDayHeading, formatTime } from './format'
import { Breadcrumb, EmptyState, LoadError, PageHeader, Pager } from '@/features/admin/page-parts'
import { ActivityFeed } from '@/features/admin/activity-feed'
import { useUserHistory } from './queries'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * İşlem geçmişi: kim, hangi hesaba, ne zaman, ne yaptı, neden. Günlere bölünür (karar #78; AdminLTE'nin zaman
 * çizelgesinden). Geniş alanda tablo, dar alanda akış. `?kullanici=<id>` → yalnız o hesabın işlemleri (detaydaki "Tümü").
 * Kategori ve ilan kararları burada değil (sonra bütün işlemler tek yerde toplanır).
 */
export function AdminUserHistoryPage() {
  const [params] = useSearchParams()
  const n = Number(params.get('sayfa'))
  const page = Number.isInteger(n) && n >= 1 ? n : 1
  const rawUser = params.get('kullanici')
  const userId = rawUser && UUID.test(rawUser) ? rawUser : undefined
  const history = useUserHistory(page, userId)
  const userName = userId ? history.data?.items[0]?.target.name : undefined
  const groups = history.data ? groupByDay(history.data.items) : []

  const hrefForPage = (p: number) => {
    const next = new URLSearchParams(params)
    if (p > 1) next.set('sayfa', String(p))
    else next.delete('sayfa')
    return `?${next}`
  }

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Kullanıcılar', to: '/yonetim/kullanicilar' }, { label: 'İşlem geçmişi' }]}
      />
      <PageHeader
        title="İşlem geçmişi"
        description="Hesaplarda yapılan onay, ret, askı ve etkinleştirme kayıtları. Kategori ve ilan kararları burada listelenmez."
      >
        {userId && (
          <Link
            to="/yonetim/kullanicilar/islem-gecmisi"
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent pr-2 pl-3 text-sm font-medium text-accent-foreground hover:bg-accent/80"
          >
            Yalnız: {userName ?? 'seçili hesap'}
            <XIcon className="size-3.5" aria-hidden />
            <span className="sr-only">Süzmeyi kaldır</span>
          </Link>
        )}
      </PageHeader>

      <section aria-label="İşlem kayıtları" className="@container overflow-hidden rounded-md border bg-card">
        {history.isPending ? (
          <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
            {Array.from({ length: 5 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 px-5 py-3.5">
                <span className="size-7 animate-pulse rounded-full bg-muted" />
                <span className="h-3.5 w-64 animate-pulse rounded bg-muted" />
              </li>
            ))}
          </ul>
        ) : history.isError ? (
          <LoadError message={history.error.message} onRetry={() => void history.refetch()} />
        ) : history.data.items.length === 0 ? (
          <EmptyState
            icon={HistoryIcon}
            title={page > 1 ? 'Bu sayfada kayıt yok' : 'Henüz işlem yapılmadı'}
            description={page > 1 ? undefined : 'Onay, ret, askı ve etkinleştirme işlemleri burada, en yenisi üstte listelenir.'}
          />
        ) : (
          <div className={cn('transition-opacity', history.isPlaceholderData && 'opacity-60')}>
            <HistoryTable groups={groups} />
            <div className="@3xl:hidden">
              {groups.map((group) => (
                <section key={group.key} aria-label={group.heading}>
                  <h2 className="border-b bg-surface px-4 py-2 text-xs font-semibold sm:px-5">{group.heading}</h2>
                  <ActivityFeed entries={group.entries} fullReason timeOnly />
                </section>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
          <span className="flex items-center gap-1.5">
            <ShieldCheckIcon className="size-3.5 text-success" aria-hidden />
            Kayıtlar değiştirilemez ve silinemez; parola ve oturum bilgisi tutulmaz.
          </span>
          {history.data && history.data.items.length > 0 && (
            <Pager page={page} pageSize={history.data.pageSize} total={history.data.total} hrefFor={hrefForPage} />
          )}
        </div>
      </section>
    </div>
  )
}

/** Geniş alan: gün başlıklarıyla bölünmüş tablo. Gerekçe en çok üç satır; tamamı üzerine gelince (ekran okuyucu tamamını okur). */
function HistoryTable({ groups }: { groups: ReturnType<typeof groupByDay> }) {
  return (
    <table className="hidden w-full text-sm @3xl:table">
      <caption className="sr-only">Hesap işlem geçmişi</caption>
      <thead>
        <tr className="border-b bg-surface text-left text-xs text-muted-foreground">
          <th scope="col" className="w-24 px-5 py-2 font-medium">
            Saat
          </th>
          <th scope="col" className="px-3 py-2 font-medium">
            İşlem
          </th>
          <th scope="col" className="px-3 py-2 font-medium">
            Hesap
          </th>
          <th scope="col" className="px-3 py-2 font-medium">
            Yapan
          </th>
          <th scope="col" className="w-[38%] px-3 py-2 pr-5 font-medium">
            Gerekçe
          </th>
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.key} className="divide-y border-b last:border-b-0">
          <tr>
            <th scope="colgroup" colSpan={5} className="px-5 pt-3 pb-1.5 text-left text-xs font-semibold">
              {group.heading}
            </th>
          </tr>
          {group.entries.map((e) => (
            <Row key={e.id} entry={e} />
          ))}
        </tbody>
      ))}
    </table>
  )
}

function Row({ entry: e }: { entry: UserAuditEntry }) {
  const action = actionFromAudit(e.action)
  const meta = action ? ACTION_META[action] : undefined
  const Icon = meta?.icon ?? CircleDotIcon
  return (
    <tr className="align-top">
      <td className="px-5 py-3 whitespace-nowrap tabular-nums">
        <time dateTime={e.createdAt} title={formatDateTime(e.createdAt)}>
          {formatTime(e.createdAt)}
        </time>
      </td>
      <td className="px-3 py-3">
        <span className="inline-flex items-center gap-2 font-medium whitespace-nowrap">
          <Icon className={cn('size-4', meta?.tone ?? 'text-muted-foreground')} aria-hidden />
          {USER_AUDIT_LABELS[e.action] ?? e.action}
        </span>
      </td>
      <td className="max-w-56 px-3 py-3">
        <Link to={`/yonetim/kullanicilar/${e.target.id}`} className="block truncate font-medium hover:underline hover:underline-offset-3">
          {e.target.name}
        </Link>
        <span className="block truncate text-xs text-muted-foreground">{e.target.email}</span>
      </td>
      <td className="px-3 py-3 whitespace-nowrap">{e.actor.name}</td>
      <td className="px-3 py-3 pr-5">
        {e.reason ? (
          <p className="line-clamp-3 break-words whitespace-pre-line text-foreground/90" title={e.reason}>
            {e.reason}
          </p>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
    </tr>
  )
}

/** Kayıtları gün başlıkları altında toplar (liste zaten en yeniden eskiye sıralı gelir). */
function groupByDay(entries: UserAuditEntry[]) {
  const groups: { key: string; heading: string; entries: UserAuditEntry[] }[] = []
  for (const e of entries) {
    const key = dayKey(e.createdAt)
    const last = groups.at(-1)
    if (last?.key === key) last.entries.push(e)
    else groups.push({ key, heading: dayHeading(e.createdAt), entries: [e] })
  }
  return groups
}

/** "Bugün · 1 Aralık Salı", "Dün · 30 Kasım Pazartesi" ya da "28 Kasım 2026 Cumartesi" */
const dayName = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'Europe/Istanbul' })
function dayHeading(iso: string) {
  const h = formatDayHeading(iso)
  return h === 'Bugün' || h === 'Dün' ? `${h} · ${dayName.format(new Date(iso))}` : h
}
