import { ApiRequestError } from '@/lib/api'

/*
 * Karar #93, #110 · hassas işlemde şifre ya da doğrulama kodu. Sunucu 403 REAUTH_REQUIRED (şifre) ya da TWO_FACTOR_REQUIRED (kod) dönerse
 * penceresi açılır; doğrulanınca işlem yinelenir. Pencere sayfada bir kez durur (`ReauthHost`).
 */
export interface Ask {
  kind: 'password' | 'code' | 'panel-code'
  done: (ok: boolean) => void
}
interface Host {
  panel: boolean
  show: (ask: Ask) => void
}
let host: Host | null = null
/** Bekleyen pencereler: aynı anda birkaç istek aynı şeyi isterse tek pencere açılır */
const waiting: { password: Promise<boolean> | null; code: Promise<boolean> | null } = { password: null, code: null }

export function setHost(next: Host): () => void {
  host = next
  return () => {
    if (host === next) host = null
  }
}

/** Pencereyi açar; doğrulanırsa true, vazgeçilirse false */
const request = (kind: Ask['kind']): Promise<boolean> =>
  new Promise((resolve) => {
    if (!host) resolve(false)
    else host.show({ kind, done: resolve })
  })

function requestOnce(kind: Ask['kind']): Promise<boolean> {
  const slot = kind === 'password' ? 'password' : 'code'
  waiting[slot] ??= request(kind).finally(() => {
    waiting[slot] = null
  })
  return waiting[slot]
}

/** Panelde kodun süresi doldu (herhangi bir istek kod istedi) */
export function panelCodeNeeded(): void {
  if (host?.panel) void requestOnce('panel-code')
}

/** Pencerede vazgeçildi: işlem yapılmadı, hata gösterilmez (altındaki pencere olduğu gibi kalır) */
export class ReauthCancelled extends Error {
  constructor() {
    super('Doğrulanmadı')
    this.name = 'ReauthCancelled'
  }
}

/** İşlemi çalıştırır; şifre ya da kod istenirse sorup yineler (her biri en çok bir kez). Vazgeçilirse `ReauthCancelled` atar. */
export async function withReauth<T>(run: () => Promise<T>): Promise<T> {
  const asked = new Set<string>()
  for (;;) {
    try {
      return await run()
    } catch (e) {
      const code = e instanceof ApiRequestError ? e.code : ''
      if ((code !== 'REAUTH_REQUIRED' && code !== 'TWO_FACTOR_REQUIRED') || asked.has(code)) throw e
      asked.add(code)
      const ok = await requestOnce(code === 'REAUTH_REQUIRED' ? 'password' : host?.panel ? 'panel-code' : 'code')
      if (!ok) throw new ReauthCancelled()
    }
  }
}
