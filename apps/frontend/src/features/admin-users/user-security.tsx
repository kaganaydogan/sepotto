import { useState } from 'react'
import { toast } from 'sonner'
import { LogOutIcon, MailIcon, MonitorIcon, RotateCcwIcon, ShieldAlertIcon, ShieldCheckIcon, SmartphoneIcon } from 'lucide-react'
import {
  BACKUP_CODE_COUNT,
  BACKUP_CODE_LOW,
  PASSWORD_LINK_STATUSES,
  RESET_LINK_TTL_MINUTES,
  reasonRequiredSchema,
  type AdminUserDetail,
} from '@sepotto/shared'
import { DeskButton, DeskDialog, ReasonBox, useDeskDialogs } from '@/features/admin/desk'
import { ReauthCancelled } from '@/features/admin/reauth'
import { shortDayTime } from '@/features/admin-orders/parts'
import { formatDate, formatDateTime } from './format'
import { useMe } from '@/features/auth/use-me'
import { useAccountCare, useResetTwoFactor, type AccountCare } from './queries'

/**
 * Karar #105 · Güvenlik: kişinin açık oturumları ve şifre yenileme bağlantısı (`user.suspend`). Bağlantı yalnız kişinin e-postasına
 * gider; yönetim görmez. İşlemler onay ister, işlem geçmişine yazılır.
 */
export function UserSecurity({ user }: { user: AdminUserDetail }) {
  const dialogs = useDeskDialogs()
  const self = useMe().data?.id === user.id
  const sessions = user.sessions ?? []
  const canMail = PASSWORD_LINK_STATUSES.includes(user.status)
  const confirm = (copy: ConfirmCopy, care: AccountCare) =>
    dialogs.show((close) => <Confirm userId={user.id} copy={copy} care={care} onClose={close} />)
  return (
    <>
      {user.twoFactor && (
        <TwoFactorBand info={user.twoFactor} self={self} onReset={() => dialogs.show((close) => <ResetTwoFactor user={user} onClose={close} />)} />
      )}
      {sessions.length > 0 && (
        <table className="dk-table">
          <thead>
            <tr>
              <th>Açık oturum</th>
              <th>Son etkinlik</th>
              <th>Giriş</th>
              <th className="dk-end">
                <span className="sr-only">İşlem</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((s) => {
              const Icon = /Android|iPhone|iPad/.test(s.device) ? SmartphoneIcon : MonitorIcon
              const device = s.device.replace(' · ', ', ')
              return (
                <tr key={s.id}>
                  <td className="dk-main-item dk-full">
                    <span className="dk-device">
                      <Icon aria-hidden />
                      <b>{device}</b>
                    </span>
                  </td>
                  <td title={formatDateTime(s.lastSeenAt)}>{shortDayTime(s.lastSeenAt)}</td>
                  <td title={formatDateTime(s.createdAt)}>{shortDayTime(s.createdAt)}</td>
                  <td className="dk-end">
                    <DeskButton
                      size="sm"
                      aria-label={`${device} oturumunu kapat`}
                      onClick={() =>
                        confirm(
                          { title: 'Oturum kapatılsın mı?', text: `${device} cihazından çıkış yapılır.`, submit: 'Oturumu kapat', done: 'Oturum kapatıldı' },
                          { kind: 'close', sessionId: s.id },
                        )
                      }
                    >
                      Kapat
                    </DeskButton>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <ul className="dk-settings">
        <li>
          <div>
            <b>Bütün oturumları kapat</b>
            <small>{sessions.length > 0 ? 'Her cihazda yeniden giriş ister' : 'Açık oturum yok'}</small>
          </div>
          <DeskButton
            disabled={sessions.length === 0}
            onClick={() =>
              confirm(
                {
                  title: 'Bütün oturumlar kapatılsın mı?',
                  text: `${user.firstName} ${user.lastName} ${sessions.length} cihazdan çıkar, yeniden giriş yapması gerekir.`,
                  submit: 'Hepsini kapat',
                  done: 'Bütün oturumlar kapatıldı',
                },
                { kind: 'close' },
              )
            }
          >
            <LogOutIcon aria-hidden /> Hepsini kapat
          </DeskButton>
        </li>
        <li>
          <div>
            <b>Şifre yenileme bağlantısı</b>
            <small>{canMail ? user.email : 'Bu durumdaki hesaba gönderilemez'}</small>
          </div>
          <DeskButton
            disabled={!canMail}
            onClick={() =>
              confirm(
                {
                  title: 'Bağlantı gönderilsin mi?',
                  text: `Şifre yenileme bağlantısı ${user.email} adresine gider, ${RESET_LINK_TTL_MINUTES} dakika geçerlidir.`,
                  submit: 'Bağlantıyı gönder',
                  done: 'Şifre bağlantısı gönderildi',
                },
                { kind: 'password-link' },
              )
            }
          >
            <MailIcon aria-hidden /> Gönder
          </DeskButton>
        </li>
      </ul>
      {dialogs.host}
    </>
  )
}

/** Karar #110 · ekip üyesinin iki adımlı girişi: durum, kalan yedek kodlar, sıfırlama (yalnız Sistem Yöneticisi görür) */
function TwoFactorBand({ info, self, onReset }: { info: NonNullable<AdminUserDetail['twoFactor']>; self: boolean; onReset: () => void }) {
  const on = info.enabledAt !== null
  const left = info.backupCodesLeft
  const Icon = on ? ShieldCheckIcon : ShieldAlertIcon
  return (
    <div className="dk-guard" data-on={on || undefined}>
      <span className="dk-guard-icon">
        <Icon aria-hidden />
      </span>
      <div>
        <b>İki adımlı giriş</b>
        <small>{on ? `${formatDate(info.enabledAt!)} tarihinde kuruldu` : 'Henüz kurulmadı'}</small>
      </div>
      {on && (
        <div className="dk-guard-codes" data-low={left <= BACKUP_CODE_LOW || undefined}>
          <span aria-hidden>
            {Array.from({ length: BACKUP_CODE_COUNT }, (_, i) => (
              <i key={i} data-on={i < left || undefined} />
            ))}
          </span>
          <small>{left === 0 ? 'Yedek kod kalmadı' : `${left} yedek kod duruyor`}</small>
        </div>
      )}
      {on && !self && (
        <DeskButton onClick={onReset}>
          <RotateCcwIcon aria-hidden /> Sıfırla
        </DeskButton>
      )}
    </div>
  )
}

function ResetTwoFactor({ user, onClose }: { user: AdminUserDetail; onClose: () => void }) {
  const reset = useResetTwoFactor(user.id)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string>()
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <DeskDialog
      title="İki adımlı giriş sıfırlansın mı?"
      description="Gerekçe yazın"
      submitLabel="Sıfırla"
      danger
      busy={reset.isPending}
      problem={problem}
      onClose={onClose}
      onSubmit={() => {
        const parsed = reasonRequiredSchema.safeParse({ reason })
        setProblem(null)
        if (!parsed.success) return setError(parsed.error.issues[0]!.message)
        setError(undefined)
        reset.mutate(parsed.data.reason, {
          onSuccess: () => {
            toast.success('İki adımlı giriş sıfırlandı')
            onClose()
          },
          onError: (e) => !(e instanceof ReauthCancelled) && setProblem(e.message),
        })
      }}
    >
      <p>
        {user.firstName} {user.lastName} bütün cihazlardan çıkar ve yeniden kurar. Önce kişinin kendisiyle konuşun.
      </p>
      <ReasonBox value={reason} onChange={setReason} error={error} placeholder="Telefonunu kaybetti" />
    </DeskDialog>
  )
}

interface ConfirmCopy {
  title: string
  text: string
  submit: string
  done: string
}

function Confirm({ userId, copy, care, onClose }: { userId: string; copy: ConfirmCopy; care: AccountCare; onClose: () => void }) {
  const run = useAccountCare(userId)
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <DeskDialog
      title={copy.title}
      description={copy.text}
      submitLabel={copy.submit}
      busy={run.isPending}
      problem={problem}
      onClose={onClose}
      onSubmit={() => {
        setProblem(null)
        run.mutate(care, {
          onSuccess: () => {
            toast.success(copy.done)
            onClose()
          },
          onError: (e) => !(e instanceof ReauthCancelled) && setProblem(e.message),
        })
      }}
    >
      <p>{copy.text}</p>
    </DeskDialog>
  )
}
