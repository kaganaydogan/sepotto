import { useState } from 'react'
import { Link } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { z } from 'zod'
import { ACCOUNT_DELETION_DAYS, isStaff, PACKAGE_STATUS_LABELS, type PackageStatus } from '@sepotto/shared'
import { FormField } from '@/components/form-field'
import { PasswordInput } from '@/components/password-input'
import { BTN_DARK, BTN_RED } from '@/components/list-page-styles'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useMe } from '@/features/auth/use-me'
import { ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { cn } from '@/lib/utils'
import { AccountPage, LINK, LINK_RED, Panel, Row, Skeleton } from './account-shell'
import { ErrorNote } from './security-page'
import { useBlockers, useExportData, useFreeze, useRequestDeletion } from './queries'
import { dateShort } from './format'

type Kind = 'freeze' | 'delete'

/**
 * Karar #91 · Verilerim ve hesabım: verilerimi indir (KVKK md. 11, saatte bir), hesabı dondur (anında; giriş yapınca açılır), hesabı sil
 * (talep; hemen dondurulur, yönetim en geç 30 gün içinde uygular). Süren sipariş / iade varken pencere hangileri olduğunu gösterir;
 * yetkili hesapta ikisi de kapalı.
 */
export function DataPage() {
  const me = useMe()
  const exportData = useExportData()
  const [dialog, setDialog] = useState<Kind | null>(null)
  const [exported, setExported] = useState(false)
  const staff = me.data ? isStaff(me.data.role) : false

  return (
    <AccountPage
      title="Verilerim ve hesabım"
      aside={
        <Panel pad>
          <h2 className="text-[1.02rem] font-semibold tracking-[-0.01em]">Kişisel verileriniz</h2>
          <p className="mt-1.5 text-[0.92rem] text-muted-foreground">Nasıl işlendiğini ve haklarınızı okuyun.</p>
          <div className="mt-4 grid justify-items-start gap-2.5">
            <Link to="/aydinlatma-metni" className={cn(LINK, 'text-[0.9rem]')}>
              Aydınlatma Metni
            </Link>
            <Link to="/cerez-politikasi" className={cn(LINK, 'text-[0.9rem]')}>
              Çerez Politikası
            </Link>
          </div>
        </Panel>
      }
    >
      <Panel>
        <ul>
          <Row
            label="Verilerimi indir"
            value={
              exported
                ? 'İndirildi. Bir saat sonra yeniden indirebilirsiniz.'
                : 'Hesap, adres, ilan, sipariş, değerlendirme, soru ve mesajlarınız tek dosyada'
            }
            action={
              <button
                type="button"
                className={LINK}
                disabled={exportData.isPending || exported}
                onClick={() =>
                  exportData.mutate(undefined, {
                    onSuccess: (name) => {
                      setExported(true)
                      toast.success(`${name} indirildi`)
                    },
                    onError: (e) => toast.error(e instanceof ApiRequestError ? e.message : 'Verileriniz hazırlanamadı'),
                  })
                }
              >
                {exportData.isPending ? 'Hazırlanıyor…' : 'İndir'}
              </button>
            }
          />
          {staff && (
            <li className="pt-5">
              <p className="rounded-lg bg-warning-soft px-3.5 py-3 text-[0.92rem] text-warning-strong ring-1 ring-warning/25">
                Yetkili hesaplar dondurulamaz ve silinemez. Önce rolünüzün yönetim tarafından değiştirilmesi gerekir.
              </p>
            </li>
          )}
          <Row
            className={cn(staff && 'opacity-55')}
            label="Hesabı dondur"
            value="İlanlarınız yayından kalkar; giriş yaptığınızda kaldığınız yerden devam edersiniz"
            action={
              <button type="button" className={LINK} disabled={staff} onClick={() => setDialog('freeze')}>
                Dondur
              </button>
            }
          />
          <Row
            className={cn(staff && 'opacity-55')}
            label="Hesabı sil"
            value={`En geç ${ACCOUNT_DELETION_DAYS} gün içinde silinir; silinene kadar vazgeçebilirsiniz`}
            action={
              <button type="button" className={LINK_RED} disabled={staff} onClick={() => setDialog('delete')}>
                Sil
              </button>
            }
          />
        </ul>
      </Panel>
      <CloseDialog kind={dialog} onClose={() => setDialog(null)} />
    </AccountPage>
  )
}

function CloseDialog({ kind, onClose }: { kind: Kind | null; onClose: () => void }) {
  const blockers = useBlockers(kind !== null)
  const freeze = useFreeze()
  const del = useRequestDeletion()
  const busy = freeze.isPending || del.isPending
  return (
    <Dialog open={kind !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent showCloseButton={false} className="gap-5 sm:max-w-[31rem]">
        {kind &&
          (blockers.isPending ? (
            <>
              <DialogHeader>
                <DialogTitle>{kind === 'freeze' ? 'Hesabınız dondurulsun mu?' : 'Hesabınız silinsin mi?'}</DialogTitle>
                <DialogDescription className="sr-only">Hazırlanıyor</DialogDescription>
              </DialogHeader>
              <Skeleton rows={1} height="h-28" />
            </>
          ) : blockers.data && blockers.data.length > 0 ? (
            <Blocked kind={kind} list={blockers.data} onClose={onClose} />
          ) : (
            <ConfirmForm kind={kind} freeze={freeze} del={del} onClose={onClose} />
          ))}
      </DialogContent>
    </Dialog>
  )
}

function Blocked({ kind, list, onClose }: { kind: Kind; list: NonNullable<ReturnType<typeof useBlockers>['data']>; onClose: () => void }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>{kind === 'freeze' ? 'Hesabınızı şimdi donduramazsınız' : 'Hesabınızı şimdi silemezsiniz'}</DialogTitle>
        <DialogDescription>Önce süren siparişleriniz ve satışlarınızın iade süresi tamamlanmalı.</DialogDescription>
      </DialogHeader>
      <ul className="max-h-72 overflow-y-auto rounded-xl border">
        {list.map((b) => (
          <li key={b.packageId} className="flex items-center gap-4 border-b px-4 py-3.5 last:border-b-0">
            <div className="min-w-0 flex-1">
              <p className="font-medium tabular-nums">{b.orderNumber}</p>
              <p className="text-[0.88rem] break-words text-muted-foreground">
                {b.title} · {b.side === 'SELLER' ? 'sattığınız' : 'aldığınız'} ·{' '}
                {/* Teslim edilmiş paket burada iade süresi dolmadığı ya da anlaşmazlığı sürdüğü için var */}
                {b.status === 'DELIVERED' ? 'iade süreci bitmedi' : PACKAGE_STATUS_LABELS[b.status as PackageStatus]?.toLocaleLowerCase('tr')}
              </p>
            </div>
            <Link
              to={b.side === 'SELLER' ? '/satislarim' : `/siparislerim/${b.orderNumber}`}
              className={cn(LINK, 'text-[0.9rem]')}
              onClick={onClose}
            >
              Göster
            </Link>
          </li>
        ))}
      </ul>
      <DialogFooter>
        <button type="button" className={BTN_DARK} onClick={onClose}>
          Tamam
        </button>
      </DialogFooter>
    </>
  )
}

const freezeForm = z.object({ password: z.string().min(1, 'Şifrenizi yazın') })
const deleteForm = z.object({
  password: z.string().min(1, 'Şifrenizi yazın'),
  confirm: z.boolean().refine((v) => v, 'Devam etmek için kutuyu işaretleyin'),
})

function ConfirmForm({
  kind,
  freeze,
  del,
  onClose,
}: {
  kind: Kind
  freeze: ReturnType<typeof useFreeze>
  del: ReturnType<typeof useRequestDeletion>
  onClose: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const form = useForm<{ password: string; confirm: boolean }>({
    resolver: zodResolver(kind === 'freeze' ? freezeForm.extend({ confirm: z.boolean() }) : deleteForm),
    defaultValues: { password: '', confirm: false },
  })
  const { errors, isSubmitting } = form.formState
  const due = new Date(Date.now() + ACCOUNT_DELETION_DAYS * 86_400_000).toISOString()

  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={form.handleSubmit(async ({ password }) => {
        setError(null)
        try {
          if (kind === 'freeze') await freeze.mutateAsync({ password })
          else await del.mutateAsync({ password, confirm: true })
          // Oturum kapandı: giriş ekranı sayfa yenilenerek açılır (önceki oturumun verisi bellekte kalmasın)
          window.location.replace('/giris')
        } catch (e) {
          setError(applyApiErrors(e, form.setError, ['password'] as const))
        }
      })}
    >
      <DialogHeader>
        <DialogTitle>{kind === 'freeze' ? 'Hesabınız dondurulsun mu?' : 'Hesabınız silinsin mi?'}</DialogTitle>
        <DialogDescription className="sr-only">Şifrenizle onaylayın.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 text-[0.97rem] leading-relaxed text-foreground/85">
        {kind === 'freeze' ? (
          <p>
            İlanlarınız ve satıcı sayfanız yayından kalkar, mesajlaşma kapanır, bütün cihazlardan çıkış yapılır. Giriş yaptığınızda
            hesabınızı tek dokunuşla açarsınız.
          </p>
        ) : (
          <>
            <p>
              Hesabınız hemen dondurulur ve en geç <b className="font-semibold text-foreground">{dateShort(due, true)}</b> tarihinde silinir.
              Silinene kadar giriş yapıp vazgeçebilirsiniz.
            </p>
            <p>
              Silindikten sonra adınız, e-postanız, telefonunuz, adresleriniz ve favorileriniz geri getirilemez. Sipariş ve fatura kayıtları
              yasal süre boyunca saklanır.
            </p>
          </>
        )}
      </div>
      <FormField id="close-pw" label="Şifreniz" error={errors.password}>
        {(f) => <PasswordInput {...f} autoComplete="current-password" className="h-11" autoFocus {...form.register('password')} />}
      </FormField>
      {kind === 'delete' && (
        <div className="grid gap-1.5">
          <label className="flex items-start gap-3 text-[0.97rem]">
            <input
              type="checkbox"
              className="mt-1 size-4.5 accent-[var(--destructive)]"
              aria-invalid={Boolean(errors.confirm)}
              aria-describedby={errors.confirm ? 'close-confirm-error' : undefined}
              {...form.register('confirm')}
            />
            Hesabımın silinmesini istiyorum
          </label>
          {errors.confirm && (
            <p id="close-confirm-error" className="text-sm text-destructive-strong">
              {errors.confirm.message}
            </p>
          )}
        </div>
      )}
      {error && <ErrorNote text={error} />}
      <DialogFooter className="gap-2.5 max-sm:flex-col-reverse">
        <Button type="button" variant="outline" className="h-11 rounded-full px-5" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <button type="submit" className={kind === 'freeze' ? BTN_DARK : BTN_RED} disabled={isSubmitting}>
          {isSubmitting ? 'Bekleyin…' : kind === 'freeze' ? 'Hesabı dondur' : 'Hesabımı sil'}
        </button>
      </DialogFooter>
    </form>
  )
}
