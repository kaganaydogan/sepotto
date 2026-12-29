import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { LockIcon } from 'lucide-react'
import {
  REPORT_PRIORITY_REPORTERS,
  REPORT_REASON_LABELS,
  REPORT_TARGET_LABELS,
  REPORT_TARGET_SLUGS,
  formatPrice,
  type ReportCaseDetail,
  type ReportCaseItem,
  type ReportEntry,
  type ReportTarget,
} from '@sepotto/shared'
import { UserAvatar } from '@/components/user-avatar'
import { useCan } from '@/features/admin/can'
import { useAutoNext } from '@/features/admin/decide'
import { Band, DetailState, DoneBar, PersonPanel, QueuePane, QueueStep } from '@/features/admin/desk-detail'
import { Breadcrumb } from '@/features/admin/page-parts'
import { Flag, SiteLink } from '@/features/admin/ui'
import { ListingStatusPill } from '@/features/admin-listings/listings-page'
import { shortDayTime } from '@/features/admin-orders/parts'
import { formatDate, formatDateTime } from '@/features/admin-users/format'
import { Stars } from '@/features/reviews/stars'
import { listingHref } from '@/features/search/search-params'
import { cn } from '@/lib/utils'
import { CaseDecision } from './case-decision'
import { CaseThumb, URGENT_REASONS } from './parts'
import { caseHref, useReportCase, useReportCases } from './queries'
import { CaseStatusPill, type CaseListState } from './reports-page'

const TYPE_BY_SLUG = Object.fromEntries(Object.entries(REPORT_TARGET_SLUGS).map(([t, s]) => [s, t])) as Record<string, ReportTarget>

/** Karar #89, #105 · şikâyet dosyası: solda açık şikâyetler, ortada şikâyetler ve içerik, sağda karar ve şikâyet edilen */
export function AdminReportCasePage() {
  const { type: slug = '', id = '' } = useParams()
  const location = useLocation()
  // Konuşma vakası kişi kişidir: adresteki ?kisi= (karar #89)
  const person = new URLSearchParams(location.search).get('kisi') ?? undefined
  const listSearch = (location.state as CaseListState | null)?.listSearch
  const safeSearch = typeof listSearch === 'string' && listSearch.startsWith('?') ? listSearch : ''
  const listHref = `/yonetim/sikayetler${safeSearch}`
  const type = TYPE_BY_SLUG[slug]
  return (
    <>
      <Breadcrumb
        items={[
          { label: 'Yönetim', to: '/yonetim' },
          { label: 'Şikâyetler', to: listHref },
          { label: type ? `${REPORT_TARGET_LABELS[type]} şikâyeti` : 'Şikâyet' },
        ]}
      />
      {type ? (
        <CaseLoader key={`${type}:${id}:${person ?? ''}`} type={type} id={id} person={person} listHref={listHref} listSearch={safeSearch} />
      ) : (
        <DetailState error="missing" missing="Şikâyet bulunamadı" backHref={listHref} backLabel="Şikâyetlere dön" />
      )}
    </>
  )
}

function CaseLoader(props: { type: ReportTarget; id: string; person?: string; listHref: string; listSearch: string }) {
  const c = useReportCase(props.type, props.id, props.person)
  if (c.data) return <Case c={c.data} listHref={props.listHref} listSearch={props.listSearch} />
  return (
    <DetailState
      error={c.error}
      retry={() => void c.refetch()}
      missing="Şikâyet bulunamadı"
      backHref={props.listHref}
      backLabel="Şikâyetlere dön"
    />
  )
}

function caseTitle(c: ReportCaseDetail): string {
  if (c.type === 'REVIEW') return c.review?.itemTitle ?? c.listing.title
  if (c.type === 'CONVERSATION') return c.person.name
  return c.listing.title
}

const hrefOf = (i: ReportCaseItem) => caseHref(i.type, i.targetId, i.subject.person.id)

function Case({ c, listHref, listSearch }: { c: ReportCaseDetail; listHref: string; listSearch: string }) {
  const may = useCan()
  const navigate = useNavigate()
  const navState: CaseListState = { listSearch }
  const [autoNext, setAutoNext] = useAutoNext('yonetim-sikayet-sonraki')
  // Karardan sonra (sıradakine geçilmediyse) sıradaki dosyanın adresi; `null`: başka açık dosya yok
  const [after, setAfter] = useState<string | null | undefined>(undefined)
  const open = useReportCases({ status: 'OPEN', type: undefined, q: '', page: 1 })
  const queue = open.data?.items ?? []
  const at = queue.findIndex((i) => i.type === c.type && i.targetId === c.targetId && i.subject.person.id === c.person.id)
  const isOpen = c.upTo !== null
  const inQueue = isOpen && at >= 0
  // Aynı kişinin aynı hedefe tek açık şikâyeti olur: açık şikâyet sayısı = kişi sayısı
  const reporters = c.open.length
  const canDecide = isOpen && c.canDecide && may('report.decide')
  const hrefAt = (i: number) => (queue[i] ? hrefOf(queue[i]) : null)
  const upcoming = hrefAt(at + 1) ?? (at > 0 ? hrefAt(0) : null)

  const context = (
    <>
      {isOpen && !canDecide && (
        <p className="dk-lock px-4 py-3">
          <LockIcon aria-hidden />
          {c.canDecide ? 'Karar verme yetkiniz yok' : 'Bu dosyayla ilginiz var; başka bir yetkili karar verir'}
        </p>
      )}
      <PersonPanel
        title="Şikâyet edilen"
        person={c.person}
        href={may('user.view') ? `/yonetim/kullanicilar/${c.person.id}` : undefined}
        stats={[
          { label: 'Şikâyet', value: c.person.past.cases },
          { label: 'İşlem yapılan', value: c.person.past.actioned, bad: true },
        ]}
        links={may('listing.view') ? [{ label: 'İlanları', to: `/yonetim/ilanlar?durum=tumu&sahip=${c.person.id}` }] : undefined}
      />
    </>
  )

  return (
    <div className={inQueue ? 'dk dk-three' : 'dk dk-main-side'} data-detail>
      {inQueue && (
        <QueuePane
          title="Açık"
          count={open.data?.total ?? 0}
          allHref="/yonetim/sikayetler"
          state={navState}
          items={queue.map((i, n) => ({
            key: hrefOf(i),
            href: hrefOf(i),
            thumb: <CaseThumb type={i.type} url={i.subject.thumbUrl} />,
            title: i.type === 'CONVERSATION' ? i.subject.person.name : i.subject.title,
            note: `${REPORT_TARGET_LABELS[i.type]}, ${i.reporters} kişi`,
            active: n === at,
          }))}
        />
      )}
      <section className="dk-main" aria-label="Şikâyet dosyası">
        <header className="dk-head">
          <div>
            <h1>{caseTitle(c)}</h1>
            <p>
              {REPORT_TARGET_LABELS[c.type]} şikâyeti
              {isOpen && `, ${reporters} kişi`}
            </p>
          </div>
          {isOpen
            ? reporters >= REPORT_PRIORITY_REPORTERS && <Flag tone="danger">Öncelikli</Flag>
            : c.history[0] && <CaseStatusPill status={c.history[0].status} />}
          {inQueue && (
            <QueueStep
              what="şikâyet"
              position={at + 1}
              total={open.data?.total ?? queue.length}
              prev={hrefAt(at - 1)}
              next={hrefAt(at + 1)}
              state={navState}
            />
          )}
        </header>
        {after !== undefined && (
          <DoneBar tone="ok" text={after ? 'Karar kaydedildi. Sırada bekleyen şikâyet var.' : 'Karar kaydedildi. Başka açık şikâyet yok.'}>
            <Link to={after ?? listHref} state={navState} className="dk-btn" data-size="sm">
              {after ? 'Sıradakini incele' : 'Şikâyetlere dön'}
            </Link>
          </DoneBar>
        )}
        <div className="dk-body">
          {c.open.length > 0 && (
            <Band title="Şikâyetler" aside={<span>{c.open.length}</span>}>
              <ReportList entries={c.open} />
            </Band>
          )}
          {c.type === 'CONVERSATION' && c.conversation && <Conversation c={c} conv={c.conversation} />}
          {c.type === 'REVIEW' && c.review && <Review c={c} review={c.review} />}
          {c.question && <Question c={c} question={c.question} />}
          <Listing c={c} canOpen={may('listing.view')} />
          {c.history.length > 0 && (
            <Band title="Geçmiş kararlar" aside={<span>{c.history.length}</span>}>
              <ol className="dk-timeline">
                {c.history.map((h) => (
                  <li key={h.resolvedAt} data-staff>
                    <b data-bad={h.status === 'ACTIONED' || undefined}>{h.status === 'ACTIONED' ? 'İşlem yapıldı' : 'Kapatıldı'}</b>
                    {h.resolution && <p>{h.resolution}</p>}
                    <small>
                      {h.resolvedBy ?? 'Kendiliğinden'}, {formatDateTime(h.resolvedAt)}
                    </small>
                    <details className="dk-more">
                      <summary>{h.reports.length} şikâyeti göster</summary>
                      <ReportList entries={h.reports} />
                    </details>
                  </li>
                ))}
              </ol>
            </Band>
          )}
          <div className="dk-narrow dk-context">{context}</div>
        </div>
      </section>
      {canDecide ? (
        <CaseDecision
          c={c}
          autoNext={autoNext}
          onAutoNext={setAutoNext}
          skip={inQueue && upcoming ? { to: upcoming, state: navState } : undefined}
          context={context}
          onDecided={() => {
            if (autoNext && upcoming) navigate(upcoming, { state: navState })
            else setAfter(upcoming)
          }}
        />
      ) : (
        <aside className="dk-side dk-wide-only" aria-label="Karar ve kişi">
          <div className="dk-side-body">{context}</div>
        </aside>
      )}
    </div>
  )
}

function ReportList({ entries }: { entries: ReportEntry[] }) {
  return (
    <ul className="dk-reports">
      {entries.map((r) => {
        const [first = '', ...rest] = (r.reporter?.name ?? '').split(' ')
        return (
          <li key={r.id}>
            <UserAvatar firstName={first || '?'} lastName={rest.at(-1) ?? ''} size="sm" />
            <div>
              <p>
                <b title={r.reporter?.email}>{r.reporter?.name ?? 'Şikâyet eden gizli'}</b>
                <span className={cn(URGENT_REASONS.includes(r.reason) && 'dk-soon')}>{REPORT_REASON_LABELS[r.reason]}</span>
              </p>
              {r.description && <p>{r.description}</p>}
            </div>
            <time dateTime={r.createdAt} title={formatDateTime(r.createdAt)}>
              {shortDayTime(r.createdAt)}
            </time>
          </li>
        )
      })}
    </ul>
  )
}

function Listing({ c, canOpen }: { c: ReportCaseDetail; canOpen: boolean }) {
  const l = c.listing
  const [more, setMore] = useState(false)
  const own = c.type === 'LISTING'
  const long = l.description.length > 320
  const cover = l.photos[0]
  return (
    <Band
      title={own ? 'Şikâyet edilen ilan' : 'İlan'}
      aside={canOpen && <Link to={`/yonetim/ilanlar/${l.id}`}>İlanı aç</Link>}
    >
      <div className="dk-subject">
        {cover && (
          <a href={cover.url} target="_blank" rel="noreferrer" aria-label="Kapak fotoğrafı, yeni sekmede">
            <img src={own ? cover.url : cover.thumbUrl} alt="" loading="lazy" />
          </a>
        )}
        <div>
          <p>
            <b>
              {l.status === 'PUBLISHED' ? (
                <SiteLink to={listingHref(l.number)} title="İlanı sitede aç">
                  {l.title}
                </SiteLink>
              ) : (
                l.title
              )}
            </b>
          </p>
          <p>
            <b className="tabular-nums">{formatPrice(l.price, 'TRY')}</b>
            {l.city && `, ${l.city}`}, satıcı {l.seller.name}
          </p>
          {own && l.description && (
            <p className={cn('whitespace-pre-line', long && !more && 'line-clamp-4')}>{l.description}</p>
          )}
          {own && long && (
            <button type="button" className="dk-textlink" onClick={() => setMore((v) => !v)}>
              {more ? 'Daha az göster' : 'Devamını oku'}
            </button>
          )}
          <p className="dk-subject-foot">
            <small>
              No {l.number}
              {l.categoryPath && `, ${l.categoryPath}`}
            </small>
            <ListingStatusPill status={l.status} />
          </p>
          {own && l.photos.length > 1 && <PhotoRow label="Fotoğraflar" photos={l.photos} />}
        </div>
      </div>
    </Band>
  )
}

function PhotoRow({ label, photos }: { label: string; photos: { id: string; url: string; thumbUrl: string }[] }) {
  return (
    <ul className="dk-photorow" aria-label={label}>
      {photos.map((p, i) => (
        <li key={p.id}>
          <a href={p.url} target="_blank" rel="noreferrer" aria-label={`Fotoğraf ${i + 1}, yeni sekmede`}>
            <img src={p.thumbUrl} alt="" loading="lazy" />
          </a>
        </li>
      ))}
    </ul>
  )
}

function Review({ c, review: r }: { c: ReportCaseDetail; review: NonNullable<ReportCaseDetail['review']> }) {
  return (
    <Band title="Şikâyet edilen değerlendirme" aside={r.status === 'REMOVED' && <span>Kaldırıldı</span>}>
      <div className="dk-quote">
        <Stars value={r.rating} size="size-4" />
        <p>{r.comment ?? 'Yorum yazılmamış'}</p>
        <small>
          {c.person.name}, <time dateTime={r.createdAt}>{formatDate(r.createdAt)}</time>
          {r.editedAt && ', düzenlendi'}
        </small>
        {r.photos.length > 0 && <PhotoRow label="Değerlendirme fotoğrafları" photos={r.photos} />}
        {r.reply && (
          <div>
            <b>Satıcının yanıtı</b>
            <p>{r.reply}</p>
          </div>
        )}
      </div>
    </Band>
  )
}

/** Soran şikâyet edilen kişidir; cevabı ilan sahibi yazmıştır */
function Question({ c, question: q }: { c: ReportCaseDetail; question: NonNullable<ReportCaseDetail['question']> }) {
  return (
    <Band title="Şikâyet edilen soru" aside={q.status === 'REMOVED' && <span>Kaldırıldı</span>}>
      <div className="dk-quote">
        <p>{q.text}</p>
        <small>
          {c.person.name}, <time dateTime={q.askedAt}>{formatDate(q.askedAt)}</time>
        </small>
        {q.answer && (
          <div>
            <b>Satıcının cevabı</b>
            <p>{q.answer}</p>
          </div>
        )}
      </div>
    </Band>
  )
}

/** Şikâyet anına kadarki yazışma: şikâyet edilen kişinin mesajları solda ve işaretli */
function Conversation({ c, conv }: { c: ReportCaseDetail; conv: NonNullable<ReportCaseDetail['conversation']> }) {
  const reported: 'buyer' | 'seller' = conv.buyer.id === c.person.id ? 'buyer' : 'seller'
  return (
    <Band title="Yazışma" aside={<span>şikâyet anına kadar</span>}>
      <ol className="dk-chat">
        {conv.truncated && <li className="dk-chat-cut">Daha eski mesajlar gösterilmiyor</li>}
        {conv.messages.map((m, i) => {
          const from = m.from === 'buyer' ? conv.buyer : conv.seller
          const named = i === 0 || conv.messages[i - 1]!.from !== m.from
          return (
            <li key={m.id} data-reported={m.from === reported || undefined}>
              {named && (
                <small>
                  {from.name}
                  {m.from === reported && <b>şikâyet edilen</b>}
                </small>
              )}
              <p>
                {m.body}
                <time dateTime={m.createdAt} title={formatDateTime(m.createdAt)}>
                  {shortDayTime(m.createdAt)}
                </time>
              </p>
            </li>
          )
        })}
      </ol>
    </Band>
  )
}
