import { Fragment, useState } from 'react'
import { Link } from 'react-router'
import { CheckIcon, DownloadIcon } from 'lucide-react'
import { PERMISSION_AREAS, type Permission, type StaffMember, type StaffRoleView } from '@sepotto/shared'
import { Check, DeskButton, fullName } from '@/features/admin/desk'
import { AREA_ICONS } from './area-icons'

/** Rolleri yan yana gösterir; "Yalnız farklar" açıkken düzenlenen rollerde aynı olan satırlar gizlenir */
export function CompareRoles({
  roles,
  admins,
  members,
  back,
}: {
  roles: StaffRoleView[]
  admins: number
  members: StaffMember[]
  back: React.ReactNode
}) {
  const [onlyDiff, setOnlyDiff] = useState(false)
  const areas = PERMISSION_AREAS.map((area) => ({
    area,
    items: area.items.filter(({ key }) => !onlyDiff || new Set(roles.map((r) => r.permissions.includes(key))).size > 1),
  })).filter((a) => a.items.length > 0)
  const holders = (key: Permission) => members.filter((m) => m.extras.includes(key))

  const download = () => {
    const rows = [
      ['Alan', 'Yetki', ...roles.map((r) => r.name), 'Sistem Yöneticisi', 'Kişiye özel'],
      ...PERMISSION_AREAS.flatMap((a) =>
        a.items.map((i) => [
          a.label,
          i.label,
          ...roles.map((r) => (r.permissions.includes(i.key) ? 'Var' : '')),
          'Var',
          holders(i.key).map(fullName).join(', '),
        ]),
      ),
    ]
    const text = `\uFEFF${rows.map((r) => r.map(cell).join(';')).join('\r\n')}`
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
    Object.assign(document.createElement('a'), { href: url, download: 'sepotto-yetkiler.csv' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <section className="dk-main" aria-labelledby="karsilastir">
      <header className="dk-head">
        {back}
        <div>
          <h2 id="karsilastir">Rolleri karşılaştır</h2>
        </div>
        <label className="dk-toggle">
          <Check checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />
          Yalnız farklar
        </label>
        <DeskButton onClick={download}>
          <DownloadIcon aria-hidden />
          CSV indir
        </DeskButton>
      </header>
      <div className="dk-body">
        {areas.length === 0 ? (
          <p className="dk-empty dk-empty-lg">Roller arasında fark yok</p>
        ) : (
          <table className="dk-matrix">
            <thead>
              <tr>
                <th scope="col">Yetki</th>
                {roles.map((r) => (
                  <th key={r.id} scope="col">
                    <Link to={`/yonetim/roller/${r.id}`}>{r.name}</Link>
                    <small>{r.members} kişi</small>
                  </th>
                ))}
                <th scope="col">
                  <Link to="/yonetim/roller/yonetici">Sistem Yöneticisi</Link>
                  <small>{admins} kişi</small>
                </th>
                <th scope="col">Kişiye özel</th>
              </tr>
            </thead>
            <tbody>
              {areas.map(({ area, items }) => {
                const Icon = AREA_ICONS[area.key]
                return (
                  <Fragment key={area.key}>
                    <tr className="dk-band">
                      <th colSpan={roles.length + 3} scope="rowgroup">
                        <Icon aria-hidden />
                        {area.label}
                      </th>
                    </tr>
                    {items.map((i) => (
                      <tr key={i.key}>
                        <th scope="row">
                          {i.label}
                          {i.personal && <em className="dk-tag">Kişisel veri</em>}
                        </th>
                        {roles.map((r) => (
                          <td key={r.id}>
                            {r.permissions.includes(i.key) ? <CheckIcon aria-label="Var" /> : <span className="sr-only">Yok</span>}
                          </td>
                        ))}
                        <td>
                          <CheckIcon aria-label="Var" />
                        </td>
                        <td>
                          {holders(i.key).map((m, n) => (
                            <Fragment key={m.id}>
                              {n > 0 && ', '}
                              <Link to={`/yonetim/kullanicilar/${m.id}?bolum=yetkiler`}>{fullName(m)}</Link>
                            </Fragment>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

/** Tablolama programında formül gibi çalışmasın: = + - @ ile başlayan hücre düz yazı olur (sunucudaki CSV'lerle aynı kural) */
const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`
