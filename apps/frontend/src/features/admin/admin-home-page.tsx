import { useState } from 'react'
import { Link } from 'react-router'
import {
  ArrowRightIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  HistoryIcon,
} from 'lucide-react'
import type { AdminUserSummary } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { useAdminSummary } from '@/features/admin-users/queries'
import { AuditTimeline } from '@/features/admin-users/audit-list'
import { formatRelative } from '@/features/admin-users/format'
import { useListingSummary } from '@/features/admin-listings/queries'
import { ListingQueuePanel } from '@/features/admin-listings/queue-panel'
import { EmptyState, LoadError } from './page-parts'
import { UserAvatar } from '@/components/user-avatar'
import { cn } from '@/lib/utils'

const TZ = 'Europe/Istanbul'
const todayFormat = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })

/**
 * Yönetim › Genel bakış.
 * Sayaçlar ilgili filtreli listeye götürür; sayılar listeyle aynı veriden gelir (e2e testi bunu doğrular).
 * Moderatör: ilan sayaçları ve onay kuyruğu. Yönetici: hesaplar + onay kuyruğu. Şikâyetler sonra eklenecek.
 */
export function AdminHomePage() {
  const { data: me } = useMe()
  // Tarih sayfa açılınca bir kez alınır (her çizimde değişmesin)
  const [now] = useState(() => new Date())
  if (!me) return null

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-[1.375rem] leading-tight font-semibold tracking-[-0.02em]">Genel bakış</h1>
        <p className="text-sm text-muted-foreground first-letter:uppercase">{todayFormat.format(now)}</p>
        <p className="text-sm text-muted-foreground">
          {me.role === 'ADMIN' ? 'Platformdaki hesapların ve ilanların güncel durumu, bekleyen işler.' : 'İlan onay kuyruğu ve yayındaki ilanlar.'}
        </p>
      </header>

      {me.role === 'ADMIN' ? <AdminOverview /> : <ModeratorOverview />}
    </div>
  )
}

function AdminOverview() {
  const summary = useAdminSummary()

  if (summary.isPending) return <OverviewSkeleton />
  if (summary.isError) {
    return (
      <div className="rounded-md border bg-card">
        <LoadError message={summary.error.message} onRetry={() => void summary.refetch()} />
      </div>
    )
  }

  const s = summary.data
  const oldest = s.pending[0]

  return (
    <>
      {/* Sayaçlar: her biri ilgili filtreli listeye götürür */}
      <section aria-label="Sayaçlar" className="grid grid-cols-2 overflow-hidden rounded-md border xl:grid-cols-4">
        <StatTile
          to="/yonetim/kullanicilar"
          label="Doğrulama bekleyen"
          value={s.counts.PENDING}
          note={oldest ? `En eskisi ${formatRelative(oldest.createdAt)} geldi` : 'Bekleyen kayıt yok'}
        />
        <StatTile
          to="/yonetim/kullanicilar?durum=aktif"
          label="Aktif kullanıcı"
          value={s.counts.ACTIVE}
          note={`Son 7 günde ${s.newThisWeek} yeni kayıt`}
        />
        <StatTile
          to="/yonetim/kullanicilar?durum=askida"
          label="Askıdaki hesap"
          value={s.counts.SUSPENDED}
          note={`${s.counts.REJECTED} kayıt reddedildi`}
        />
        <StatTile
          to="/yonetim/kullanicilar?durum=tumu&talep=1"
          label="Açık hesap talebi"
          value={s.openRequests}
          note="Dondurma ve silme talepleri"
        />
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <PendingPanel summary={s} />

        <Panel
          title="Son işlemler"
          action={<PanelLink to="/yonetim/kullanicilar/islem-gecmisi">Tümünü gör</PanelLink>}
        >
          {s.recent.length === 0 ? (
            <EmptyState icon={HistoryIcon} title="Henüz işlem yapılmadı" description="Onay, ret ve askı işlemleri burada görünür." />
          ) : (
            <div className="p-5">
              <AuditTimeline entries={s.recent} showTarget compact />
            </div>
          )}
        </Panel>
      </div>

      <ListingQueuePanel />
    </>
  )
}

/** Moderatör: ilan sayaçları + onay kuyruğunun başı. Sayaçlar İlanlar ekranının ilgili sekmesine götürür. */
function ModeratorOverview() {
  const summary = useListingSummary()
  if (summary.isPending) return <OverviewSkeleton />
  if (summary.isError) {
    return (
      <div className="rounded-md border bg-card">
        <LoadError message={summary.error.message} onRetry={() => void summary.refetch()} />
      </div>
    )
  }
  const s = summary.data
  return (
    <>
      <section aria-label="Sayaçlar" className="grid grid-cols-2 overflow-hidden rounded-md border">
        <StatTile
          to="/yonetim/ilanlar"
          label="Onay bekleyen ilan"
          value={s.pending}
          note={s.oldestPendingAt ? `En eskisi ${formatRelative(s.oldestPendingAt)} gönderildi` : 'Kuyruk boş'}
        />
        <StatTile
          to="/yonetim/ilanlar?durum=yayinda"
          label="Yayındaki ilan"
          value={s.published}
          note="Herkesin gördüğü ilanlar"
        />
      </section>
      <ListingQueuePanel />
    </>
  )
}

/**
 * Sayaç: etiket + sayı + kısa not; ilgili filtreli listeye götürür. Kurumsal görünüm (karar #75): tek çerçevede ince
 * çizgilerle ayrılır; renkli simge kutusu yok, renk yalnız uyarı notunda.
 */
function StatTile({
  to,
  label,
  value,
  note,
  warn = false,
}: {
  to: string
  label: string
  value: number
  note: string
  warn?: boolean
}) {
  return (
    <Link
      to={to}
      className={cn(
        'group flex flex-col gap-1 border-b border-r bg-card px-4 py-3.5 transition-colors sm:px-5',
        'hover:bg-muted/40 focus-visible:bg-muted/60 focus-visible:outline-none',
      )}
    >
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tracking-tight tabular-nums">{value.toLocaleString('tr-TR')}</p>
      <p className={cn('flex items-center justify-between gap-2 text-xs text-muted-foreground', warn && 'font-medium text-warning-strong')}>
        <span>{note}</span>
        <ArrowRightIcon className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </p>
    </Link>
  )
}

/** En eski 5 doğrulama bekleyen kayıt: ilk gelen ilk sırada, ne zamandır beklediği yazar. */
function PendingPanel({ summary }: { summary: AdminUserSummary }) {
  const total = summary.counts.PENDING
  return (
    <Panel
      title="Doğrulama bekleyen kayıtlar"
      count={total}
      action={total > 0 ? <PanelLink to="/yonetim/kullanicilar">Tümünü gör</PanelLink> : undefined}
    >
      {summary.pending.length === 0 ? (
        <EmptyState
          icon={CheckCircle2Icon}
          title="Bekleyen kayıt yok"
          description="E-postasını henüz doğrulamamış kayıtlar burada, ilk gelen en üstte sıralanır."
        />
      ) : (
        <ul className="divide-y">
          {summary.pending.map((u) => (
            <li key={u.id}>
              <Link
                to={`/yonetim/kullanicilar/${u.id}`}
                className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:outline-none"
              >
                <UserAvatar firstName={u.firstName} lastName={u.lastName} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {u.firstName} {u.lastName}
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">{u.email}</span>
                </span>
                <span className="hidden text-right text-xs text-muted-foreground sm:block">
                  Başvuru
                  <span className="block font-medium text-foreground">{formatRelative(u.createdAt)}</span>
                </span>
                <ChevronRightIcon
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {total > summary.pending.length && (
        <p className="border-t px-5 py-3 text-xs text-muted-foreground">
          En eski {summary.pending.length} kayıt gösteriliyor; toplam {total}.
        </p>
      )}
    </Panel>
  )
}

function Panel({
  title,
  count,
  action,
  children,
}: {
  title: string
  count?: number
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-md border bg-card">
      <header className="flex items-center justify-between gap-3 border-b bg-muted/30 px-4 py-2.5 sm:px-5">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          {title}
          {count !== undefined && count > 0 && (
            <span className="text-xs font-semibold text-warning-strong tabular-nums">{count}</span>
          )}
        </h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function PanelLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link to={to} className="flex shrink-0 items-center gap-1 text-sm font-medium whitespace-nowrap text-primary hover:underline">
      {children} <ArrowRightIcon className="size-3.5" aria-hidden />
    </Link>
  )
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Yükleniyor">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-md border bg-card" />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="h-72 animate-pulse rounded-md border bg-card" />
        <div className="h-72 animate-pulse rounded-md border bg-card" />
      </div>
    </div>
  )
}
