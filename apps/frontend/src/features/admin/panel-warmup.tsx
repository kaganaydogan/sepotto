import { useEffect } from 'react'
import { REPORT_DEFAULT_PRESET, type Permission } from '@sepotto/shared'
import { useAudit } from '@/features/admin-audit/queries'
import { useCategoryTree } from '@/features/admin-categories/queries'
import { useAdminListings } from '@/features/admin-listings/queries'
import { useAdminOrders, useAdminOrdersSummary } from '@/features/admin-orders/queries'
import { useReportCases } from '@/features/admin-reports/queries'
import { useAdminSettings } from '@/features/admin-settings/queries'
import { useRoleHistory, useStaffMembers, useStaffRoles } from '@/features/admin-staff/queries'
import { useStatistics } from '@/features/admin-statistics/queries'
import { useAdminUsers } from '@/features/admin-users/queries'
import { useCategoryOptions } from '@/features/catalog/queries'
import { useCan } from './can'

/**
 * Menüdeki ekranların ilk verisi, panel açıldıktan sonra boş anda bir kez istenir (karar #105): ilk tıklamada da beklenmeden geçilir.
 * Ekranların kendi sorguları kullanılır (anahtar aynıdır, ekran açılınca yeniden istenmez); yetkisi olmayan ekranınki istenmez.
 */
const WARM: [Permission, () => null][] = [
  ['listing.view', function Warm() {
    useAdminListings({ q: '', status: 'PENDING_REVIEW', page: 1 })
    useCategoryOptions()
    return null
  }],
  ['report.view', function Warm() {
    useReportCases({ status: 'OPEN', type: undefined, q: '', page: 1 })
    return null
  }],
  ['category.view', function Warm() {
    useCategoryTree()
    return null
  }],
  ['order.view', function Warm() {
    useAdminOrdersSummary()
    useAdminOrders({ q: '', asama: undefined, sirala: undefined, dikkat: undefined, kullanici: undefined, from: undefined, to: undefined, page: 1 })
    return null
  }],
  ['user.view', function Warm() {
    useAdminUsers({ q: '', status: 'ACTIVE', staff: false, openRequest: false, page: 1 })
    return null
  }],
  ['statistics.view', function Warm() {
    useStatistics(`aralik=${REPORT_DEFAULT_PRESET}`)
    return null
  }],
  ['audit.view', function Warm() {
    useAudit('page=1')
    return null
  }],
  ['setting.update', function Warm() {
    useAdminSettings()
    return null
  }],
]

function WarmRoles() {
  useStaffMembers()
  const first = useStaffRoles().data?.roles[0]
  return first ? <WarmHistory id={first.id} /> : null
}
function WarmHistory({ id }: { id: string }) {
  useRoleHistory(id)
  return null
}

/** `onDone`: veriler geldikten sonra kaldırılır ki aralıklı tazeleme arkada sürmesin */
export function PanelWarmup({ isAdmin, onDone }: { isAdmin: boolean; onDone: () => void }) {
  const may = useCan()
  useEffect(() => {
    const t = setTimeout(onDone, 5000)
    return () => clearTimeout(t)
  }, [onDone])
  return (
    <>
      {WARM.map(([permission, Warm]) => may(permission) && <Warm key={permission} />)}
      {isAdmin && <WarmRoles />}
    </>
  )
}
