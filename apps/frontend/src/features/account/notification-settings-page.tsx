import { Link } from 'react-router'
import { toast } from 'sonner'
import { CheckIcon } from 'lucide-react'
import { IN_APP_LOCKED, NOTIFICATION_TOPICS, type NotificationTopic } from '@sepotto/shared'
import { BTN_LINE } from '@/components/list-page-styles'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AccountPage, LINK, LoadFailed, Panel, Skeleton } from './account-shell'
import { useAccountSecurity, useNotificationSettings, useUpdateNotificationSettings } from './queries'

const TOPIC_TEXT: Record<NotificationTopic, [title: string, detail: string]> = {
  ORDERS: ['Siparişlerim', 'Kargo, iptal ve iade'],
  SALES: ['Satışlarım', 'Yeni sipariş, iptal ve iade talebi'],
  MESSAGES: ['Mesajlar', 'Yeni mesaj'],
  QUESTIONS: ['Soru ve cevaplar', 'İlanınıza soru, sorunuza cevap'],
  LISTINGS: ['İlanlarım', 'Onay, ret, yayından kaldırma'],
  REVIEWS: ['Değerlendirmeler', 'Ürününüze yorum, satıcının yanıtı'],
  PRICE_DROPS: ['Favorilerim', 'Fiyatı düşen ürün'],
  REPORTS: ['Şikâyetlerim', 'Şikâyetinizin sonucu'],
}

/**
 * Karar #91 · Bildirimler: konu × (sitede, e-posta). Değişiklik anında kaydedilir. Siparişlerim ve Satışlarım sitede kapatılamaz. Zorunlu
 * e-postalar sağda yazılı; "E-postaları kapat" zorunlular dışındaki bütün e-postaları tek seferde kapatır.
 */
export function NotificationSettingsPage() {
  const settings = useNotificationSettings()
  const security = useAccountSecurity()
  const update = useUpdateNotificationSettings()
  const s = settings.data

  const toggle = (topic: NotificationTopic, channel: 'inApp' | 'email', value: boolean) =>
    update.mutate(
      { [topic]: { [channel]: value } },
      {
        onSuccess: () => toast.success('Kaydedildi', { id: 'notif-saved' }),
        onError: (e) => toast.error(e instanceof ApiRequestError ? e.message : 'Kaydedilemedi'),
      },
    )
  const anyEmail = s ? NOTIFICATION_TOPICS.some((t) => s[t].email) : false

  return (
    <AccountPage
      title="Bildirimler"
      aside={
        <>
          <Panel pad>
            <h2 className="text-[1.02rem] font-semibold tracking-[-0.01em]">E-postalar buraya gidiyor</h2>
            <p className="mt-2 font-medium break-words">{security.data?.email ?? ' '}</p>
            <Link to="/hesabim/guvenlik" className={cn(LINK, 'mt-2.5 inline-block text-[0.9rem]')}>
              Değiştir
            </Link>
          </Panel>
          <Panel pad>
            <h2 className="text-[1.02rem] font-semibold tracking-[-0.01em]">E-postalar fazla mı geliyor?</h2>
            <p className="mt-1.5 text-[0.92rem] text-muted-foreground">Zorunlu olanlar dışındaki bütün e-postaları tek seferde kapatın.</p>
            <button
              type="button"
              className={cn(BTN_LINE, 'mt-4')}
              disabled={!anyEmail || update.isPending}
              onClick={() =>
                update.mutate(Object.fromEntries(NOTIFICATION_TOPICS.map((t) => [t, { email: false }])), {
                  onSuccess: () => toast.success('İsteğe bağlı e-postalar kapatıldı'),
                })
              }
            >
              E-postaları kapat
            </button>
          </Panel>
          <Panel pad>
            <h2 className="text-[1.02rem] font-semibold tracking-[-0.01em]">Her zaman gönderilenler</h2>
            <ul className="mt-3 grid gap-2.5 text-[0.92rem] text-foreground/85">
              {['Sipariş onayı', 'Şifre ve e-posta değişikliği', 'Yeni cihazdan giriş', 'Hesap dondurma ve silme'].map((t) => (
                <li key={t} className="flex gap-2.5">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" strokeWidth={2.4} aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
          </Panel>
        </>
      }
    >
      {settings.isPending ? (
        <Skeleton rows={1} height="h-[32rem]" />
      ) : settings.isError ? (
        <LoadFailed
          message={settings.error instanceof ApiRequestError ? settings.error.message : 'Tercihleriniz yüklenemedi.'}
          onRetry={() => void settings.refetch()}
        />
      ) : (
        <Panel className="pt-4">
          <table className="w-full border-collapse">
            <thead className="max-sm:sr-only">
              <tr className="border-b text-[0.875rem] text-muted-foreground">
                <th scope="col" className="pb-3 text-left font-normal">
                  <span className="sr-only">Konu</span>
                </th>
                <th scope="col" className="w-24 pb-3 font-normal">
                  Sitede
                </th>
                <th scope="col" className="w-24 pb-3 font-normal">
                  E-posta
                </th>
              </tr>
            </thead>
            <tbody>
              {NOTIFICATION_TOPICS.map((t) => {
                const [title, detail] = TOPIC_TEXT[t]
                const locked = IN_APP_LOCKED.includes(t)
                return (
                  <tr key={t} className="border-b last:border-b-0 max-sm:grid max-sm:gap-3 max-sm:py-4.5">
                    <th scope="row" className="py-5 text-left font-normal max-sm:py-0">
                      <span className="block text-[0.98rem] font-medium">{title}</span>
                      <span className="mt-0.5 block text-[0.9rem] text-muted-foreground">{detail}</span>
                    </th>
                    <Cell label="Sitede">
                      {locked ? (
                        <span className="text-[0.875rem] text-muted-foreground">Her zaman</span>
                      ) : (
                        <Switch checked={s![t].inApp} label={`${title}, sitede`} onChange={(v) => toggle(t, 'inApp', v)} />
                      )}
                    </Cell>
                    <Cell label="E-posta">
                      <Switch checked={s![t].email} label={`${title}, e-posta`} onChange={(v) => toggle(t, 'email', v)} />
                    </Cell>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Panel>
      )}
    </AccountPage>
  )
}

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <td className="py-5 text-center max-sm:flex max-sm:items-center max-sm:justify-between max-sm:py-0">
      <span aria-hidden className="text-[0.95rem] text-foreground/85 sm:hidden">
        {label}
      </span>
      <span className="inline-flex justify-center">{children}</span>
    </td>
  )
}

/** Anahtar: düğüm kayarak geçer, koyu marka rengiyle dolar */
export function Switch({ checked, label, onChange }: { checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-6.5 w-11 shrink-0 rounded-full transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        checked ? 'bg-brand-deep' : 'bg-foreground/20',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute top-[3px] left-[3px] size-5 rounded-full bg-white shadow-sm transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
          checked && 'translate-x-[1.125rem]',
        )}
      />
    </button>
  )
}
