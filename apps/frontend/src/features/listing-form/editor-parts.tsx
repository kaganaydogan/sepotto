import type { UseFormRegister } from 'react-hook-form'
import {
  CheckCircle2Icon,
  CheckIcon,
  CircleDotIcon,
  CircleIcon,
  CloudOffIcon,
  EyeIcon,
  ImageIcon,
  Loader2Icon,
  SaveIcon,
  SendIcon,
  ShieldCheckIcon,
  XIcon,
} from 'lucide-react'
import { Link } from 'react-router'
import { CURRENCIES, CURRENCY_SHORT, formatPrice, type Currency, type ListingPhotoView } from '@sepotto/shared'
import { FormField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { parseLocaleNumber, type ListingFormValues, type ReadinessItem } from './form-model'

/** İlan formunun görsel parçaları. Mantık listing-editor.tsx'te; buradakiler yalnız gösterir. */

export type Busy = 'save' | 'submit' | null

/** Bir form bölümü: numara (tamamlanınca yeşil tik), başlık, açıklama. */
export function Section({
  id,
  step,
  title,
  description,
  done,
  children,
}: {
  id: string
  step: number
  title: string
  description: string
  done: boolean
  children: React.ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-baslik`}
      className="scroll-mt-36 rounded-2xl bg-card p-5 shadow-xs ring-1 ring-border sm:p-7"
    >
      <div className="mb-6 flex gap-3.5">
        <span
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold transition-colors',
            done ? 'bg-emerald-600 text-white' : 'bg-primary text-primary-foreground',
          )}
        >
          {done ? <CheckIcon className="size-4.5" aria-label="tamamlandı" /> : step}
        </span>
        <div>
          <h2 id={`${id}-baslik`} className="text-lg leading-tight font-semibold">
            {title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

/**
 * Kayıt durumu: kaydedilmemiş değişiklik / son kayıt saati / henüz kaydedilmedi.
 * `published`: yayındaki ilanın düzenlemesi; değişiklik yoksa "ilan yayında, değişiklik yok" yazar.
 */
export function SaveState({
  dirty,
  savedAt,
  saving,
  savedLabel = 'Taslak kaydedildi',
  published = false,
}: {
  dirty: boolean
  savedAt: Date | null
  saving: boolean
  savedLabel?: string
  published?: boolean
}) {
  const time = savedAt && formatSavedAt(savedAt)
  return (
    <p
      aria-live="polite"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1',
        saving
          ? 'bg-muted text-muted-foreground ring-border'
          : dirty
            ? 'bg-amber-50 text-amber-800 ring-amber-200'
            : savedAt || published
              ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
              : 'bg-muted text-muted-foreground ring-border',
      )}
    >
      {saving ? (
        <>
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
          Kaydediliyor…
        </>
      ) : dirty ? (
        <>
          <CircleDotIcon className="size-3.5" aria-hidden />
          Kaydedilmemiş değişiklikler var
        </>
      ) : published ? (
        <>
          <CheckCircle2Icon className="size-3.5" aria-hidden />
          İlan yayında · değişiklik yok
        </>
      ) : savedAt ? (
        <>
          <CheckCircle2Icon className="size-3.5" aria-hidden />
          {savedLabel} · {time}
        </>
      ) : (
        <>
          <CloudOffIcon className="size-3.5" aria-hidden />
          Henüz kaydedilmedi
        </>
      )}
    </p>
  )
}

/** Bugün kaydedildiyse yalnız saat ("14:30"), daha önce kaydedildiyse tarih de ("11 Kas 23:26"). */
function formatSavedAt(d: Date): string {
  const time = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
  const today = new Date().toDateString() === d.toDateString()
  return today ? time : `${d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} ${time}`
}

/** Fiyat + para birimi tek kutuda. Yazarken ilanda nasıl görüneceği altında gösterilir. */
export function PriceField({
  register,
  price,
  currency,
  error,
}: {
  register: UseFormRegister<ListingFormValues>
  price: string
  currency: Currency
  error?: { message?: string }
}) {
  const parsed = parseLocaleNumber(price)
  const hint =
    typeof parsed === 'number' ? (
      <>
        İlanda görünecek: <strong className="font-semibold text-foreground">{formatPrice(parsed, currency)}</strong>
      </>
    ) : (
      'Ücretsiz veriyorsanız 0 yazın.'
    )
  return (
    <FormField id="price" label="Fiyat" required error={error} hint={hint}>
      {(a11y) => (
        <div
          className={cn(
            'flex h-11 max-w-sm overflow-hidden rounded-lg border border-input transition-colors',
            'focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
            a11y['aria-invalid'] && 'border-destructive ring-3 ring-destructive/20',
          )}
        >
          <input
            {...a11y}
            {...register('price')}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Örn. 12.500"
            className="min-w-0 flex-1 bg-transparent px-3 text-base font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground"
          />
          <select
            {...register('currency')}
            aria-label="Para birimi"
            className="cursor-pointer border-l bg-muted/60 px-3 text-sm font-semibold outline-none hover:bg-muted"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c === 'TRY' ? 'TL' : c}
              </option>
            ))}
          </select>
        </div>
      )}
    </FormField>
  )
}

/** İlanın arama sonuçlarında görüneceği kart (canlı); düzeni `ListingTile` ile aynıdır. */
export function ListingCardPreview({
  className,
  values,
  categoryPath,
  cover,
  onOpenPreview,
}: {
  className?: string
  values: ListingFormValues
  categoryPath: string | null
  cover: ListingPhotoView | undefined
  onOpenPreview: () => void
}) {
  const price = parseLocaleNumber(values.price)
  return (
    <div className={cn('rounded-2xl bg-card p-4 shadow-xs ring-1 ring-border', className)}>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">İlan kartı</h2>
        <span className="text-xs text-muted-foreground">Aramada böyle görünür</span>
      </div>
      <div>
        <div className="grid aspect-square place-items-center overflow-hidden rounded-lg bg-muted">
          {cover ? (
            <img src={cover.thumbUrl} alt="Kapak fotoğrafı" className="size-full object-cover" />
          ) : (
            <span className="flex flex-col items-center gap-1.5 text-xs text-muted-foreground">
              <ImageIcon className="size-7" aria-hidden />
              Kapak fotoğrafı
            </span>
          )}
        </div>
        <div className="pt-3">
          <p className="text-[1.06rem] leading-6 font-bold tracking-tight">
            {typeof price === 'number' ? formatPrice(price, values.currency) : `— ${CURRENCY_SHORT[values.currency]}`}
          </p>
          <p className={cn('mt-0.5 line-clamp-2 text-[0.94rem] leading-[1.35] break-words', !values.title.trim() && 'text-muted-foreground')}>
            {values.title.trim() || 'İlan başlığı'}
          </p>
          <p className="mt-1 truncate text-[0.8rem] leading-5 text-muted-foreground">
            {categoryPath?.split(' › ').at(-1) ?? 'Kategori seçilmedi'}
          </p>
        </div>
      </div>
      <Button type="button" variant="ghost" size="lg" className="mt-2 w-full text-primary" onClick={onOpenPreview}>
        <EyeIcon aria-hidden />
        Tam önizleme
      </Button>
    </div>
  )
}

/** Hazırlık listesi + kaydet/gönder düğmeleri (masaüstü). Eksik maddeye tıklayınca ilgili alana gider. */
export function ReadinessCard({
  items,
  done,
  busy,
  submitLabel,
  saveLabel,
  note,
  onSubmit,
  onSave,
  onPreview,
  onJump,
}: {
  items: ReadinessItem[]
  done: number
  busy: Busy
  submitLabel: string
  /** null: ara kayıt yok (yayındaki ilan); yerine "Vazgeç" çıkar */
  saveLabel: string | null
  /** Düğmelerin altındaki kısa bilgi */
  note?: string
  onSubmit: () => void
  onSave: () => void
  onPreview: () => void
  onJump: (target: string) => void
}) {
  const complete = done === items.length
  return (
    <div className="rounded-2xl bg-card p-5 shadow-xs ring-1 ring-border">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">Hazırlık durumu</h2>
        <span className={cn('text-sm font-medium tabular-nums', complete ? 'text-emerald-700' : 'text-muted-foreground')}>
          {done}/{items.length}
        </span>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Hazırlık"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={done}
      >
        <div
          className="h-full rounded-full bg-emerald-500 transition-[width] duration-300"
          style={{ width: `${(done / items.length) * 100}%` }}
        />
      </div>
      <ul className="mt-4 space-y-0.5 text-sm">
        {items.map((item) => (
          <li key={item.label}>
            {item.ok ? (
              <span className="flex items-center gap-2.5 px-2 py-1.5">
                <CheckCircle2Icon className="size-4.5 text-emerald-600" aria-hidden />
                {item.label}
                <span className="sr-only">(tamam)</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onJump(item.target)}
                className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <CircleIcon className="size-4.5 text-muted-foreground/50" aria-hidden />
                {item.label}
                <span className="sr-only">(eksik, alana git)</span>
              </button>
            )}
          </li>
        ))}
      </ul>

      {/* Telefonda bu düğmeler yerine ekranın altındaki sabit çubuk görünür */}
      <div className="mt-5 hidden space-y-2 lg:block">
        <Button type="button" variant="cta" size="lg" className="h-11 w-full text-[0.95rem]" disabled={busy !== null} onClick={onSubmit}>
          {busy === 'submit' ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />}
          {busy === 'submit' ? 'Gönderiliyor…' : submitLabel}
        </Button>
        <div className="grid grid-cols-2 gap-2">
          {saveLabel ? (
            <Button type="button" variant="outline" size="lg" className="h-10" disabled={busy !== null} onClick={onSave}>
              {busy === 'save' ? <Loader2Icon className="animate-spin" aria-hidden /> : <SaveIcon aria-hidden />}
              {busy === 'save' ? 'Kaydediliyor' : saveLabel}
            </Button>
          ) : (
            <Button asChild variant="outline" size="lg" className="h-10">
              <Link to="/ilanlarim">
                <XIcon aria-hidden />
                Vazgeç
              </Link>
            </Button>
          )}
          <Button type="button" variant="outline" size="lg" className="h-10" onClick={onPreview}>
            <EyeIcon aria-hidden />
            Önizle
          </Button>
        </div>
        {(note || !complete) && (
          <p className="pt-1 text-center text-xs text-muted-foreground">
            {note ?? 'Eksikleri tamamladığınızda onaya gönderebilirsiniz.'}
          </p>
        )}
      </div>
    </div>
  )
}

export function RulesNote() {
  return (
    <div className="flex gap-3 rounded-2xl bg-primary/[0.04] p-4 text-sm ring-1 ring-primary/10">
      <ShieldCheckIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
      <p className="leading-relaxed text-muted-foreground">
        İlanınız moderatör onayından sonra yayımlanır. İlaç, tıbbi malzeme, silah, size ait olmayan
        ürün ve kişisel bilgi içeren ilanlar kabul edilmez.{' '}
        <Link to="/kullanim-kosullari" target="_blank" className="font-medium text-primary hover:underline">
          Kullanım koşulları
        </Link>
      </p>
    </div>
  )
}

/** Telefon/tablet: kaydet ve gönder her an elinizin altında (form uzun). */
export function MobileActionBar({
  busy,
  submitLabel,
  saveLabel,
  onSubmit,
  onSave,
  onPreview,
}: {
  busy: Busy
  submitLabel: string
  /** null: ara kayıt yok (yayındaki ilan); yerine "Vazgeç" çıkar */
  saveLabel: string | null
  onSubmit: () => void
  onSave: () => void
  onPreview: () => void
}) {
  return (
    <div className="sticky bottom-0 z-30 -mx-4 mt-6 flex items-center gap-2 border-t bg-card/95 px-4 py-3 shadow-[0_-4px_16px_-12px_oklch(0.22_0.03_191/0.3)] backdrop-blur sm:-mx-6 sm:px-6 lg:hidden">
      <Button type="button" variant="outline" size="icon-lg" className="size-11 shrink-0" aria-label="Önizle" onClick={onPreview}>
        <EyeIcon aria-hidden />
      </Button>
      {saveLabel ? (
        <Button type="button" variant="outline" size="lg" className="h-11 flex-1" disabled={busy !== null} onClick={onSave}>
          {busy === 'save' ? <Loader2Icon className="animate-spin" aria-hidden /> : <SaveIcon aria-hidden />}
          Kaydet
        </Button>
      ) : (
        <Button asChild variant="outline" size="lg" className="h-11 flex-1">
          <Link to="/ilanlarim">Vazgeç</Link>
        </Button>
      )}
      <Button type="button" variant="cta" size="lg" className="h-11 flex-[1.4]" disabled={busy !== null} onClick={onSubmit}>
        {busy === 'submit' ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />}
        {submitLabel}
      </Button>
    </div>
  )
}

export function LeaveDialog({
  open,
  saving,
  published,
  saveAndLeaveLabel,
  onStay,
  onLeave,
  onSaveAndLeave,
}: {
  open: boolean
  saving: boolean
  /** Yayındaki ilanın düzenlemesi: çıkınca değişiklikler atılır, ilan olduğu gibi yayında kalır */
  published: boolean
  /** null: pencerede "kaydet ve çık" yok (yayındaki ilanda kaydetmek onaya göndermek demektir) */
  saveAndLeaveLabel: string | null
  onStay: () => void
  onLeave: () => void
  onSaveAndLeave: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onStay()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Kaydedilmemiş değişiklikler var</DialogTitle>
          <DialogDescription>
            {published
              ? 'Kaydetmeden çıkarsanız yaptığınız değişiklikler (eklediğiniz fotoğraflar dahil) atılır. İlan olduğu gibi yayında kalır.'
              : 'Sayfadan ayrılırsanız son kayıttan sonra yaptığınız değişiklikler kaybolur.'}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" size="lg" onClick={onLeave} disabled={saving}>
            {published ? 'Değişiklikleri at ve çık' : 'Kaydetmeden çık'}
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant={saveAndLeaveLabel ? 'outline' : 'default'} size="lg" onClick={onStay} disabled={saving}>
              Formda kal
            </Button>
            {saveAndLeaveLabel && (
              <Button size="lg" onClick={onSaveAndLeave} disabled={saving}>
                {saving ? 'Kaydediliyor…' : saveAndLeaveLabel}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Yayındaki ilanın düzenlemesini kaydetmeden önce sonucu açıklar (karar #6, #49): ilan onaylanana kadar listelerden
 * çıkar. Değişenler, moderatörün inceleme ekranında göreceği listenin aynısıdır (`listingChanges`).
 */
export function PublishEditDialog({
  open,
  changes,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean
  changes: string[]
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Değişiklikler onaya gönderilsin mi?</DialogTitle>
          <DialogDescription>Yayındaki ilan değişince yeniden moderatör onayından geçer.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div>
            <p className="mb-1.5 font-medium">Değişenler</p>
            <ul className="flex flex-wrap gap-1.5" aria-label="Değişenler">
              {changes.map((c) => (
                <li key={c} className="rounded-md bg-primary/[0.07] px-2 py-1 text-[13px] font-medium text-primary">
                  {c}
                </li>
              ))}
            </ul>
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
            <li>İlan onaylanana kadar ana sayfada, aramada ve ilan sayfasında görünmez.</li>
            <li>İnceleme sürerken ilan değiştirilemez; sonucu İlanlarım sayfasından takip edebilirsiniz.</li>
            <li>İlan numarası ve ilk yayın tarihi değişmez.</li>
          </ul>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="lg" onClick={onCancel} disabled={busy}>
            Formda kal
          </Button>
          <Button variant="cta" size="lg" onClick={onConfirm} disabled={busy}>
            {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />}
            {busy ? 'Gönderiliyor…' : 'Kaydet ve onaya gönder'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
