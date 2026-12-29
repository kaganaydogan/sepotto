import { useState } from 'react'
import { toast } from 'sonner'
import { Loader2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useWithdrawQuestion } from './queries'

/**
 * Karar #127 · soran, cevaplanmamış sorusunu geri çeker (ilan sayfası ve Sorularım). Soru bu arada cevaplandıysa sunucu söyler, liste
 * tazelenir. Satır kaybolduğu için odak `focusId`deki başlığa geçer.
 */
export function WithdrawQuestion({ id, text, focusId, className }: { id: string; text: string; focusId: string; className?: string }) {
  const withdraw = useWithdrawQuestion()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = withdraw.isPending

  const leave = () => {
    setOpen(false)
    requestAnimationFrame(() => {
      const heading = document.getElementById(focusId)
      if (!heading) return
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
    })
  }
  const confirm = () => {
    setError(null)
    withdraw.mutate(id, {
      onSuccess: () => {
        leave()
        toast.success('Sorunuz geri çekildi.')
      },
      onError: (e) => {
        if (e instanceof ApiRequestError && [404, 409].includes(e.status)) {
          leave()
          toast.error(e.message)
        } else setError(e.message)
      },
    })
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Geri çek: ${text.slice(0, 60)}`}
        onClick={() => setOpen(true)}
        className={cn(
          'min-h-6 rounded-sm font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          className,
        )}
      >
        Geri çek
      </button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent showCloseButton={false} className="gap-5 sm:max-w-md">
          <DialogHeader className="pr-0">
            <DialogTitle>Sorunuzu geri çekin</DialogTitle>
            <DialogDescription>Satıcı bu soruyu artık görmez.</DialogDescription>
          </DialogHeader>
          <p className="rounded-md bg-muted/60 px-3.5 py-2.5 text-sm whitespace-pre-line [overflow-wrap:anywhere]">{text}</p>
          {error && (
            <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" size="lg" className="h-10" onClick={() => setOpen(false)} disabled={busy} autoFocus>
              Vazgeç
            </Button>
            <Button size="lg" className="h-10" onClick={confirm} disabled={busy}>
              {busy && <Loader2Icon className="animate-spin" aria-hidden />}
              Geri çek
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
