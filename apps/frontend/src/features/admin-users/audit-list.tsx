import { Link } from 'react-router'
import { ArrowRightIcon, CircleDotIcon } from 'lucide-react'
import { USER_AUDIT_LABELS, USER_STATUS_LABELS, type UserAuditEntry } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { ACTION_META, actionFromAudit } from './action-meta'
import { formatDateTime, formatRelative, formatTime } from './format'

/**
 * İşlem geçmişi zaman çizelgesi: kim, (hangi hesaba), ne zaman, ne yaptı, gerekçe.
 * Kişi adları işlem anındaki hâliyle gösterilir. Yalnız okunur; düzenleme/silme yok (karar #24).
 *
 * showTarget: genel işlem geçmişinde hedef hesap da yazılır; kullanıcı detayında gerek yok.
 * timeOnly: gün başlıklarıyla gruplanmış listede yalnız saat gösterilir.
 * compact: yönetim panelindeki özet — durum değişimi ve gerekçe gösterilmez, satırlar sıkışık.
 */
export function AuditTimeline({
  entries,
  showTarget,
  timeOnly = false,
  compact = false,
}: {
  entries: UserAuditEntry[]
  showTarget: boolean
  timeOnly?: boolean
  compact?: boolean
}) {
  return (
    <ol className="relative">
      {entries.map((e, i) => {
        const action = actionFromAudit(e.action)
        const meta = action ? ACTION_META[action] : undefined
        const Icon = meta?.icon ?? CircleDotIcon
        const last = i === entries.length - 1
        return (
          <li key={e.id} className={cn('relative flex gap-3 last:pb-0', compact ? 'pb-4' : 'pb-6')}>
            {/* Simgeleri birbirine bağlayan dikey çizgi */}
            {!last && <span aria-hidden className="absolute top-9 bottom-1 left-[15px] w-px bg-border" />}
            <span
              aria-hidden
              className={cn(
                'relative flex size-8 shrink-0 items-center justify-center rounded-full ring-1',
                meta?.tone ?? 'bg-muted text-muted-foreground ring-border',
              )}
            >
              <Icon className="size-4" />
            </span>

            <div className="min-w-0 flex-1 space-y-1.5 pt-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-sm leading-snug">
                  <span className="font-medium">{e.actor.name}</span>{' '}
                  <span className="text-muted-foreground">
                    {(USER_AUDIT_LABELS[e.action] ?? e.action).toLocaleLowerCase('tr')}
                  </span>
                </p>
                <time
                  dateTime={e.createdAt}
                  title={formatDateTime(e.createdAt)}
                  className="text-xs whitespace-nowrap text-muted-foreground tabular-nums"
                >
                  {timeOnly ? formatTime(e.createdAt) : compact ? formatRelative(e.createdAt) : formatDateTime(e.createdAt)}
                </time>
              </div>

              {showTarget && (
                <p className="text-sm">
                  <Link
                    to={`/yonetim/kullanicilar/${e.target.id}`}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {e.target.name}
                  </Link>
                  {!compact && <span className="break-all text-muted-foreground"> {e.target.email}</span>}
                </p>
              )}

              {!compact && e.fromStatus && e.toStatus && (
                <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="rounded bg-muted px-1.5 py-0.5">{USER_STATUS_LABELS[e.fromStatus]}</span>
                  <ArrowRightIcon className="size-3" aria-label="durumundan" />
                  <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
                    {USER_STATUS_LABELS[e.toStatus]}
                  </span>
                </p>
              )}

              {!compact && e.reason && (
                <blockquote className="rounded-lg border bg-muted/40 px-3 py-2 text-sm break-words whitespace-pre-line">
                  <span className="mb-0.5 block text-xs font-medium text-muted-foreground">Gerekçe</span>
                  {e.reason}
                </blockquote>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
