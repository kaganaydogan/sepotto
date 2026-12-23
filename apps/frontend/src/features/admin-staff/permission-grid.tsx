import { PERMISSION_AREAS, type Permission } from '@sepotto/shared'
import { Check } from '@/features/admin/desk'
import { shortDay } from '@/features/admin/days'
import { AREA_ICONS } from './area-icons'
import type { PermissionDraft, PermissionSet } from './draft'

export type GridFilter = 'tumu' | 'acik' | 'ozel'

const NONE: PermissionSet = new Set()

/**
 * Yetki listesi: rolün ekranında, kişinin Yetkiler sekmesinde ve "Yetkilerim"de aynı. Rolden gelen yetki işaretli ama değişmez; kişiye özel
 * olan sarı; kaydedilmemiş ekleme petrol, kaldırma kırmızı ve üstü çizili.
 */
export function PermissionGrid({
  draft,
  fromRole = NONE,
  extra = false,
  until,
  locked = false,
  keepExtras = false,
  query = '',
  filter = 'tumu',
}: {
  draft: PermissionDraft
  fromRole?: PermissionSet
  /** Kişinin listesi: kayıtlı yetkiler "kişiye özel"dir */
  extra?: boolean
  /** Kişiye özel yetkinin son günü */
  until?: ReadonlyMap<Permission, string | null>
  locked?: boolean
  /** Yalnız ekleme yapılabilir (kendi yetkisini isteyen): kayıtlı ek yetkiler değişmez */
  keepExtras?: boolean
  query?: string
  filter?: GridFilter
}) {
  const { now, before } = draft
  const q = query.trim().toLocaleLowerCase('tr')
  const areas = PERMISSION_AREAS.map((area) => ({
    area,
    shown: area.items.filter(({ key, label }) => {
      if (q && !`${area.label} ${label}`.toLocaleLowerCase('tr').includes(q)) return false
      const own = now.has(key) || before.has(key)
      return filter === 'tumu' || own || (filter === 'acik' && fromRole.has(key))
    }),
  })).filter((a) => a.shown.length > 0)

  if (areas.length === 0) return <p className="dk-empty dk-empty-lg">Eşleşen yetki yok</p>
  const fixed = (key: Permission) => locked || fromRole.has(key) || (keepExtras && before.has(key))

  return (
    <div className="dk-areas">
      {areas.map(({ area, shown }) => {
        const Icon = AREA_ICONS[area.key]
        const keys = area.items.map((i) => i.key)
        const on = keys.filter((k) => now.has(k) || fromRole.has(k)).length
        const free = keys.filter((k) => !fixed(k))
        const full = on === keys.length
        return (
          <section key={area.key} className="dk-area" data-on={on > 0 || undefined} aria-label={area.label}>
            <label className="dk-area-head">
              <Check
                checked={full}
                some={on > 0 && !full}
                disabled={free.length === 0}
                aria-label={`${area.label}: tümü`}
                onChange={() => draft.set(free, !free.every((k) => now.has(k)))}
              />
              <Icon aria-hidden />
              <b>{area.label}</b>
              <span>
                {on}/{keys.length}
              </span>
            </label>
            {shown.map(({ key, label }) => {
              const state = fromRole.has(key)
                ? 'role'
                : now.has(key)
                  ? before.has(key)
                    ? extra
                      ? 'extra'
                      : 'on'
                    : 'new'
                  : before.has(key)
                    ? 'gone'
                    : undefined
              const day = until?.get(key)
              return (
                <label key={key} className="dk-perm" data-state={state} title={state === 'role' && extra ? 'Rolünden geliyor' : undefined}>
                  <Check
                    checked={now.has(key) || fromRole.has(key)}
                    disabled={fixed(key)}
                    onChange={(e) => draft.set([key], e.target.checked)}
                  />
                  <span>{label}</span>
                  {state === 'new' && <i>Yeni</i>}
                  {state === 'gone' && <i>Kalkacak</i>}
                  {state === 'extra' && <i>{day ? shortDay(day) : 'Süresiz'}</i>}
                </label>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
