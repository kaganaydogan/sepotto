import { useMemo, useState } from 'react'
import type { z } from 'zod'
import { PERMISSIONS, dependentPermissions, permissionArea, type Permission } from '@sepotto/shared'
import { ReauthCancelled } from '@/features/admin/reauth'
import { ApiRequestError } from '@/lib/api'

export type PermissionSet = ReadonlySet<Permission>

/**
 * Yetki listesindeki kaydedilmemiş değişiklikler. Yalnız FARK tutulur: başkası bu arada kaydederse yeni hâl alttan gelir, kişinin kendi
 * değişiklikleri üstünde kalır. "… gör" alanın kapısıdır: başka yetki açılınca kendiliğinden açılır, kapanınca alanın kalanı kapanır.
 * `fixed`: değiştirilemeyen açık yetkiler (rolden gelen).
 */
export function usePermissionDraft(saved: readonly Permission[], fixed: PermissionSet) {
  const [wanted, setWanted] = useState<ReadonlyMap<Permission, boolean>>(new Map())
  return useMemo(() => {
    const before: PermissionSet = new Set(saved)
    const now: PermissionSet = new Set(PERMISSIONS.filter((p) => !fixed.has(p) && (wanted.get(p) ?? before.has(p))))
    const added = PERMISSIONS.filter((p) => now.has(p) && !before.has(p))
    const removed = PERMISSIONS.filter((p) => before.has(p) && !now.has(p) && !fixed.has(p))

    /** `off`: aynı anda kapatılacaklar (geçmişteki değişikliği geri alırken) */
    const apply = (keys: readonly Permission[], on: boolean, off: readonly Permission[] = []) => {
      const next = new Set(now)
      for (const key of off) for (const k of dependentPermissions(key)) next.delete(k)
      for (const key of keys) {
        if (on) {
          const { base } = permissionArea(key)
          if (base) next.add(base)
          next.add(key)
        } else {
          for (const k of dependentPermissions(key)) next.delete(k)
        }
      }
      setWanted(new Map(PERMISSIONS.filter((p) => !fixed.has(p) && next.has(p) !== before.has(p)).map((p) => [p, next.has(p)])))
    }
    return { before, now, added, removed, count: added.length + removed.length, set: apply, reset: () => setWanted(new Map()) }
  }, [saved, fixed, wanted])
}
export type PermissionDraft = ReturnType<typeof usePermissionDraft>

/** Shared şemayla doğrular; hatalar alan adına göre ("reason" → "Gerekçe yazın") */
export function check<S extends z.ZodType>(schema: S, value: unknown): { data: z.output<S>; errors?: undefined } | { data?: undefined; errors: Record<string, string> } {
  const result = schema.safeParse(value)
  if (result.success) return { data: result.data }
  const errors: Record<string, string> = {}
  for (const issue of result.error.issues) errors[String(issue.path[0] ?? '')] ??= issue.message
  return { errors }
}

/** Sunucu hatası: alana ait olanlar alanın altına, kalanı üste. Şifre penceresinde vazgeçilirse null (hata değil). */
export function failure(e: unknown): { problem: string | null; errors: Record<string, string> } | null {
  if (e instanceof ReauthCancelled) return null
  if (!(e instanceof ApiRequestError)) return { problem: 'Beklenmeyen bir hata oluştu', errors: {} }
  const errors = Object.fromEntries(Object.entries(e.fieldErrors ?? {}).flatMap(([k, v]) => (v[0] ? [[k, v[0]]] : [])))
  return { problem: Object.keys(errors).length ? null : e.message, errors }
}
