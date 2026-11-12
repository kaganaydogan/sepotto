import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useLocation, useNavigate, useParams } from 'react-router'
import { useForm, useWatch, type Path } from 'react-hook-form'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CircleIcon,
  EyeIcon,
  HomeIcon,
  ListIcon,
  Loader2Icon,
  PlusIcon,
  SaveIcon,
  SendIcon,
  ShieldCheckIcon,
} from 'lucide-react'
import {
  CURRENCIES,
  CURRENCY_LABELS,
  LISTING_DESCRIPTION_MIN,
  LISTING_STATUS_LABELS,
  LISTING_TITLE_MAX,
  LISTING_TITLE_MIN,
  OWNER_EDITABLE_STATUSES,
  formatPrice,
  type CategoryOption,
  type FieldErrors,
  type ListingLimits,
  type MyListing,
} from '@sepotto/shared'
import { useCategoryOptions } from '@/features/catalog/queries'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AttributeFields } from './attribute-fields'
import { CategoryPicker } from './category-picker'
import { checkBeforeSubmit, findSubcategory, toFormValues, toPayload, type ListingFormValues } from './form-model'
import { ListingPreview } from './listing-preview'
import { PhotoManager } from './photo-manager'
import { listingApi, myListingKey, useListingLimits, useMyListing } from './queries'

/**
 * İlan Ver. Adresler:
 *   /ilan-ver        yeni ilan (ilk kayıtta sunucuda taslak oluşur, adres /ilan-ver/<id> olur)
 *   /ilan-ver/<id>   kayıtlı taslağa devam (sayfa yenilenince veriler sunucudan gelir)
 * İlan onaya gönderildiyse form yerine durum ekranı gösterilir.
 */
export function CreateListingPage() {
  const { id } = useParams()
  const location = useLocation()
  const categories = useCategoryOptions(true)
  const limits = useListingLimits()
  const listing = useMyListing(id)

  // Form, ilk kayıtta adres /ilan-ver → /ilan-ver/<id> olurken yeniden kurulmasın (yazılanlar ve yüklemeler sürsün);
  // menüden yeniden "İlan Ver"e basılınca ise boş form açılsın.
  const formKey = (location.state as { formKey?: string } | null)?.formKey ?? id ?? location.key

  if (categories.isError || limits.isError || listing.isError) {
    const notFound = listing.error instanceof ApiRequestError && listing.error.status === 404
    return (
      <Centered>
        <AlertTriangleIcon className="size-10 text-destructive" aria-hidden />
        <h1 className="text-xl font-bold">{notFound ? 'İlan bulunamadı' : 'Sayfa yüklenemedi'}</h1>
        <p className="text-muted-foreground">
          {notFound
            ? 'Bu ilan size ait değil ya da silinmiş.'
            : 'Bağlantınızı kontrol edip sayfayı yenileyin.'}
        </p>
        <Button asChild variant="outline" size="lg">
          <Link to="/ilan-ver">Yeni ilan ver</Link>
        </Button>
      </Centered>
    )
  }
  if (categories.isPending || limits.isPending || (id && listing.isPending)) {
    return (
      <Centered>
        <Loader2Icon className="size-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground">Form hazırlanıyor…</p>
      </Centered>
    )
  }
  if (listing.data && !OWNER_EDITABLE_STATUSES.includes(listing.data.status)) {
    return <StatusView listing={listing.data} />
  }
  return (
    <ListingEditor
      key={formKey}
      formKey={formKey}
      initial={listing.data ?? null}
      categories={categories.data}
      limits={limits.data}
    />
  )
}

// ───────────────────────── Form ─────────────────────────

interface EditorProps {
  formKey: string
  initial: MyListing | null
  categories: CategoryOption[]
  limits: ListingLimits
}

function ListingEditor({ formKey, initial, categories, limits }: EditorProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [listing, setListing] = useState<MyListing | null>(initial)
  // Formun tek seferlik anahtarı: çift tıklama veya yeniden denemede ikinci taslak açılmaz (sunucu da denetler)
  const [createKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState<'save' | 'submit' | null>(null)
  const busyRef = useRef(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const allowLeave = useRef(false)

  const form = useForm<ListingFormValues>({ defaultValues: toFormValues(initial, categories) })
  const { register, control, setValue, setError, clearErrors, getValues, reset, formState } = form
  const { errors, isDirty } = formState
  // Formun güncel değerleri (önizleme, sayaçlar, hazırlık listesi her tuşta güncellensin)
  const values = useWatch({ control }) as ListingFormValues
  const selected = findSubcategory(categories, values.categoryId)
  const fields = selected?.child.fields ?? []
  /** Kayıtlı kategori pasife alınmışsa null (onaya gönderilemez) */
  const submitFields = values.categoryId && !selected ? null : fields

  // ── Kaydedilmemiş değişiklik uyarısı ──
  const dirtyRef = useRef(isDirty)
  useEffect(() => {
    dirtyRef.current = isDirty
  }, [isDirty])
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !allowLeave.current && dirtyRef.current && currentLocation.pathname !== nextLocation.pathname,
  )
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [])

  function applyServer(saved: MyListing) {
    setListing(saved)
    queryClient.setQueryData(myListingKey(saved.id), saved)
  }

  function showErrors(fieldErrors: FieldErrors) {
    let first = true
    for (const [key, messages] of Object.entries(fieldErrors)) {
      if (key === 'photos') {
        setPhotoError(messages[0])
        if (first) document.getElementById('fotograflar')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else {
        setError(key as Path<ListingFormValues>, { type: 'server', message: messages[0] }, { shouldFocus: first })
        if (key === 'categoryId' && first) document.getElementById('kategori')?.scrollIntoView({ behavior: 'smooth' })
      }
      first = false
    }
  }

  function handleError(e: unknown) {
    if (e instanceof ApiRequestError && e.fieldErrors && Object.keys(e.fieldErrors).length > 0) {
      showErrors(e.fieldErrors)
      toast.error(e.message)
    } else if (e instanceof ApiRequestError && e.code === 'LISTING_STATE_CONFLICT' && listing) {
      // Başka sekmede gönderilmiş vb.: güncel durumu göster
      toast.error(e.message)
      allowLeave.current = true
      void queryClient.invalidateQueries({ queryKey: myListingKey(listing.id) })
    } else {
      setFormError(e instanceof Error ? e.message : 'Beklenmeyen bir hata oluştu')
    }
  }

  /** Formu sunucuya kaydeder (ilk kayıtta taslak oluşturur). Hata olursa alanlara yazar ve null döner. */
  async function persist(): Promise<MyListing | null> {
    clearErrors()
    setPhotoError(null)
    setFormError(null)
    const current = getValues()
    const { payload, errors: parseErrors } = toPayload(current, fields)
    if (Object.keys(parseErrors).length > 0) {
      showErrors(parseErrors)
      return null
    }
    try {
      const saved = listing
        ? await listingApi.save(listing.id, payload)
        : await listingApi.create({ ...payload, createKey })
      applyServer(saved)
      reset(toFormValues(saved, categories))
      dirtyRef.current = false
      if (!listing) {
        // Adres /ilan-ver/<id> olsun: sayfa yenilenince taslak açılır. Form yeniden kurulmaz (aynı formKey).
        allowLeave.current = true
        navigate(`/ilan-ver/${saved.id}`, { replace: true, state: { formKey } })
        setTimeout(() => (allowLeave.current = false), 0)
      }
      return saved
    } catch (e) {
      handleError(e)
      return null
    }
  }

  /** Aynı anda tek işlem: kaydet/gönder düğmeleri tıklanır tıklanmaz kilitlenir (çift tıklama). */
  async function locked(kind: 'save' | 'submit', work: () => Promise<void>) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(kind)
    try {
      await work()
    } finally {
      busyRef.current = false
      setBusy(null)
    }
  }

  const onSave = () =>
    locked('save', async () => {
      if (await persist()) toast.success('Taslak kaydedildi')
    })

  const onSubmit = () =>
    locked('submit', async () => {
      clearErrors()
      setPhotoError(null)
      const problems = checkBeforeSubmit(getValues(), submitFields, listing?.photos.length ?? 0, limits)
      if (Object.keys(problems).length > 0) {
        showErrors(problems)
        toast.error('Onaya göndermeden önce eksik alanları tamamlayın')
        return
      }
      const saved = await persist()
      if (!saved) return
      try {
        const sent = await listingApi.submit(saved.id)
        allowLeave.current = true
        applyServer(sent) // durum "Onay bekliyor" → sayfa başarı ekranını gösterir
        window.scrollTo({ top: 0 })
      } catch (e) {
        handleError(e)
      }
    })

  async function ensureListingId() {
    if (listing) return listing.id
    if (busyRef.current) return null
    busyRef.current = true
    try {
      return (await persist())?.id ?? null
    } finally {
      busyRef.current = false
    }
  }

  const progress = checklist(values, submitFields, listing?.photos.length ?? 0, limits)
  const isRejected = listing?.status === 'REJECTED'

  return (
    <div className="mx-auto max-w-6xl">
      <header className="mb-6 space-y-1">
        <nav aria-label="Konum" className="text-sm text-muted-foreground">
          <Link to="/" className="hover:text-foreground hover:underline">
            Ana sayfa
          </Link>
          <span aria-hidden> › </span>
          <span>İlan Ver</span>
        </nav>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{listing ? 'Taslağı tamamla' : 'İlan Ver'}</h1>
        <p className="text-muted-foreground">
          {listing ? `İlan no ${listing.number} · ` : ''}
          Bilgileri doldurun, istediğiniz an taslak olarak kaydedin. Hazır olunca onaya gönderin.
        </p>
      </header>

      {isRejected && (
        <div className="mb-6 flex gap-3 rounded-xl bg-destructive/8 p-4 text-sm ring-1 ring-destructive/20" role="status">
          <AlertTriangleIcon className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
          <div>
            <p className="font-semibold text-destructive">Bu ilan reddedildi</p>
            {listing.statusReason && <p className="mt-1">Gerekçe: {listing.statusReason}</p>}
            <p className="mt-1 text-muted-foreground">Gerekli düzeltmeleri yapıp yeniden onaya gönderebilirsiniz.</p>
          </div>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <form noValidate onSubmit={(e) => e.preventDefault()} className="space-y-6">
          {formError && <FormNotice notice={{ tone: 'error', message: formError }} />}

          <Section id="kategori" step={1} title="Kategori" description="İlanınızın yayımlanacağı alt kategoriyi seçin.">
            <CategoryPicker
              categories={categories}
              value={values.categoryId}
              saved={listing?.category ?? null}
              error={errors.categoryId?.message}
              onChange={(cid) => {
                setValue('categoryId', cid, { shouldDirty: true })
                clearErrors('categoryId')
              }}
            />
            {errors.categoryId && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {errors.categoryId.message}
              </p>
            )}
          </Section>

          <Section step={2} title="İlan bilgileri" description="Alıcının ilk göreceği bilgiler. Açık ve dürüst yazın.">
            <div className="space-y-5">
              <FormField
                id="title"
                label="İlan başlığı *"
                error={errors.title}
                hint={`${values.title.trim().length}/${LISTING_TITLE_MAX} · en az ${LISTING_TITLE_MIN} karakter. Örn. "Az kullanılmış çocuk bisikleti"`}
              >
                {(a11y) => <Input {...a11y} {...register('title')} maxLength={LISTING_TITLE_MAX} className="h-10" />}
              </FormField>

              <FormField
                id="description"
                label="Açıklama *"
                error={errors.description}
                hint={`${values.description.trim().length}/${limits.maxDescriptionLength} · en az ${LISTING_DESCRIPTION_MIN} karakter. Durumu, kusurları, teslim şekli…`}
              >
                {(a11y) => (
                  <Textarea
                    {...a11y}
                    {...register('description')}
                    maxLength={limits.maxDescriptionLength}
                    className="min-h-40"
                  />
                )}
              </FormField>

              <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <FormField id="price" label="Fiyat *" error={errors.price} hint="Ücretsiz veriyorsanız 0 yazın.">
                  {(a11y) => (
                    <Input {...a11y} {...register('price')} inputMode="decimal" placeholder="Örn. 12.500" className="h-10" />
                  )}
                </FormField>
                <FormField id="currency" label="Para birimi" error={errors.currency}>
                  {(a11y) => (
                    <select
                      {...a11y}
                      {...register('currency')}
                      className="h-10 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {CURRENCY_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  )}
                </FormField>
              </div>

              {selected && fields.length > 0 && (
                <div className="space-y-4 border-t pt-5">
                  <h3 className="font-semibold">{selected.child.name} özellikleri</h3>
                  <AttributeFields fields={fields} control={control} register={register} errors={errors} />
                </div>
              )}
            </div>
          </Section>

          <Section
            id="fotograflar"
            step={3}
            title="Fotoğraflar"
            description="En az bir fotoğraf ekleyin. İlk eklenen kapak olur; istediğiniz fotoğrafı kapak yapabilirsiniz."
          >
            <PhotoManager
              listing={listing}
              limits={limits}
              ensureListingId={ensureListingId}
              onChange={(l) => {
                applyServer(l)
                setPhotoError(null)
              }}
              error={photoError}
              disabled={busy !== null}
            />
          </Section>
        </form>

        <aside className="space-y-4 lg:sticky lg:top-32">
          <div className="rounded-2xl bg-card p-5 ring-1 ring-border">
            <div className="flex items-baseline justify-between">
              <h2 className="font-semibold">Hazırlık durumu</h2>
              <span className="text-sm text-muted-foreground tabular-nums">
                {progress.done}/{progress.items.length}
              </span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${(progress.done / progress.items.length) * 100}%` }}
              />
            </div>
            <ul className="mt-4 space-y-2 text-sm">
              {progress.items.map((item) => (
                <li key={item.label} className="flex items-center gap-2">
                  {item.ok ? (
                    <CheckCircle2Icon className="size-4.5 text-emerald-600" aria-hidden />
                  ) : (
                    <CircleIcon className="size-4.5 text-muted-foreground/50" aria-hidden />
                  )}
                  <span className={cn(!item.ok && 'text-muted-foreground')}>{item.label}</span>
                  <span className="sr-only">{item.ok ? '(tamam)' : '(eksik)'}</span>
                </li>
              ))}
            </ul>

            {/* Telefonda bu düğmeler yerine ekranın altındaki sabit çubuk görünür */}
            <div className="mt-5 hidden space-y-2 lg:block">
              <Button
                type="button"
                variant="cta"
                size="lg"
                className="h-11 w-full"
                disabled={busy !== null}
                onClick={() => void onSubmit()}
              >
                {busy === 'submit' ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />}
                {busy === 'submit' ? 'Gönderiliyor…' : 'Onaya gönder'}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="h-10"
                  disabled={busy !== null}
                  onClick={() => void onSave()}
                >
                  {busy === 'save' ? <Loader2Icon className="animate-spin" aria-hidden /> : <SaveIcon aria-hidden />}
                  {busy === 'save' ? 'Kaydediliyor' : 'Taslak kaydet'}
                </Button>
                <Button type="button" variant="outline" size="lg" className="h-10" onClick={() => setPreviewOpen(true)}>
                  <EyeIcon aria-hidden />
                  Önizle
                </Button>
              </div>
            </div>
            <p className="mt-3 hidden text-center text-xs text-muted-foreground lg:block" aria-live="polite">
              {isDirty ? 'Kaydedilmemiş değişiklikler var' : listing ? 'Tüm değişiklikler kaydedildi' : 'Henüz kaydedilmedi'}
            </p>
          </div>

          <div className="flex gap-3 rounded-2xl bg-primary/5 p-4 text-sm ring-1 ring-primary/10">
            <ShieldCheckIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
            <p className="text-muted-foreground">
              İlanınız moderatör onayından sonra yayımlanır. İlaç, tıbbi malzeme, yasaklı ürün ve gizli bilgi
              içeren ilanlar kabul edilmez.{' '}
              <Link to="/kullanim-kosullari" target="_blank" className="font-medium text-primary hover:underline">
                Kullanım koşulları
              </Link>
            </p>
          </div>
        </aside>
      </div>

      {/* Telefon/tablet: kaydet ve gönder her an elinizin altında (form uzun) */}
      <div className="sticky bottom-0 z-30 -mx-4 mt-6 flex items-center gap-2 border-t bg-card/95 px-4 py-3 shadow-[0_-4px_16px_-12px_oklch(0.25_0.07_266/0.3)] backdrop-blur sm:-mx-6 sm:px-6 lg:hidden">
        <Button
          type="button"
          variant="outline"
          size="icon-lg"
          className="size-11 shrink-0"
          aria-label="Önizle"
          onClick={() => setPreviewOpen(true)}
        >
          <EyeIcon aria-hidden />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-11 flex-1"
          disabled={busy !== null}
          onClick={() => void onSave()}
        >
          {busy === 'save' ? <Loader2Icon className="animate-spin" aria-hidden /> : <SaveIcon aria-hidden />}
          Kaydet
        </Button>
        <Button
          type="button"
          variant="cta"
          size="lg"
          className="h-11 flex-[1.4]"
          disabled={busy !== null}
          onClick={() => void onSubmit()}
        >
          {busy === 'submit' ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />}
          Onaya gönder
        </Button>
      </div>

      <ListingPreview
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        values={values}
        fields={fields}
        categoryPath={selected ? `${selected.root.name} › ${selected.child.name}` : null}
        photos={listing?.photos ?? []}
        listingNumber={listing?.number ?? null}
      />

      <LeaveDialog
        open={blocker.state === 'blocked'}
        saving={busy === 'save'}
        onStay={() => blocker.reset?.()}
        onLeave={() => blocker.proceed?.()}
        onSaveAndLeave={() =>
          void locked('save', async () => {
            if (await persist()) blocker.proceed?.()
            else blocker.reset?.()
          })
        }
      />
    </div>
  )
}

/** Sağdaki "hazırlık durumu" listesi: onaya gönderme kontrolüyle aynı kurallardan hesaplanır. */
function checklist(
  values: ListingFormValues,
  fields: Parameters<typeof checkBeforeSubmit>[1],
  photoCount: number,
  limits: ListingLimits,
) {
  const problems = checkBeforeSubmit(values, fields, photoCount, limits)
  const has = (key: string) => key in problems
  const items = [
    { label: 'Kategori seçildi', ok: !has('categoryId') },
    { label: 'Başlık yazıldı', ok: !has('title') },
    { label: 'Açıklama yazıldı', ok: !has('description') },
    { label: 'Fiyat girildi', ok: !has('price') },
    { label: 'En az bir fotoğraf', ok: !has('photos') },
  ]
  if (fields && fields.some((f) => f.required)) {
    items.push({ label: 'Zorunlu özellikler', ok: !Object.keys(problems).some((k) => k.startsWith('attributes.')) })
  }
  return { items, done: items.filter((i) => i.ok).length }
}

function Section({
  id,
  step,
  title,
  description,
  children,
}: {
  id?: string
  step: number
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id ?? step}-baslik`} className="scroll-mt-36 rounded-2xl bg-card p-5 ring-1 ring-border sm:p-6">
      <div className="mb-5 flex gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
          {step}
        </span>
        <div>
          <h2 id={`${id ?? step}-baslik`} className="text-lg font-semibold">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

function LeaveDialog({
  open,
  saving,
  onStay,
  onLeave,
  onSaveAndLeave,
}: {
  open: boolean
  saving: boolean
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
            Sayfadan ayrılırsanız son kayıttan sonra yaptığınız değişiklikler kaybolur.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" size="lg" onClick={onLeave} disabled={saving}>
            Kaydetmeden çık
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" size="lg" onClick={onStay} disabled={saving}>
              Formda kal
            </Button>
            <Button size="lg" onClick={onSaveAndLeave} disabled={saving}>
              {saving ? 'Kaydediliyor…' : 'Taslağı kaydet ve çık'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ───────────────────────── Durum ekranları ─────────────────────────

/** Onaya gönderilmiş (veya artık düzenlenemeyen) ilan. */
function StatusView({ listing }: { listing: MyListing }) {
  const cover = listing.photos.find((p) => p.isCover) ?? listing.photos[0]
  const pending = listing.status === 'PENDING_REVIEW'

  return (
    <div className="mx-auto max-w-xl py-6 sm:py-12">
      <div className="rounded-2xl bg-card p-6 text-center ring-1 ring-border sm:p-10">
        <span
          className={cn(
            'mx-auto grid size-16 place-items-center rounded-full',
            pending ? 'bg-emerald-100 text-emerald-700' : 'bg-muted text-muted-foreground',
          )}
        >
          {pending ? <CheckCircle2Icon className="size-9" aria-hidden /> : <ListIcon className="size-8" aria-hidden />}
        </span>
        <h1 className="mt-5 text-2xl font-bold tracking-tight">
          {pending ? 'İlanınız onaya gönderildi' : `Bu ilan "${LISTING_STATUS_LABELS[listing.status]}" durumunda`}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {pending
            ? 'Moderatör incelemesinden sonra yayımlanacak. İnceleme sürerken ilanı değiştiremezsiniz; durumunu İlanlarım sayfasından takip edebilirsiniz.'
            : 'Bu durumdaki ilan bu sayfadan düzenlenemez. İlanlarım sayfasından işlem yapabilirsiniz.'}
        </p>

        <div className="mt-6 flex items-center gap-3 rounded-xl border p-3 text-left">
          <div className="size-16 shrink-0 overflow-hidden rounded-lg bg-muted">
            {cover && <img src={cover.thumbUrl} alt="" className="size-full object-cover" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{listing.title}</p>
            <p className="text-sm font-semibold text-primary">{formatPrice(listing.price, listing.currency)}</p>
            <p className="truncate text-xs text-muted-foreground">
              İlan no {listing.number}
              {listing.category && ` · ${listing.category.parentName} › ${listing.category.name}`}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">
            {LISTING_STATUS_LABELS[listing.status]}
          </span>
        </div>

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild variant="cta" size="lg" className="h-10 px-5">
            <Link to="/ilan-ver">
              <PlusIcon aria-hidden />
              Yeni ilan ver
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="h-10 px-5">
            <Link to="/ilanlarim">
              <ListIcon aria-hidden />
              İlanlarım
            </Link>
          </Button>
          <Button asChild variant="ghost" size="lg" className="h-10 px-5">
            <Link to="/">
              <HomeIcon aria-hidden />
              Ana sayfa
            </Link>
          </Button>
        </div>
      </div>
    </div>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-20 text-center">{children}</div>
}
