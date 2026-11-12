import { CircleCheckIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ResultNotice } from './use-result-notice'

/** Sonuç şeridi: kullanıcı kapatana ya da başka sekmeye geçene kadar durur (bkz. use-result-notice.ts). */
export function ResultBanner({ notice, onDismiss }: { notice: ResultNotice; onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="flex gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-950 ring-1 ring-emerald-600/25 ring-inset"
    >
      <CircleCheckIcon className="mt-px size-5 shrink-0 text-emerald-600" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{notice.title}</p>
        <p className="mt-0.5 text-emerald-900/80">{notice.text}</p>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="-my-1 -mr-2 size-8 shrink-0 text-emerald-900 hover:bg-emerald-100"
        onClick={onDismiss}
      >
        <XIcon aria-hidden />
        <span className="sr-only">Bilgiyi kapat</span>
      </Button>
    </div>
  )
}
