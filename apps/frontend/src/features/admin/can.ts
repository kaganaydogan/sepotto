import { useCallback } from 'react'
import { can, type Permission } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'

/**
 * Oturumdaki kişinin yönetim yetkisi (karar #104): `const may = useCan()` → `may('order.cancel')`. Yalnız ekranı sadeleştirir (yapamayacağı
 * işin düğmesi görünmez); asıl kontrol sunucuda.
 */
export function useCan(): (key: Permission) => boolean {
  const me = useMe().data
  return useCallback((key) => can(me, key), [me])
}
