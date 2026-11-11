import { useState, type ReactNode } from 'react'
import { CheckIcon } from 'lucide-react'
import { LegalUpdatedNote, PrivacyNoticeContent, TermsContent } from '@/features/legal/legal-pages'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field'

type Doc = 'terms' | 'privacy'

/**
 * terms: kabul edilen metin → "Okudum, kabul ediyorum" onay kutusunu işaretler.
 * privacy: KVKK aydınlatma metni kabul edilmez, yalnız okunur → "Okudum, anladım" pencereyi kapatır.
 */
const DOCS: Record<Doc, { title: string; description: string; body: () => ReactNode; confirm: string }> = {
  terms: {
    title: 'Kullanım Koşulları',
    description: 'Platformu kullanmadan önce lütfen okuyun.',
    body: TermsContent,
    confirm: 'Okudum, kabul ediyorum',
  },
  privacy: {
    title: 'Aydınlatma Metni',
    description: 'Kişisel verilerinizin nasıl işlendiği (KVKK).',
    body: PrivacyNoticeContent,
    confirm: 'Okudum, anladım',
  },
}

interface TermsConsentProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  onBlur: () => void
  error?: { message?: string }
  inputRef: React.Ref<HTMLButtonElement>
}

/**
 * Kayıt formu: Bilgilendirme metni ve kullanım koşulları.
 * Tek satırlık onay; metinler sayfadan çıkmadan pencerede açılır.
 */
export function TermsConsent({ checked, onCheckedChange, onBlur, error, inputRef }: TermsConsentProps) {
  const [open, setOpen] = useState<Doc | null>(null)
  const doc = open ? DOCS[open] : null
  const Body = doc?.body

  const docLink = (d: Doc) => (
    <button
      type="button"
      onClick={() => setOpen(d)}
      className="font-medium text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
    >
      {DOCS[d].title}
    </button>
  )

  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-2.5">
        <Checkbox
          id="acceptTerms"
          ref={inputRef}
          name="acceptTerms"
          checked={checked}
          onCheckedChange={(v) => onCheckedChange(v === true)}
          onBlur={onBlur}
          aria-invalid={!!error}
          aria-describedby={error ? 'acceptTerms-error' : undefined}
          className="mt-0.5"
        />
        {/* Bağlantılar label dışında: metni açmak için tıklamak kutuyu değiştirmesin */}
        <p className="text-sm leading-snug">
          {docLink('terms')}
          <label htmlFor="acceptTerms" className="cursor-pointer">
            &apos;nı okudum ve kabul ediyorum;{' '}
          </label>
          {docLink('privacy')}
          <label htmlFor="acceptTerms" className="cursor-pointer">
            &apos;ni okudum.
          </label>
        </p>
      </div>
      <FieldError id="acceptTerms-error" errors={[error]} className="pl-6.5" />

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-w-2xl">
          {doc && Body && (
            <>
              <DialogHeader>
                <DialogTitle>{doc.title}</DialogTitle>
                <DialogDescription>{doc.description}</DialogDescription>
              </DialogHeader>
              <div className="-mx-6 min-h-0 flex-1 space-y-5 overflow-y-auto border-y px-6 py-4 text-sm leading-relaxed">
                <Body />
                <LegalUpdatedNote />
              </div>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">Kapat</Button>
                </DialogClose>
                <Button
                  onClick={() => {
                    if (open === 'terms') onCheckedChange(true)
                    setOpen(null)
                  }}
                >
                  <CheckIcon />
                  {doc.confirm}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
