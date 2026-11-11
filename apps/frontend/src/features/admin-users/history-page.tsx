import { Link, useSearchParams } from 'react-router'
import { HistoryIcon, ShieldCheckIcon, XIcon } from 'lucide-react'
import type { UserAuditEntry } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { AuditTimeline } from './audit-list'
import { dayKey, formatDayHeading } from './format'
import { Breadcrumb, EmptyState, LoadError, PageHeader, Pager } from '@/features/admin/page-parts'
import { useUserHistory } from './queries'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * İşlem geçmişi: kim, hangi hesaba, ne zaman, ne yaptı. Günlere göre gruplanır.
 * `?kullanici=<id>` → yalnız o hesabın işlemleri (kullanıcı detayındaki "Tümü" bağlantısı).
 */
export function AdminUserHistoryPage() {
  const [params] = useSearchParams()
  const n = Number(params.get('sayfa'))
  const page = Number.isInteger(n) && n >= 1 ? n : 1
  const rawUser = params.get('kullanici')
  const userId = rawUser && UUID.test(rawUser) ? rawUser : undefined
  const history = useUserHistory(page, userId)
  const userName = userId ? history.data?.items[0]?.target.name : undefined

  const hrefForPage = (p: number) => {
    const next = new URLSearchParams(params)
    if (p > 1) next.set('sayfa', String(p))
    else next.delete('sayfa')
    return `?${next}`
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-3">
        <Breadcrumb
          items={[
            { label: 'Yönetim', to: '/yonetim' },
            { label: 'Kullanıcılar', to: '/yonetim/kullanicilar' },
            { label: 'İşlem geçmişi' },
          ]}
        />
        <PageHeader
          title="İşlem geçmişi"
          description="Hesaplarda yapılan bütün yönetim işlemleri: kim, hangi hesaba, ne zaman, ne yaptı."
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheckIcon className="size-4 text-emerald-600" aria-hidden />
          Kayıtlar değiştirilemez ve silinemez. Parola ve oturum bilgisi tutulmaz.
        </p>
        {userId && (
          <Link
            to="/yonetim/kullanicilar/islem-gecmisi"
            className="ml-auto inline-flex items-center gap-1.5 rounded-full border bg-card py-1 pr-2 pl-3 text-sm hover:bg-muted"
          >
            Yalnız: <span className="font-medium">{userName ?? 'seçili hesap'}</span>
            <XIcon className="size-3.5" aria-hidden />
            <span className="sr-only">Süzmeyi kaldır</span>
          </Link>
        )}
      </div>

      <section aria-label="İşlem kayıtları" className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {history.isPending ? (
          <div className="space-y-6 p-5" aria-busy="true" aria-label="Yükleniyor">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex gap-3">
                <span className="size-8 animate-pulse rounded-full bg-muted" />
                <span className="flex-1 space-y-2 pt-1">
                  <span className="block h-3.5 w-64 animate-pulse rounded bg-muted" />
                  <span className="block h-3 w-40 animate-pulse rounded bg-muted/70" />
                </span>
              </div>
            ))}
          </div>
        ) : history.isError ? (
          <LoadError message={history.error.message} onRetry={() => void history.refetch()} />
        ) : history.data.items.length === 0 ? (
          <EmptyState
            icon={HistoryIcon}
            title={page > 1 ? 'Bu sayfada kayıt yok' : 'Henüz işlem yapılmadı'}
            description={page > 1 ? undefined : 'Onay, ret, askı ve etkinleştirme işlemleri burada listelenir.'}
          />
        ) : (
          <div className={cn('transition-opacity', history.isPlaceholderData && 'opacity-60')}>
            {groupByDay(history.data.items).map((group) => (
              <div key={group.key}>
                <h2 className="border-y bg-muted/40 px-5 py-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase first:border-t-0">
                  {group.heading}
                </h2>
                <div className="p-5">
                  <AuditTimeline entries={group.entries} showTarget timeOnly />
                </div>
              </div>
            ))}
            <Pager
              page={page}
              pageSize={history.data.pageSize}
              total={history.data.total}
              hrefFor={hrefForPage}
              className="border-t px-5 py-3"
            />
          </div>
        )}
      </section>
    </div>
  )
}

/** Kayıtları gün başlıkları altında toplar (liste zaten en yeniden eskiye sıralı gelir). */
function groupByDay(entries: UserAuditEntry[]) {
  const groups: { key: string; heading: string; entries: UserAuditEntry[] }[] = []
  for (const e of entries) {
    const key = dayKey(e.createdAt)
    const last = groups.at(-1)
    if (last?.key === key) last.entries.push(e)
    else groups.push({ key, heading: formatDayHeading(e.createdAt), entries: [e] })
  }
  return groups
}
