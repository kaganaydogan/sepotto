import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { CheckIcon, ExternalLinkIcon, ImageIcon, LockIcon, TriangleAlertIcon, XIcon, type LucideIcon } from 'lucide-react'
import {
  ITEM_CONDITION_LABELS,
  LISTING_STATUS_LABELS,
  WARRANTY_LABELS,
  cityByName,
  findContactInfo,
  formatPrice,
  formatShipping,
  invoiceLabel,
  type AdminListingDetail,
  type AttributeValue,
  type ListingHistoryEntry,
} from '@sepotto/shared'
import { PhotoViewer } from '@/components/listing-gallery'
import { useCan } from '@/features/admin/can'
import { useAutoNext } from '@/features/admin/decide'
import { DeskButton } from '@/features/admin/desk'
import { Band, DetailState, DoneBar, FactGrid, PersonPanel, QueuePane, QueueStep, type Fact } from '@/features/admin/desk-detail'
import { DeskTabs } from '@/features/admin/desk-list'
import { Breadcrumb, LoadError } from '@/features/admin/page-parts'
import { SiteFrame } from '@/features/admin/ui'
import { formatDateTime } from '@/features/admin-users/format'
import { ListingSitePreview } from '@/features/listing-detail/listing-detail-page'
import { listingHref } from '@/features/search/search-params'
import { DecisionPanel } from './decision-panel'
import { ListingStatusPill, ListingThumb, WAIT_CLASS, type ListingListState } from './listings-page'
import { fetchNextPending, useAdminListing, useListingSitePreview, usePendingQueue } from './queries'
import { waitInfo } from './wait'

const reviewHref = (id: string) => `/yonetim/ilanlar/${id}`

/** Karar #75, #105 · İlan inceleme: solda kuyruk, ortada ilan, sağda karar ve satıcı */
export function AdminListingReviewPage() {
  const { id = '' } = useParams()
  const listSearch = (useLocation().state as ListingListState | null)?.listSearch
  // Yalnız "?durum=..." biçimindeki değer kabul edilir; başka bir şey gelirse düz listeye dönülür
  const safeSearch = typeof listSearch === 'string' && listSearch.startsWith('?') ? listSearch : ''
  const listHref = `/yonetim/ilanlar${safeSearch}`
  const listing = useAdminListing(id)
  return (
    <>
      <Breadcrumb
        items={[
          { label: 'Yönetim', to: '/yonetim' },
          { label: 'İlanlar', to: listHref },
          { label: listing.data ? `No ${listing.data.number}` : 'İlan' },
        ]}
      />
      {listing.data ? (
        // Başka bir ilana geçince sayfanın iç durumu (seçili fotoğraf, yazılan gerekçe) sıfırlansın
        <Review key={listing.data.id} listing={listing.data} listHref={listHref} listSearch={safeSearch} />
      ) : (
        <DetailState
          error={listing.error}
          retry={() => void listing.refetch()}
          missing="İlan bulunamadı"
          backHref={listHref}
          backLabel="İlan listesine dön"
        />
      )}
    </>
  )
}

type View = 'site' | 'gecmis'

function Review({ listing, listHref, listSearch }: { listing: AdminListingDetail; listHref: string; listSearch: string }) {
  const may = useCan()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const navState: ListingListState = { listSearch }
  const [autoNext, setAutoNext] = useAutoNext('yonetim-ilan-sonraki')
  /**
   * Karardan sonra (sıradakine geçilmediyse) kuyruğa bakışın sonucu: `id` bulundu, `null` kuyruk boş; `error` bakılamadı (karar yine
   * kaydedildi); `checking` bakılıyor. "Kuyruk boş" ile "bakılamadı" karıştırılmaz: yetkili işi bitti sanmasın.
   */
  const [next, setNext] = useState<{ id: string | null } | 'error' | 'checking' | undefined>(undefined)

  // Yanıt geldiğinde hâlâ bu ilanda mı? Bu arada başka yere geçildiyse geç gelen yanıt geri çekmez
  const shownId = useRef(listing.id)
  useEffect(() => {
    shownId.current = listing.id
    return () => {
      shownId.current = ''
    }
  }, [listing.id])

  // Yalnız kuyruğa bakar: "Yeniden dene" kararı tekrar göndermez
  const findNext = () => {
    const from = listing.id
    setNext('checking')
    fetchNextPending(from).then(
      (id) => {
        if (shownId.current !== from) return
        if (autoNext && id) navigate(reviewHref(id), { state: navState })
        else setNext({ id })
      },
      () => shownId.current === from && setNext('error'),
    )
  }

  const pending = listing.status === 'PENDING_REVIEW'
  const { queue } = listing
  const picked = params.get('gorunum')
  const view: View | null = picked === 'site' || picked === 'gecmis' ? picked : null
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    body.current?.scrollTo({ top: 0 })
  }, [view])

  const context = (
    <>
      <LastDecision listing={listing} />
      <PersonPanel
        title="Satıcı"
        person={listing.owner}
        href={may('user.view') ? `/yonetim/kullanicilar/${listing.owner.id}` : undefined}
        stats={[
          { label: 'Yayında', value: listing.owner.listingCounts.PUBLISHED },
          { label: 'Bekleyen', value: listing.owner.listingCounts.PENDING_REVIEW },
          { label: 'Ret', value: listing.owner.listingCounts.REJECTED, bad: true },
          { label: 'Kaldırılan', value: listing.owner.listingCounts.REMOVED, bad: true },
        ]}
        links={[
          { label: 'Tüm ilanları', to: `/yonetim/ilanlar?durum=tumu&sahip=${listing.owner.id}` },
          { label: 'Satıcı sayfası', to: `/satici/${listing.owner.handle}`, site: true },
        ]}
      />
      {pending && (
        <Band title="Yasaklı ilanlar">
          <ul className="dk-rules">
            {['İlaç ve tıbbi malzeme', 'Silah', 'Kişisel ya da gizli bilgi', 'Başkasına ait ürün'].map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </Band>
      )}
    </>
  )
  const facts = [listing.condition && ITEM_CONDITION_LABELS[listing.condition].toLocaleLowerCase('tr'), listing.city].filter(Boolean)
  const wait = pending ? waitInfo(listing.updatedAt) : null

  return (
    <div className={queue ? 'dk dk-three' : 'dk dk-main-side'} data-detail>
      {queue && <Queue id={listing.id} state={navState} />}
      <section className="dk-main" aria-label="İlan">
        <header className="dk-head">
          <div>
            <h1>
              <Highlighted text={listing.title || 'Başlıksız ilan'} />
            </h1>
            <p>
              <b>{formatPrice(listing.price, listing.currency)}</b>
              {facts.length > 0 && `, ${facts.join(', ')}`}
              {wait && (
                <>
                  , <b className={WAIT_CLASS[wait.level]}>{wait.label === 'az önce' ? 'az önce geldi' : `${wait.label} bekliyor`}</b>
                </>
              )}
            </p>
          </div>
          {!pending && <ListingStatusPill status={listing.status} />}
          {listing.status === 'PUBLISHED' && (
            <a className="dk-btn" href={listingHref(listing.number)} target="_blank" rel="noopener noreferrer">
              Sitede aç
              <ExternalLinkIcon aria-hidden />
              <span className="sr-only"> (yeni sekmede)</span>
            </a>
          )}
          {queue && (
            <QueueStep
              what="ilan"
              position={queue.position}
              total={queue.total}
              prev={queue.prevId && reviewHref(queue.prevId)}
              next={queue.nextId && reviewHref(queue.nextId)}
              state={navState}
            />
          )}
        </header>
        <div className="dk-tabline">
          <DeskTabs
            label="Görünüm"
            state={navState}
            replace
            tabs={[
              { key: 'bilgi', label: 'Bilgiler', href: '?', active: view === null },
              { key: 'site', label: pending ? 'Sitede görünümü' : 'Sitedeki hâli', href: '?gorunum=site', active: view === 'site' },
              { key: 'gecmis', label: 'Geçmiş', href: '?gorunum=gecmis', active: view === 'gecmis', count: listing.history.length },
            ]}
          />
        </div>
        {next === 'error' ? (
          <DoneBar tone="warn" text="Karar kaydedildi; sıradaki ilan kontrol edilemedi.">
            <DeskButton size="sm" onClick={findNext}>
              Yeniden dene
            </DeskButton>
            <Link to={listHref} className="dk-btn" data-size="sm">
              Listeye dön
            </Link>
          </DoneBar>
        ) : next === 'checking' ? (
          <DoneBar tone="ok" busy text="Karar kaydedildi. Sıradaki ilana bakılıyor…" />
        ) : (
          next && (
            <DoneBar
              tone="ok"
              text={next.id ? 'Karar kaydedildi. Kuyrukta sırada bekleyen ilan var.' : 'Karar kaydedildi. Kuyrukta bekleyen başka ilan yok.'}
            >
              {next.id ? (
                <Link to={reviewHref(next.id)} state={navState} className="dk-btn" data-size="sm">
                  Sıradaki ilanı incele
                </Link>
              ) : (
                <Link to={listHref} className="dk-btn" data-size="sm">
                  Listeye dön
                </Link>
              )}
            </DoneBar>
          )
        )}
        <div ref={body} className="dk-body" key={view ?? 'bilgi'}>
          {view === 'site' ? <SiteView listing={listing} /> : view === 'gecmis' ? <History entries={listing.history} /> : <Info listing={listing} />}
          <div className="dk-narrow dk-context">{context}</div>
        </div>
      </section>
      {listing.allowedActions.length > 0 ? (
        <DecisionPanel
          listing={listing}
          autoNext={autoNext}
          onAutoNext={setAutoNext}
          // Karar kuyruktaki ilana verildiyse sıradakine geçilir (yayındaki ilanı kaldırmak kuyruk işi değildir: kalınır)
          onDecided={() => pending && findNext()}
          skip={queue?.nextId ? { to: reviewHref(queue.nextId), state: navState } : undefined}
          context={context}
        />
      ) : (
        <aside className="dk-side dk-wide-only" aria-label="Karar ve satıcı">
          <div className="dk-side-body">{context}</div>
        </aside>
      )}
    </div>
  )
}

function Queue({ id, state }: { id: string; state: ListingListState }) {
  const queue = usePendingQueue()
  return (
    <QueuePane
      title="Kuyruk"
      count={queue.data?.total ?? 0}
      allHref="/yonetim/ilanlar"
      state={state}
      items={(queue.data?.items ?? []).map((l) => {
        const wait = waitInfo(l.updatedAt)
        return {
          key: l.id,
          href: reviewHref(l.id),
          thumb: <ListingThumb url={l.coverThumbUrl} />,
          title: l.title || 'Başlıksız ilan',
          note: (
            <>
              {formatPrice(l.price, l.currency)}, <span className={WAIT_CLASS[wait.level]}>{wait.label}</span>
            </>
          ),
          active: l.id === id,
        }
      })}
    />
  )
}

/** Karar verilemiyorsa nedeni; verilmiş karar varsa kim, ne zaman, neden */
function LastDecision({ listing }: { listing: AdminListingDetail }) {
  const last = listing.history.find((h) => h.actor.role === 'STAFF')
  const locked = listing.isOwnListing
    ? 'Kendi ilanınız hakkında karar veremezsiniz'
    : listing.status === 'PENDING_REVIEW' && listing.allowedActions.length === 0
      ? 'Karar verme yetkiniz yok'
      : null
  return (
    <>
      {locked && (
        <p className="dk-lock px-4 py-3">
          <LockIcon aria-hidden />
          {locked}
        </p>
      )}
      {last && (
        <Band title={listing.status === 'PENDING_REVIEW' ? 'Önceki karar' : 'Son karar'}>
          <div className="dk-verdict">
            <b data-bad={last.toStatus !== 'PUBLISHED' || undefined}>{DECISION[last.toStatus] ?? LISTING_STATUS_LABELS[last.toStatus]}</b>
            {last.reason && <p>{last.reason}</p>}
            <small>
              {last.actor.name}, {formatDateTime(last.createdAt)}
            </small>
          </div>
        </Band>
      )}
    </>
  )
}
const DECISION: Partial<Record<ListingHistoryEntry['toStatus'], string>> = {
  PUBLISHED: 'Onaylandı',
  REJECTED: 'Düzeltme istendi',
  REMOVED: 'Yayından kaldırıldı',
}

// ───────────── Bilgiler ─────────────

function Info({ listing }: { listing: AdminListingDetail }) {
  const categoryPath = listing.category ? [listing.category.parentName, listing.category.name].filter(Boolean).join(' › ') : 'Kategori yok'
  const facts: Fact[] = [
    {
      label: 'Kategori',
      value: `${categoryPath}${listing.category && !listing.category.isActive ? ' (kapalı)' : ''}`,
    },
    { label: 'Durum', value: listing.condition ? ITEM_CONDITION_LABELS[listing.condition] : '—' },
    { label: 'Marka', value: listing.brand ? <Highlighted text={listing.brand} /> : '—' },
    { label: 'Şehir', value: listing.city ?? '—' },
    { label: 'Fiyat', value: formatPrice(listing.price, listing.currency) },
    // Kargo fiyatla birlikte değerlendirilir (karar #81): düşük fiyat + yüksek kargo
    { label: 'Kargo', value: formatShipping(listing.shippingPayer, listing.shippingFee) },
    { label: 'Fatura', value: listing.hasInvoice === null ? 'Belirtilmemiş' : invoiceLabel(listing.hasInvoice) },
    { label: 'Garanti', value: listing.warranty ? WARRANTY_LABELS[listing.warranty] : 'Belirtilmemiş' },
    { label: 'Stok', value: `${listing.stock} adet` },
    ...listing.attributes.map((a) => ({
      label: a.label,
      value: typeof a.value === 'string' ? <Highlighted text={a.value} /> : formatValue(a.value),
    })),
    { label: 'Oluşturulma', value: formatDateTime(listing.createdAt) },
  ]
  return (
    <>
      <div className="dk-review">
        <Photos listing={listing} />
        <Checks listing={listing} categoryPath={categoryPath} />
      </div>
      <Band title="Açıklama">
        <p className="dk-prose">
          {listing.description ? <Highlighted text={listing.description} /> : 'Açıklama yok'}
        </p>
      </Band>
      <Band title="İlan bilgileri">
        <FactGrid facts={facts} />
      </Band>
    </>
  )
}

/** Fotoğraf kesilmez (yasaklı içerik, ürünün üstündeki etiket: her köşesi görülmeli). Tıklayınca tam ekran, ok tuşlarıyla geçilir. */
function Photos({ listing }: { listing: AdminListingDetail }) {
  const { photos } = listing
  const [at, setAt] = useState(0)
  const [open, setOpen] = useState(false)
  const shown = photos[Math.min(at, photos.length - 1)]
  if (!shown) {
    return (
      <section aria-label="Fotoğraflar" className="dk-photos">
        <p className="dk-nophoto">
          <ImageIcon aria-hidden /> Fotoğraf yok
        </p>
      </section>
    )
  }
  return (
    <section aria-label="Fotoğraflar" className="dk-photos">
      <button type="button" onClick={() => setOpen(true)} aria-label={`${at + 1}. fotoğrafı tam ekran aç`}>
        <img key={shown.id} src={shown.url} alt={`${listing.title}, ${at + 1}. fotoğraf`} decoding="async" />
      </button>
      {photos.length > 1 && (
        <ul>
          {photos.map((p, n) => (
            <li key={p.id}>
              <button type="button" aria-label={`${n + 1}. fotoğraf`} aria-pressed={n === at} onClick={() => setAt(n)}>
                <img src={p.thumbUrl} alt="" loading="lazy" decoding="async" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <PhotoViewer photos={photos} title={listing.title} index={at} onIndexChange={setAt} open={open} onOpenChange={setOpen} />
    </section>
  )
}

type CheckRow = { tone: 'ok' | 'warn' | 'bad'; title: string; detail: string }
const CHECK_ICON: Record<CheckRow['tone'], { icon: LucideIcon; say: string }> = {
  ok: { icon: CheckIcon, say: 'Sorun yok: ' },
  warn: { icon: TriangleAlertIcon, say: 'Dikkat: ' },
  bad: { icon: XIcon, say: 'Engel: ' },
}

/**
 * Otomatik denetim: kuralları yetkilinin önüne koyar, KARAR VERMEZ (yanlış pozitif olabilir). İletişim bilgisi her serbest yazı alanında AYRI
 * aranır; kapalı kategori ve askıdaki hesap sunucudan gelir; satıcının geçmişi durum geçmişinden (silinen ilanın eski reddi de sayılır).
 * Sorunlu olan üstte.
 */
function Checks({ listing, categoryPath }: { listing: AdminListingDetail; categoryPath: string }) {
  const contacts = contactFields(listing).flatMap((f) =>
    findContactInfo(f.text).map((m) => `${f.label}: ${m.kind === 'phone' ? 'telefon' : 'e-posta'}`),
  )
  const { past } = listing.owner
  const last = listing.history[0]
  const pending = listing.status === 'PENDING_REVIEW'
  const rows: CheckRow[] = []

  // Satış koşulu (karar #69): sunucu bu ilanda "Onayla"yı sunmaz; nedeni burada yazar
  if (pending && (listing.currency !== 'TRY' || !listing.city || !cityByName(listing.city))) {
    rows.push({ tone: 'bad', title: 'Satış koşulu eksik', detail: 'Fiyat TL ve şehir listeden olmalı; onaylanamaz' })
  }
  if (listing.category && !listing.category.isActive) {
    rows.push({
      tone: pending ? 'bad' : 'warn',
      title: 'Kategori kapalı',
      detail: pending ? `${categoryPath}; onaylanamaz` : `${categoryPath}; ilan kimseye görünmüyor`,
    })
  }
  if (listing.photos.length === 0) rows.push({ tone: 'bad', title: 'Fotoğraf yok', detail: 'Ürünün fotoğrafı olmalı' })
  if (contacts.length > 0) {
    rows.push({ tone: 'warn', title: 'İletişim bilgisi olabilir', detail: `${[...new Set(contacts)].join(', ')} işaretlendi` })
  }
  if (pending && last && isPublishedEdit(last)) {
    rows.push({
      tone: 'warn',
      title: 'Yayındaki ilan düzenlendi',
      detail: last.reason ? `Değişenler: ${last.reason}` : 'Onaylanana kadar listelerde görünmüyor',
    })
  }
  if (listing.owner.status === 'SUSPENDED') {
    rows.push({ tone: 'warn', title: 'Satıcının hesabı askıda', detail: 'Hesap açılana kadar ilanları görünmez' })
  }
  if (past.removed > 0) {
    rows.push({ tone: 'warn', title: `Satıcının ${past.removed} ilanı kaldırılmış`, detail: 'Tekrarlayan ihlal olabilir' })
  }
  if (listing.photos.length > 0) rows.push({ tone: 'ok', title: `${listing.photos.length} fotoğraf`, detail: 'Ürünle uyuşuyor mu bakın' })
  if (contacts.length === 0) rows.push({ tone: 'ok', title: 'İletişim bilgisi yok', detail: 'Yazı alanlarının hepsi tarandı' })
  if (listing.category?.isActive) rows.push({ tone: 'ok', title: 'Kategori açık', detail: categoryPath })
  if (past.removed === 0) {
    rows.push(
      past.rejected > 0
        ? { tone: 'ok', title: `Satıcının ${past.rejected} ilanı reddedilmiş`, detail: 'Kaldırılmış ilanı yok' }
        : { tone: 'ok', title: 'Satıcının geçmişi temiz', detail: 'Ret ya da kaldırma yok' },
    )
  }

  return (
    <section aria-label="Otomatik denetim" className="dk-checks">
      <ul>
        {rows.map((r) => {
          const { icon: Icon, say } = CHECK_ICON[r.tone]
          return (
            <li key={r.title} data-tone={r.tone}>
              <Icon aria-hidden />
              <span>
                <span className="sr-only">{say}</span>
                <b>{r.title}</b>
                <small>{r.detail}</small>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** İletişim bilgisi aranan serbest yazı alanları; her biri ayrı taranır (bir alanın sonu ötekinin başıyla birleşmesin) */
function contactFields(l: AdminListingDetail): { label: string; text: string }[] {
  return [
    { label: 'Başlık', text: l.title },
    { label: 'Marka', text: l.brand ?? '' },
    ...l.attributes.flatMap((a) => (typeof a.value === 'string' ? [{ label: a.label, text: a.value }] : [])),
    { label: 'Açıklama', text: l.description },
  ]
}

/** Metinde iletişim bilgisi gibi görünen parçaları işaretler */
function Highlighted({ text }: { text: string }) {
  const parts: React.ReactNode[] = []
  let at = 0
  for (const m of findContactInfo(text)) {
    if (m.start > at) parts.push(text.slice(at, m.start))
    parts.push(<mark key={m.start}>{m.value}</mark>)
    at = m.end
  }
  parts.push(text.slice(at))
  return <>{parts}</>
}

function formatValue(v: AttributeValue): string {
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır'
  if (typeof v === 'number') return v.toLocaleString('tr-TR')
  return v
}

// ───────────── Sitede görünümü ─────────────

/** Karar #93 · ilan sitede nasıl görünüyor / onaylanırsa nasıl görünecek (sitenin kendi parçalarıyla, basılamaz) */
function SiteView({ listing }: { listing: AdminListingDetail }) {
  const preview = useListingSitePreview(listing.id, true)
  if (preview.isPending) return <div className="dk-sitewait" aria-busy="true" aria-label="Yükleniyor" />
  if (preview.isError) return <LoadError message={preview.error.message} onRetry={() => void preview.refetch()} />
  return (
    <SiteFrame
      caption={listing.status === 'PUBLISHED' ? 'Alıcılar ilanı böyle görüyor' : 'Onaylanırsa alıcılar böyle görecek'}
      address={`${location.host}/ilan/${listing.number}`}
      width={1180}
      phones
    >
      <ListingSitePreview listing={preview.data} />
    </SiteFrame>
  )
}

// ───────────── Geçmiş ─────────────

/** En yeni üstte: ne oldu, gerekçe, kim, ne zaman */
function History({ entries }: { entries: ListingHistoryEntry[] }) {
  if (entries.length === 0) return <p className="dk-empty">Kayıt yok</p>
  return (
    <ol className="dk-timeline" aria-label="Durum geçmişi">
      {entries.map((e) => (
        <li key={e.id} data-staff={e.actor.role === 'STAFF' || undefined}>
          <b data-bad={(e.actor.role === 'STAFF' && e.toStatus !== 'PUBLISHED') || undefined}>{historyLabel(e)}</b>
          {e.reason && <p>{isPublishedEdit(e) ? `Değişenler: ${e.reason}` : e.reason}</p>}
          <small>
            {e.actor.name}, {e.actor.role === 'OWNER' ? 'satıcı' : 'yönetim'}, {formatDateTime(e.createdAt)}
          </small>
        </li>
      ))}
    </ol>
  )
}

/** Sahibin yayındaki ilanı düzenlemesi: bu satırda gerekçe yerine "neler değişti" yazılır. */
function isPublishedEdit(e: ListingHistoryEntry): boolean {
  return e.actor.role === 'OWNER' && e.fromStatus === 'PUBLISHED' && e.toStatus === 'PENDING_REVIEW'
}

function historyLabel(e: ListingHistoryEntry): string {
  switch (e.toStatus) {
    case 'DRAFT':
      return 'Taslağı oluşturdu'
    case 'PENDING_REVIEW':
      if (e.fromStatus === 'PUBLISHED') return 'Yayındaki ilanı düzenledi, yeniden onaya düştü'
      return e.fromStatus === 'DRAFT' ? 'Onaya gönderdi' : 'Yeniden onaya gönderdi'
    case 'PUBLISHED':
      return e.actor.role === 'STAFF' ? 'Onayladı' : 'Yeniden yayına aldı'
    case 'REJECTED':
      return 'Düzeltme istedi'
    case 'REMOVED':
      return 'Yayından kaldırdı'
    case 'INACTIVE':
      return 'Pasife aldı'
    case 'COMPLETED':
      return 'Tamamlandı'
    case 'DELETED':
      return 'Sildi'
  }
}
