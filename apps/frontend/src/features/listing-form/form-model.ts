import {
  checkListingForSubmit,
  type AttributeValue,
  type CategoryFieldOption,
  type CategoryOption,
  type Currency,
  type FieldErrors,
  type ListingDraftInput,
  type ListingLimits,
  type MyListing,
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
  currency: Currency
  attributes: Record<string, string | boolean | null>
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
    price: l?.price === null || l?.price === undefined ? '' : numberToText(l.price),
    currency: l?.currency ?? 'TRY',
    attributes,
  }
}

const numberToText = (n: number) => String(n).replace('.', ',')

/**
 * Türkçe yazılmış sayıyı çevirir. Boş → null, okunamayan → 'invalid'.
 *   "12500" · "12.500" (binlik) · "1.250,50" · "1250,5" · "12.5" (nokta ile ondalık da kabul)
 */
export function parseLocaleNumber(text: string): number | null | 'invalid' {
  let t = text.trim().replace(/\s/g, '')
  if (!t) return null
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  if (!/^\d+(\.\d+)?$/.test(t)) return 'invalid'
  return Number(t)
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
): { payload: Required<Omit<ListingDraftInput, 'attributes'>> & { attributes: Record<string, AttributeValue | null> }; errors: FieldErrors } {
  const errors: FieldErrors = {}
  const price = parseLocaleNumber(v.price)
  if (price === 'invalid') errors.price = ['Fiyatı sayı olarak yazın. Örn. 12.500 veya 12500,50']

  const attributes: Record<string, AttributeValue | null> = {}
  for (const f of fields) {
    const raw = v.attributes[f.key]
    if (raw === undefined || raw === null || raw === '') {
      attributes[f.key] = null
    } else if (f.type === 'NUMBER' && typeof raw === 'string') {
      const n = parseLocaleNumber(raw)
      if (n === 'invalid') errors[`attributes.${f.key}`] = [`${f.label} sayı olmalı`]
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
      currency: v.currency,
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
): FieldErrors {
  const { payload, errors } = toPayload(v, fields ?? [])
  return {
    ...checkListingForSubmit({ ...payload, photoCount }, fields, limits),
    ...errors,
  }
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
 * Sağdaki "hazırlık durumu" listesi ve bölüm başlıklarındaki tikler. Onaya gönderme kontrolüyle
 * (checkBeforeSubmit) aynı kurallardan hesaplanır; ikisi asla birbirinden farklı sonuç vermez.
 */
export function readiness(
  values: ListingFormValues,
  fields: readonly CategoryFieldOption[] | null,
  photoCount: number,
  limits: ListingLimits,
) {
  const problems = checkBeforeSubmit(values, fields, photoCount, limits)
  const ok = (key: string) => !(key in problems)
  const attributesOk = !Object.keys(problems).some((k) => k.startsWith('attributes.'))
  const items: ReadinessItem[] = [
    { label: 'Kategori', ok: ok('categoryId'), target: 'kategori' },
    { label: 'Başlık', ok: ok('title'), target: 'title' },
    { label: 'Açıklama', ok: ok('description'), target: 'description' },
    { label: 'Fiyat', ok: ok('price'), target: 'price' },
  ]
  if (fields?.some((f) => f.required)) items.push({ label: 'Zorunlu özellikler', ok: attributesOk, target: 'ozellikler' })
  items.push({ label: 'En az bir fotoğraf', ok: ok('photos'), target: 'fotograflar' })
  return {
    items,
    done: items.filter((i) => i.ok).length,
    sections: {
      kategori: ok('categoryId'),
      bilgiler: ok('title') && ok('description') && ok('price') && attributesOk,
      fotograflar: ok('photos'),
    },
  }
}
