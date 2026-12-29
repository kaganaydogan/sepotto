import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useBlocker, useLocation, useNavigate, useSearchParams } from 'react-router'
import { useForm, useWatch, type Path } from 'react-hook-form'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertCircleIcon, AlertTriangleIcon, InfoIcon, PauseCircleIcon } from 'lucide-react'
import {
  BRAND_MAX,
  EDIT_SESSION_KEEPALIVE_MINUTES,
  ITEM_CONDITION_LABELS,
  LISTING_DESCRIPTION_MIN,
  LISTING_PRICE_MIN,
  LISTING_TITLE_MAX,
  LISTING_TITLE_MIN,
  STAGED_PHOTO_ABANDONED_HOURS,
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
  type UpdateListingInput,
} from '@sepotto/shared'
import { FormNotice } from '@/components/form-notice'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { tabOf } from '@/features/my-listings/tabs'
import { refreshPublicListings } from '@/features/search/queries'
import { AttributeFields } from './attribute-fields'
import { CategoryStep } from './category-step'
import { CityField, ConditionField, FloatField, InvoiceWarrantyFields, Panel, PriceField, PriceHintNote, ShippingField, StockField } from './detail-fields'
import { EditorBar } from './editor-bar'
import { FLOAT_INPUT } from './field-styles'
import { LeaveDialog, PublishEditDialog, type Busy } from './editor-parts'
import { EditorBand, type Heading } from './editor-shell'
import { MODE_TEXT, editorModeOf, resultNoticeFor, saveStatusText, type EditorMode } from './editor-mode'
import { checkBeforeSubmit, contactWarnings, findSubcategory, parsePrice, readiness, toFormValues, toPayload, type ListingFormValues } from './form-model'
import { PreviewStep } from './listing-preview'
import { LiveCard, type CardContent } from './live-card'
import { PhotoManager, type PhotoActions, type PhotoItem } from './photo-manager'
import { listingApi, myListingKey } from './queries'

interface Props {
  formKey: string
  /** Yeni ilanda hazır gelen ürün adı (ana sayfadaki satış alanı): başlığa ve kategori aramasına yazılır */
  startTitle?: string
  initial: MyListing | null
  categories: CategoryOption[]
  limits: ListingLimits
  /** İlanlarım'dan "Düzenle" ile açıldı (/ilanlarim/:id/duzenle): başarıda İlanlarım'a dönülür. */
  editRoute?: boolean
}

type Step = 1 | 2 | 3

/**
 * Kendiliğinden kayıt: sunucuda kaydı olan taslak / reddedilen / pasif ilanda, yazmayı bıraktıktan bu kadar sonra
 * değişiklikler sessizce kaydedilir. Yeni ilan ilk kez elle kaydedilene (ya da fotoğraf eklenene) kadar sunucuda boş
 * taslak açılmaz; yayındaki ilanda kaydetmek onaya göndermek demektir, orada yapılmaz. Tarayıcıya hiçbir şey yazılmaz
 * (ortak bilgisayar: GELISTIRME-KURALLARI.md › Önbellek).
 */
const AUTOSAVE_MS = 4000

/**
 * İlan formu (İlan Ver, İlan Düzenle). Mod ilanın durumundan gelir (editor-mode.ts).
 * Yeni tasarım: üç adım (1 Kategori, 2 İlan detayları, 3 Önizleme ve onay). Adım adreste durur (`?adim=2`):
 * tarayıcının geri tuşu önceki adıma döner, sayfa yenilenince aynı adım açılır. Sağda canlı ilan kartı.
 *
 * Taslak / reddedilen / pasif ilan:
 * - "Taslak kaydet / Kaydet" ilk seferde sunucuda taslak açar (tek seferlik `createKey` ile) ve adres /ilan-ver/<id> olur.
 * - Fotoğraf eklemek için taslak gerekir; yoksa önce otomatik kaydedilir. Fotoğraf işlemleri hemen sunucuya yazılır.
 * - "Önizle" eksikleri denetler (eksikler alanların altına ve üstteki özete yazılır); "Onaya gönder" kaydedip gönderir.
 *
 * Yayındaki ilan (karar #6, #49): yazılar da fotoğraf kaldırma/sıralama da yalnız ekranda tutulur; yeni fotoğraf
 * "bekleyen fotoğraf" olarak yüklenir (kimse görmez). "Kaydet ve onaya gönder" hepsini tek istekte kaydeder,
 * ilan yeniden onaya gider. Vazgeçilirse ilan olduğu gibi yayında kalır.
 *
 * Her modda: kaydedilmemiş değişiklik varken sayfadan ayrılmak istenirse uyarı penceresi çıkar.
 */
export function ListingEditor({ formKey, startTitle = '', initial, categories, limits, editRoute = false }: Props) {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [listing, setListing] = useState<MyListing | null>(initial)
  // Formun tek seferlik anahtarı: çift tıklama veya yeniden denemede ikinci taslak açılmaz (sunucu da denetler)
  const [createKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState<Busy>(null)
  const busyRef = useRef(false)
  /** Süren kendiliğinden kayıt: elle kaydet/gönder önce onun bitmesini bekler (iki kayıt aynı anda gitmez) */
  const autoSaveRef = useRef<Promise<unknown> | null>(null)
  const [autoSaving, setAutoSaving] = useState(false)
  /** Kendiliğinden kayıt zamanı geldiğinde başka işlem sürüyorsa artar: zamanlayıcı yeniden kurulur (kayıt unutulmasın) */
  const [autoRetry, setAutoRetry] = useState(0)
  const [savedAt, setSavedAt] = useState<Date | null>(() => (initial ? new Date(initial.updatedAt) : null))
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  /** "Önizle"ye basıldı ve eksik vardı: formun üstünde eksikler özeti görünür */
  const [tried, setTried] = useState(false)
  /** Süren fotoğraf yüklemesi sayısı: yükleme bitmeden gönderilirse fotoğraf ilana girmez */
  const uploadingRef = useRef(0)
  const allowLeave = useRef(false)
  /** Sunucudaki son bilinen stok: form stoğu ondan farklıysa kullanıcı değiştirmiştir, ancak o zaman gönderilir */
  const stockBase = useRef<number | null>(initial?.stock ?? null)
  /**
   * Formun bildiği İÇERİK sürümü (`contentVersion`, iyimser eşzamanlılık denetimi, karar #73). Taslak kaydı bununla gider: ilan
   * başka sekmede / cihazda kaydedildiyse sunucu kaydetmez (409), yazılanlar burada kalır. YALNIZ bu formun kendi içerik kaydının
   * yanıtıyla ilerler: fotoğraf işleminin yanıtı başka sekmenin kaydettiği içeriği de taşıyabilir, ondan sürüm alınsaydı eski form
   * yeni sürümle kaydedilip o içeriği ezerdi. Fotoğraf işlemleri sunucuda da sürümü değiştirmez (kayıtla aynı anda gidebilirler).
   */
  const contentVersionRef = useRef<number | null>(initial?.contentVersion ?? null)
  /** Ekrandaki ilanın `updatedAt`'i: aynı anda süren iki isteğin eski olanı sonra dönerse ekran (fotoğraflar) geri gitmesin */
  const shownAtRef = useRef<string | null>(initial?.updatedAt ?? null)
  /**
   * Süren fotoğraf işlemleri (ekle, kaldır, sırala). Taslak kaydıyla aynı anda gidebilirler (içerik sürümünü değiştirmezler) ama
   * ONAYA GÖNDERME bunların bitmesini bekler: yoksa kullanıcının az önce sildiği fotoğrafla ya da eski sırayla ilan kuyruğa girerdi.
   */
  const photoOpsRef = useRef(new Set<Promise<unknown>>())
  const trackPhotoOp = <T,>(request: Promise<T>): Promise<T> => {
    photoOpsRef.current.add(request)
    void request.catch(() => undefined).finally(() => photoOpsRef.current.delete(request))
    return request
  }
  const photoOpsSettled = async () => {
    while (photoOpsRef.current.size > 0) await Promise.allSettled([...photoOpsRef.current])
  }
  /** Bu ekranın şu an sildirdiği yeni fotoğraflar: "buradayım" yanıtında yoklar ama kendisi siliyor, kayıp sayılmaz */
  const discardingRef = useRef(new Set<string>())
  const [asideRef, asideTop] = useStickyAside()
  /**
   * Başka yerde değişti uyarısı çıktı: kendiliğinden kayıt durur (her tuşta aynı 409 alınmasın). Elle kayıt da aynı sürümle
   * gideceği için yine 409 alır; uyarı yazılanları not edip sayfayı yenilemeyi söyler.
   */
  const conflictRef = useRef(false)
  // Ana sayfadaki satış kutusundan gelen ürün adı kategori aramasına da yazılır (bir kez)
  const [startQuery] = useState(startTitle)

  const mode = editorModeOf(listing)
  const text = MODE_TEXT[mode]
  // Yayındaki ilanın düzenlemesi mi? Form açıldığı andaki duruma göre: kayıt bitene kadar değişmez.
  const [published] = useState(() => initial?.status === 'PUBLISHED')
  /** Yayındaki ilanın ekrandaki fotoğrafları (kaydedilene kadar ilana yazılmaz) */
  const [editPhotos, setEditPhotos] = useState<PhotoItem[]>(() => initial?.photos ?? [])
  const editPhotosRef = useRef(editPhotos)
  useEffect(() => {
    editPhotosRef.current = editPhotos
  }, [editPhotos])
  /**
   * Bu düzenleme ekranının oturumu: bekleyen fotoğraflar buna bağlanır. Aynı ilan başka sekmede
   * de düzenleniyorsa iki sekme birbirinin fotoğrafını silemez; kayıt yalnız bu oturumun fotoğraflarını ilana taşır.
   */
  const [editSession] = useState(() => crypto.randomUUID())
  /** Bırakılmış eski düzenlemelerin bekleyen fotoğrafları temizlenene kadar yükleme beklesin (disk sınırı dolu kalmasın) */
  const [stagingReady, setStagingReady] = useState(!published)

  const form = useForm<ListingFormValues>({ defaultValues: toFormValues(initial, categories) })
  const { register, control, setValue, setError, clearErrors, getValues, reset, setFocus, formState } = form
  const { errors, isDirty } = formState
  // Formun güncel değerleri (canlı kart, sayaçlar, hazırlık her tuşta güncellenir)
  const values = useWatch({ control }) as ListingFormValues
  const selected = findSubcategory(categories, values.categoryId)
  const fields = selected?.child.fields ?? []
  /** Kayıtlı kategori pasife alınmışsa null (onaya gönderilemez) */
  const submitFields = values.categoryId && !selected ? null : fields
  const photos: PhotoItem[] = published ? editPhotos : (listing?.photos ?? [])
  const ready = readiness(values, submitFields, photos.length, limits, published)
  const contacts = contactWarnings(values, fields)
  const warningFor = (id: string) => {
    const c = contacts.find((x) => x.target === id)
    return c && `${c.what[0].toUpperCase()}${c.what.slice(1)} yazmayın.`
  }

  // ── Adım: adreste (?adim=). Kategori seçilmeden 2. ve 3. adım açılmaz. ──
  // Adreste adım yoksa: kategorisi seçili kayıtlı ilan 2. adımdan, yeni ilan 1. adımdan açılır (açılıştaki duruma göre;
  // kategori seçilince kendiliğinden geçilmez, "Devam et" beklenir)
  const [firstStep] = useState<Step>(() => (findSubcategory(categories, initial?.category?.id ?? null) ? 2 : 1))
  const requested = Number(params.get('adim'))
  const step: Step = !selected ? 1 : requested === 1 || requested === 2 || requested === 3 ? requested : firstStep
  function goStep(n: Step, replace = false) {
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        next.set('adim', String(n))
        return next
      },
      // formKey taşınmazsa adres değişince form yeniden kurulur ve yazılanlar kaybolur (create-listing-page.tsx)
      { replace, state: { ...(location.state as object | null), formKey } },
    )
  }
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [step])

  // Yayındaki ilanda "değişiklik var mı" yazıp silmeye göre değil, gerçek farka göre: moderatörün göreceği liste
  const changeLabels =
    published && initial
      ? describeListingChanges(
          contentOf(initial),
          formContent(values, fields, photos),
          fields.map((f) => f.key),
        )
      : []
  // Kayıtlı ilanda "değişiklik var mı" sunucuya gidecek içeriğe göre (yazarken sondaki boşluk ya da "6400" ↔ "6.400"
  // gibi biçim farkı değişiklik sayılmaz; kendiliğinden kayıt da aynı içeriği yeniden göndermez)
  const payloadKey = JSON.stringify(toPayload(values, fields).payload)
  const [savedKey, setSavedKey] = useState<string | null>(() =>
    initial ? JSON.stringify(toPayload(toFormValues(initial, categories), findSubcategory(categories, initial.category?.id ?? null)?.child.fields ?? []).payload) : null,
  )
  const dirty = published ? changeLabels.length > 0 : listing ? isDirty && payloadKey !== savedKey : isDirty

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

  // Yayındaki ilan: daha önce BIRAKILMIŞ düzenlemelerin (sekme kapatıldı vb., sunucuda 24 saatten eski) bekleyen
  // fotoğraflarını temizle. Açık duran başka sekmenin ve bu ekranın fotoğrafları silinmez (sunucu oturuma bakar).
  // Tek istek: geliştirme modunda efekt iki kez çalışsa da aynı istek beklenir
  const initialId = initial?.id
  const discardRef = useRef<Promise<unknown> | null>(null)
  useEffect(() => {
    if (!published || !initialId) return
    let alive = true
    // temizlenemese de düzenleme sürer; sunucu kayıtta zaten temizler
    discardRef.current ??= listingApi.discardAbandonedStagedPhotos(initialId).catch(() => undefined)
    void discardRef.current.finally(() => alive && setStagingReady(true))
    return () => {
      alive = false
    }
  }, [published, initialId])

  // Bu ekranın bekleyen fotoğrafları ekranla birlikte gider: başka sayfaya geçince, sekme kapanınca ya da sayfa yenilenince
  // (yeni açılan ekran onları göstermez; diskte ve fotoğraf sınırında boşuna yer tutmasınlar). Sayfa kapanırken normal
  // istek yarıda kesilebilir: `keepalive` ile gönderilir. Kayıttan sonra silinecek bir şey kalmamıştır, istek zararsızdır.
  useEffect(() => {
    if (!published || !initialId) return
    const url = `/api/v1/my/listings/${initialId}/edit-photos/${editSession}`
    const discardMine = () => void fetch(url, { method: 'DELETE', credentials: 'same-origin', keepalive: true }).catch(() => undefined)
    // Geri tuşuyla önbellekten (bfcache) dönülürse silinmiş fotoğraflar ekranda kalmasın
    const onShow = (e: PageTransitionEvent) => e.persisted && setEditPhotos((ps) => ps.filter((p) => !p.isNew))
    window.addEventListener('pagehide', discardMine)
    window.addEventListener('pageshow', onShow)
    return () => {
      window.removeEventListener('pagehide', discardMine)
      window.removeEventListener('pageshow', onShow)
      discardMine()
    }
  }, [published, initialId, editSession])

  /**
   * "Buradayım" bildirimi (yayındaki ilanın düzenlemesi, karar #73): bu oturumun bekleyen fotoğrafları bırakılmış sayılmasın. Yanıt,
   * sunucuda hâlâ duran bekleyen fotoğraflardır; ekran `STAGED_PHOTO_ABANDONED_HOURS` saatten uzun kapalı / uykuda kaldıysa yeni
   * eklenen fotoğraflar temizlenmiş olabilir: ekrandan çıkarılır ve kullanıcıya söylenir (kayıtta sessizce eksik kalmaz). Yalnız
   * istek GİDERKEN ekranda olan yeni fotoğraflara bakılır (o an süren yükleme yanlışlıkla "silinmiş" sayılmasın). Kaybolan
   * fotoğraf sayısını döner; sunucuya ulaşılamadı / yanıt okunamadıysa 'failed' (bu "kayıp yok" DEMEK DEĞİLDİR: arka plandaki
   * bildirim sessiz kalıp sonra yeniden dener, onaya göndermeden önceki denetim ise durur ve kullanıcıya yeniden denetir).
   */
  async function keepAlive(): Promise<number | 'failed'> {
    if (!published || !initial) return 0
    lastKeepAliveRef.current = Date.now()
    const known = editPhotosRef.current.filter((p) => p.isNew).map((p) => p.id)
    let present: Set<string>
    try {
      present = new Set((await listingApi.touchEditSession(initial.id, editSession)).photoIds)
    } catch {
      return 'failed'
    }
    const lost = new Set(
      known.filter((id) => !present.has(id) && !discardingRef.current.has(id) && editPhotosRef.current.some((p) => p.id === id)),
    )
    if (lost.size === 0) return 0
    setEditPhotos((ps) => ps.filter((p) => !lost.has(p.id)))
    setFormError(
      `Eklediğiniz ${lost.size} yeni fotoğraf, bu ekran ${STAGED_PHOTO_ABANDONED_HOURS} saatten uzun süre kapalı ya da uykuda kaldığı için kaldırıldı. Fotoğrafları yeniden ekleyip kaydedin.`,
    )
    window.scrollTo({ top: 0, behavior: 'smooth' })
    return lost.size
  }
  const lastKeepAliveRef = useRef(0)
  const keepAliveRef = useRef(keepAlive)
  useEffect(() => {
    keepAliveRef.current = keepAlive
  })
  // Düzenli aralıkla ve sekme yeniden görünür olunca / bağlantı gelince (bilgisayar uykudan dönünce ilk iş) bildir; sekmeler arası
  // gidip gelirken her seferinde istek atılmasın diye en fazla dakikada bir
  useEffect(() => {
    if (!published || !initialId) return
    const tick = () => {
      if (Date.now() - lastKeepAliveRef.current > 60_000) void keepAliveRef.current()
    }
    const onVisible = () => document.visibilityState === 'visible' && tick()
    const timer = setInterval(() => void keepAliveRef.current(), EDIT_SESSION_KEEPALIVE_MINUTES * 60_000)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', tick)
    }
  }, [published, initialId])

  /** Sunucunun döndürdüğü ilanı ekrana yazar (fotoğraflar, durum). İçerik sürümüne dokunmaz (yalnız `persist` ilerletir). */
  function applyServer(saved: MyListing) {
    const shown = shownAtRef.current
    // Aynı anda süren iki isteğin eski olanı sonra döndüyse ekran yeni hâlde kalır
    if (shown && Date.parse(saved.updatedAt) < Date.parse(shown)) return
    shownAtRef.current = saved.updatedAt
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

  /** Eksik maddeye git: gerekirse adımı değiştir, bölüme kaydır, alanı odakla ve kısaca titret. */
  function jumpTo(target: string) {
    if (target === 'kategori') {
      goStep(1)
      return
    }
    const go = () => {
      const el = document.getElementById(`${target}-alan`) ?? document.getElementById(target)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (target === 'title' || target === 'description' || target === 'price' || target === 'stock' || target === 'city') setFocus(target)
      if (target === 'brand' || target.startsWith('attr-')) document.getElementById(target)?.focus({ preventScroll: true })
      if (target === 'condition') el?.querySelector<HTMLElement>('[role=radio][tabindex="0"]')?.focus({ preventScroll: true })
      el?.classList.remove('lf-shake')
      void el?.offsetWidth
      el?.classList.add('lf-shake')
    }
    if (step !== 2) {
      goStep(2)
      setTimeout(go, 80)
    } else go()
  }

  /** Alan hatalarını yazar. Hata başka adımdaysa önce o adıma geçer (alanlar görünür olsun, odak gidebilsin). */
  function showErrors(fieldErrors: FieldErrors) {
    const target: Step = 'categoryId' in fieldErrors ? 1 : 2
    const write = () => {
      let first = true
      for (const [key, messages] of Object.entries(fieldErrors)) {
        if (key === 'photos') {
          setPhotoError(messages[0])
          if (first) jumpTo('fotograflar')
        } else {
          setError(key as Path<ListingFormValues>, { type: 'server', message: messages[0] }, { shouldFocus: first })
        }
        first = false
      }
    }
    if (step !== target) {
      goStep(target)
      setTimeout(write, 80)
    } else write()
  }

  function handleError(e: unknown) {
    if (e instanceof ApiRequestError && e.fieldErrors && Object.keys(e.fieldErrors).length > 0) {
      setTried(true)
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

  /**
   * Formu sunucuya kaydeder (ilk kayıtta taslak oluşturur). Hata olursa alanlara yazar ve null döner.
   * `silent` (kendiliğinden kayıt): ekrandaki hatalara, odağa ve yazılan metne dokunmaz; okunamayan alan varsa hiç
   * göndermez. Yalnız kullanıcının bilmesi gereken hatayı (oturum bitti, ilan başka yerde değişti) gösterir.
   */
  async function persist({ silent = false } = {}): Promise<MyListing | null> {
    if (!silent) {
      clearErrors()
      setPhotoError(null)
      setFormError(null)
    }
    const sent = getValues()
    const { payload, errors: parseErrors } = toPayload(sent, fields)
    if (Object.keys(parseErrors).length > 0) {
      if (!silent) showErrors(parseErrors)
      return null
    }
    // Stok yalnız kullanıcı değiştirdiyse gider: değiştirmediyse sunucudaki (belki İlanlarım'dan değiştirilmiş) stok korunur
    const stockChanged = payload.stock !== stockBase.current
    const body: Omit<UpdateListingInput, 'contentVersion'> = { ...payload }
    if (!stockChanged) delete body.stock
    try {
      const saved = listing
        ? await listingApi.save(listing.id, { ...body, contentVersion: contentVersionRef.current ?? listing.contentVersion })
        : await listingApi.create({ ...payload, createKey })
      // Bu formun kendi içerik kaydı: sunucu sürümü bir artırdı, sonraki kayıt onunla gider
      contentVersionRef.current = saved.contentVersion
      applyServer(saved)
      setFormError(null)
      setSavedAt(new Date(saved.updatedAt))
      stockBase.current = saved.stock
      // "Kaydedilmiş hâl" sunucunun stoğuyla: stok başka yerde değiştiyse ekran da ona eşitlenir (aşağıda)
      setSavedKey(JSON.stringify({ ...payload, stock: saved.stock }))
      // Kayıt sürerken yazmaya devam edildiyse yazılanlar korunur (yalnız "kaydedilmiş hâl" güncellenir). Kendiliğinden
      // kayıtta kullanıcı yazıyor olabilir: alanlar hiç değiştirilmez, ekrandaki hata yazıları da kalır.
      const typedDuringSave = JSON.stringify(getValues()) !== JSON.stringify(sent)
      reset(toFormValues(saved, categories), typedDuringSave || silent ? { keepValues: true, keepErrors: silent } : undefined)
      // Kullanıcı stoğa dokunmadıysa ekrandaki stok sunucununki olur (keepValues'ta eski değer kalırdı, yanlış görünürdü)
      if (!stockChanged && getValues('stock') === sent.stock && sent.stock !== String(saved.stock)) {
        setValue('stock', String(saved.stock), { shouldDirty: false })
      }
      if (!typedDuringSave) dirtyRef.current = false
      if (!listing) {
        // Adres /ilan-ver/<id> olsun (adım korunur): sayfa yenilenince taslak açılır. Form yeniden kurulmaz (aynı formKey).
        allowLeave.current = true
        navigate(`/ilan-ver/${saved.id}${window.location.search}`, { replace: true, state: { formKey } })
        setTimeout(() => (allowLeave.current = false), 0)
      }
      return saved
    } catch (e) {
      // Kendiliğinden kayıtta geçici hata (bağlantı, doğrulama) sessiz kalır: durum "kaydedilmemiş" görünür, elle kayıtta yazar
      const mustTell =
        e instanceof ApiRequestError && (e.status === 401 || ['LISTING_CHANGED', 'PHOTOS_CHANGED', 'LISTING_STATE_CONFLICT'].includes(e.code))
      // İlan başka sekmede değişti: bu formun hâli onun üstüne yazılmadı. Kendiliğinden kayıt durur, uyarı ekranda kalır.
      if (e instanceof ApiRequestError && e.code === 'LISTING_CHANGED') conflictRef.current = true
      if (!silent || mustTell) handleError(e)
      return null
    }
  }

  /** Aynı anda tek işlem: kaydet/gönder düğmeleri tıklanır tıklanmaz kilitlenir (çift tıklama). */
  async function locked(kind: Exclude<Busy, null>, work: () => Promise<void>) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(kind)
    try {
      // Kendiliğinden kayıt sürüyorsa bitmesini bekle (yoksa iki kayıt aynı anda gider, sonuncusu eskisinin üstüne yazabilir)
      await autoSaveRef.current
      await work()
    } finally {
      busyRef.current = false
      setBusy(null)
    }
  }

  // Kendiliğinden kayıt: kayıtlı (yayında olmayan) ilanda içerik değişince, yazma durduktan AUTOSAVE_MS sonra.
  // Elle bir işlem sürerken ya da fotoğraf yüklenirken beklenir; içerik değişmediyse istek gitmez.
  const autoSaveTarget = listing && !published && listing.status !== 'PENDING_REVIEW' ? listing.id : null
  const persistRef = useRef(persist)
  useEffect(() => {
    persistRef.current = persist
  })
  useEffect(() => {
    if (!autoSaveTarget || !dirty || conflictRef.current) return
    const timer = setTimeout(() => {
      // Elle kayıt / gönderme ya da fotoğraf yüklemesi sürüyor: atlanmaz, bir süre sonra yeniden denenir
      if (busyRef.current || autoSaveRef.current || uploadingRef.current > 0) {
        setAutoRetry((n) => n + 1)
        return
      }
      setAutoSaving(true)
      autoSaveRef.current = persistRef.current({ silent: true }).finally(() => {
        autoSaveRef.current = null
        setAutoSaving(false)
      })
    }, AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [autoSaveTarget, dirty, payloadKey, autoRetry])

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
    setTried(true)
    showErrors(problems)
    return false
  }

  /** 2. adım → 3. adım: önce eksikleri denetle; eksik varsa özet ve alan hataları görünür. */
  const onPreview = () => {
    if (uploadingRef.current > 0) {
      toast.info('Fotoğraflar yükleniyor. Yükleme bitince yeniden deneyin.')
      return
    }
    if (checkComplete()) {
      setTried(false)
      goStep(3)
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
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
      if (!checkComplete()) return
      // Önce bekleyen fotoğraflar hâlâ sunucuda mı (uzun süre açık / uykuda kalmış ekran). Üç sonuç: hepsi yerinde → pencere açılır;
      // kaybolan var → keepAlive söyledi, pencere açılmaz; DOĞRULANAMADI (bağlantı / sunucu) → pencere açılmaz, yeniden denenir
      void keepAlive().then((result) => {
        if (result === 0) {
          setConfirmOpen(true)
        } else if (result === 'failed') {
          setFormError('Yeni eklediğiniz fotoğrafların durumu doğrulanamadı (bağlantı ya da sunucu yanıt vermedi). Bağlantınızı kontrol edip yeniden deneyin.')
          toast.error('Fotoğraflar doğrulanamadı', { action: { label: 'Yeniden dene', onClick: () => onSubmit() } })
        }
      })
      return
    }
    void locked('submit', async () => {
      // Süren fotoğraf kaldırma / sıralama önce biter: gönderilen ilan ekrandaki fotoğraflarla aynı olsun
      await photoOpsSettled()
      if (!checkComplete()) return
      const saved = await persist()
      if (!saved) return
      try {
        const result = await listingApi.submit(saved.id)
        if (editRoute) {
          applyServer(result)
          finish(result, true)
          return
        }
        // Durum "Onay bekliyor" → sayfa tek ekranlık bitiş sahnesini gösterir (status-view.tsx)
        allowLeave.current = true
        void queryClient.invalidateQueries({ queryKey: ['my-listings', 'list'] })
        applyServer(result)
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
          editSession,
        })
        queryClient.setQueryData(myListingKey(saved.id), saved)
        setConfirmOpen(false)
        finish(saved, true)
      } catch (e) {
        setConfirmOpen(false)
        handleError(e)
        // Fotoğraf listesi tutmadı: yeni fotoğraflar temizlendiyse hangileri olduğu ekranda söylenir
        if (e instanceof ApiRequestError && e.code === 'PHOTOS_CHANGED') void keepAlive()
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
            const photo = await listingApi.addStagedPhoto(id, editSession, file)
            setEditPhotos((ps) => [...ps, { ...photo, isNew: true }])
          },
          remove: async (photoId) => {
            const photo = editPhotos.find((p) => p.id === photoId)
            // Yeni eklenen fotoğraf sunucuda da hemen silinir; ilanın kendi fotoğrafı kayıtta kaldırılır
            if (photo?.isNew) {
              discardingRef.current.add(photoId)
              try {
                await listingApi.discardStagedPhoto(initial.id, editSession, photoId)
              } finally {
                discardingRef.current.delete(photoId)
              }
            }
            setEditPhotos((ps) => ps.filter((p) => p.id !== photoId))
          },
          reorder: async (order) => {
            setEditPhotos((ps) => order.flatMap((id) => ps.filter((p) => p.id === id)))
          },
        }
      : {
          ensureListingId,
          // Fotoğraf işlemi içerik sürümünü değiştirmez: süren taslak kaydıyla aynı anda gidebilir
          upload: async (id, file) => applyServer(await trackPhotoOp(listingApi.addPhoto(id, file))),
          remove: async (photoId) => {
            if (listing) applyServer(await trackPhotoOp(listingApi.removePhoto(listing.id, photoId)))
          },
          reorder: async (order) => {
            if (listing) applyServer(await trackPhotoOp(listingApi.reorderPhotos(listing.id, { order })))
          },
        }

  const categoryPath = selected ? `${selected.root.name} › ${selected.child.name}` : null
  const titleLength = values.title.trim().length
  const descriptionLength = values.description.trim().length
  const stepStock = (delta: 1 | -1) => {
    const n = Math.min(STOCK_MAX, Math.max(1, (Number(getValues('stock')) || 0) + delta))
    setValue('stock', String(n), { shouldDirty: true })
  }

  // ── Canlı kart, alt çubuk ──
  const price = parsePrice(values.price)
  const card: CardContent = {
    // Aramadaki kartın kullandığı küçük boy (480 px): kart da o kadar, büyük boy gereksiz yere inmez
    coverUrl: photos[0]?.thumbUrl ?? null,
    rootName: selected?.root.name ?? null,
    categoryName: selected?.child.name ?? null,
    price: typeof price === 'number' && price >= LISTING_PRICE_MIN ? price : null,
    title: values.title.trim(),
    conditionLabel: values.condition ? ITEM_CONDITION_LABELS[values.condition] : null,
    meta: [values.city, values.brand.trim()].filter(Boolean).join(' · '),
  }
  const total = ready.items.length
  const ratio = selected ? ready.done / total : 0
  const missing = ready.items.filter((i) => !i.ok)
  const saveText = saveStatusText({
    dirty,
    savedAt: listing && !published ? savedAt : null,
    saving: busy === 'save' || autoSaving,
    savedLabel: text.saved,
    published,
  })
  const status =
    step === 1 ? (
      selected ? (
        <>
          Seçilen: <b className="font-semibold text-foreground">{categoryPath}</b>
        </>
      ) : (
        'Kategori seçilmedi'
      )
    ) : step === 2 ? (
      <>
        <b className="font-semibold text-foreground tabular-nums">
          {ready.done} / {total}
        </b>{' '}
        zorunlu bilgi tamam · {saveText}
      </>
    ) : published ? (
      changeLabels.length > 0 ? `Değişenler: ${changeLabels.join(', ')}` : 'Henüz değişiklik yapmadınız.'
    ) : (
      <>
        <b className="font-semibold text-foreground">{card.title}</b>
        {card.price !== null && ` · ${formatPrice(card.price, 'TRY')}`} · {saveText}
      </>
    )
  const progress = step === 1 ? (selected ? 0.15 : 0) : step === 2 ? 0.15 + ratio * 0.7 : 1
  const heading = headingFor(mode, step)

  return (
    <div className="flex flex-1 flex-col">
      <EditorBand
        eyebrow={`${listing ? `İlan no ${listing.number}` : 'İlan ver'} · Adım ${step} / 3`}
        heading={heading.title}
        intro={heading.intro ?? text.intro}
        steps={[
          { label: 'Kategori', done: !!selected },
          { label: 'İlan detayları', done: step === 3 },
          { label: 'Önizleme ve onay', done: false },
        ]}
        current={step}
        onStep={(n) => goStep(n as Step)}
      />

      <div className="relative z-10 mx-auto -mt-[4.5rem] grid w-full max-w-7xl flex-1 grid-cols-1 items-start gap-6 px-4 pb-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-8">
        <div key={step} className="lf-in min-w-0 space-y-4">
          {formError && <FormNotice notice={{ tone: 'error', message: formError }} />}
          <ModeNotice mode={mode} listing={listing} />

          {step === 1 && (
            <CategoryStep
              categories={categories}
              value={values.categoryId}
              saved={listing?.category ?? null}
              error={errors.categoryId?.message}
              startQuery={startQuery}
              onChange={(cid) => {
                setValue('categoryId', cid, { shouldDirty: true })
                clearErrors('categoryId')
              }}
            />
          )}

          {step === 2 && (
            <form noValidate onSubmit={(e) => e.preventDefault()} className="space-y-4">
              {tried && missing.length > 0 && (
                <div role="alert" className="lf-in flex gap-3 rounded-lg bg-destructive-soft px-4 py-3.5 text-sm ring-1 ring-destructive/25">
                  <AlertCircleIcon className="mt-0.5 size-4.5 shrink-0 text-destructive" aria-hidden />
                  <div>
                    <p className="font-semibold text-destructive-strong">Önizlemeden önce {missing.length} bilgiyi tamamlayın</p>
                    <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                      {missing.map((m) => (
                        <li key={m.target}>
                          <button type="button" onClick={() => jumpTo(m.target)} className="font-medium text-destructive-strong underline underline-offset-[.2em] hover:no-underline">
                            {m.label}
                            <span className="sr-only"> (eksik, alana git)</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              <p id="kategori-ozet" className="lf-in flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-card px-4 py-3 text-sm lf-soft ring-1 ring-border sm:px-6">
                <span>
                  <span className="text-muted-foreground">Kategori: </span>
                  <b className="font-semibold">{categoryPath}</b>
                </span>
                <button type="button" onClick={() => goStep(1)} className="font-semibold text-primary underline-offset-[.25em] hover:underline">
                  Değiştir
                </button>
              </p>

              <Panel id="fotograflar" no="01" title="Fotoğraflar" aside={`${photos.length} / ${limits.maxPhotos}`} order={1}>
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
                        Fotoğraf değişiklikleri "{text.submit}" ile birlikte uygulanır; o zamana kadar ilan eski fotoğraflarıyla yayında kalır.
                      </p>
                    )
                  }
                />
              </Panel>

              <Panel id="urun" no="02" title="Ürün bilgileri" aside={<span><span className="text-destructive">*</span> zorunlu</span>} order={2}>
                <div className="space-y-3">
                  <FloatField
                    id="title"
                    label="İlan başlığı"
                    required
                    error={errors.title}
                    warning={warningFor('title')}
                    hint={`Marka, model ve en önemli özellik. En az ${LISTING_TITLE_MIN} karakter.`}
                    aside={`${titleLength} / ${LISTING_TITLE_MAX}`}
                  >
                    {(a11y) => <input {...a11y} {...register('title')} maxLength={LISTING_TITLE_MAX} autoComplete="off" className={cn(FLOAT_INPUT, 'h-14')} />}
                  </FloatField>

                  <ConditionField
                    value={values.condition}
                    error={errors.condition?.message}
                    onChange={(c) => {
                      setValue('condition', c, { shouldDirty: true })
                      clearErrors('condition')
                    }}
                  />

                  <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                    <FloatField id="brand" label="Marka (isteğe bağlı)" error={errors.brand} warning={warningFor('brand')} hint="Markasız ya da el yapımıysa boş bırakın." className="sm:col-span-2">
                      {(a11y) => <input {...a11y} {...register('brand')} maxLength={BRAND_MAX} autoComplete="off" className={cn(FLOAT_INPUT, 'h-14')} />}
                    </FloatField>
                    <InvoiceWarrantyFields register={register} />
                  </div>

                  {fields.length > 0 && (
                    <div id="ozellikler" className="scroll-mt-28">
                      <AttributeFields fields={fields} control={control} register={register} errors={errors} warningFor={warningFor} />
                    </div>
                  )}

                  <FloatField
                    id="description"
                    label="Açıklama"
                    required
                    error={errors.description}
                    warning={warningFor('description')}
                    hint={`Kullanım süresi, kutu ve fatura durumu, varsa kusurlar. En az ${LISTING_DESCRIPTION_MIN} karakter.`}
                    aside={
                      <span className={cn(descriptionLength > 0 && descriptionLength < LISTING_DESCRIPTION_MIN && 'text-warning-strong')}>
                        {descriptionLength} / {limits.maxDescriptionLength}
                      </span>
                    }
                  >
                    {(a11y) => (
                      <textarea {...a11y} {...register('description')} maxLength={limits.maxDescriptionLength} className={cn(FLOAT_INPUT, 'min-h-40 resize-y pt-7 pb-3 leading-relaxed')} />
                    )}
                  </FloatField>
                </div>
              </Panel>

              <Panel id="satis" no="03" title={published ? 'Fiyat, kargo ve konum' : 'Fiyat, stok, kargo ve konum'} order={3}>
                <div className="space-y-3">
                  {initial && initial.currency !== 'TRY' && initial.price !== null && (
                    <p role="note" className="rounded-md bg-warning-soft px-4 py-3 text-sm text-warning-strong ring-1 ring-warning/20">
                      Bu ilanın fiyatı {formatPrice(initial.price, initial.currency)} olarak verilmişti. Sitede artık yalnız Türk lirası kullanılıyor; fiyatı TL
                      olarak yeniden girin.
                    </p>
                  )}
                  <div className={cn('grid grid-cols-1 gap-x-4 gap-y-3', !published && 'sm:grid-cols-[minmax(0,1fr)_14rem]')}>
                    <PriceField
                      register={register}
                      price={values.price}
                      error={errors.price}
                      onFormat={(t) => t !== getValues('price') && setValue('price', t, { shouldDirty: true })}
                    />
                    {!published && <StockField register={register} value={values.stock} error={errors.stock} onStep={stepStock} />}
                  </div>
                  <PriceHintNote categoryId={selected?.child.id ?? null} condition={values.condition} categoryName={selected?.child.name ?? null} />
                  {published && <p className="text-[0.8rem] text-muted-foreground">Stok İlanlarım'dan değiştirilir.</p>}
                  <ShippingField
                    register={register}
                    payer={values.shippingPayer}
                    fee={values.shippingFee}
                    error={errors.shippingFee}
                    onPayer={(p) => {
                      setValue('shippingPayer', p, { shouldDirty: true })
                      clearErrors('shippingFee')
                    }}
                    onFormat={(t) => t !== getValues('shippingFee') && setValue('shippingFee', t, { shouldDirty: true })}
                  />
                  <CityField register={register} error={errors.city} />
                </div>
              </Panel>
            </form>
          )}

          {step === 3 && (
            <>
              {contacts.length > 0 && (
                <div role="status" className="lf-in flex gap-3 rounded-lg bg-warning-soft px-4 py-3.5 text-sm ring-1 ring-warning/25">
                  <AlertTriangleIcon className="mt-0.5 size-4.5 shrink-0 text-warning-strong" aria-hidden />
                  <div>
                    <p className="font-semibold text-warning-strong">İletişim bilgisi olan ilan onaylanmayabilir</p>
                    <ul className="mt-1 grid gap-1">
                      {contacts.map((c) => (
                        <li key={c.target}>
                          {c.label}: {c.what}{' '}
                          <button
                            type="button"
                            onClick={() => jumpTo(c.target)}
                            aria-label={`${c.label} alanını düzelt`}
                            className="font-semibold text-warning-strong underline underline-offset-[.2em] hover:no-underline"
                          >
                            Düzelt
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
              <PreviewStep
                values={values}
                fields={fields}
                categoryPath={categoryPath}
                photos={photos}
                listingNumber={listing?.number ?? null}
                showStock={!published}
              />
              <p className="text-[0.8rem] leading-relaxed text-muted-foreground">
                {published
                  ? 'Kaydettiğinizde ilan yeniden moderatör onayına gider ve onaylanana kadar listelerde görünmez. '
                  : 'İlanınız moderatör onayından sonra yayımlanır, genellikle 1 gün içinde. İlan vermek ücretsizdir. '}
                “{text.submit}” düğmesine basarak İlan kurallarını ve{' '}
                <a href="/kullanim-kosullari" target="_blank" rel="noreferrer" className="font-semibold text-foreground underline underline-offset-[.25em] hover:text-primary">
                  Kullanım Koşulları
                </a>
                'nı kabul etmiş olursunuz.
              </p>
            </>
          )}
        </div>

        <aside
          ref={asideRef}
          id="canli-kart"
          aria-label="İlanın aramadaki görünümü"
          style={asideTop === null ? undefined : ({ '--lf-aside-top': `${asideTop}px` } as CSSProperties)}
          className={cn('lf-aside scroll-mt-6 space-y-3 lg:-mt-[15.5rem]', step === 1 && 'max-lg:hidden')}
        >
          <LiveCard card={card} done={selected ? ready.done : 0} total={total} />
          <Tip step={step} values={values} photoCount={photos.length} categoryName={selected?.child.name ?? null} />
        </aside>
      </div>

      <EditorBar
        step={step}
        status={status}
        progress={progress}
        busy={busy}
        canContinue={!!selected}
        saveLabel={text.save}
        submitLabel={text.submit}
        mini={card}
        saveStatus={saveText}
        readyPercent={Math.round(ratio * 100)}
        onContinue={() => goStep(2)}
        onPreview={onPreview}
        onBack={() => goStep(2)}
        onSave={onSave}
        onSubmit={onSubmit}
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
          if (published && initial) void listingApi.discardStagedPhotos(initial.id, editSession).catch(() => undefined)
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

/** Üst alandaki başlık ve kısa açıklama: moda ve adıma göre. `intro` yoksa modun kendi açıklaması (editor-mode.ts). */
function headingFor(mode: EditorMode, step: Step): { title: Heading; intro?: string } {
  const fresh = mode === 'new' || mode === 'draft'
  if (step === 1)
    return fresh
      ? { title: [['Ürününüz', 'hangi'], ['kategoride?*']], intro: 'Doğru kategori ilanı doğru alıcıya götürür. Ürünün adını yazın ya da aşağıdan seçin.' }
      : { title: [['Kategoriyi'], ['değiştirin.*']], intro: 'Kategori değişince eski kategorinin özel alanları silinir.' }
  if (step === 2)
    return fresh
      ? { title: [['Ürününüzü'], ['tanıtın.*']], intro: 'Yazdıkça ilanınızın aramada nasıl görüneceğini kartta canlı olarak görürsünüz.' }
      : { title: [['İlanı'], [mode === 'rejected' ? 'düzeltin.*' : 'düzenleyin.*']] }
  return fresh
    ? { title: [['Yayına'], ['hazır', 'mı?*']], intro: 'İlanınız yayımlandığında böyle görünecek. Son bir kez kontrol edin.' }
    : { title: [['Değişiklikleri'], ['gözden', 'geçirin.*']], intro: 'İlan sayfası kaydettiğinizde böyle görünecek.' }
}

/** Kartın üstten boşluğu ve alt çubukla arasındaki pay, rem (büyük yazıda pay da büyür) */
const ASIDE_GAP_REM = 1.25

/**
 * Canlı kartın yapışma noktası (editor.css › .lf-aside). Kart, alt çubuğun üstünde kalan yere sığıyorsa üstten 1,25rem'de
 * durur; sığmıyorsa `top` negatif olur: kart sayfayla kayar, altı çubuğun üstüne gelince yapışır. Böylece kısa ekranda da
 * kart gözden kaybolmaz, ipucu çubuğun arkasına girmez (İlan Ara'daki useStickyAside ile aynı yöntem).
 */
function useStickyAside() {
  const ref = useRef<HTMLElement>(null)
  // Ölçülene kadar boş: CSS'teki varsayılan (1.25rem) geçerli
  const [top, setTop] = useState<number | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const bar = document.querySelector<HTMLElement>('[data-editor-bar]')
    const place = () => {
      const gap = ASIDE_GAP_REM * parseFloat(getComputedStyle(document.documentElement).fontSize)
      const room = window.innerHeight - (bar?.offsetHeight ?? 0) - gap
      setTop(Math.min(gap, room - el.offsetHeight))
    }
    place()
    const size = new ResizeObserver(place)
    size.observe(el)
    if (bar) size.observe(bar)
    window.addEventListener('resize', place)
    return () => {
      size.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [])
  return [ref, top] as const
}

/** Kartın altındaki tek satırlık ipucu: sıradaki eksik öneri (zorunlu değil). Hepsi tamamsa kısa bir onay. */
function Tip({ step, values, photoCount, categoryName }: { step: Step; values: ListingFormValues; photoCount: number; categoryName: string | null }) {
  let tip: React.ReactNode
  if (step === 1) {
    tip = categoryName ? (
      <>
        <b className="text-foreground">{categoryName}</b> seçildi. Devam ettiğinizde bu kategorinin alanları gelir.
      </>
    ) : (
      <>
        <b className="text-foreground">İpucu:</b> Ürünün adını yazmak en hızlı yoldur; kategoriyi biz öneririz.
      </>
    )
  } else if (step === 3) {
    tip = (
      <>
        <b className="text-foreground">Son kontrol:</b> Kategori ve fiyat doğru mu? Onaydan sonra değişirse ilan yeniden incelemeye girer.
      </>
    )
  } else {
    const next = [
      [photoCount < 3, 'Farklı açılardan en az 3 fotoğraf ekleyin; alıcı ürünü daha iyi görür.'],
      [values.title.trim().length < 20, 'Başlığa model ve önemli özelliği (hafıza, beden, renk) ekleyin.'],
      [!values.brand.trim(), 'Marka yazarsanız ilan marka süzgecinde de çıkar.'],
      [values.description.trim().length < 100, 'Açıklamaya kullanım süresini ve varsa kusurları yazın.'],
    ].find(([missing]) => missing)
    tip = next ? (
      <>
        <b className="text-foreground">İpucu:</b> {next[1]}
      </>
    ) : (
      <>
        <b className="text-foreground">Harika.</b> İlanınız aramada öne çıkacak kadar dolu.
      </>
    )
  }
  return (
    <p aria-live="polite" className="rounded-lg bg-card px-4 py-3 text-[0.8rem] leading-relaxed text-muted-foreground lf-soft ring-1 ring-border">
      {tip}
    </p>
  )
}

/** Formun üstündeki durum notu: neden buradasınız, kaydedince ne olacak. */
function ModeNotice({ mode, listing }: { mode: EditorMode; listing: MyListing | null }) {
  const box = 'flex gap-3 rounded-lg bg-card p-4 text-sm ring-1 lf-soft'
  if (mode === 'rejected' && listing) {
    return (
      <div className={cn(box, 'ring-destructive/25')} role="status">
        <AlertTriangleIcon className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
        <div>
          <p className="font-semibold text-destructive-strong">Bu ilan moderatör tarafından reddedildi</p>
          {listing.statusReason && <p className="mt-1 break-words">Gerekçe: {listing.statusReason}</p>}
          <p className="mt-1 text-muted-foreground">Gerekli düzeltmeleri yapıp yeniden onaya gönderebilirsiniz.</p>
        </div>
      </div>
    )
  }
  if (mode === 'published') {
    return (
      <div className={cn(box, 'ring-border')} role="status">
        <InfoIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div>
          <p className="font-semibold">Bu ilan şu an yayında</p>
          <p className="mt-1 text-muted-foreground">
            Kaydedince ilan yeniden onaya gider ve onaylanana kadar görünmez.
          </p>
        </div>
      </div>
    )
  }
  if (mode === 'inactive') {
    return (
      <div className={cn(box, 'ring-border')} role="status">
        <PauseCircleIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div>
          <p className="font-semibold">Bu ilan pasif</p>
          <p className="mt-1 text-muted-foreground">
            Pasif ilanı kimse görmez. Yayına gönderince yeniden onaydan geçer.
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
    shippingPayer: l.shippingPayer,
    shippingFee: l.shippingFee,
    hasInvoice: l.hasInvoice,
    warranty: l.warranty,
    attributes: l.attributes,
    photoIds: l.photos.map((p) => p.id),
  }
}

/** Formdaki hâl → karşılaştırma (sunucuya gidecek değerlerle aynı dönüşüm) */
function formContent(values: ListingFormValues, fields: readonly CategoryFieldOption[], photos: PhotoItem[]): ListingContent {
  const { payload } = toPayload(values, fields)
  return { ...payload, photoIds: photos.map((p) => p.id) }
}
