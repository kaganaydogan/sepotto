import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate } from 'react-router'
import { useForm, useWatch, type Path } from 'react-hook-form'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangleIcon, InfoIcon, PauseCircleIcon } from 'lucide-react'
import {
  BRAND_MAX,
  LISTING_DESCRIPTION_MIN,
  LISTING_TITLE_MAX,
  LISTING_TITLE_MIN,
  STOCK_MAX,
  describeListingChanges,
  formatPrice,
  type CategoryFieldOption,
  type CategoryOption,
  type FieldErrors,
  type ListingContent,
  type ListingLimits,
  type MyListing,
  type OwnerTabStatus,
} from '@sepotto/shared'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { tabOf } from '@/features/my-listings/tabs'
import { refreshPublicListings } from '@/features/search/queries'
import { AttributeFields } from './attribute-fields'
import { CategoryPicker } from './category-picker'
import {
  LeaveDialog,
  ListingCardPreview,
  MobileActionBar,
  PriceField,
  PublishEditDialog,
  ReadinessCard,
  RulesNote,
  SaveState,
  Section,
  type Busy,
} from './editor-parts'
import { CityField, ConditionField, StepIndex, StockField } from './product-fields'
import { MODE_TEXT, editorModeOf, resultNoticeFor } from './editor-mode'
import { checkBeforeSubmit, findSubcategory, readiness, toFormValues, toPayload, type ListingFormValues } from './form-model'
import { ListingPreview } from './listing-preview'
import { PhotoManager, type PhotoActions, type PhotoItem } from './photo-manager'
import { listingApi, myListingKey } from './queries'

interface Props {
  formKey: string
  /** Yeni ilanda hazır gelen başlık (ana sayfadaki satış alanı) */
  startTitle?: string
  initial: MyListing | null
  categories: CategoryOption[]
  limits: ListingLimits
  /** İlanlarım'dan "Düzenle" ile açıldı (/ilanlarim/:id/duzenle): başarıda İlanlarım'a dönülür. */
  editRoute?: boolean
}

/**
 * İlan formu (İlan Ver, İlan Düzenle). Mod ilanın durumundan gelir (editor-mode.ts).
 *
 * Taslak / reddedilen / pasif ilan:
 * - "Taslak kaydet / Kaydet" ilk seferde sunucuda taslak açar (tek seferlik `createKey` ile) ve adres /ilan-ver/<id> olur.
 * - Fotoğraf eklemek için taslak gerekir; yoksa önce otomatik kaydedilir. Fotoğraf işlemleri hemen sunucuya yazılır.
 * - "Onaya gönder" önce formda denetler (eksikler alanların altına yazılır), sonra kaydeder ve gönderir.
 *
 * Yayındaki ilan (karar #6, #49): yazılar da fotoğraf kaldırma/sıralama da yalnız ekranda tutulur; yeni fotoğraf
 * "bekleyen fotoğraf" olarak yüklenir (kimse görmez). "Kaydet ve onaya gönder" hepsini tek istekte kaydeder,
 * ilan yeniden onaya gider. Vazgeçilirse ilan olduğu gibi yayında kalır.
 *
 * Her modda: kaydedilmemiş değişiklik varken sayfadan ayrılmak istenirse uyarı penceresi çıkar.
 */
export function ListingEditor({ formKey, startTitle = '', initial, categories, limits, editRoute = false }: Props) {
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
  const [confirmOpen, setConfirmOpen] = useState(false)
  /** Süren fotoğraf yüklemesi sayısı: yükleme bitmeden gönderilirse fotoğraf ilana girmez */
  const uploadingRef = useRef(0)
  const allowLeave = useRef(false)

  const mode = editorModeOf(listing)
  const text = MODE_TEXT[mode]
  // Yayındaki ilanın düzenlemesi mi? Form açıldığı andaki duruma göre: kayıt bitene kadar değişmez.
  const [published] = useState(() => initial?.status === 'PUBLISHED')
  /** Yayındaki ilanın ekrandaki fotoğrafları (kaydedilene kadar ilana yazılmaz) */
  const [editPhotos, setEditPhotos] = useState<PhotoItem[]>(() => initial?.photos ?? [])
  /** Önceki yarım kalmış düzenlemenin bekleyen fotoğrafları temizlenene kadar yükleme beklesin */
  const [stagingReady, setStagingReady] = useState(!published)

  const form = useForm<ListingFormValues>({ defaultValues: toFormValues(initial, categories) })
  const { register, control, setValue, setError, clearErrors, getValues, reset, setFocus, formState } = form
  const { errors, isDirty } = formState
  // Formun güncel değerleri (önizleme, sayaçlar, hazırlık listesi her tuşta güncellenir)
  const values = useWatch({ control }) as ListingFormValues
  const selected = findSubcategory(categories, values.categoryId)
  const fields = selected?.child.fields ?? []
  /** Kayıtlı kategori pasife alınmışsa null (onaya gönderilemez) */
  const submitFields = values.categoryId && !selected ? null : fields
  const photos: PhotoItem[] = published ? editPhotos : (listing?.photos ?? [])
  const ready = readiness(values, submitFields, photos.length, limits, published)

  // Yayındaki ilanda "değişiklik var mı" yazıp silmeye göre değil, gerçek farka göre: moderatörün göreceği liste
  const changeLabels =
    published && initial
      ? describeListingChanges(
          contentOf(initial),
          formContent(values, fields, photos),
          fields.map((f) => f.key),
        )
      : []
  const dirty = published ? changeLabels.length > 0 : isDirty

  // ── Kaydedilmemiş değişiklik uyarısı ──
  const dirtyRef = useRef(dirty)
  useEffect(() => {
    dirtyRef.current = dirty
  }, [dirty])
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

  // Ana sayfadaki satış alanından gelen başlık: bir kez forma yazılır ve adresten silinir (form yeniden kurulmaz; menüden
  // yeniden açılan formda ya da başka kullanıcıda kalmaz)
  useEffect(() => {
    if (!startTitle) return
    setValue('title', startTitle, { shouldDirty: true })
    void navigate('/ilan-ver', { replace: true, state: { formKey } })
  }, [startTitle, formKey, navigate, setValue])

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [])

  // Yayındaki ilan: daha önce yarım bırakılmış düzenlemenin (sekme kapatıldı vb.) bekleyen fotoğraflarını temizle
  // Tek istek: geliştirme modunda efekt iki kez çalışsa da aynı istek beklenir (geç kalan ikinci bir temizlik,
  // kullanıcının yeni yüklediği fotoğrafı silmesin)
  const initialId = initial?.id
  const discardRef = useRef<Promise<unknown> | null>(null)
  useEffect(() => {
    if (!published || !initialId) return
    let alive = true
    // temizlenemese de düzenleme sürer; sunucu kayıtta zaten temizler
    discardRef.current ??= listingApi.discardStagedPhotos(initialId).catch(() => undefined)
    void discardRef.current.finally(() => alive && setStagingReady(true))
    return () => {
      alive = false
    }
  }, [published, initialId])

  function applyServer(saved: MyListing) {
    setListing(saved)
    queryClient.setQueryData(myListingKey(saved.id), saved)
  }

  /**
   * Başarıyla bitti: İlanlarım'da ilanın yeni durumunun sekmesine dön. Sonuç orada, kullanıcı kapatana
   * kadar duran bir şeritte yazar (köşedeki kısa bildirim kaçırılabiliyordu).
   */
  function finish(saved: MyListing, sent: boolean) {
    allowLeave.current = true
    void queryClient.invalidateQueries({ queryKey: ['my-listings', 'list'] })
    refreshPublicListings(queryClient)
    const slug = tabOf(saved.status as OwnerTabStatus).slug
    navigate(slug ? `/ilanlarim?durum=${slug}` : '/ilanlarim', { state: { notice: resultNoticeFor(mode, saved, sent) } })
  }

  /** Eksik maddeye git: bölüme kaydır, alanı varsa odakla. */
  function jumpTo(target: string) {
    const el = document.getElementById(target)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (target === 'title' || target === 'description' || target === 'price' || target === 'stock' || target === 'city') setFocus(target)
    if (target === 'condition') el?.querySelector<HTMLElement>('[role=radio][tabindex="0"]')?.focus({ preventScroll: true })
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
    } else if (e instanceof ApiRequestError && e.code === 'NO_CHANGES') {
      toast.info(e.message)
    } else if (e instanceof ApiRequestError && (e.code === 'LISTING_CHANGED' || e.code === 'PHOTOS_CHANGED')) {
      // Başka sekmede / yönetimde değişti: eski hâlin üstüne yazılmadı. Yazılanlar kaybolmasın diye sayfa açık kalır.
      setFormError(`${e.message} Yazdıklarınızı kaybetmemek için önce bir yere not alın.`)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } else if (e instanceof ApiRequestError && e.code === 'LISTING_STATE_CONFLICT' && listing) {
      // Başka sekmede gönderilmiş, yönetimce kaldırılmış vb.: güncel durumu göster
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
      setSavedAt(new Date(saved.updatedAt))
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
      const saved = await persist()
      if (!saved) return
      if (editRoute && saved.status !== 'DRAFT') finish(saved, false)
      else toast.success(mode === 'new' || mode === 'draft' ? 'Taslak kaydedildi' : 'Değişiklikler kaydedildi')
    })

  /** Onaya göndermeden önce formdaki kontrol (sunucu aynısını yeniden yapar). Eksik yoksa true. */
  function checkComplete(): boolean {
    clearErrors()
    setPhotoError(null)
    const problems = checkBeforeSubmit(getValues(), submitFields, photos.length, limits, published)
    if (Object.keys(problems).length === 0) return true
    showErrors(problems)
    toast.error('Göndermeden önce eksik alanları tamamlayın')
    return false
  }

  const onSubmit = () => {
    if (uploadingRef.current > 0) {
      toast.info('Fotoğraflar yükleniyor. Yükleme bitince yeniden deneyin.')
      return
    }
    if (published) {
      // Yayındaki ilan: önce sonucu açıklayan pencere (ilan onaylanana kadar listelerden çıkar)
      if (busyRef.current) return
      setFormError(null)
      if (changeLabels.length === 0) {
        toast.info('Henüz bir değişiklik yapmadınız. İlan olduğu gibi yayında.')
        return
      }
      if (checkComplete()) setConfirmOpen(true)
      return
    }
    void locked('submit', async () => {
      if (!checkComplete()) return
      const saved = await persist()
      if (!saved) return
      try {
        const result = await listingApi.submit(saved.id)
        applyServer(result)
        if (editRoute) {
          finish(result, true)
          return
        }
        allowLeave.current = true // durum "Onay bekliyor" → sayfa durum ekranını gösterir
        window.scrollTo({ top: 0 })
        toast.success(text.success)
      } catch (e) {
        handleError(e)
      }
    })
  }

  const onConfirmPublishedEdit = () =>
    void locked('submit', async () => {
      if (!initial) return
      const { payload } = toPayload(getValues(), fields)
      try {
        const saved = await listingApi.editPublished(initial.id, {
          ...payload,
          version: initial.updatedAt,
          photoOrder: photos.map((p) => p.id),
        })
        queryClient.setQueryData(myListingKey(saved.id), saved)
        setConfirmOpen(false)
        finish(saved, true)
      } catch (e) {
        setConfirmOpen(false)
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

  // Fotoğraf işlemleri: taslak/reddedilen/pasif ilanda hemen sunucuya; yayındaki ilanda ekranda (kayıtta uygulanır)
  const photoActions: PhotoActions =
    published && initial
      ? {
          ensureListingId: async () => initial.id,
          upload: async (id, file) => {
            const photo = await listingApi.addStagedPhoto(id, file)
            setEditPhotos((ps) => [...ps, { ...photo, isNew: true }])
          },
          remove: async (photoId) => {
            const photo = editPhotos.find((p) => p.id === photoId)
            // Yeni eklenen fotoğraf sunucuda da hemen silinir; ilanın kendi fotoğrafı kayıtta kaldırılır
            if (photo?.isNew) await listingApi.discardStagedPhoto(initial.id, photoId)
            setEditPhotos((ps) => ps.filter((p) => p.id !== photoId))
          },
          reorder: async (order) => {
            setEditPhotos((ps) => order.flatMap((id) => ps.filter((p) => p.id === id)))
          },
        }
      : {
          ensureListingId,
          upload: async (id, file) => applyServer(await listingApi.addPhoto(id, file)),
          remove: async (photoId) => {
            if (listing) applyServer(await listingApi.removePhoto(listing.id, photoId))
          },
          reorder: async (order) => {
            if (listing) applyServer(await listingApi.reorderPhotos(listing.id, { order }))
          },
        }

  const categoryPath = selected ? `${selected.root.name} › ${selected.child.name}` : null
  const titleLength = values.title.trim().length
  const descriptionLength = values.description.trim().length

  const steps = [
    { id: 'kategori', label: 'Kategori', done: ready.sections.kategori },
    { id: 'urun', label: 'Ürün', done: ready.sections.urun },
    { id: 'satis', label: 'Fiyat, stok ve şehir', done: ready.sections.satis },
    { id: 'fotograflar', label: 'Fotoğraflar', done: ready.sections.fotograflar },
  ]
  const stepStock = (delta: 1 | -1) => {
    const n = Math.min(STOCK_MAX, Math.max(1, (Number(getValues('stock')) || 0) + delta))
    setValue('stock', String(n), { shouldDirty: true })
  }

  return (
    // Ana sayfanın dili (karar #67): düz bölümler, ince çizgiler, büyük başlık; ürün bilgisi düzeni 4 adım (karar #69)
    <div className="mx-auto max-w-[78rem]">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 pt-2">
        <div>
          <nav aria-label="Konum" className="text-sm text-muted-foreground">
            <Link to="/" className="hover:text-foreground hover:underline">
              Ana sayfa
            </Link>
            <span aria-hidden> › </span>
            {editRoute ? (
              <>
                <Link to="/ilanlarim" className="hover:text-foreground hover:underline">
                  İlanlarım
                </Link>
                <span aria-hidden> › </span>
                <span>{text.title}</span>
              </>
            ) : (
              <span>İlan Ver</span>
            )}
          </nav>
          <h1 className="mt-2 text-[2rem] leading-[1.06] font-semibold tracking-[-0.03em] sm:text-[2.6rem]">{text.title}</h1>
          <p className="mt-2.5 max-w-[56ch] text-muted-foreground">
            {listing && <span className="font-medium text-foreground">İlan no {listing.number} · </span>}
            {text.intro}
          </p>
        </div>
        <SaveState
          dirty={dirty}
          savedAt={listing && !published ? savedAt : null}
          saving={busy === 'save'}
          savedLabel={text.saved}
          published={published}
        />
      </header>

      <div className="mt-6">
        <ModeNotice mode={mode} listing={listing} />
      </div>

      <div className="mt-4">
        <StepIndex steps={steps} />
      </div>

      <div className="grid grid-cols-1 items-start gap-x-16 lg:grid-cols-[minmax(0,1fr)_20rem] xl:gap-x-20">
        <form noValidate onSubmit={(e) => e.preventDefault()}>
          {formError && (
            <div className="pt-6">
              <FormNotice notice={{ tone: 'error', message: formError }} />
            </div>
          )}

          <Section id="kategori" step={1} total={4} title="Kategori" done={ready.sections.kategori}>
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
              <p role="alert" className="mt-3 text-sm font-medium text-destructive-strong">
                {errors.categoryId.message}
              </p>
            )}
          </Section>

          <Section
            id="urun"
            step={2}
            total={4}
            title="Ürün"
            description="Alıcının ilk okuyacağı bilgiler. Açık ve dürüst yazın; isteğe bağlı olanlar belirtilmiştir."
            done={ready.sections.urun}
          >
            <div className="space-y-7">
              <FormField
                id="title"
                label="İlan başlığı"
                error={errors.title}
                aside={`${titleLength}/${LISTING_TITLE_MAX}`}
                hint={`Marka, model ve en önemli özellik. En az ${LISTING_TITLE_MIN} karakter.`}
              >
                {(a11y) => (
                  <Input {...a11y} {...register('title')} maxLength={LISTING_TITLE_MAX} autoComplete="off" placeholder="Örn. iPhone 13, 128 GB, kutulu ve faturalı" className="h-12 text-base" />
                )}
              </FormField>

              <ConditionField
                value={values.condition}
                error={errors.condition?.message}
                onChange={(c) => {
                  setValue('condition', c, { shouldDirty: true })
                  clearErrors('condition')
                }}
              />

              <FormField id="brand" label="Marka" error={errors.brand} aside="İsteğe bağlı" hint="Markasız ya da el yapımı üründe boş bırakın.">
                {(a11y) => (
                  <Input {...a11y} {...register('brand')} maxLength={BRAND_MAX} autoComplete="off" placeholder="Örn. Apple, Arçelik, IKEA" className="h-12 text-base" />
                )}
              </FormField>

              {selected && fields.length > 0 && (
                <div id="ozellikler" className="scroll-mt-40 space-y-6">
                  <AttributeFields fields={fields} control={control} register={register} errors={errors} />
                </div>
              )}

              <FormField
                id="description"
                label="Açıklama"
                error={errors.description}
                aside={
                  <span className={cn(descriptionLength > 0 && descriptionLength < LISTING_DESCRIPTION_MIN && 'text-warning-strong')}>
                    {descriptionLength}/{limits.maxDescriptionLength}
                  </span>
                }
                hint={`En az ${LISTING_DESCRIPTION_MIN} karakter. Kusurları yazmak iadeyi ve şikâyeti önler.`}
              >
                {(a11y) => (
                  <Textarea
                    {...a11y}
                    {...register('description')}
                    maxLength={limits.maxDescriptionLength}
                    placeholder="Ne zaman alındı, ne kadar kullanıldı, kutusu ve faturası var mı, varsa kusurları…"
                    className="min-h-40 text-base leading-relaxed"
                  />
                )}
              </FormField>
            </div>
          </Section>

          <Section
            id="satis"
            step={3}
            total={4}
            title="Fiyat, stok ve şehir"
            description={
              published
                ? 'Sepette ve siparişte kullanılan bilgiler. Stok bu düzenlemede değişmez; İlanlarım\'dan, onaya gerek kalmadan değiştirilir.'
                : "Sepette ve siparişte kullanılan bilgiler. Stoğu sonra İlanlarım'dan, yeniden onaya gerek kalmadan değiştirebilirsiniz."
            }
            done={ready.sections.satis}
          >
            <div className="space-y-7">
              {initial && initial.currency !== 'TRY' && initial.price !== null && (
                <p role="note" className="rounded-md bg-warning-soft px-4 py-3 text-sm text-warning-strong ring-1 ring-warning/20">
                  Bu ilanın fiyatı {formatPrice(initial.price, initial.currency)} olarak verilmişti. Sitede artık yalnız Türk lirası
                  kullanılıyor; fiyatı TL olarak yeniden girin.
                </p>
              )}
              <div className={cn('grid grid-cols-1 gap-x-5 gap-y-7', !published && 'min-[22rem]:grid-cols-[minmax(0,1fr)_9.5rem] sm:grid-cols-[minmax(0,1fr)_12.5rem]')}>
                <PriceField register={register} price={values.price} error={errors.price} />
                {!published && <StockField register={register} value={values.stock} error={errors.stock} onStep={stepStock} />}
              </div>
              <CityField register={register} error={errors.city} />
            </div>
          </Section>

          <Section
            id="fotograflar"
            step={4}
            total={4}
            title="Fotoğraflar"
            description={`İlk fotoğraf kapak olur; aramada ve ana sayfada o görünür. En az 1, en fazla ${limits.maxPhotos} fotoğraf.`}
            done={ready.sections.fotograflar}
          >
            <PhotoManager
              photos={photos}
              limits={limits}
              actions={{
                ...photoActions,
                // Fotoğraf değişince "en az bir fotoğraf" hatası kalksın
                upload: async (id, file) => {
                  uploadingRef.current++
                  try {
                    await photoActions.upload(id, file)
                    setPhotoError(null)
                  } finally {
                    uploadingRef.current--
                  }
                },
              }}
              error={photoError}
              disabled={busy !== null || !stagingReady}
              note={
                published && (
                  <p className="flex gap-1.5 text-xs text-muted-foreground">
                    <InfoIcon className="mt-px size-3.5 shrink-0" aria-hidden />
                    Fotoğraf değişiklikleri "{text.submit}" ile birlikte uygulanır; o zamana kadar ilan eski fotoğraflarıyla
                    yayında kalır.
                  </p>
                )
              }
            />
          </Section>
        </form>

        <aside aria-label="İlanın önizlemesi ve gönderme" className="space-y-6 border-t pt-9 lg:sticky lg:top-16 lg:border-t-0 lg:pt-9">
          <ListingCardPreview
            className="max-w-60 lg:max-w-none"
            values={values}
            categoryPath={categoryPath}
            cover={photos[0]}
            onOpenPreview={() => setPreviewOpen(true)}
          />
          <ReadinessCard
            items={ready.items}
            done={ready.done}
            steps={steps}
            busy={busy}
            submitLabel={text.submit}
            saveLabel={text.save}
            note={published ? (changeLabels.length > 0 ? `Değişenler: ${changeLabels.join(', ')}` : 'Henüz değişiklik yapmadınız.') : undefined}
            onSubmit={onSubmit}
            onSave={onSave}
            onPreview={() => setPreviewOpen(true)}
            onJump={jumpTo}
          />
          <RulesNote />
        </aside>
      </div>

      <MobileActionBar
        busy={busy}
        submitLabel={text.submitShort}
        saveLabel={text.save}
        onSubmit={onSubmit}
        onSave={onSave}
        onPreview={() => setPreviewOpen(true)}
      />

      <ListingPreview
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        values={values}
        fields={fields}
        categoryPath={categoryPath}
        photos={photos}
        listingNumber={listing?.number ?? null}
      />

      <PublishEditDialog
        open={confirmOpen}
        changes={changeLabels}
        busy={busy === 'submit'}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={onConfirmPublishedEdit}
      />

      <LeaveDialog
        open={blocker.state === 'blocked'}
        saving={busy === 'save'}
        published={published}
        saveAndLeaveLabel={text.saveAndLeave}
        onStay={() => blocker.reset?.()}
        onLeave={() => {
          // Yayındaki ilan: yüklenen bekleyen fotoğraflar da atılsın (ilan zaten değişmedi)
          if (published && initial) void listingApi.discardStagedPhotos(initial.id).catch(() => undefined)
          blocker.proceed?.()
        }}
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

/** Formun üstündeki durum notu: neden buradasınız, kaydedince ne olacak. */
function ModeNotice({ mode, listing }: { mode: ReturnType<typeof editorModeOf>; listing: MyListing | null }) {
  if (mode === 'rejected' && listing) {
    return (
      <div className="mb-6 flex gap-3 rounded-2xl bg-destructive/[0.06] p-4 text-sm ring-1 ring-destructive/20" role="status">
        <AlertTriangleIcon className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
        <div>
          <p className="font-semibold text-destructive">Bu ilan moderatör tarafından reddedildi</p>
          {listing.statusReason && <p className="mt-1">Gerekçe: {listing.statusReason}</p>}
          <p className="mt-1 text-muted-foreground">Gerekli düzeltmeleri yapıp yeniden onaya gönderebilirsiniz.</p>
        </div>
      </div>
    )
  }
  if (mode === 'published') {
    return (
      <div className="mb-6 flex gap-3 rounded-2xl bg-primary/[0.05] p-4 text-sm ring-1 ring-primary/15" role="status">
        <InfoIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div>
          <p className="font-semibold">Bu ilan şu an yayında</p>
          <p className="mt-1 text-muted-foreground">
            Kaydedene kadar ilan olduğu gibi yayında kalır. Kaydettiğinizde ilan yeniden moderatör onayına gider ve
            onaylanana kadar listelerde görünmez. Vazgeçerseniz hiçbir şey değişmez.
          </p>
        </div>
      </div>
    )
  }
  if (mode === 'inactive') {
    return (
      <div className="mb-6 flex gap-3 rounded-2xl bg-muted/60 p-4 text-sm ring-1 ring-border" role="status">
        <PauseCircleIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div>
          <p className="font-semibold">Bu ilan pasif</p>
          <p className="mt-1 text-muted-foreground">
            Pasif ilanı kimse görmez. Değişiklikleri kaydedebilir, hazır olunca yeniden yayına gönderebilirsiniz; ilan
            yeniden moderatör onayından geçer.
          </p>
        </div>
      </div>
    )
  }
  return null
}

/** Sunucudaki (yayındaki) hâl → karşılaştırma */
function contentOf(l: MyListing): ListingContent {
  return {
    categoryId: l.category?.id ?? null,
    title: l.title,
    description: l.description,
    price: l.price,
    currency: l.currency,
    condition: l.condition,
    brand: l.brand,
    city: l.city,
    attributes: l.attributes,
    photoIds: l.photos.map((p) => p.id),
  }
}

/** Formdaki hâl → karşılaştırma (sunucuya gidecek değerlerle aynı dönüşüm) */
function formContent(values: ListingFormValues, fields: readonly CategoryFieldOption[], photos: PhotoItem[]): ListingContent {
  const { payload } = toPayload(values, fields)
  return { ...payload, photoIds: photos.map((p) => p.id) }
}
