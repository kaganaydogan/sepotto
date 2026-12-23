import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { ArrowUpRightIcon, ChevronLeftIcon, ChevronRightIcon, CircleCheckIcon, FileSearchIcon, LoaderIcon, TriangleAlertIcon } from 'lucide-react'
import { USER_STATUS_LABELS, type UserStatus } from '@sepotto/shared'
import { UserAvatar } from '@/components/user-avatar'
import { formatDate } from '@/features/admin-users/format'
import { ApiRequestError } from '@/lib/api'
import { EmptyState, LoadError } from './page-parts'

/** Yönetimin ayrıntı ekranlarının ortak parçaları (karar #105): kuyruk, kişi kutusu, bilgi satırları, bölüm başlığı, geri bildirim. */

// ───────────── Kuyruk ─────────────

export interface QueueItem {
  key: string
  href: string
  thumb: React.ReactNode
  title: string
  note: React.ReactNode
  active: boolean
}

/** Sol bölme: sıradaki işler; seçili olan görünür yerde durur */
export function QueuePane({
  title,
  count,
  allHref,
  items,
  state,
}: {
  title: string
  count: number
  allHref: string
  items: QueueItem[]
  state?: unknown
}) {
  const list = useRef<HTMLElement>(null)
  const active = items.find((i) => i.active)?.key
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <aside className="dk-list dk-queue" aria-label={title}>
      <header>
        <h2>
          {title} <span>{count}</span>
        </h2>
        <Link to={allHref} className="dk-btn" data-size="sm">
          Tümü
        </Link>
      </header>
      <nav ref={list} aria-label={title}>
        {items.map((i) => (
          <Link key={i.key} to={i.href} state={state} aria-current={i.active ? 'page' : undefined}>
            {i.thumb}
            <span>
              <b>{i.title}</b>
              <small>{i.note}</small>
            </span>
          </Link>
        ))}
      </nav>
    </aside>
  )
}

/** Başlığın sağında: "2/5 ‹ ›" */
export function QueueStep({
  position,
  total,
  prev,
  next,
  state,
  what,
}: {
  position: number
  total: number
  prev: string | null
  next: string | null
  state?: unknown
  /** "ilan", "şikâyet" */
  what: string
}) {
  return (
    <nav className="dk-step" aria-label="Kuyruk">
      <span>
        {position}/{total}
      </span>
      <StepLink to={prev} state={state} label={`Önceki ${what}`}>
        <ChevronLeftIcon aria-hidden />
      </StepLink>
      <StepLink to={next} state={state} label={`Sonraki ${what}`}>
        <ChevronRightIcon aria-hidden />
      </StepLink>
    </nav>
  )
}

function StepLink({ to, state, label, children }: { to: string | null; state?: unknown; label: string; children: React.ReactNode }) {
  return to ? (
    <Link to={to} state={state} className="dk-btn" data-icon data-size="sm" aria-label={label} title={label}>
      {children}
    </Link>
  ) : (
    <button type="button" className="dk-btn" data-icon data-size="sm" disabled aria-label={label}>
      {children}
    </button>
  )
}

// ───────────── Karardan sonra ─────────────

/** Karardan sonra içeriğin üstünde duran satır: sonuç ve sıradaki adım */
export function DoneBar({ tone, busy, text, children }: { tone: 'ok' | 'warn'; busy?: boolean; text: string; children?: React.ReactNode }) {
  const Icon = busy ? LoaderIcon : tone === 'ok' ? CircleCheckIcon : TriangleAlertIcon
  return (
    <div role="status" aria-busy={busy || undefined} className="dk-done" data-tone={tone}>
      <Icon aria-hidden className={busy ? 'animate-spin' : undefined} />
      <span>{text}</span>
      {children}
    </div>
  )
}

// ───────────── Bölümler ─────────────

/** Başlık şeridi + içerik */
export function Band({
  title,
  aside,
  label,
  children,
}: {
  title: string
  aside?: React.ReactNode
  label?: string
  children: React.ReactNode
}) {
  return (
    <section aria-label={label ?? title} className="dk-section">
      <h3 className="dk-band">
        {title}
        {aside}
      </h3>
      {children}
    </section>
  )
}

export interface Fact {
  label: string
  value: React.ReactNode
}

/** Etiket–değer satırları; geniş bölmede iki sütun */
export function FactGrid({ facts }: { facts: Fact[] }) {
  return (
    <div className="dk-factbox">
      <dl>
        {facts.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

// ───────────── Kişi ─────────────

const split = (name: string) => {
  const words = name.trim().split(/\s+/)
  return { firstName: words[0] ?? '', lastName: words.length > 1 ? words[words.length - 1]! : '' }
}

/** Yan bölmede kişi: kaydına bağlantı, durumu, üyeliği ve sayıları */
export function PersonPanel({
  title,
  person,
  href,
  aside,
  stats,
  links,
  children,
}: {
  title: string
  aside?: React.ReactNode
  person: { name: string; email: string; status: UserStatus; memberSince?: string }
  /** Yönetimdeki kaydı; açma yetkisi yoksa boş */
  href?: string
  /** `bad`: kırmızı (sayıysa yalnız sıfırdan büyükken) */
  stats: { label: string; value: number | string; bad?: boolean }[]
  links?: { label: string; to: string; site?: boolean }[]
  /** Sayıların altında: telefon, adres */
  children?: React.ReactNode
}) {
  const body = (
    <>
      <UserAvatar {...split(person.name)} size="sm" />
      <span>
        <b>{person.name}</b>
        <small>{person.email}</small>
      </span>
      {href && <ChevronRightIcon aria-hidden />}
    </>
  )
  return (
    <Band title={title} aside={aside}>
      {href ? (
        <Link to={href} className="dk-person">
          {body}
        </Link>
      ) : (
        <div className="dk-person">{body}</div>
      )}
      {(person.memberSince || person.status !== 'ACTIVE') && (
        <p className="dk-person-note">
          <b data-bad={person.status !== 'ACTIVE' || undefined}>{USER_STATUS_LABELS[person.status]}</b>
          {person.memberSince && `, ${formatDate(person.memberSince)} tarihinden beri üye`}
        </p>
      )}
      <dl className="dk-stats">
        {stats.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd data-bad={(s.bad && s.value !== 0) || undefined}>{typeof s.value === 'number' ? s.value.toLocaleString('tr-TR') : s.value}</dd>
          </div>
        ))}
      </dl>
      {children}
      {links && links.length > 0 && (
        <p className="dk-person-links">
          {links.map((l) =>
            l.site ? (
              <a key={l.label} href={l.to} target="_blank" rel="noopener noreferrer">
                {l.label}
                <ArrowUpRightIcon aria-hidden />
                <span className="sr-only"> (yeni sekmede açılır)</span>
              </a>
            ) : (
              <Link key={l.label} to={l.to}>
                {l.label}
              </Link>
            ),
          )}
        </p>
      )}
    </Band>
  )
}

// ───────────── Yükleniyor, bulunamadı, hata ─────────────

/** Bozuk kimlik (400) ya da olmayan kayıt (404): ikisi de "bulunamadı" */
const isMissing = (e: Error | null) => e instanceof ApiRequestError && (e.status === 404 || e.status === 400)

/** Kayıt gelene kadar ya da gelemezse masanın hâli */
export function DetailState({
  error,
  retry,
  missing,
  backHref,
  backLabel,
}: {
  /** Yoksa yükleniyor; 'missing': adres baştan geçersiz */
  error: Error | 'missing' | null
  retry?: () => void
  missing: string
  backHref: string
  backLabel: string
}) {
  return (
    <div className="dk">
      <section className="dk-main">
        {!error ? (
          <div className="dk-loading" aria-busy="true" aria-label="Yükleniyor">
            <i />
            <i />
            <div>
              <i />
              <i />
            </div>
            <i />
            <i />
          </div>
        ) : error === 'missing' || isMissing(error) ? (
          <EmptyState icon={FileSearchIcon} title={missing}>
            <Link to={backHref} className="dk-btn">
              {backLabel}
            </Link>
          </EmptyState>
        ) : (
          <LoadError message={error.message} onRetry={() => retry?.()} />
        )}
      </section>
    </div>
  )
}
