import { useState } from 'react'
import { CheckIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LEGAL_UPDATED, type LegalDoc } from './legal-content'
import { SectionList, SectionMenu, SectionPanel } from './legal-sections'

interface LegalDialogProps {
  doc: LegalDoc
  open: boolean
  onClose: () => void
  description: string
  /** Onay düğmesinin yazısı; basınca pencere kapanır */
  confirmLabel: string
  onConfirm?: () => void
}

/**
 * Yasal metni sayfadan ayrılmadan okutan pencere (Kayıt Ol, karar #59). Yasal sayfalarla aynı düzen: bölümler listede
 * (dar ekranda açılır menü), yalnız seçilen bölüm görünür, pencere kaymaz. Boyu sabittir: bölüm değişince oynamaz.
 * Çok alçak ekranda (yan tutulan telefon) boy kilitlenmez, pencere içinde kayar; hiçbir şey ulaşılmaz kalmaz.
 */
export function LegalDialog({ doc, open, onClose, description, confirmLabel, onConfirm }: LegalDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100svh-1rem)] w-[calc(100%-1rem)] max-w-4xl gap-0 p-0 sm:w-[calc(100%-2rem)] lockable:h-160 lockable:overflow-hidden sm:lockable:h-144 sm:not-short:max-h-[calc(100svh-2rem)]"
      >
        <DialogHeader className="shrink-0 space-y-0.5 border-b py-3 pr-14 pl-3.5 not-lockable:py-1.5 sm:pl-6 sm:not-short:py-4">
          <DialogTitle>{doc.title}</DialogTitle>
          <DialogDescription className="text-xs not-lockable:sr-only sm:text-sm">
            <span className="max-sm:short:sr-only">{description} </span>
            <span className="whitespace-nowrap">Son güncelleme: {LEGAL_UPDATED}</span>
          </DialogDescription>
        </DialogHeader>

        {/* Pencere kapanınca içerik kaldırılır: her açılışta ilk bölümden başlanır */}
        <Sections doc={doc} />

        <DialogFooter className="shrink-0 flex-row justify-end border-t bg-muted/50 px-3.5 py-2.5 not-lockable:py-1 sm:px-6 sm:not-short:py-3">
          {/* Telefonda yalnız çarpı: onay düğmesi tek satırda kalsın */}
          <DialogClose asChild>
            <Button variant="outline" size="lg" className="max-sm:hidden">
              Kapat
            </Button>
          </DialogClose>
          <DialogClose asChild>
            <Button size="lg" className="max-sm:h-11 max-sm:flex-1" onClick={onConfirm}>
              <CheckIcon aria-hidden />
              {confirmLabel}
            </Button>
          </DialogClose>
        </DialogFooter>

        <DialogClose asChild>
          <Button variant="ghost" className="absolute top-1.5 right-1.5 size-11 p-0 text-muted-foreground not-lockable:top-0" aria-label="Pencereyi kapat">
            <XIcon aria-hidden />
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}

function Sections({ doc }: { doc: LegalDoc }) {
  const [current, setCurrent] = useState(doc.sections[0])
  return (
    <div className="flex shrink-0 flex-col lockable:min-h-0 lockable:flex-1">
      <div className="shrink-0 px-3.5 pt-2.5 not-lockable:pt-1.5 sm:px-6 lg:hidden">
        <SectionMenu doc={doc} current={current} onPick={setCurrent} />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <SectionList doc={doc} current={current} onPick={setCurrent} />
        <SectionPanel doc={doc} current={current} onPick={setCurrent} headingAs="h3" />
      </div>
    </div>
  )
}
