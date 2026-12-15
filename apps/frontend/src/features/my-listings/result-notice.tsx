import { CircleCheckIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ResultNotice } from './use-result-notice'

/** Sonuç şeridi: kullanıcı kapatana ya da başka sekmeye geçene kadar durur (bkz. use-result-notice.ts). */
export function ResultBanner({ notice, onDismiss }: { notice: ResultNotice; onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="mb-4 flex gap-3 rounded-md bg-success-soft px-4 py-3 text-sm text-success-strong ring-1 ring-success/20 ring-inset"
    >
      <CircleCheckIcon className="mt-px size-5 shrink-0 text-success" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{notice.title}</p>
        <p className="mt-0.5 opacity-85">{notice.text}</p>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="-my-1 -mr-2 size-8 shrink-0 text-success-strong hover:bg-success/10"
        onClick={onDismiss}
      >
        <XIcon aria-hidden />
        <span className="sr-only">Bilgiyi kapat</span>
      </Button>
    </div>
  )
}
