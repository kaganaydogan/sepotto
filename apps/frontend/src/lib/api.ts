import type { ApiError } from '@sepotto/shared'

/** API'den dönen hata. `fieldErrors` form alanlarının altında gösterilir. */
export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors?: Record<string, string[]>

  constructor(status: number, body: ApiError) {
    super(body.message)
    this.status = status
    this.code = body.code
    this.fieldErrors = body.fieldErrors
  }
}

/**
 * Bütün API çağrıları bundan geçer.
 *   api<User>('/auth/me')
 *   api('/auth/login', { method: 'POST', body: { email, password } })
 *   api<Liste>('/my/listings', { expect: 'page' })   — yanıtın biçimi de denetlenir (aşağıda)
 *
 * Yanıt sözleşmesi (backend): gövdesiz işlem 204 döner; 200 yanıtın gövdesi her zaman JSON'dur (`null` dahil). Bu yüzden 200 ile
 * gelen BOŞ gövde ya da bozuk JSON geçerli veri sayılmaz, `INVALID_RESPONSE` hatası olur: çağıran (ör. liste ekranı) eksik veriyi
 * geçerli sanıp çökmesin, kendi hata durumunu göstersin. `expect` verilen çağrıda gövdenin biçimi de bakılır:
 *   'page'  → liste yanıtı `{ items: [], total, page, pageSize }`   ·   'array' → dizi
 */
const UNAVAILABLE_STATUSES = [502, 503, 504]

export type ResponseShape = 'page' | 'array'

/** Gövdesi okunamayan / biçimi beklenene uymayan yanıt. Uca özel biçim denetimi yapan çağrılar da bunu atar. */
export const INVALID_RESPONSE = {
  code: 'INVALID_RESPONSE',
  message: 'Sunucudan gelen yanıt okunamadı. Sayfayı yenileyip tekrar deneyin.',
}

/** Sunucuya hiç ulaşılamadı mı? (ağ yok veya API kapalı/başlıyor) — "oturum yok" ile karıştırılmamalı. */
export const isServerUnavailable = (e: unknown) =>
  e instanceof ApiRequestError && (e.code === 'NETWORK_ERROR' || e.code === 'SERVER_UNAVAILABLE')

export async function api<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown; expect?: ResponseShape } = {},
): Promise<T> {
  const isForm = options.body instanceof FormData
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      headers: options.body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: isForm ? (options.body as FormData) : options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  } catch {
    // Sunucu kapalı veya internet yok
    throw new ApiRequestError(0, { code: 'NETWORK_ERROR', message: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.' })
  }

  // Gövdesiz işlem (204) meşrudur; ama veri bekleyen çağrıya (liste, dizi) gövdesiz yanıt geçerli veri değildir
  if (res.status === 204) {
    if (options.expect) throw new ApiRequestError(res.status, INVALID_RESPONSE)
    return undefined as T
  }
  // Gövde önce metin olarak okunur: "boş gövde", "geçerli JSON (null dahil)" ve "bozuk JSON" birbirinden ayrılır
  // (bozuk JSON sessizce null dönerse çağıran eksik veriyi geçerli sanar)
  const text = await res.text().catch(() => null)
  const body = parseBody(text)

  if (!res.ok) {
    // API'nin kendi hata biçimi ({ code, message, fieldErrors? }) aynen korunur: alan hataları forma yazılır
    if (isApiError(body)) throw new ApiRequestError(res.status, body)
    // 502/503/504 ve gövde API'nin değil (boş, HTML, ters proxy'nin JSON'u): istek API'ye hiç ulaşmadı
    // (backend başlıyor, yeniden derleniyor veya kapalı)
    if (UNAVAILABLE_STATUSES.includes(res.status)) {
      throw new ApiRequestError(res.status, {
        code: 'SERVER_UNAVAILABLE',
        message: 'Sunucuya şu an ulaşılamıyor. Birkaç saniye sonra tekrar deneyin.',
      })
    }
    throw new ApiRequestError(res.status, { code: 'HTTP_ERROR', message: 'Sunucu beklenmeyen bir yanıt verdi' })
  }
  // Başarılı yanıt ama gövde boş ya da okunamadı (gövdesiz yanıt 204'tür): yarım/eksik veri kullanılmaz, çağıran hata olarak görür
  if (body === BROKEN || body === EMPTY) throw new ApiRequestError(res.status, INVALID_RESPONSE)
  if (options.expect && !hasShape(body, options.expect)) throw new ApiRequestError(res.status, INVALID_RESPONSE)
  return body as T
}

function hasShape(body: unknown, shape: ResponseShape): boolean {
  if (shape === 'array') return Array.isArray(body)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return false
  const b = body as Record<string, unknown>
  return Array.isArray(b.items) && [b.total, b.page, b.pageSize].every((n) => typeof n === 'number' && Number.isFinite(n))
}

const EMPTY = Symbol('boş gövde')
const BROKEN = Symbol('bozuk gövde')

function parseBody(text: string | null): unknown {
  if (text === null) return BROKEN
  if (text.trim() === '') return EMPTY
  try {
    return JSON.parse(text) as unknown
  } catch {
    return BROKEN
  }
}

/** API'nin hata gövdesi mi? (kod ve mesaj metin; alan hataları varsa alan → mesaj listesi) */
function isApiError(body: unknown): body is ApiError {
  if (typeof body !== 'object' || body === null) return false
  const b = body as Record<string, unknown>
  if (typeof b.code !== 'string' || !b.code || typeof b.message !== 'string' || !b.message) return false
  if (b.fieldErrors === undefined) return true
  return (
    typeof b.fieldErrors === 'object' &&
    b.fieldErrors !== null &&
    Object.values(b.fieldErrors).every((v) => Array.isArray(v) && v.every((m) => typeof m === 'string'))
  )
}
