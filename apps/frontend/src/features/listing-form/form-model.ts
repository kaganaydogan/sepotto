import {
  checkListingForSubmit,
  findContactInfo,
  listingDraftSchema,
  parseLocaleNumber,
  shippingFeeFor,
  type AttributeValue,
  type CategoryFieldOption,
  type CategoryOption,
  type CityName,
  type FieldErrors,
  type ItemCondition,
  type ListingLimits,
  type MyListing,
  type ShippingPayer,
  type WarrantyStatus,
} from '@sepotto/shared'

/**
 * İlan formunun ekrandaki hâli. Sayılar (fiyat, sayı türündeki özel alanlar) kullanıcının yazdığı gibi metin olarak
 * tutulur ("12.500", "1250,50"); sunucuya gönderilirken sayıya çevrilir (`toPayload`).
 */
export interface ListingFormValues {
  categoryId: string | null
  title: string
  description: string
  price: string
  /** Ürün bilgisi (karar #69). Stok da yazıldığı gibi metin tutulur. */
  condition: ItemCondition | null
  brand: string
  city: CityName | null
  stock: string
  /** Kargo, fatura, garanti (karar #81). Kargo ücreti fiyat gibi yazıldığı hâliyle metin ("149,90"). */
  shippingPayer: ShippingPayer
  shippingFee: string
  hasInvoice: boolean | null
  warranty: WarrantyStatus | null
  attributes: Record<string, string | boolean | null>
}

/** Sunucuya giden taslak (PATCH /my/listings/:id gövdesi). Fiyat yalnız TL (karar #69). */
export interface ListingPayload {
  categoryId: string | null
  title: string
  description: string
  price: number | null
  currency: 'TRY'
  condition: ItemCondition | null
  brand: string | null
  city: CityName | null
  shippingPayer: ShippingPayer
  /** Yalnız alıcı öderken; satıcı öderse yazılmış ücret gönderilmez (`shippingFeeFor`) */
  shippingFee: number | null
  hasInvoice: boolean | null
  warranty: WarrantyStatus | null
  stock: number
  attributes: Record<string, AttributeValue | null>
}

/**
 * Sunucudaki ilan → form değerleri. Kategorinin boş bırakılmış alanları da boş değerle eklenir
 * (metin/sayı/seçenek → "", evet/hayır → null): yoksa form, ekrandaki boş kutuyu "değişti" sanar ve
 * kaydedilmiş taslakta "kaydedilmemiş değişiklik var" uyarısı çıkar.
 */
export function toFormValues(l: MyListing | null, categories: readonly CategoryOption[]): ListingFormValues {
  const attributes: ListingFormValues['attributes'] = {}
  for (const f of findSubcategory(categories, l?.category?.id ?? null)?.child.fields ?? []) {
    attributes[f.key] = f.type === 'BOOLEAN' ? null : ''
  }
  for (const [key, value] of Object.entries(l?.attributes ?? {})) {
    attributes[key] = typeof value === 'number' ? numberToText(value) : value
  }
  return {
    categoryId: l?.category?.id ?? null,
    title: l?.title ?? '',
    description: l?.description ?? '',
    // Karar #69'dan önce dolar/euro ile verilmiş fiyat TL'ye çevrilmez (kur yok): kutu boş açılır, sahibi TL olarak yeniden girer
    // (karar #69). Aynı sayı TL diye kaydedilseydi fiyat sessizce değişirdi.
    price: l?.price === null || l?.price === undefined || l.currency !== 'TRY' ? '' : priceToText(l.price),
    condition: l?.condition ?? null,
    brand: l?.brand ?? '',
    city: (l?.city as CityName | null | undefined) ?? null,
    stock: String(l?.stock ?? 1),
    shippingPayer: l?.shippingPayer ?? 'SELLER',
    shippingFee: l?.shippingFee === null || l?.shippingFee === undefined ? '' : priceToText(l.shippingFee),
    hasInvoice: l?.hasInvoice ?? null,
    warranty: l?.warranty ?? null,
    attributes,
  }
}

const numberToText = (n: number) => String(n).replace('.', ',')
/** Fiyat binlik ayırıcıyla ("6.400", "1.250,5"): fiyat alanı da alandan çıkınca bu biçime geçer, ikisi aynı olmalı
 * (yoksa kayıtlı taslak açılınca biçim farkı "kaydedilmemiş değişiklik" sayılır). Yıl gibi özel alanlarda kullanılmaz. */
export const priceToText = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })

/** Türkçe sayı okuma ortak pakette (`@sepotto/shared` › locale-number.ts): karışık yazım ("1,250.50") 'invalid' olur. */
export { parseLocaleNumber }

/**
 * Fiyat metni: okunamayan ya da ikiden fazla kuruş hanesi olan yazım 'invalid' (hane sayısı metinden sayılır: "12,000000001"
 * yuvarlanıp sessizce 12 TL olmaz; formda hata çıkar, kayda gitmez). Canlı kart, fiyat ipucu, önizleme ve gönderilen tutar bundan.
 */
export function parsePrice(text: string): number | null | 'invalid' {
  return parseLocaleNumber(text, { maxFractionDigits: 2 })
}

/** Seçili alt kategoriyi ve ana kategorisini bulur (seçilebilir listede yoksa null). */
export function findSubcategory(categories: readonly CategoryOption[], id: string | null) {
  if (!id) return null
  for (const root of categories) {
    const child = root.children.find((c) => c.id === id)
    if (child) return { root, child }
  }
  return null
}

/**
 * Form değerleri → sunucuya gidecek taslak. Yalnız seçili alt kategorinin alanları gönderilir
 * (başka kategoride yazılmış değerler atılır). Sayıya çevrilemeyen değerler için alan hatası döner.
 */
export function toPayload(
  v: ListingFormValues,
  fields: readonly CategoryFieldOption[],
): { payload: ListingPayload; errors: FieldErrors } {
  const errors: FieldErrors = {}
  const price = parsePrice(v.price)
  if (price === 'invalid') errors.price = ['Fiyatı Türkçe yazımla girin. Örn. 12.500 veya 1.250,50 (en fazla iki kuruş hanesi)']
  const stockText = v.stock.trim()
  const stock = /^\d{1,3}$/.test(stockText) ? Number(stockText) : null
  if (stock === null) errors.stock = ['Stoğu 0 ile 999 arasında tam sayı olarak yazın']
  // Marka kuralı sunucuyla aynı şemadan (boşluk sadeleşir, izinli işaretler, 2–40 karakter)
  const brand = listingDraftSchema.shape.brand.safeParse(v.brand)
  if (!brand.success) errors.brand = [brand.error.issues[0]?.message ?? 'Marka geçersiz']
  // Kargo ücreti yalnız alıcı öderken okunur; sınırı (1–2.000 TL, iki kuruş hanesi) sunucuyla aynı şemadan
  let shippingFee: number | null = null
  if (v.shippingPayer === 'BUYER') {
    const fee = parsePrice(v.shippingFee)
    if (fee === 'invalid') errors.shippingFee = ['Kargo ücretini Türkçe yazımla girin. Örn. 120 veya 149,90']
    else if (fee !== null) {
      const checked = listingDraftSchema.shape.shippingFee.safeParse(fee)
      if (checked.success) shippingFee = fee
      else errors.shippingFee = [checked.error.issues[0]?.message ?? 'Kargo ücreti geçersiz']
    }
  }

  const attributes: Record<string, AttributeValue | null> = {}
  for (const f of fields) {
    const raw = v.attributes[f.key]
    if (raw === undefined || raw === null || raw === '') {
      attributes[f.key] = null
    } else if (f.type === 'NUMBER' && typeof raw === 'string') {
      // Sunucunun kuralıyla aynı: en fazla iki ondalık hane (metinden sayılır)
      const n = parseLocaleNumber(raw, { maxFractionDigits: 2 })
      if (n === 'invalid') errors[`attributes.${f.key}`] = [`${f.label} sayı olmalı (en fazla iki ondalık hane)`]
      else attributes[f.key] = n
    } else {
      attributes[f.key] = raw
    }
  }

  return {
    payload: {
      categoryId: v.categoryId,
      title: v.title.trim(),
      description: v.description.trim(),
      price: price === 'invalid' ? null : price,
      currency: 'TRY',
      condition: v.condition,
      brand: brand.success ? brand.data : v.brand.trim() || null,
      city: v.city,
      shippingPayer: v.shippingPayer,
      shippingFee: shippingFeeFor(v.shippingPayer, shippingFee),
      hasInvoice: v.hasInvoice,
      warranty: v.warranty,
      stock: stock ?? 1,
      attributes,
    },
    errors,
  }
}

/**
 * Onaya göndermeden önce formda yapılan kontrol (sunucu aynısını yeniden yapar).
 * `fields === null`: kayıtlı kategori artık seçilemiyor.
 */
export function checkBeforeSubmit(
  v: ListingFormValues,
  fields: readonly CategoryFieldOption[] | null,
  photoCount: number,
  limits: ListingLimits,
  /** Yayındaki ilanın düzenlemesi: stok bu akışta yoktur (İlanlarım'dan, onaysız değişir; karar #69) */
  published = false,
): FieldErrors {
  const { payload, errors } = toPayload(v, fields ?? [])
  if (published) delete errors.stock
  return {
    ...checkListingForSubmit({ ...payload, stock: published ? undefined : payload.stock, photoCount }, fields, limits),
    ...errors,
  }
}

export interface ContactWarning {
  /** Alanın kimliği: uyarıdan o alana gidilir */
  target: string
  label: string
  what: string
}

/**
 * Karar #131 · Telefon ya da e-posta yazılmış alanlar. Yalnız uyarı: biçime bakar, yanılabilir; kararı moderatör verir. Moderatör ekranının
 * taradığı alanların aynısı, her biri ayrı ayrı.
 */
export function contactWarnings(v: ListingFormValues, fields: readonly CategoryFieldOption[]): ContactWarning[] {
  const texts = [
    { target: 'title', label: 'Başlık', text: v.title },
    { target: 'brand', label: 'Marka', text: v.brand },
    ...fields.flatMap((f) => {
      const value = v.attributes[f.key]
      return f.type === 'TEXT' && typeof value === 'string' ? [{ target: `attr-${f.key}`, label: f.label, text: value }] : []
    }),
    { target: 'description', label: 'Açıklama', text: v.description },
  ]
  return texts.flatMap(({ target, label, text }) => {
    const kinds = new Set(findContactInfo(text).map((m) => m.kind))
    if (kinds.size === 0) return []
    const what = [kinds.has('phone') && 'telefon numarası', kinds.has('email') && 'e-posta adresi'].filter(Boolean).join(' ve ')
    return [{ target, label, what }]
  })
}

/** Önizleme ve özetlerde özel alan değeri: Evet/Hayır, Türkçe sayı biçimi */
export function formatAttribute(field: CategoryFieldOption, value: AttributeValue | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır'
  if (typeof value === 'number') return value.toLocaleString('tr-TR')
  if (field.type === 'NUMBER') {
    const n = parseLocaleNumber(value)
    return typeof n === 'number' ? n.toLocaleString('tr-TR') : value
  }
  return value
}

export interface ReadinessItem {
  label: string
  ok: boolean
  /** Eksikse tıklanınca gidilecek bölüm/alan kimliği */
  target: string
}

/**
 * Hazırlık: canlı karttaki doluluk halkası, alt çubuktaki "x / y zorunlu bilgi" ve "Önizle"deki eksikler özeti. Onaya gönderme kontrolüyle
 * (checkBeforeSubmit) aynı kurallardan hesaplanır; ikisi asla birbirinden farklı sonuç vermez.
 */
export function readiness(
  values: ListingFormValues,
  fields: readonly CategoryFieldOption[] | null,
  photoCount: number,
  limits: ListingLimits,
  published = false,
) {
  const problems = checkBeforeSubmit(values, fields, photoCount, limits, published)
  const ok = (key: string) => !(key in problems)
  const attributesOk = !Object.keys(problems).some((k) => k.startsWith('attributes.'))
  // Eksikler özetindeki sıra (karar #70): kategori 1. adımda; ötekiler 2. adımdaki alanların sırasına yakın
  const items: ReadinessItem[] = [
    { label: 'Kategori', ok: ok('categoryId'), target: 'kategori' },
    { label: 'Başlık', ok: ok('title'), target: 'title' },
    { label: 'Ürün durumu', ok: ok('condition'), target: 'condition' },
  ]
  if (fields?.some((f) => f.required)) items.push({ label: 'Zorunlu özellikler', ok: attributesOk, target: 'ozellikler' })
  items.push(
    { label: 'Açıklama', ok: ok('description'), target: 'description' },
    { label: 'Fiyat', ok: ok('price'), target: 'price' },
    // Yalnız "alıcı öder" seçiliyken zorunlu bilgi olur (ücretsiz kargoda sorulacak bir şey yok)
    ...(values.shippingPayer === 'BUYER' ? [{ label: 'Kargo ücreti', ok: ok('shippingFee'), target: 'shippingFee' }] : []),
    ...(published ? [] : [{ label: 'Stok', ok: ok('stock'), target: 'stock' }]),
    { label: 'Şehir', ok: ok('city'), target: 'city' },
    { label: 'Fotoğraf', ok: ok('photos'), target: 'fotograflar' },
  )
  return {
    items,
    done: items.filter((i) => i.ok).length,
  }
}
