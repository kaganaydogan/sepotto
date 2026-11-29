import type { UseFormRegister } from 'react-hook-form'
import {
  CheckCircle2Icon,
  CheckIcon,
  CircleDotIcon,
  CloudOffIcon,
  EyeIcon,
  ImageIcon,
  Loader2Icon,
  SaveIcon,
  SendIcon,
} from 'lucide-react'
import { Link } from 'react-router'
import { ITEM_CONDITION_LABELS, LISTING_PRICE_MIN, formatPrice, type ListingPhotoView } from '@sepotto/shared'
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

/**
 * Bir form bölümü (ana sayfanın dili, karar #67): kutu ve renkli daire yok; ince çizgiyle ayrılan düz bölüm,
 * büyük başlık, sağda "2 / 4". Tamamlanan bölümde sayının yanında tik.
 */
export function Section({
  id,
  step,
  total,
  title,
  description,
  done,
  children,
}: {
  id: string
  step: number
  total: number
  title: string
  description?: string
  done: boolean
  children: React.ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-baslik`} className="scroll-mt-32 border-b py-9 first:pt-7 last:border-b-0 sm:py-11">
      <div className="mb-6 flex items-baseline justify-between gap-4">
        <h2 id={`${id}-baslik`} className="text-[1.3rem] leading-tight font-semibold tracking-tight sm:text-2xl">
          {title}
        </h2>
        <span className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
          {done && <CheckIcon className="size-4 text-primary" aria-label="tamamlandı" />}
          {step} / {total}
        </span>
      </div>
      {description && <p className="-mt-3 mb-7 max-w-[60ch] text-muted-foreground">{description}</p>}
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
            ? 'bg-warning-soft text-warning-strong ring-warning/20'
            : savedAt || published
              ? 'bg-success-soft text-success-strong ring-success/20'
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

/** Fiyat (yalnız TL, karar #69). Yazarken ilanda nasıl görüneceği altında gösterilir. */
export function PriceField({
  register,
  price,
  error,
}: {
  register: UseFormRegister<ListingFormValues>
  price: string
  error?: { message?: string }
}) {
  const parsed = parseLocaleNumber(price)
  const hint =
    // 1 TL altı "Ücretsiz" diye gösterilmez: karar #69'dan beri en az 1 TL
    typeof parsed === 'number' && parsed >= LISTING_PRICE_MIN ? (
      <>
        İlanda: <strong className="font-semibold text-foreground">{formatPrice(parsed, 'TRY')}</strong>
      </>
    ) : (
      'Türk lirası olarak, en az 1 TL.'
    )
  return (
    <FormField id="price" label="Fiyat" error={error} hint={hint}>
      {(a11y) => (
        <div
          className={cn(
            'flex h-12 overflow-hidden rounded-md border border-input bg-card transition-[border-color,box-shadow] hover:border-foreground',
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
            className="min-w-0 flex-1 bg-transparent px-4 text-[1.1rem] font-semibold tracking-tight outline-none placeholder:font-normal placeholder:text-muted-foreground"
          />
          <span className="grid place-items-center px-4 font-semibold text-muted-foreground" aria-hidden>
            TL
          </span>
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
  const priced = typeof price === 'number' && price >= LISTING_PRICE_MIN
  const meta = [values.condition && ITEM_CONDITION_LABELS[values.condition], values.city].filter(Boolean)
  return (
    <div className={className}>
      <h2 className="mb-3 text-sm font-normal text-muted-foreground">Aramada böyle görünür</h2>
      <div className="grid aspect-square place-items-center overflow-hidden rounded-md bg-muted">
        {cover ? (
          <img src={cover.thumbUrl} alt="Kapak fotoğrafı" className="size-full object-cover" />
        ) : (
          <span className="flex flex-col items-center gap-1.5 text-sm text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden />
            Kapak fotoğrafı
          </span>
        )}
      </div>
      <p className={cn('mt-3 text-[1.06rem] leading-6 font-bold tracking-tight', !priced && 'text-muted-foreground/70')}>
        {priced ? formatPrice(price, 'TRY') : '— TL'}
      </p>
      <p className={cn('mt-0.5 line-clamp-2 min-h-[2.7em] leading-[1.35] break-words', !values.title.trim() && 'text-muted-foreground/70')}>
        {values.title.trim() || 'İlan başlığı'}
      </p>
      <p className="mt-1 truncate text-[0.82rem] text-muted-foreground">
        {meta.length > 0 ? meta.join(' · ') : (categoryPath?.split(' › ').at(-1) ?? 'Ürün durumu · Şehir')}
      </p>
      <button type="button" className="mt-3 text-sm font-semibold underline decoration-1 underline-offset-[.28em] hover:text-primary hover:decoration-2" onClick={onOpenPreview}>
        Tam önizleme
      </button>
    </div>
  )
}

/** Hazırlık listesi + kaydet/gönder düğmeleri (masaüstü). Eksik maddeye tıklayınca ilgili alana gider. */
export function ReadinessCard({
  items,
  done,
  steps,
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
  /** Formun adımları ve tamam olup olmadıkları (çizgi ve "2 / 4 adım tamam") */
  steps: { id: string; done: boolean }[]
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
  const missing = items.filter((i) => !i.ok)
  const doneSteps = steps.filter((s) => s.done).length
  return (
    <div className="border-t pt-6">
      <p className="text-[0.95rem]">
        <b className="font-semibold tabular-nums">
          {doneSteps} / {steps.length}
        </b>{' '}
        adım tamam
        <span className="sr-only">
          {' '}
          ({done} / {items.length} madde)
        </span>
      </p>
      <div className="mt-2.5 mb-3 grid gap-1" style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }} aria-hidden>
        {steps.map((s) => (
          <i key={s.id} className={cn('h-[3px] rounded-full transition-colors duration-300', s.done ? 'bg-primary' : 'bg-border')} />
        ))}
      </div>
      {missing.length > 0 ? (
        <p className="text-sm leading-7 text-muted-foreground">
          Eksik:{' '}
          {missing.map((item, i) => (
            <span key={item.label}>
              <button
                type="button"
                onClick={() => onJump(item.target)}
                className="font-medium text-foreground underline decoration-1 underline-offset-[.28em] hover:text-primary hover:decoration-2"
              >
                {item.label.toLocaleLowerCase('tr')}
                <span className="sr-only"> (eksik, alana git)</span>
              </button>
              {i < missing.length - 1 && ', '}
            </span>
          ))}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-primary">Her şey hazır.</span> {note ? '' : 'Onaya gönderebilirsiniz.'}
        </p>
      )}

      {/* Telefonda bu düğmeler yerine ekranın altındaki sabit çubuk görünür */}
      <div className="mt-6 hidden gap-3.5 lg:grid">
        <Button type="button" variant="cta" size="lg" className="h-12 w-full text-[0.95rem]" disabled={busy !== null} onClick={onSubmit}>
          {busy === 'submit' && <Loader2Icon className="animate-spin" aria-hidden />}
          {busy === 'submit' ? 'Gönderiliyor…' : submitLabel}
        </Button>
        <div className="flex items-center justify-center gap-6 text-[0.92rem]">
          {saveLabel ? (
            <button type="button" disabled={busy !== null} onClick={onSave} className={LINK}>
              {busy === 'save' ? 'Kaydediliyor…' : saveLabel}
            </button>
          ) : (
            <Link to="/ilanlarim" className={LINK}>
              Vazgeç
            </Link>
          )}
          <button type="button" onClick={onPreview} className={LINK}>
            Önizle
          </button>
        </div>
        {note && <p className="text-center text-xs text-muted-foreground">{note}</p>}
      </div>
    </div>
  )
}

/** Ana sayfadaki altı çizili metin bağlantısı (karar #67) */
const LINK = 'font-semibold underline decoration-1 underline-offset-[.28em] transition-colors hover:text-primary hover:decoration-2 disabled:opacity-50'

export function RulesNote() {
  return (
    <p className="text-[0.82rem] leading-relaxed text-muted-foreground">
      İlanınız moderatör onayından sonra yayımlanır; genellikle 1 gün içinde. İlaç, tıbbi malzeme, silah, size ait olmayan
      ürün ve kişisel bilgi içeren ilanlar kabul edilmez.{' '}
      <Link to="/kullanim-kosullari" target="_blank" className="font-medium text-foreground underline decoration-1 underline-offset-[.28em] hover:text-primary">
        Kullanım koşulları
      </Link>
    </p>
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
