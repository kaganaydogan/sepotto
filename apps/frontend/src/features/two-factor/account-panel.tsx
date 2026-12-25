import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { KeyRoundIcon, ShieldCheckIcon, SmartphoneIcon } from 'lucide-react'
import { BACKUP_CODE_COUNT, BACKUP_CODE_LOW, type BackupCodes, type TwoFactorInfo } from '@sepotto/shared'
import { BTN_DARK } from '@/components/list-page-styles'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LINK, Panel } from '@/features/account/account-shell'
import { dateShort } from '@/features/account/format'
import { ACCOUNT_KEY } from '@/features/account/queries'
import { ReauthCancelled, withReauth } from '@/features/admin/reauth'
import { TWO_FACTOR_SETUP_PATH } from '@/features/auth/redirect'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { BackupCodeList } from './parts'

/** Karar #110 · Hesabım › Giriş ve güvenlik: ekip üyesinin iki adımlı girişi (durum, telefon değişikliği, yedek kodlar) */
export function TwoFactorPanel({ info, email }: { info: TwoFactorInfo; email: string }) {
  const [open, setOpen] = useState(false)
  if (!info.enabledAt) {
    return (
      <Panel pad>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
          <Badge tone="off">
            <ShieldCheckIcon aria-hidden />
          </Badge>
          <div className="min-w-0 flex-1 basis-56">
            <h2 className="text-[1.18rem] font-semibold tracking-[-0.02em]">İki adımlı giriş</h2>
            <p className="mt-0.5 text-[0.94rem] text-muted-foreground">Girişte şifrenizin yanında telefonunuzdaki kod istenir.</p>
          </div>
          <Link to={TWO_FACTOR_SETUP_PATH} className={cn(BTN_DARK, 'h-10.5')}>
            Kur
          </Link>
        </div>
      </Panel>
    )
  }
  const left = info.backupCodesLeft
  const low = left <= BACKUP_CODE_LOW
  return (
    <Panel
      title="İki adımlı giriş"
      tools={
        <span className="inline-flex items-center gap-1.5 text-[0.9rem] font-semibold text-success-strong">
          <ShieldCheckIcon className="size-4.5" aria-hidden /> Açık
        </span>
      }
    >
      <ul>
        <li className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b py-5">
          <Badge>
            <SmartphoneIcon aria-hidden />
          </Badge>
          <div className="min-w-0 flex-1 basis-48">
            <div className="text-[0.97rem] font-medium">Doğrulama uygulaması</div>
            <div className="mt-1 text-[0.94rem] text-muted-foreground">{dateShort(info.enabledAt, true)} tarihinde kuruldu</div>
          </div>
          <Link to={TWO_FACTOR_SETUP_PATH} className={cn(LINK, 'max-sm:ml-15')}>
            Telefonu değiştir
          </Link>
        </li>
        <li className="flex flex-wrap items-center gap-x-4 gap-y-2.5 py-5">
          <Badge tone={low ? 'low' : 'on'}>
            <KeyRoundIcon aria-hidden />
          </Badge>
          <div className="min-w-0 flex-1 basis-48">
            <div className="text-[0.97rem] font-medium">Yedek kodlar</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="flex gap-1" aria-hidden>
                {Array.from({ length: BACKUP_CODE_COUNT }, (_, i) => (
                  <i key={i} className={cn('h-1.5 w-3.5 rounded-full', i >= left ? 'bg-border' : low ? 'bg-destructive' : 'bg-primary')} />
                ))}
              </span>
              <span className={cn('text-[0.94rem]', low ? 'font-semibold text-destructive-strong' : 'text-muted-foreground')}>
                {left === 0 ? 'Yedek kodunuz kalmadı' : `${left} kod kaldı`}
              </span>
            </div>
          </div>
          <button type="button" className={cn(LINK, 'max-sm:ml-15')} onClick={() => setOpen(true)}>
            Yenile
          </button>
        </li>
      </ul>
      {open && <RenewDialog email={email} onClose={() => setOpen(false)} />}
    </Panel>
  )
}

function Badge({ tone = 'on', children }: { tone?: 'on' | 'off' | 'low'; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'grid size-11 shrink-0 place-items-center rounded-full [&>svg]:size-5',
        tone === 'on' && 'bg-accent text-primary',
        tone === 'off' && 'bg-muted text-muted-foreground',
        tone === 'low' && 'bg-destructive-soft text-destructive-strong',
      )}
    >
      {children}
    </span>
  )
}

function RenewDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [codes, setCodes] = useState<string[] | null>(null)
  const renew = useMutation({
    mutationFn: () => withReauth(() => api<BackupCodes>('/auth/two-factor/backup-codes', { method: 'POST' })),
    onSuccess: (r) => {
      setCodes(r.codes)
      void queryClient.invalidateQueries({ queryKey: ACCOUNT_KEY })
    },
  })
  const failed = renew.isError && !(renew.error instanceof ReauthCancelled)
  return (
    // Yeni kodlar yalnız bir kez görünür: dışarı tıklayınca kapanmaz
    <Dialog open onOpenChange={(o) => !o && !codes && !renew.isPending && onClose()}>
      <DialogContent showCloseButton={false} className="gap-5 sm:max-w-[30rem]">
        <DialogHeader>
          <DialogTitle>{codes ? 'Yeni yedek kodlarınız' : 'Yedek kodlar yenilensin mi?'}</DialogTitle>
          <DialogDescription>{codes ? 'Güvenli bir yere kaydedin, yeniden gösterilmez.' : 'Elinizdeki eski kodlar artık geçmez.'}</DialogDescription>
        </DialogHeader>
        {failed && <FormNotice notice={{ tone: 'error', message: renew.error.message }} />}
        {codes && <BackupCodeList codes={codes} email={email} />}
        <DialogFooter className="gap-2.5 max-sm:flex-col-reverse">
          {codes ? (
            <button type="button" className={BTN_DARK} onClick={onClose}>
              Kaydettim
            </button>
          ) : (
            <>
              <Button variant="outline" className="h-11 rounded-full px-5" onClick={onClose} disabled={renew.isPending}>
                Vazgeç
              </Button>
              <button type="button" className={BTN_DARK} disabled={renew.isPending} onClick={() => renew.mutate()}>
                Yenile
              </button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
