import { useState } from 'react'
import { PRIVACY, TERMS, type LegalDoc } from '@/features/legal/legal-content'
import { LegalDialog } from '@/features/legal/legal-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { FieldError } from '@/components/ui/field'

type DocKey = 'terms' | 'privacy'

/**
 * terms: kabul edilen metin → "Okudum, kabul ediyorum" onay kutusunu işaretler.
 * privacy: KVKK aydınlatma metni kabul edilmez, yalnız okunur → "Okudum, anladım" pencereyi kapatır.
 */
const DOCS: Record<DocKey, { doc: LegalDoc; description: string; confirm: string }> = {
  terms: {
    doc: TERMS,
    description: 'Platformu kullanmadan önce lütfen okuyun.',
    confirm: 'Okudum, kabul ediyorum',
  },
  privacy: {
    doc: PRIVACY,
    description: 'Kişisel verilerinizin nasıl işlendiği (KVKK).',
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
  // Hangi metin ve açık mı ayrı tutulur: pencere kapanırken (animasyon) içi boşalmasın
  const [shown, setShown] = useState<DocKey>('terms')
  const [open, setOpen] = useState(false)
  const { doc, description, confirm } = DOCS[shown]

  const docLink = (key: DocKey) => (
    <button
      type="button"
      onClick={() => {
        setShown(key)
        setOpen(true)
      }}
      className="font-medium text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
    >
      {DOCS[key].doc.title}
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

      <LegalDialog
        doc={doc}
        open={open}
        onClose={() => setOpen(false)}
        description={description}
        confirmLabel={confirm}
        onConfirm={() => shown === 'terms' && onCheckedChange(true)}
      />
    </div>
  )
}
