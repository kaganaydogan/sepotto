import { toast } from 'sonner'
import type { AdminUserDetail } from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { DecidePane, type DecideOption, type DecideResult } from '@/features/admin/decide'
import { ReauthCancelled } from '@/features/admin/reauth'
import { formatDate, formatDateTime } from './format'
import { useDeletionDecision, useRefreshAdminUsers, useUserDecision } from './queries'

const DAY = 86_400_000

/** Hatayı karar bölmesinin diline çevirir: hesap bu arada değiştiyse güncel hâli yüklenir, seçim sıfırlanır */
function useOutcome() {
  const refresh = useRefreshAdminUsers()
  return (error: unknown): DecideResult => {
    if (error instanceof ReauthCancelled) return undefined
    if (!(error instanceof ApiRequestError)) return { message: 'Karar kaydedilemedi. Tekrar deneyin.' }
    if ([403, 404, 409].includes(error.status)) {
      void refresh()
      return { message: error.message, reset: true }
    }
    return { message: error.fieldErrors?.reason?.[0] ?? error.message }
  }
}

/** Doğrulama bekleyen kayıt (karar #20, #62): elle onayla ya da gerekçeyle reddet */
export function RegistrationDecision({ user, context }: { user: AdminUserDetail; context: React.ReactNode }) {
  const decision = useUserDecision(user.id)
  const outcome = useOutcome()
  const options: DecideOption<'APPROVE' | 'REJECT'>[] = [
    {
      key: 'APPROVE',
      label: 'Kaydı onayla',
      effect: 'E-posta doğrulanmadan hesap açılır',
      warning: 'Yalnız kişinin bu e-postanın sahibi olduğundan eminseniz onaylayın.',
      busyLabel: 'Onaylanıyor…',
    },
    {
      key: 'REJECT',
      label: 'Kaydı reddet',
      effect: 'Kesin karar, aynı e-postayla kayıt olunamaz',
      danger: true,
      reason: {
        seenBy: 'Yalnız yönetim görür',
        placeholder: 'Neden reddedildiğini yazın',
        presets: [
          { label: 'Sahte kayıt', text: 'Sahte kayıt olduğu anlaşıldı.' },
          { label: 'Başkasının e-postası', text: 'E-posta adresi geçersiz ya da başkasına ait.' },
        ],
      },
      busyLabel: 'Reddediliyor…',
    },
  ]
  return (
    <DecidePane
      label="Kayıt kararı"
      title="Kayıt kararı"
      options={options}
      context={context}
      decide={async (action, reason) => {
        try {
          await decision.mutateAsync({ action, reason })
        } catch (e) {
          return outcome(e)
        }
        toast.success(action === 'APPROVE' ? 'Kayıt onaylandı, giriş yapabilir.' : 'Kayıt reddedildi.')
        return null
      }}
    />
  )
}

/** Karar #91 · Üyenin hesap silme talebi: süren siparişi varken uygulanamaz; ret gerekçesi üyeye e-postayla gider */
export function DeletionDecision({
  user,
  deletion,
  context,
}: {
  user: AdminUserDetail
  deletion: NonNullable<AdminUserDetail['deletion']>
  context: React.ReactNode
}) {
  const decide = useDeletionDecision(user.id)
  const outcome = useOutcome()
  const daysLeft = Math.max(0, Math.ceil((new Date(deletion.dueAt).getTime() - Date.now()) / DAY))
  const blocked = deletion.openOrders > 0
  const options: DecideOption<'apply' | 'reject'>[] = [
    {
      key: 'apply',
      label: 'Silmeyi uygula',
      effect: blocked ? 'Süren sipariş, iade ya da iade süresi bitmeden uygulanamaz' : 'Kişisel verileri silinir, geri alınamaz',
      danger: true,
      off: blocked,
      busyLabel: 'Siliniyor…',
    },
    {
      key: 'reject',
      label: 'Talebi reddet',
      effect: user.status === 'SUSPENDED' ? 'Hesap askıda kalır' : 'Hesap yeniden açılır',
      reason: { seenBy: 'Üyeye e-postayla gider', placeholder: 'Neden silinemediğini yazın', presets: [] },
      busyLabel: 'Reddediliyor…',
    },
  ]
  return (
    <DecidePane
      label="Hesap silme talebi"
      title="Hesap silme talebi"
      lead={
        <dl className="dk-facts">
          <dt>Talep</dt>
          <dd>{formatDateTime(deletion.requestedAt)}</dd>
          <dt>Son gün</dt>
          <dd>
            {formatDate(deletion.dueAt)}, <span className={daysLeft <= 3 ? 'dk-soon' : undefined}>{daysLeft} gün kaldı</span>
          </dd>
          <dt>Süren sipariş ve iade</dt>
          <dd className={blocked ? 'dk-soon' : undefined}>{blocked ? deletion.openOrders : 'Yok'}</dd>
        </dl>
      }
      options={options}
      context={context}
      decide={async (key, reason) => {
        try {
          await decide.mutateAsync({ apply: key === 'apply', reason })
        } catch (e) {
          return outcome(e)
        }
        toast.success(key === 'apply' ? 'Hesap silindi' : user.status === 'SUSPENDED' ? 'Talep reddedildi' : 'Talep reddedildi, hesap açıldı')
        return null
      }}
    />
  )
}
