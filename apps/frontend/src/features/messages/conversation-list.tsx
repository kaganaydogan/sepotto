import { useEffect, useRef, useState } from 'react'
import { Link, useNavigation } from 'react-router'
import { Loader2Icon, SearchIcon } from 'lucide-react'
import type { ConversationSummary, MessageFilter } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { avatarColor, listTime } from './format'
import { ListingThumb, LockTag } from './parts'
import { useConversations, useUnreadMessages } from './queries'

const FILTERS: [MessageFilter, string][] = [
  ['tumu', 'Tümü'],
  ['alirken', 'Alırken'],
  ['satarken', 'Satarken'],
  ['okunmamis', 'Okunmamış'],
]

/** Sol sütun: başlık, arama, süzgeç ve konuşmalar. Liste sonuna gelince sonraki sayfa kendiliğinden yüklenir. */
export function ConversationList({
  activeId,
  filter,
  onFilter,
  query,
  onQuery,
}: {
  activeId: string | undefined
  filter: MessageFilter
  onFilter: (f: MessageFilter) => void
  query: string
  onQuery: (q: string) => void
}) {
  const unread = useUnreadMessages()
  const [text, setText] = useState(query)
  // Yazarken her harfte istek gitmesin: 250 ms durunca aranır. Adres değişmeyecekse ya da bir konuşma açılıyorsa yazılmaz:
  // adres yazmak, açılmakta olan konuşmayı iptal eder ve sağ taraf boş kalır
  const search = text.trim()
  const opening = useNavigation().state !== 'idle'
  useEffect(() => {
    if (search === query || opening) return
    const t = setTimeout(() => onQuery(search), 250)
    return () => clearTimeout(t)
  }, [search, query, opening, onQuery])

  const list = useConversations(filter, query)
  const items = list.data?.pages.flatMap((p) => p.items) ?? []

  const sentinel = useRef<HTMLLIElement>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list
  useEffect(() => {
    const el = sentinel.current
    if (!el || !hasNextPage) return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && !isFetchingNextPage && void fetchNextPage(), { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  return (
    <section className="msg-list" aria-labelledby="msg-title">
      <div className="msg-list-head">
        <h1 id="msg-title" className="flex items-baseline gap-2 text-2xl font-bold tracking-[-0.03em]">
          Mesajlar
          {!!unread && <small className="text-sm font-semibold tracking-normal text-primary tabular-nums">{unread} okunmamış</small>}
        </h1>
        <label className="msg-search">
          <SearchIcon className="size-4 shrink-0" aria-hidden />
          <span className="sr-only">Konuşmalarda ara</span>
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Kişi ya da ürün ara" maxLength={80} />
        </label>
        <div className="msg-seg" role="group" aria-label="Konuşmaları süz">
          {FILTERS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => onFilter(key)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {list.isPending ? (
        <ListSkeleton />
      ) : list.isError && !list.data ? (
        <div className="grid flex-1 place-content-center gap-3 p-6 text-center text-sm text-muted-foreground">
          Konuşmalar yüklenemedi.
          <Button variant="outline" className="mx-auto h-9 rounded-full px-4" onClick={() => void list.refetch()}>
            Yeniden dene
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-muted-foreground">
          {query ? `“${query}” ile eşleşen konuşma yok.` : filter === 'tumu' ? 'Henüz konuşma yok.' : 'Bu süzgece uyan konuşma yok.'}
        </p>
      ) : (
        <ul className="msg-convs" aria-busy={list.isFetching && !list.isFetchingNextPage}>
          {items.map((c) => (
            <ConversationRow key={c.id} c={c} active={c.id === activeId} />
          ))}
          {hasNextPage && (
            <li ref={sentinel} className="grid place-items-center py-3 text-muted-foreground" aria-hidden>
              <Loader2Icon className="size-4 animate-spin" />
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

function ConversationRow({ c, active }: { c: ConversationSummary; active: boolean }) {
  const last = c.last
  const label = [
    c.other.name,
    c.listing.title,
    last ? `${last.mine ? 'Siz' : c.other.name}: ${last.body}` : '',
    c.unread ? `${c.unread} okunmamış mesaj` : '',
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <li>
      <Link
        to={`/mesajlar/${c.id}`}
        className="msg-cv outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        aria-current={active ? 'page' : undefined}
        aria-label={label}
        data-unread={c.unread > 0 || undefined}
      >
        <span className="msg-th">
          <ListingThumb url={c.listing.thumbUrl} />
          <span className="msg-who" aria-hidden>
            <i style={{ background: avatarColor(c.other.name) }}>{c.other.initials}</i>
          </span>
        </span>
        <span className="min-w-0">
          <span className="r1">
            <span className="nm">{c.other.name}</span>
            {last && <span className="tm">{listTime(last.at)}</span>}
          </span>
          <span className="it block">
            {c.role === 'seller' && <span className="font-semibold">Sizin ilanınız · </span>}
            {c.listing.title}
          </span>
          <span className="r3">
            <span className="pv">
              {last?.mine && <b>Siz: </b>}
              {last?.body}
            </span>
            <LockTag lock={c.lock} />
            {c.unread > 0 && <span className="msg-count">{c.unread > 99 ? '99+' : c.unread}</span>}
          </span>
        </span>
      </Link>
    </li>
  )
}

function ListSkeleton() {
  return (
    <ul className="msg-convs" aria-label="Konuşmalar yükleniyor" aria-busy>
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="msg-cv" aria-hidden>
          <span className="size-13 animate-pulse rounded-[0.625rem] bg-muted" />
          <span className="grid content-center gap-2">
            <span className="h-3.5 w-2/5 animate-pulse rounded bg-muted" />
            <span className="h-3 w-3/5 animate-pulse rounded bg-muted" />
            <span className="h-3 w-4/5 animate-pulse rounded bg-muted" />
          </span>
        </li>
      ))}
    </ul>
  )
}
