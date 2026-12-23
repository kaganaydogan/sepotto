import { Link } from 'react-router'
import { PlusIcon } from 'lucide-react'
import {
  permissionArea,
  permissionLabel,
  type ExtraPermissionRow,
  type PermissionRequestStatus,
  type PermissionRequestView,
} from '@sepotto/shared'
import { DeskButton, TimeLeft, fullName, type useDeskDialogs } from '@/features/admin/desk'
import { formatDay } from '@/features/admin/days'
import { LoadError } from '@/features/admin/page-parts'
import { Ago } from '@/features/admin/ui'
import { formatDate, formatDateTime } from '@/features/admin-users/format'
import { UserAvatar } from '@/components/user-avatar'
import { ExtraDialog, GrantDialog, RejectRequestDialog } from './dialogs'
import { useExtraPermissions, usePermissionRequests } from './queries'

interface Props {
  ended: boolean
  /** Geçerli yetki / bekleyen istek sayısı */
  count: number
  dialogs: ReturnType<typeof useDeskDialogs>
  back: React.ReactNode
}

function Head({
  title,
  view,
  ended,
  count,
  labels,
  back,
  children,
}: Omit<Props, 'dialogs'> & { title: string; view: string; labels: [string, string]; children?: React.ReactNode }) {
  const to = `/yonetim/roller?gorunum=${view}`
  return (
    <header className="dk-head">
      {back}
      <div>
        <h2 id="tablo-adi">{title}</h2>
      </div>
      <nav className="dk-seg" aria-label="Süz">
        <Link to={to} aria-current={ended ? undefined : 'page'}>
          {labels[0]}
          {count > 0 && <span>{count}</span>}
        </Link>
        <Link to={`${to}&durum=biten`} aria-current={ended ? 'page' : undefined}>
          {labels[1]}
        </Link>
      </nav>
      {children}
    </header>
  )
}

function Body<T>({
  query,
  empty,
  children,
}: {
  query: { error: Error | null; data?: T[]; refetch: () => unknown }
  empty: string
  children: (rows: T[]) => React.ReactNode
}) {
  return (
    <div className="dk-body">
      {query.data ? (
        query.data.length > 0 ? (
          children(query.data)
        ) : (
          <p className="dk-empty dk-empty-lg">{empty}</p>
        )
      ) : query.error ? (
        <LoadError message={query.error.message} onRetry={() => void query.refetch()} />
      ) : (
        <p className="dk-empty dk-empty-lg">Yükleniyor…</p>
      )}
    </div>
  )
}

function PersonCell({ user }: { user: ExtraPermissionRow['user'] }) {
  return (
    <td className="dk-person">
      <Link to={`/yonetim/kullanicilar/${user.id}?bolum=yetkiler`}>
        <UserAvatar firstName={user.firstName} lastName={user.lastName} size="sm" />
        <span>
          <b>{fullName(user)}</b>
          <small>{user.staffRole ?? 'Ekipte değil'}</small>
        </span>
      </Link>
    </td>
  )
}

/** Kişiye özel yetkiler: geçerli olanlar (süresi en yakın üstte) ya da sona erenler */
export function ExtrasTable({ ended, count, dialogs, back }: Props) {
  const query = useExtraPermissions(ended)
  const open = (r: ExtraPermissionRow, mode: 'term' | 'revoke') =>
    dialogs.show((close) => <ExtraDialog mode={mode} person={r.user} permission={r.permission} until={r.until} onClose={close} />)
  return (
    <section className="dk-main" aria-labelledby="tablo-adi">
      <Head title="Kişiye özel yetkiler" view="ozel" ended={ended} count={count} labels={['Geçerli', 'Sona erenler']} back={back}>
        <DeskButton kind="main" onClick={() => dialogs.show((close) => <GrantDialog onClose={close} />)}>
          <PlusIcon aria-hidden />
          Yetki ver
        </DeskButton>
      </Head>
      <Body query={query} empty={ended ? 'Sona eren yetki yok' : 'Kişiye özel yetki yok'}>
        {(rows) => (
          <table className="dk-table">
            <thead>
              <tr>
                <th>Kişi</th>
                <th>Yetki</th>
                <th>{ended ? 'Bitiş' : 'Kalan süre'}</th>
                <th>Gerekçe</th>
                <th className="dk-hide-1">Veren</th>
                <th>
                  <span className="sr-only">İşlem</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <PersonCell user={r.user} />
                  <td className="dk-two">
                    <b>{permissionLabel(r.permission)}</b>
                    <small>{permissionArea(r.permission).label}</small>
                  </td>
                  <td className="dk-two">
                    {r.ended ? (
                      <>
                        <b>{formatDate(r.ended.at)}</b>
                        <small>{r.ended.how === 'REVOKED' ? 'Kaldırıldı' : 'Süresi doldu'}</small>
                      </>
                    ) : (
                      <>
                        <b>
                          <TimeLeft until={r.until} />
                        </b>
                        {r.until && <small>{formatDay(r.until)}</small>}
                      </>
                    )}
                  </td>
                  <td className="dk-full dk-wrap">{r.reason}</td>
                  <td className="dk-hide-1 dk-two">
                    {r.grantedBy}
                    <small>{formatDate(r.grantedAt)}</small>
                  </td>
                  <td className="dk-end">
                    {!r.ended ? (
                      <>
                        <DeskButton
                          size="sm"
                          aria-label={`${fullName(r.user)}, ${permissionLabel(r.permission)}: süreyi değiştir`}
                          onClick={() => open(r, 'term')}
                        >
                          Süre
                        </DeskButton>
                        <DeskButton
                          size="sm"
                          className="dk-red"
                          aria-label={`${fullName(r.user)}, ${permissionLabel(r.permission)}: kaldır`}
                          onClick={() => open(r, 'revoke')}
                        >
                          Kaldır
                        </DeskButton>
                      </>
                    ) : (
                      r.user.staffRole && (
                        <DeskButton
                          size="sm"
                          aria-label={`${fullName(r.user)}, ${permissionLabel(r.permission)}: yeniden ver`}
                          onClick={() =>
                            dialogs.show((close) => <GrantDialog people={[r.user.id]} permissions={[r.permission]} onClose={close} />)
                          }
                        >
                          Yeniden ver
                        </DeskButton>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Body>
    </section>
  )
}

const RESULT: Record<PermissionRequestStatus, string> = { OPEN: 'Bekliyor', APPROVED: 'Verildi', REJECTED: 'Reddedildi' }

/** Ekip üyelerinin yetki istekleri: bekleyenler (en eskisi üstte) ya da sonuçlananlar */
export function RequestsTable({ ended, count, dialogs, back }: Props) {
  const query = usePermissionRequests(!ended)
  const grant = (r: PermissionRequestView) => dialogs.show((close) => <GrantDialog request={r} onClose={close} />)
  return (
    <section className="dk-main" aria-labelledby="tablo-adi">
      <Head title="Yetki istekleri" view="istekler" ended={ended} count={count} labels={['Bekleyen', 'Sonuçlanan']} back={back} />
      <Body query={query} empty={ended ? 'Sonuçlanan istek yok' : 'Bekleyen istek yok'}>
        {(rows) => (
          <table className="dk-table">
            <thead>
              <tr>
                <th>Kişi</th>
                <th>İstediği yetki</th>
                <th>Nedeni</th>
                <th className="dk-hide-1">Zaman</th>
                <th>{ended ? 'Sonuç' : <span className="sr-only">İşlem</span>}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <PersonCell user={r.user} />
                  <td className="dk-two dk-wrap dk-full">
                    <b>{r.permissions.map(permissionLabel).join(', ')}</b>
                  </td>
                  <td className="dk-full dk-wrap">{r.reason}</td>
                  <td className="dk-hide-1" title={formatDateTime(r.createdAt)}>
                    <Ago iso={r.createdAt} />
                  </td>
                  {ended ? (
                    <td className="dk-two dk-wrap dk-full">
                      <b className={r.status === 'REJECTED' ? 'dk-soon' : undefined}>{RESULT[r.status]}</b>
                      {r.decision && (
                        <small>
                          {formatDate(r.decision.at)}
                          {r.decision.reason && `, ${r.decision.reason}`}
                        </small>
                      )}
                    </td>
                  ) : (
                    <td className="dk-end">
                      <DeskButton
                        size="sm"
                        aria-label={`${fullName(r.user)}: isteği reddet`}
                        onClick={() => dialogs.show((close) => <RejectRequestDialog request={r} onClose={close} />)}
                      >
                        Reddet
                      </DeskButton>
                      <DeskButton size="sm" kind="main" aria-label={`${fullName(r.user)}: yetkiyi ver`} onClick={() => grant(r)}>
                        Yetkiyi ver
                      </DeskButton>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Body>
    </section>
  )
}
