import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { PlusIcon } from 'lucide-react'
import { LISTING_TRANSITIONS, type MyListingListItem, type OwnerAction, type OwnerTabStatus } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { Crumb, EmptyState, ListSearch, LoadError, PageHead, Pager, TabList } from '@/components/list-page'
import { BTN_LINE } from '@/components/list-page-styles'
import { ActionDialog, type ActionTarget } from './action-dialog'
import { actionMeta } from './action-meta'
import { ListingCard } from './listing-card'
import { ResultBanner } from './result-notice'
import { useResultNotice } from './use-result-notice'
import { useMyListings } from './queries'
import { TABS, tabOf, type Tab } from './tabs'

/**
 * İlanlarım (karar #45–#48), yeni dil (karar #86: Siparişlerim / Satışlarım ile aynı iskelet). Başlığın
 * altında tek satır özet ("18 ilan, 11 tanesi yayında · 1 tanesi düzeltme bekliyor"; yeri baştan ayrılır, sayfa kaymaz), solda
 * durum sekmeleri, sağda arama. Arama, sekme ve sayfa adreste durur (`?ara=bisiklet&durum=yayinda&sayfa=2`).
 */
export function MyListingsPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const tab = TABS.find((t) => t.slug === params.get('durum')) ?? TABS[0]
  const q = params.get('ara')?.trim() ?? ''
  const page = toPage(params.get('sayfa'))
  const listings = useMyListings({ q, status: tab.status, page })
  const result = useResultNotice()
  const [target, setTarget] = useState<ActionTarget | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const openDialog = (listing: MyListingListItem, action: OwnerAction) => {
    setTarget({ listing, action, key: Date.now() })
    setDialogOpen(true)
  }

  /** Adres: arama korunur, sekme değişince sayfa 1'e döner */
  const hrefFor = (slug: string | null, p = 1, ara = q) => {
    const next = new URLSearchParams()
    if (ara) next.set('ara', ara)
    if (slug) next.set('durum', slug)
    if (p > 1) next.set('sayfa', String(p))
    const query = next.toString()
    return query ? `?${query}` : '/ilanlarim'
  }

  /** İşlem bitti: bilgi + ilan bulunduğu sekmeden çıktıysa gittiği sekmeye bağlantı ("nereye gitti?" sorusu kalmasın) */
  const onDone = (listing: MyListingListItem, action: OwnerAction) => {
    const meta = actionMeta(action, listing.status)
    const to = LISTING_TRANSITIONS[action].to
    const dest = to === 'DELETED' ? null : tabOf(to as OwnerTabStatus)
    const moved = dest && tab.status !== undefined && dest !== tab
    toast.success(meta.success, {
      action: moved ? { label: `${dest.label} sekmesi`, onClick: () => void navigate(hrefFor(dest.slug, 1, '')) } : undefined,
    })
  }

  const counts = listings.data?.counts
  const all = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0
  const rejected = counts?.REJECTED ?? 0
  // "Kaldırılan" sekmesi yalnız böyle bir ilan varsa görünür (çoğu kullanıcıda hiç olmaz)
  const visible = TABS.filter((t) => t.status !== 'REMOVED' || t === tab || (counts?.REMOVED ?? 0) > 0)
  const nothingAtAll = counts && all === 0 && !q

  const sub =
    counts && all > 0 ? (
      <>
        {all} ilan{counts.PUBLISHED > 0 && `, ${counts.PUBLISHED} tanesi yayında`}
        {rejected > 0 && (
          <>
            {' · '}
            <Link to={hrefFor('reddedilen', 1, '')} className="font-semibold text-destructive-strong hover:underline">
              {rejected} tanesi düzeltme bekliyor
            </Link>
          </>
        )}
      </>
    ) : undefined

  return (
    <>
      <PageHead
        band
        crumbs={<Crumb>İlanlarım</Crumb>}
        title="İlanlarım"
        sub={sub}
        tools={
          !nothingAtAll && (
            <>
              <ListSearch
                value={q}
                label="İlanlarımda ara: başlık veya ilan numarası"
                placeholder="Başlık ya da ilan no"
                onChange={(v) => void navigate(hrefFor(tab.slug, 1, v.trim()), { replace: true, preventScrollReset: true })}
              />
              {/* Üst menüde sarı "İlan Ver" zaten var (ana eylem sayfada bir kez); burada sakin düğme */}
              <Link to="/ilan-ver" className={cn(BTN_LINE, 'h-11 shrink-0 gap-1.5 rounded-md px-4 max-sm:px-3')}>
                <PlusIcon className="size-4" aria-hidden />
                <span className="max-sm:sr-only">Yeni ilan ver</span>
              </Link>
            </>
          )
        }
      />
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-16 sm:px-6 sm:pt-8">
        {result.notice && <ResultBanner notice={result.notice} onDismiss={result.dismiss} />}

        {listings.isPending ? (
          <ListSkeleton />
        ) : listings.isError ? (
          <LoadError what="İlanlarınız" onRetry={() => void listings.refetch()} busy={listings.isFetching} />
        ) : nothingAtAll ? (
          <EmptyState title="Henüz ilanınız yok" action="İlk ilanınızı verin" to="/ilan-ver" />
        ) : (
          <div className="grid grid-cols-1 gap-x-11 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <TabList
              label="İlan durumu"
              tabs={visible.map((t) => ({
                slug: t.slug ?? '',
                label: t.label,
                count: t.status ? counts![t.status] : all,
                dot: t.status === 'REJECTED' && rejected > 0 ? 'err' : undefined,
              }))}
              value={tab.slug ?? ''}
              hrefFor={(slug) => hrefFor(slug || null)}
            />
            <section aria-label="İlan listesi" className="min-w-0">
              {listings.data.items.length === 0 ? (
                <Empty tab={tab} q={q} page={page} hrefFor={hrefFor} />
              ) : (
                <div
                  className={cn(
                    'overflow-hidden rounded-[0.625rem] border bg-card transition-opacity',
                    listings.isPlaceholderData && 'opacity-60',
                  )}
                >
                  <ul className="divide-y">
                    {listings.data.items.map((l) => (
                      <li
                        key={l.id}
                        // Formdan dönüldüyse düzenlenen ilan hafifçe vurgulanır (şerit kapanınca kalkar)
                        className={cn(result.notice?.listingId === l.id && 'bg-success-soft/60 shadow-[inset_3px_0_0] shadow-success')}
                      >
                        <ListingCard listing={l} onAction={(action) => openDialog(l, action)} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <Pager
                page={page}
                total={listings.data.total}
                pageSize={listings.data.pageSize}
                onPage={(p) => void navigate(hrefFor(tab.slug, p))}
              />
            </section>
          </div>
        )}

        <ActionDialog open={dialogOpen} target={target} onClose={() => setDialogOpen(false)} onDone={onDone} />
      </div>
    </>
  )
}

function Empty({
  tab,
  q,
  page,
  hrefFor,
}: {
  tab: Tab
  q: string
  page: number
  hrefFor: (slug: string | null, page?: number, ara?: string) => string
}) {
  const line = (text: string, to: string, label: string) => (
    <div className="flex flex-col items-start gap-3 py-6 text-muted-foreground">
      <p>{text}</p>
      <Link to={to} className={BTN_LINE}>
        {label}
      </Link>
    </div>
  )
  // Son ilan silinince boş kalan sayfa (ör. 2. sayfa)
  if (page > 1) return line('Bu sayfada ilan yok.', hrefFor(tab.slug), 'İlk sayfaya dön')
  if (q)
    return tab.status
      ? line(`“${q}” ile eşleşen ilan yok.`, hrefFor(null), 'Bütün ilanlarımda ara')
      : line(`“${q}” ile eşleşen ilan yok.`, hrefFor(null, 1, ''), 'Aramayı temizle')
  return line(tab.empty, hrefFor(null), 'Bütün ilanlarım')
}

function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Yükleniyor" className="grid grid-cols-1 gap-x-11 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="hidden lg:block" />
      <ul className="divide-y overflow-hidden rounded-[0.625rem] border bg-card">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="grid grid-cols-[5.5rem_1fr] gap-x-4 px-4 py-4.5 sm:grid-cols-[8rem_1fr] sm:gap-x-5 sm:px-5">
            <span className="aspect-square animate-pulse rounded-md bg-muted" />
            <span className="space-y-2.5 pt-1">
              <span className="block h-3 w-2/5 animate-pulse rounded bg-muted/70" />
              <span className="block h-4 w-3/5 animate-pulse rounded bg-muted" />
              <span className="block h-5 w-24 animate-pulse rounded bg-muted" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** "?sayfa=abc" veya "-3" gibi bozuk değerler 1. sayfa sayılır */
function toPage(value: string | null): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 ? n : 1
}
