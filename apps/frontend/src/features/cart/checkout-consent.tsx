import { useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { FieldError } from '@/components/ui/field'
import { DISTANCE_SALES, PRE_INFO, type LegalDoc } from '@/features/legal/legal-content'
import { LegalDialog } from '@/features/legal/legal-dialog'

/** Sipariş öncesi onaylanan belgeler; sıra ekrandaki sıradır. Ek, belge adına Türkçe ünlü uyumuyla eklenir. */
export const CONSENT_DOCS = [
  { key: 'preInfo', doc: PRE_INFO, suffix: "'nu" },
  { key: 'distanceSales', doc: DISTANCE_SALES, suffix: "'ni" },
] as const satisfies readonly { key: string; doc: LegalDoc; suffix: string }[]

export type ConsentKey = (typeof CONSENT_DOCS)[number]['key']
export type ConsentState = Record<ConsentKey, boolean>
export const NO_CONSENT: ConsentState = { preInfo: false, distanceSales: false }
export const consentId = (key: ConsentKey) => `checkout-consent-${key}`

/**
 * Sepetim › sipariş özeti: yasanın istediği iki onay (Mesafeli Sözleşmeler Yönetmeliği: ön bilgilendirmenin teyidi ve sözleşme).
 * Satış ve İade Koşulları sözleşmenin parçasıdır, ayrı kutusu yok. İkisi işaretlenmeden "Alışverişi tamamla" ilerlemez
 * (bilinçli karar; açıklama paragrafları yerine). Belge sayfadan çıkmadan pencerede açılır; penceredeki onay kendi kutusunu işaretler (kayıt formundaki `terms-consent.tsx` ile aynı düzen).
 * Onayın sunucuda zorunlu tutulması ve kaydı sipariş oluşturulurken yapılır.
 */
export function CheckoutConsent({
  value,
  onChange,
  showErrors,
}: {
  value: ConsentState
  onChange: (key: ConsentKey, checked: boolean) => void
  showErrors: boolean
}) {
  const [shown, setShown] = useState<ConsentKey>('preInfo')
  const [open, setOpen] = useState(false)
  const current = CONSENT_DOCS.find((d) => d.key === shown) ?? CONSENT_DOCS[0]
  return (
    <fieldset className="space-y-2.5">
      <legend className="sr-only">Sipariş onayları</legend>
      {CONSENT_DOCS.map(({ key, doc, suffix }) => {
        const id = consentId(key)
        const error = showErrors && !value[key]
        return (
          <div key={key}>
            <div className="flex items-start gap-2.5">
              <Checkbox
                id={id}
                checked={value[key]}
                onCheckedChange={(v) => onChange(key, v === true)}
                aria-invalid={error}
                aria-describedby={error ? `${id}-error` : undefined}
                className="mt-0.5"
              />
              {/* Bağlantı label dışında: belgeyi açmak kutuyu değiştirmesin */}
              <p className="text-[0.8125rem] leading-snug text-foreground/80">
                <button
                  type="button"
                  onClick={() => {
                    setShown(key)
                    setOpen(true)
                  }}
                  className="font-medium text-foreground underline decoration-foreground/30 underline-offset-3 hover:text-primary focus-visible:text-primary focus-visible:outline-none"
                >
                  {doc.title}
                </button>
                <label htmlFor={id} className="cursor-pointer">
                  {suffix} okudum, onaylıyorum.
                </label>
              </p>
            </div>
            {error && <FieldError id={`${id}-error`} errors={[{ message: 'Devam etmek için onaylayın.' }]} className="mt-1 pl-6.5" />}
          </div>
        )
      })}
      <LegalDialog
        doc={current.doc}
        open={open}
        onClose={() => setOpen(false)}
        description="Siparişten önce lütfen okuyun."
        confirmLabel="Okudum, onaylıyorum"
        onConfirm={() => onChange(shown, true)}
      />
    </fieldset>
  )
}
