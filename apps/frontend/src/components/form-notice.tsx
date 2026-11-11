import { CircleAlertIcon, CircleCheckIcon, ClockIcon, InfoIcon } from 'lucide-react'
import { Alert, AlertTitle } from '@/components/ui/alert'
import { cn } from '@/lib/utils'

/** Formun üstündeki mesaj. error: hata (kırmızı) · warning: bekleme/uyarı (sarı) · info: bilgi (lacivert) · success: tamamlandı (yeşil) */
export interface Notice {
  tone: 'error' | 'warning' | 'info' | 'success'
  message: string
}

const STYLES = {
  error: { icon: CircleAlertIcon, className: 'border-destructive/30 bg-destructive/5 text-destructive' },
  warning: { icon: ClockIcon, className: 'border-amber-300 bg-amber-50 text-amber-900 *:[svg]:text-amber-600' },
  info: { icon: InfoIcon, className: 'border-primary/20 bg-accent text-accent-foreground' },
  success: { icon: CircleCheckIcon, className: 'border-emerald-300 bg-emerald-50 text-emerald-900 *:[svg]:text-emerald-600' },
} as const

export function FormNotice({ notice }: { notice: Notice }) {
  const { icon: Icon, className } = STYLES[notice.tone]
  return (
    // Ekran okuyucu: hata hemen okunur (alert), bilgi sırası gelince (status)
    <Alert className={cn(className)} role={notice.tone === 'error' ? 'alert' : 'status'}>
      <Icon />
      <AlertTitle>{notice.message}</AlertTitle>
    </Alert>
  )
}
