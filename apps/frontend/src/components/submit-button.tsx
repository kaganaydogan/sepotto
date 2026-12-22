import type { ComponentProps } from 'react'
import { LoaderCircleIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Formun gönder düğmesi. İstek sürerken kapanır (çift gönderim olmaz), solunda dönen gösterge ve `busyLabel` görünür;
 * soluklaşmaz ki yazısı okunsun.
 */
export function SubmitButton({
  busy,
  busyLabel,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'type' | 'asChild' | 'disabled'> & { busy: boolean; busyLabel: string }) {
  return (
    <Button
      type="submit"
      size="lg"
      {...props}
      disabled={busy}
      className={cn('h-10 w-full gap-2', busy && 'disabled:opacity-90', className)}
    >
      {busy && <LoaderCircleIcon className="animate-spin" aria-hidden />}
      {busy ? busyLabel : children}
    </Button>
  )
}
