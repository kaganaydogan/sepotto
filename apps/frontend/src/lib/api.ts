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
 */
export async function api<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown } = {},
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

  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiRequestError(res.status, data ?? { code: 'HTTP_ERROR', message: 'Sunucu beklenmeyen bir yanıt verdi' })
  }
  return data as T
}
