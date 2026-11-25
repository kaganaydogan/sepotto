import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { ArrowRightIcon, ClipboardListIcon, PackageOpenIcon, PlusIcon, SearchIcon, SearchXIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { LISTING_TRANSITIONS, type MyListingListItem, type MyListingListResponse, type OwnerAction, type OwnerTabStatus } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { EmptyState, LoadError, Pager } from '@/features/admin/page-parts'
import { ActionDialog, type ActionTarget } from './action-dialog'
import { actionMeta } from './action-meta'
import { ListingCard } from './listing-card'
import { ResultBanner } from './result-notice'
import { useResultNotice } from './use-result-notice'
import { useMyListings } from './queries'
import { TABS, tabOf, type Tab } from './tabs'

/**
 * İlanlarım (karar #45–#48): sahibinin bütün ilanları durum sekmeleriyle; kartta yalnız o durumda
 * yapılabilen işlemler. Arama, sekme ve sayfa URL'de durur (`?ara=bisiklet&durum=yayinda&sayfa=2`):
 * yenileme, geri tuşu ve bağlantı paylaşımı doğru çalışır.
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

  /** Adres: arama korunur, sekme değişince sayfa 1'e döner. */
  const hrefFor = (slug: string | null, p = 1, ara = q) => {
    const next = new URLSearchParams()
    if (ara) next.set('ara', ara)
    if (slug) next.set('durum', slug)
    if (p > 1) next.set('sayfa', String(p))
    const query = next.toString()
    return query ? `?${query}` : '/ilanlarim'
  }

  /** İşlem bitti: bilgi mesajı + ilan bulunduğu sekmeden çıktıysa gittiği sekmeye bağlantı ("nereye gitti?" sorusu kalmasın). */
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
  const rejected = counts?.REJECTED ?? 0

  return (
    <div className="mx-auto max-w-5xl space-y-5 sm:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">İlanlarım</h1>
          <p className="text-sm text-muted-foreground sm:text-base">
            İlanlarınızın durumunu takip edin; satılanı tamamlandı olarak işaretleyin, gerekirse pasife alın.
          </p>
        </div>
        {/* Üst menüde altın sarısı "İlan Ver" zaten var (ana eylem sayfada bir kez); burada sakin düğme */}
        <Button asChild variant="outline" size="lg" className="h-10 bg-card px-4">
          <Link to="/ilan-ver">
            <PlusIcon aria-hidden /> Yeni ilan ver
          </Link>
        </Button>
      </header>

      {result.notice && <ResultBanner notice={result.notice} onDismiss={result.dismiss} />}

      {/* Dikkat isteyen durum: reddedilen ilan düzeltilmeyi bekliyor */}
      {rejected > 0 && tab.status !== 'REJECTED' && !q && (
        <div className="flex gap-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-950 ring-1 ring-red-600/20 ring-inset">
          <TriangleAlertIcon className="mt-px size-5 shrink-0 text-red-600" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-1.5 sm:flex-row sm:items-center">
            <p className="min-w-0 flex-1">
              <span className="font-semibold">
                {rejected === 1 ? '1 ilanınız' : `${rejected} ilanınız`} düzeltme bekliyor.
              </span>{' '}
              Moderatörün gerekçesine göre düzenleyip yeniden onaya gönderebilirsiniz.
            </p>
            <Link
              to={hrefFor('reddedilen', 1, '')}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-red-700 underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
            >
              Reddedilenleri gör <ArrowRightIcon className="size-4" aria-hidden />
            </Link>
          </div>
        </div>
      )}

      <section aria-label="İlan listesi" className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <Tabs current={tab} counts={counts} hrefFor={(slug) => hrefFor(slug)} />

        <div className="border-b bg-muted/30 px-3 py-2.5 sm:px-5">
          <SearchBox
            key={q}
            initial={q}
            onSearch={(value) => void navigate(hrefFor(tab.slug, 1, value), { preventScrollReset: true })}
          />
        </div>

        {listings.isPending ? (
          <ListSkeleton />
        ) : listings.isError ? (
          <LoadError message={listings.error.message} onRetry={() => void listings.refetch()} />
        ) : listings.data.items.length === 0 ? (
          <Empty data={listings.data} tab={tab} q={q} page={page} hrefFor={hrefFor} />
        ) : (
          <div className={cn('transition-opacity', listings.isPlaceholderData && 'opacity-60')}>
            <ul className="divide-y">
              {listings.data.items.map((l) => (
                <li
                  key={l.id}
                  // Formdan dönüldüyse düzenlenen ilan hafifçe vurgulanır (şerit kapanınca kalkar)
                  className={cn(result.notice?.listingId === l.id && 'bg-emerald-50/60 shadow-[inset_3px_0_0] shadow-emerald-500')}
                >
                  <ListingCard listing={l} onAction={(action) => openDialog(l, action)} />
                </li>
              ))}
            </ul>
            <Pager
              page={page}
              pageSize={listings.data.pageSize}
              total={listings.data.total}
              hrefFor={(p) => hrefFor(tab.slug, p)}
              className="border-t px-4 py-3 sm:px-5"
            />
          </div>
        )}
      </section>

      <ActionDialog open={dialogOpen} target={target} onClose={() => setDialogOpen(false)} onDone={onDone} />
    </div>
  )
}

function Tabs({
  current,
  counts,
  hrefFor,
}: {
  current: Tab
  counts: Record<OwnerTabStatus, number> | undefined
  hrefFor: (slug: string | null) => string
}) {
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined
  // "Kaldırılan" sekmesi yalnız böyle bir ilan varsa görünür (çoğu kullanıcıda hiç olmaz)
  const visible = TABS.filter((t) => t.status !== 'REMOVED' || t === current || (counts?.REMOVED ?? 0) > 0)
  // Telefonda sekmeler yana kayar (sağdaki solma devamı olduğunu gösterir); tablet ve üstünde sığmayan alta iner
  return (
    <nav
      aria-label="İlan durumu"
      className="overflow-x-auto border-b [scrollbar-width:none] max-md:[mask-image:linear-gradient(to_right,black_85%,transparent)]"
    >
      <ul className="flex w-max min-w-full gap-x-1 px-2 sm:px-3 md:w-auto md:flex-wrap">
        {visible.map((t) => {
          const count = t.status ? counts?.[t.status] : total
          const active = t === current
          return (
            <li key={t.label}>
              <Link
                to={hrefFor(t.slug)}
                preventScrollReset // sekme değişince sayfa en üste zıplamasın
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-12 items-center gap-2 px-3 text-sm font-medium whitespace-nowrap transition-colors',
                  'focus-visible:bg-muted focus-visible:outline-none',
                  'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full',
                  active ? 'text-primary after:bg-primary' : 'text-muted-foreground after:bg-transparent hover:text-foreground',
                )}
              >
                {t.label}
                {count !== undefined && (
                  <span
                    className={cn(
                      'min-w-6 rounded-full px-1.5 py-px text-center text-xs tabular-nums',
                      active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                      // Kullanıcının ilgilenmesi gereken sekme: reddedilen ilan düzeltilmeyi bekliyor
                      t.status === 'REJECTED' && !active && count > 0 && 'bg-red-100 text-red-800',
                    )}
                  >
                    {count}
                  </span>
                )}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** İlanlarımda arama: başlık/açıklamadaki kelime veya ilan numarası. Gönderince uygulanır (her harfte istek gitmez). */
function SearchBox({ initial, onSearch }: { initial: string; onSearch: (value: string) => void }) {
  const [value, setValue] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSearch(value.trim())
  }
  return (
    <form role="search" onSubmit={submit} className="flex gap-2 sm:max-w-md">
      <div className="relative flex-1">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="text"
          enterKeyHint="search"
          aria-label="İlanlarımda ara: başlık veya ilan numarası"
          placeholder="Başlık veya ilan no"
          value={value}
          maxLength={100}
          onChange={(e) => setValue(e.target.value)}
          className="h-9 bg-card pr-9 pl-9"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              setValue('')
              onSearch('')
            }}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <XIcon className="size-4" aria-hidden />
            <span className="sr-only">Aramayı temizle</span>
          </button>
        )}
      </div>
      <Button type="submit" variant="outline" size="lg" className="h-9 bg-card px-3.5">
        Ara
      </Button>
    </form>
  )
}

function Empty({
  data,
  tab,
  q,
  page,
  hrefFor,
}: {
  data: MyListingListResponse
  tab: Tab
  q: string
  page: number
  hrefFor: (slug: string | null, page?: number, ara?: string) => string
}) {
  // Son ilan silinince boş kalan sayfa (ör. 2. sayfa)
  if (page > 1) {
    return (
      <EmptyState icon={ClipboardListIcon} title="Bu sayfada ilan yok">
        <Button asChild variant="outline" size="sm">
          <Link to={hrefFor(tab.slug)}>İlk sayfaya dön</Link>
        </Button>
      </EmptyState>
    )
  }
  if (q) {
    return (
      <EmptyState
        icon={SearchXIcon}
        title={`"${q}" ile eşleşen ilan yok`}
        description={tab.status ? `"${tab.label}" sekmesinde aradınız. Bütün ilanlarınızda aramayı deneyin.` : 'Başlıktan farklı bir kelime veya ilan numarasını deneyin.'}
      >
        <div className="flex flex-wrap justify-center gap-2">
          {tab.status && (
            <Button asChild variant="outline" size="sm">
              <Link to={hrefFor(null)}>Bütün ilanlarımda ara</Link>
            </Button>
          )}
          <Button asChild variant="ghost" size="sm">
            <Link to={hrefFor(tab.slug, 1, '')}>Aramayı temizle</Link>
          </Button>
        </div>
      </EmptyState>
    )
  }
  const hasAny = Object.values(data.counts).some((n) => n > 0)
  if (!hasAny) {
    return (
      <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
        <span className="grid size-16 place-items-center rounded-2xl bg-primary/10 text-primary">
          <PackageOpenIcon className="size-8" aria-hidden />
        </span>
        <div className="space-y-1">
          <p className="text-lg font-semibold">Henüz ilanınız yok</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Kullanmadığınız eşyaları diğer üyelere birkaç dakikada ilan olarak sunabilirsiniz.
          </p>
        </div>
        <Button asChild variant="cta" size="lg" className="h-10 px-5">
          <Link to="/ilan-ver">
            <PlusIcon aria-hidden /> İlk ilanınızı verin
          </Link>
        </Button>
      </div>
    )
  }
  return (
    <EmptyState icon={ClipboardListIcon} title={tab.empty}>
      <Button asChild variant="outline" size="sm">
        <Link to={hrefFor(null)}>Bütün ilanlarım</Link>
      </Button>
    </EmptyState>
  )
}

function ListSkeleton() {
  return (
    <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 4 }, (_, i) => (
        <li key={i} className="grid grid-cols-[6.5rem_1fr] gap-x-4 p-4 sm:grid-cols-[10.5rem_1fr] sm:gap-x-5 sm:p-5">
          <span className="aspect-[4/3] animate-pulse rounded-xl bg-muted" />
          <span className="space-y-2.5 pt-1">
            <span className="block h-3 w-2/5 animate-pulse rounded bg-muted/70" />
            <span className="block h-4 w-3/5 animate-pulse rounded bg-muted" />
            <span className="block h-5 w-24 animate-pulse rounded bg-muted" />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** "?sayfa=abc" veya "-3" gibi bozuk değerler 1. sayfa sayılır. */
function toPage(value: string | null): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 ? n : 1
}
