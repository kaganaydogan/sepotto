import { CheckIcon, ExternalLinkIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LegalArticle } from './legal-article'
import { LEGAL_UPDATED, type LegalDoc } from './legal-content'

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
 * Yasal metni sayfadan ayrılmadan okutan pencere (Kayıt Ol). Karar #77'den beri sayfayla aynı tam metin: başlık ve düğmeler
 * yerinde durur, arada metin kayar. Metindeki bağlantılar ve "Sayfada aç" yeni sekmede açılır: yarım kalan kayıt formu kaybolmaz.
 * Pencere kapanınca içerik kaldırılır: her açılışta metnin başından başlanır.
 */
export function LegalDialog({ doc, open, onClose, description, confirmLabel, onConfirm }: LegalDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100svh-1rem)] w-[calc(100%-1rem)] max-w-3xl flex-col gap-0 p-0 sm:max-h-[min(46rem,calc(100svh-3rem))] sm:w-[calc(100%-2rem)]"
      >
        <DialogHeader className="shrink-0 space-y-1 border-b py-3.5 pr-14 pl-4 text-left sm:py-4 sm:pl-6">
          <DialogTitle className="text-lg">{doc.title}</DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            <span>{description} </span>
            <span className="whitespace-nowrap">Son güncelleme: {LEGAL_UPDATED}</span>
          </DialogDescription>
        </DialogHeader>

        {/* Kayan metin klavyeyle de kaydırılabilsin diye odaklanabilir; adı ekran okuyucuda bölge olarak duyulur */}
        <div
          role="region"
          aria-label={`${doc.title} metni`}
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-6 sm:py-6"
        >
          <LegalArticle doc={doc} headingAs="h3" newTab />
        </div>

        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t bg-muted/50 px-4 py-2.5 sm:px-6 sm:py-3">
          <Button asChild variant="link" className="px-0 max-sm:hidden">
            <a href={doc.path} target="_blank" rel="noreferrer">
              Sayfada aç <ExternalLinkIcon aria-hidden />
            </a>
          </Button>
          <div className="flex flex-1 justify-end gap-2">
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
          </div>
        </DialogFooter>

        <DialogClose asChild>
          <Button variant="ghost" className="absolute top-1.5 right-1.5 size-11 p-0 text-muted-foreground" aria-label="Pencereyi kapat">
            <XIcon aria-hidden />
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}
