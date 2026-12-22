import { Link } from 'react-router'
import { CircleDotIcon, ShieldIcon } from 'lucide-react'
import { ROLE_LABELS, USER_AUDIT_LABELS, type UserAction, type UserAuditEntry } from '@sepotto/shared'
import { ACTION_META, actionFromAudit } from '@/features/admin-users/action-meta'
import { formatDateTime, formatRelative, formatTime } from '@/features/admin-users/format'
import { cn } from '@/lib/utils'

/** Akıştaki cümle: hedeften sonra ("Selin Arslan hesabı askıya alındı") ve hesabın kendi akışında ("Askıya alındı") */
const ACTION_SENTENCE: Record<UserAction, { afterTarget: string; alone: string }> = {
  APPROVE: { afterTarget: 'kaydı elle onaylandı', alone: 'Kayıt elle onaylandı' },
  REJECT: { afterTarget: 'kaydı reddedildi', alone: 'Kayıt reddedildi' },
  SUSPEND: { afterTarget: 'hesabı askıya alındı', alone: 'Askıya alındı' },
  ACTIVATE: { afterTarget: 'hesabı yeniden etkinleştirildi', alone: 'Yeniden etkinleştirildi' },
}

/** Karar #94 · rol değişikliği cümlesi: "rolü değişti: Üye → Moderatör" */
export function roleChangeText(e: UserAuditEntry): string | null {
  return e.fromRole && e.toRole ? `${ROLE_LABELS[e.fromRole]} → ${ROLE_LABELS[e.toRole]}` : null
}

/**
 * İşlem akışı (Vercel'den, karar #78): her satır bir cümle, sağda göreli zaman (tam zamanı üzerine gelince).
 * Altında işlemi yapan. Kişi adları işlem anındaki hâliyle; yalnız okunur (karar #24).
 *  - `withTarget`: genel akışta hesabın adı başta ve bağlantı; hesabın kendi sayfasında yok.
 *  - `fullReason`: gerekçe kesilmeden alıntı olarak (detay, dar ekrandaki işlem geçmişi); yoksa tek satır, tamamı üzerine gelince.
 *  - `timeOnly`: gün başlıklarıyla gruplanmış listede yalnız saat.
 */
export function ActivityFeed({
  entries,
  withTarget = true,
  fullReason = false,
  timeOnly = false,
}: {
  entries: UserAuditEntry[]
  withTarget?: boolean
  fullReason?: boolean
  timeOnly?: boolean
}) {
  return (
    <ul className="divide-y">
      {entries.map((e) => {
        const action = actionFromAudit(e.action)
        const roles = roleChangeText(e)
        const sentence = action
          ? ACTION_SENTENCE[action]
          : roles
            ? { afterTarget: `rolü değişti: ${roles}`, alone: `Rol değişti: ${roles}` }
            : undefined
        const meta = action ? ACTION_META[action] : undefined
        const Icon = meta?.icon ?? (roles ? ShieldIcon : CircleDotIcon)
        return (
          <li key={e.id} className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-3 px-4 py-3 sm:px-5">
            <span className="mt-px grid size-7 place-items-center rounded-full bg-muted">
              <Icon className={cn('size-3.5', meta?.tone ?? 'text-muted-foreground')} aria-hidden />
            </span>
            <div className="min-w-0 text-sm leading-snug">
              <p>
                {withTarget ? (
                  <>
                    <Link
                      to={`/yonetim/kullanicilar/${e.target.id}`}
                      className="font-semibold break-words hover:underline hover:underline-offset-3"
                    >
                      {e.target.name}
                    </Link>{' '}
                    {sentence?.afterTarget ?? USER_AUDIT_LABELS[e.action] ?? e.action}
                  </>
                ) : (
                  <span className="font-semibold">{sentence?.alone ?? USER_AUDIT_LABELS[e.action] ?? e.action}</span>
                )}
              </p>
              {fullReason ? (
                <>
                  <p className="mt-0.5 text-xs text-muted-foreground">{e.actor.name}</p>
                  {e.reason && (
                    <blockquote className="mt-1.5 border-l-2 pl-2.5 text-sm break-words whitespace-pre-line text-foreground/90">
                      {e.reason}
                    </blockquote>
                  )}
                </>
              ) : (
                <p className="mt-0.5 truncate text-xs text-muted-foreground" title={e.reason ?? undefined}>
                  {e.actor.name}
                  {e.reason && ` · ${e.reason}`}
                </p>
              )}
            </div>
            <time
              dateTime={e.createdAt}
              title={formatDateTime(e.createdAt)}
              className="pt-0.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
            >
              {timeOnly ? formatTime(e.createdAt) : formatRelative(e.createdAt)}
            </time>
          </li>
        )
      })}
    </ul>
  )
}
