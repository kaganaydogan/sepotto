import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ArrowRightIcon, HistoryIcon, InfoIcon, InboxIcon, UserXIcon } from 'lucide-react'
import {
  ACCOUNT_REQUEST_LABELS,
  ROLE_LABELS,
  USER_ACTION_LABELS,
  availableUserActions,
  type AdminUserDetail,
  type UserAction,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ACTION_META } from './action-meta'
import { AuditTimeline } from './audit-list'
import { DecisionDialog } from './decision-dialog'
import { formatDateTime } from './format'
import { Breadcrumb, EmptyState, LoadError } from '@/features/admin/page-parts'
import { UserStatusBadge } from './parts'
import { UserAvatar } from '@/components/user-avatar'
import { useAdminUser } from './queries'
import type { UserListState } from './users-page'

/** Detayda gösterilen en fazla işlem sayısı (backend ile aynı). Fazlası "İşlem geçmişi" ekranında. */
const DETAIL_HISTORY_LIMIT = 50

/** Kullanıcı detayı + karar düğmeleri + bu hesabın işlem geçmişi. */
export function AdminUserDetailPage() {
  const { id = '' } = useParams()
  const listSearch = (useLocation().state as UserListState | null)?.listSearch
  // Yalnız "?durum=..." biçimindeki değer kabul edilir; başka bir şey gelirse düz listeye dönülür
  const listHref = `/yonetim/kullanicilar${typeof listSearch === 'string' && listSearch.startsWith('?') ? listSearch : ''}`
  const user = useAdminUser(id)

  const crumbs = [
    { label: 'Yönetim', to: '/yonetim' },
    { label: 'Kullanıcılar', to: listHref },
    { label: user.data ? `${user.data.firstName} ${user.data.lastName}` : 'Kullanıcı' },
  ]

  return (
    <div className="space-y-6">
      <Breadcrumb items={crumbs} />

      {user.isPending ? (
        <DetailSkeleton />
      ) : user.isError ? (
        <div className="rounded-xl border bg-card">
          {isMissing(user.error) ? (
            <EmptyState
              icon={UserXIcon}
              title="Kullanıcı bulunamadı"
              description="Bağlantı hatalı olabilir veya kayıt artık yok."
            >
              <Button asChild variant="outline" size="sm">
                <Link to={listHref}>Kullanıcı listesine dön</Link>
              </Button>
            </EmptyState>
          ) : (
            <LoadError message={user.error.message} onRetry={() => void user.refetch()} />
          )}
        </div>
      ) : (
        <UserDetail user={user.data} />
      )}
    </div>
  )
}

function UserDetail({ user }: { user: AdminUserDetail }) {
  const { data: me } = useMe()
  const [action, setAction] = useState<UserAction | null>(null)
  const isSelf = me?.id === user.id
  const actions = me ? availableUserActions(user, me.id) : []
  const notice = isSelf
    ? 'Bu sizin hesabınız. Kendi hesabınızda durum değişikliği yapamazsınız.'
    : user.role === 'ADMIN' && user.status === 'ACTIVE'
      ? 'Sistem yöneticisi hesabı askıya alınamaz. Gerekirse önce rolü değiştirilmelidir.'
      : user.status === 'REJECTED'
        ? 'Reddedilen kayıt kesindir; bu hesapla yapılabilecek işlem yok.'
        : null

  return (
    <>
      {/* Başlık kartı: kim, durumu ne, ne yapılabilir */}
      <section className="rounded-xl border bg-card shadow-xs">
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-6">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <UserAvatar firstName={user.firstName} lastName={user.lastName} size="lg" />
            <div className="min-w-0 space-y-1.5">
              <h1 className="text-xl font-semibold tracking-tight break-words sm:text-2xl">
                {user.firstName} {user.lastName}
              </h1>
              <p className="truncate text-sm text-muted-foreground">{user.email}</p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <UserStatusBadge status={user.status} />
                <span
                  className={cn(
                    'inline-flex h-6 items-center rounded-full bg-muted px-2.5 text-xs font-medium',
                    user.role !== 'MEMBER' && 'bg-primary/10 text-primary',
                  )}
                >
                  {ROLE_LABELS[user.role]}
                </span>
                {user.openRequests.length > 0 && (
                  <span className="inline-flex h-6 items-center rounded-full bg-amber-100 px-2.5 text-xs font-medium text-amber-800">
                    Açık hesap talebi
                  </span>
                )}
              </div>
            </div>
          </div>

          {actions.length > 0 && (
            <div className="flex gap-2 sm:shrink-0">
              {actions.map((a) => {
                const Icon = ACTION_META[a].icon
                const danger = a === 'REJECT' || a === 'SUSPEND'
                return (
                  <Button
                    key={a}
                    size="lg"
                    variant={danger ? 'outline' : 'default'}
                    className={cn(
                      'h-10 flex-1 px-4 sm:flex-none',
                      danger && 'border-destructive/30 text-destructive hover:bg-destructive/5 hover:text-destructive',
                    )}
                    onClick={() => setAction(a)}
                  >
                    <Icon aria-hidden /> {USER_ACTION_LABELS[a]}
                  </Button>
                )
              })}
            </div>
          )}
        </div>

        {notice && (
          <p className="flex gap-2 border-t bg-muted/40 px-5 py-3 text-sm text-muted-foreground sm:px-6">
            <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            {notice}
          </p>
        )}
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-6">
          <Panel title="Hesap bilgileri">
            <dl className="divide-y">
              <Row label="E-posta">
                <span className="break-all">{user.email}</span>
              </Row>
              <Row label="Telefon">{user.phone ?? <span className="text-muted-foreground">Girilmemiş</span>}</Row>
              <Row label="Rol">{ROLE_LABELS[user.role]}</Row>
              <Row label="Kayıt tarihi">{formatDateTime(user.createdAt)}</Row>
              <Row label="E-posta doğrulama">{user.emailVerifiedAt ? formatDateTime(user.emailVerifiedAt) : 'Doğrulanmadı'}</Row>
              <Row label="Son güncelleme">{formatDateTime(user.updatedAt)}</Row>
            </dl>
            {user.statusReason && (user.status === 'REJECTED' || user.status === 'SUSPENDED') && (
              <div
                className={cn(
                  'mt-4 rounded-lg border px-3 py-2.5 text-sm',
                  user.status === 'SUSPENDED' ? 'border-red-200 bg-red-50/60' : 'bg-muted/40',
                )}
              >
                <p className="mb-0.5 text-xs font-medium text-muted-foreground">
                  {user.status === 'REJECTED' ? 'Ret gerekçesi' : 'Askı gerekçesi'}
                </p>
                <p className="break-words whitespace-pre-line">{user.statusReason}</p>
              </div>
            )}
          </Panel>

          <Panel title="Hesap talepleri">
            {user.openRequests.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <InboxIcon className="size-4" aria-hidden /> Açık dondurma veya silme talebi yok.
              </p>
            ) : (
              <ul className="space-y-3">
                {user.openRequests.map((r) => (
                  <li key={r.id} className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2.5 text-sm">
                    <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-medium text-amber-900">{ACCOUNT_REQUEST_LABELS[r.type]}</span>
                      <time dateTime={r.createdAt} className="text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(r.createdAt)}
                      </time>
                    </p>
                    {r.note && <p className="mt-1 break-words whitespace-pre-line">{r.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <Panel
          title="İşlem geçmişi"
          action={
            user.history.length >= DETAIL_HISTORY_LIMIT && (
              <Link
                to={`/yonetim/kullanicilar/islem-gecmisi?kullanici=${user.id}`}
                className="flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                Tümü <ArrowRightIcon className="size-3.5" aria-hidden />
              </Link>
            )
          }
        >
          {user.history.length === 0 ? (
            <EmptyState
              icon={HistoryIcon}
              title="Henüz işlem yok"
              description="Bu hesapta yapılan onay, ret, askı ve etkinleştirme işlemleri burada görünür."
            />
          ) : (
            <>
              <AuditTimeline entries={user.history} showTarget={false} />
              {user.history.length >= DETAIL_HISTORY_LIMIT && (
                <p className="mt-4 text-xs text-muted-foreground">
                  Son {DETAIL_HISTORY_LIMIT} işlem gösteriliyor. Daha eskiler İşlem geçmişi ekranında.
                </p>
              )}
            </>
          )}
        </Panel>
      </div>

      <DecisionDialog user={user} action={action} onClose={() => setAction(null)} />
    </>
  )
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card shadow-xs">
      <header className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </header>
      <div className="p-5">{children}</div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function DetailSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Yükleniyor">
      <div className="flex items-center gap-4 rounded-xl border bg-card p-6">
        <span className="size-14 animate-pulse rounded-full bg-muted" />
        <span className="flex-1 space-y-2">
          <span className="block h-5 w-48 animate-pulse rounded bg-muted" />
          <span className="block h-3.5 w-64 animate-pulse rounded bg-muted/70" />
        </span>
      </div>
      <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
        <div className="h-64 animate-pulse rounded-xl border bg-card" />
        <div className="h-64 animate-pulse rounded-xl border bg-card" />
      </div>
    </div>
  )
}

/** Bozuk kimlik (400) veya olmayan kullanıcı (404): ikisi de "bulunamadı". */
const isMissing = (e: Error) => e instanceof ApiRequestError && (e.status === 404 || e.status === 400)
