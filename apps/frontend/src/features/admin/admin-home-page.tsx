import { useState } from 'react'
import { Link } from 'react-router'
import {
  ArrowRightIcon,
  BanIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  ClipboardCheckIcon,
  ClockIcon,
  EyeIcon,
  HistoryIcon,
  InboxIcon,
  UserCheckIcon,
  type LucideIcon,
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
const hourFormat = new Intl.DateTimeFormat('tr-TR', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ })

/** Saate göre selamlama (Türkiye saati). */
function greeting(now: Date): string {
  const hour = Number(hourFormat.format(now))
  if (hour >= 5 && hour < 12) return 'Günaydın'
  if (hour >= 12 && hour < 18) return 'İyi günler'
  return 'İyi akşamlar'
}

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
    <div className="space-y-8">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground first-letter:uppercase">{todayFormat.format(now)}</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
          {greeting(now)}, {me.firstName}
        </h1>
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
      <div className="rounded-xl border bg-card">
        <LoadError message={summary.error.message} onRetry={() => void summary.refetch()} />
      </div>
    )
  }

  const s = summary.data
  const oldest = s.pending[0]

  return (
    <>
      {/* Sayaçlar: her biri ilgili filtreli listeye götürür */}
      <section aria-label="Sayaçlar" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatTile
          to="/yonetim/kullanicilar"
          label="Onay bekleyen başvuru"
          value={s.counts.PENDING}
          icon={ClockIcon}
          tone="bg-amber-100 text-amber-700"
          note={oldest ? `En eskisi ${formatRelative(oldest.createdAt)} geldi` : 'Bekleyen başvuru yok'}
          highlight={s.counts.PENDING > 0}
        />
        <StatTile
          to="/yonetim/kullanicilar?durum=aktif"
          label="Aktif kullanıcı"
          value={s.counts.ACTIVE}
          icon={UserCheckIcon}
          tone="bg-emerald-100 text-emerald-700"
          note={`Son 7 günde ${s.newThisWeek} yeni başvuru`}
        />
        <StatTile
          to="/yonetim/kullanicilar?durum=askida"
          label="Askıdaki hesap"
          value={s.counts.SUSPENDED}
          icon={BanIcon}
          tone="bg-orange-100 text-orange-700"
          note={`${s.counts.REJECTED} başvuru reddedildi`}
        />
        <StatTile
          to="/yonetim/kullanicilar?durum=tumu&talep=1"
          label="Açık hesap talebi"
          value={s.openRequests}
          icon={InboxIcon}
          tone="bg-sky-100 text-sky-700"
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
      <div className="rounded-xl border bg-card">
        <LoadError message={summary.error.message} onRetry={() => void summary.refetch()} />
      </div>
    )
  }
  const s = summary.data
  return (
    <>
      <section aria-label="Sayaçlar" className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatTile
          to="/yonetim/ilanlar"
          label="Onay bekleyen ilan"
          value={s.pending}
          icon={ClipboardCheckIcon}
          tone="bg-amber-100 text-amber-700"
          note={s.oldestPendingAt ? `En eskisi ${formatRelative(s.oldestPendingAt)} gönderildi` : 'Kuyruk boş'}
          highlight={s.pending > 0}
        />
        <StatTile
          to="/yonetim/ilanlar?durum=yayinda"
          label="Yayındaki ilan"
          value={s.published}
          icon={EyeIcon}
          tone="bg-emerald-100 text-emerald-700"
          note="Üyelerin gördüğü ilanlar"
        />
      </section>
      <ListingQueuePanel />
    </>
  )
}

/** Sayaç kartı: etiket + büyük sayı + açıklama. Renk yalnız simgede, sayı normal metin renginde. */
function StatTile({
  to,
  label,
  value,
  icon: Icon,
  tone,
  note,
  highlight = false,
}: {
  to: string
  label: string
  value: number
  icon: LucideIcon
  tone: string
  note: string
  highlight?: boolean
}) {
  return (
    <Link
      to={to}
      className={cn(
        'group flex flex-col gap-2 rounded-xl border bg-card p-4 shadow-xs transition-all sm:gap-3 sm:p-5',
        'hover:border-primary/30 hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        highlight && 'border-amber-300 ring-1 ring-amber-200',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg sm:size-9', tone)}>
          <Icon className="size-4 sm:size-4.5" aria-hidden />
        </span>
      </div>
      <p className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{value.toLocaleString('tr-TR')}</p>
      <p className="mt-auto flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{note}</span>
        <ArrowRightIcon
          className="size-3.5 shrink-0 opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100"
          aria-hidden
        />
      </p>
    </Link>
  )
}

/** En eski 5 bekleyen başvuru: ilk gelen ilk sırada, ne zamandır beklediği yazar. */
function PendingPanel({ summary }: { summary: AdminUserSummary }) {
  const total = summary.counts.PENDING
  return (
    <Panel
      title="Bekleyen başvurular"
      count={total}
      action={total > 0 ? <PanelLink to="/yonetim/kullanicilar">Tümünü gör</PanelLink> : undefined}
    >
      {summary.pending.length === 0 ? (
        <EmptyState
          icon={CheckCircle2Icon}
          title="Bekleyen başvuru yok"
          description="Yeni kayıt başvuruları geldiğinde burada, ilk gelen en üstte sıralanır."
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
          En eski {summary.pending.length} başvuru gösteriliyor; toplam {total}.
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
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <h2 className="flex min-w-0 items-center gap-2 font-semibold">
          {title}
          {count !== undefined && count > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-px text-xs font-semibold text-amber-800 tabular-nums">
              {count}
            </span>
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
          <div key={i} className="h-[138px] animate-pulse rounded-xl border bg-card" />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="h-72 animate-pulse rounded-xl border bg-card" />
        <div className="h-72 animate-pulse rounded-xl border bg-card" />
      </div>
    </div>
  )
}
