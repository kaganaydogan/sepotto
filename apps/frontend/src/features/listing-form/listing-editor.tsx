import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate } from 'react-router'
import { useForm, useWatch, type Path } from 'react-hook-form'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangleIcon } from 'lucide-react'
import {
  LISTING_DESCRIPTION_MIN,
  LISTING_TITLE_MAX,
  LISTING_TITLE_MIN,
  type CategoryOption,
  type FieldErrors,
  type ListingLimits,
  type MyListing,
} from '@sepotto/shared'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AttributeFields } from './attribute-fields'
import { CategoryPicker } from './category-picker'
import {
  LeaveDialog,
  ListingCardPreview,
  MobileActionBar,
  PriceField,
  ReadinessCard,
  RulesNote,
  SaveState,
  Section,
  type Busy,
} from './editor-parts'
import { checkBeforeSubmit, findSubcategory, readiness, toFormValues, toPayload, type ListingFormValues } from './form-model'
import { ListingPreview } from './listing-preview'
import { PhotoManager } from './photo-manager'
import { listingApi, myListingKey } from './queries'

interface Props {
  formKey: string
  initial: MyListing | null
  categories: CategoryOption[]
  limits: ListingLimits
}

/**
 * İlan formu. Kayıt akışı:
 * - "Taslak kaydet" ilk seferde sunucuda taslak açar (tek seferlik `createKey` ile) ve adres /ilan-ver/<id> olur.
 * - Fotoğraf eklemek için taslak gerekir; yoksa önce otomatik kaydedilir.
 * - "Onaya gönder" önce formda denetler (eksikler alanların altına yazılır), sonra kaydeder ve gönderir.
 * - Kaydedilmemiş değişiklik varken sayfadan ayrılmak istenirse uyarı penceresi çıkar.
 */
export function ListingEditor({ formKey, initial, categories, limits }: Props) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [listing, setListing] = useState<MyListing | null>(initial)
  // Formun tek seferlik anahtarı: çift tıklama veya yeniden denemede ikinci taslak açılmaz (sunucu da denetler)
  const [createKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState<Busy>(null)
  const busyRef = useRef(false)
  const [savedAt, setSavedAt] = useState<Date | null>(() => (initial ? new Date(initial.updatedAt) : null))
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const allowLeave = useRef(false)

  const form = useForm<ListingFormValues>({ defaultValues: toFormValues(initial, categories) })
  const { register, control, setValue, setError, clearErrors, getValues, reset, setFocus, formState } = form
  const { errors, isDirty } = formState
  // Formun güncel değerleri (önizleme, sayaçlar, hazırlık listesi her tuşta güncellenir)
  const values = useWatch({ control }) as ListingFormValues
  const selected = findSubcategory(categories, values.categoryId)
  const fields = selected?.child.fields ?? []
  /** Kayıtlı kategori pasife alınmışsa null (onaya gönderilemez) */
  const submitFields = values.categoryId && !selected ? null : fields
  const photos = listing?.photos ?? []
  const ready = readiness(values, submitFields, photos.length, limits)

  // ── Kaydedilmemiş değişiklik uyarısı ──
  const dirtyRef = useRef(isDirty)
  useEffect(() => {
    dirtyRef.current = isDirty
  }, [isDirty])
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !allowLeave.current && dirtyRef.current && currentLocation.pathname !== nextLocation.pathname,
  )
  // Kullanıcı hatalı bir alanı düzeltmeye başlayınca o alanın hata yazısı hemen kalksın
  useEffect(() => {
    return form.subscribe({
      formState: { values: true },
      callback: ({ name }) => {
        if (name) clearErrors(name as Path<ListingFormValues>)
      },
    })
  }, [form, clearErrors])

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

  /** Eksik maddeye git: bölüme kaydır, alanı varsa odakla. */
  function jumpTo(target: string) {
    const el = document.getElementById(target)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (target === 'title' || target === 'description' || target === 'price') setFocus(target)
  }

  function showErrors(fieldErrors: FieldErrors) {
    let first = true
    for (const [key, messages] of Object.entries(fieldErrors)) {
      if (key === 'photos') {
        setPhotoError(messages[0])
        if (first) jumpTo('fotograflar')
      } else {
        setError(key as Path<ListingFormValues>, { type: 'server', message: messages[0] }, { shouldFocus: first })
        if (key === 'categoryId' && first) jumpTo('kategori')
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
    } else if (e instanceof ApiRequestError && e.status === 401) {
      // Oturum kapanmış: yazılanlar kaybolmasın diye sayfa açık kalır
      setFormError(
        'Oturumunuz sona ermiş. Yazdıklarınız bu sayfada duruyor; başka bir sekmede giriş yapıp buraya dönün ve yeniden kaydedin.',
      )
    } else {
      setFormError(e instanceof Error ? e.message : 'Beklenmeyen bir hata oluştu')
    }
  }

  /** Formu sunucuya kaydeder (ilk kayıtta taslak oluşturur). Hata olursa alanlara yazar ve null döner. */
  async function persist(): Promise<MyListing | null> {
    clearErrors()
    setPhotoError(null)
    setFormError(null)
    const sent = getValues()
    const { payload, errors: parseErrors } = toPayload(sent, fields)
    if (Object.keys(parseErrors).length > 0) {
      showErrors(parseErrors)
      return null
    }
    try {
      const saved = listing
        ? await listingApi.save(listing.id, payload)
        : await listingApi.create({ ...payload, createKey })
      applyServer(saved)
      setSavedAt(new Date())
      // Kayıt sürerken yazmaya devam edildiyse yazılanlar korunur (yalnız "kaydedilmiş hâl" güncellenir)
      const typedDuringSave = JSON.stringify(getValues()) !== JSON.stringify(sent)
      reset(toFormValues(saved, categories), typedDuringSave ? { keepValues: true } : undefined)
      if (!typedDuringSave) dirtyRef.current = false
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
  async function locked(kind: Exclude<Busy, null>, work: () => Promise<void>) {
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
    void locked('save', async () => {
      if (await persist()) toast.success('Taslak kaydedildi')
    })

  const onSubmit = () =>
    void locked('submit', async () => {
      clearErrors()
      setPhotoError(null)
      const problems = checkBeforeSubmit(getValues(), submitFields, photos.length, limits)
      if (Object.keys(problems).length > 0) {
        showErrors(problems)
        toast.error('Onaya göndermeden önce eksik alanları tamamlayın')
        return
      }
      const saved = await persist()
      if (!saved) return
      try {
        const result = await listingApi.submit(saved.id)
        allowLeave.current = true
        applyServer(result) // durum "Onay bekliyor" → sayfa durum ekranını gösterir
        window.scrollTo({ top: 0 })
        toast.success('İlanınız onaya gönderildi')
      } catch (e) {
        handleError(e)
      }
    })

  /** Fotoğraf eklemek için taslağın sunucuda var olması gerekir. */
  async function ensureListingId() {
    if (listing) return listing.id
    if (busyRef.current) {
      toast.error('Kayıt sürüyor, birazdan yeniden deneyin')
      return null
    }
    busyRef.current = true
    setBusy('save')
    try {
      const saved = await persist()
      if (!saved) toast.error('Fotoğraf eklemeden önce formdaki hatalı alanı düzeltin')
      return saved?.id ?? null
    } finally {
      busyRef.current = false
      setBusy(null)
    }
  }

  const isRejected = listing?.status === 'REJECTED'
  const categoryPath = selected ? `${selected.root.name} › ${selected.child.name}` : null
  const titleLength = values.title.trim().length
  const descriptionLength = values.description.trim().length

  return (
    <div className="mx-auto max-w-6xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="space-y-1">
          <nav aria-label="Konum" className="text-sm text-muted-foreground">
            <Link to="/" className="hover:text-foreground hover:underline">
              Ana sayfa
            </Link>
            <span aria-hidden> › </span>
            <span>İlan Ver</span>
          </nav>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{listing ? 'Taslağı tamamla' : 'İlan Ver'}</h1>
          <p className="text-muted-foreground">
            {listing && <span className="font-medium text-foreground">İlan no {listing.number} · </span>}
            Üç adımda ilanınızı hazırlayın; istediğiniz an taslak olarak kaydedebilirsiniz.
          </p>
        </div>
        <SaveState dirty={isDirty} savedAt={listing ? savedAt : null} saving={busy === 'save'} />
      </header>

      {isRejected && (
        <div className="mb-6 flex gap-3 rounded-2xl bg-destructive/[0.06] p-4 text-sm ring-1 ring-destructive/20" role="status">
          <AlertTriangleIcon className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
          <div>
            <p className="font-semibold text-destructive">Bu ilan moderatör tarafından reddedildi</p>
            {listing.statusReason && <p className="mt-1">Gerekçe: {listing.statusReason}</p>}
            <p className="mt-1 text-muted-foreground">Gerekli düzeltmeleri yapıp yeniden onaya gönderebilirsiniz.</p>
          </div>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <form noValidate onSubmit={(e) => e.preventDefault()} className="space-y-6">
          {formError && <FormNotice notice={{ tone: 'error', message: formError }} />}

          <Section
            id="kategori"
            step={1}
            title="Kategori"
            description="İlanınızın yayımlanacağı alt kategoriyi seçin."
            done={ready.sections.kategori}
          >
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
              <p role="alert" className="mt-2 text-sm font-medium text-destructive">
                {errors.categoryId.message}
              </p>
            )}
          </Section>

          <Section
            id="bilgiler"
            step={2}
            title="İlan bilgileri"
            description="Alıcının ilk göreceği bilgiler. Açık ve dürüst yazın; * ile işaretli alanlar zorunlu."
            done={ready.sections.bilgiler}
          >
            <div className="space-y-6">
              <FormField
                id="title"
                label="İlan başlığı"
                required
                error={errors.title}
                aside={`${titleLength}/${LISTING_TITLE_MAX}`}
                hint={`En az ${LISTING_TITLE_MIN} karakter. Örn. "Az kullanılmış çocuk bisikleti, 20 jant"`}
              >
                {(a11y) => (
                  <Input {...a11y} {...register('title')} maxLength={LISTING_TITLE_MAX} autoComplete="off" className="h-11 text-base" />
                )}
              </FormField>

              <FormField
                id="description"
                label="Açıklama"
                required
                error={errors.description}
                aside={
                  <span className={cn(descriptionLength > 0 && descriptionLength < LISTING_DESCRIPTION_MIN && 'text-amber-700')}>
                    {descriptionLength}/{limits.maxDescriptionLength}
                  </span>
                }
                hint={`En az ${LISTING_DESCRIPTION_MIN} karakter. Ürünün durumu, varsa kusurları, teslim şekli…`}
              >
                {(a11y) => (
                  <Textarea
                    {...a11y}
                    {...register('description')}
                    maxLength={limits.maxDescriptionLength}
                    className="min-h-44 text-base leading-relaxed"
                  />
                )}
              </FormField>

              <PriceField register={register} price={values.price} currency={values.currency} error={errors.price} />

              {selected && fields.length > 0 && (
                <div id="ozellikler" className="scroll-mt-36 space-y-5 rounded-xl bg-muted/40 p-4 ring-1 ring-border sm:p-5">
                  <div>
                    <h3 className="font-semibold">Özellikler</h3>
                    <p className="text-sm text-muted-foreground">{selected.child.name} ilanlarına özel bilgiler.</p>
                  </div>
                  <AttributeFields fields={fields} control={control} register={register} errors={errors} />
                </div>
              )}
            </div>
          </Section>

          <Section
            id="fotograflar"
            step={3}
            title="Fotoğraflar"
            description="En az bir fotoğraf ekleyin. İlk fotoğraf kapak olur; aramada ve ana sayfada o görünür."
            done={ready.sections.fotograflar}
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
          {/* Telefonda gizli: alttaki çubukta önizleme düğmesi var, form kısa kalsın */}
          <ListingCardPreview
            className="hidden lg:block"
            values={values}
            categoryPath={categoryPath}
            cover={photos[0]}
            onOpenPreview={() => setPreviewOpen(true)}
          />
          <ReadinessCard
            items={ready.items}
            done={ready.done}
            busy={busy}
            onSubmit={onSubmit}
            onSave={onSave}
            onPreview={() => setPreviewOpen(true)}
            onJump={jumpTo}
          />
          <RulesNote />
        </aside>
      </div>

      <MobileActionBar busy={busy} onSubmit={onSubmit} onSave={onSave} onPreview={() => setPreviewOpen(true)} />

      <ListingPreview
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        values={values}
        fields={fields}
        categoryPath={categoryPath}
        photos={photos}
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
