import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { MESSAGE_FILTERS, type ConversationsPage, type MessageFilter, type MessagesPage } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { ApiRequestError } from '@/lib/api'
import { useDocumentTitle } from '@/lib/document-title'
import { ConversationList } from './conversation-list'
import { MessagesArt } from './parts'
import {
  MESSAGES_KEY,
  detailKey,
  historyKey,
  useConversation,
  useConversations,
  useListingConversation,
  useStartConversation,
  useUnreadMessages,
} from './queries'
import { Thread, type ThreadModel } from './thread'
import { ThreadSide } from './thread-side'
import './messages.css'

const SIDE_KEY = 'sepotto.mesajlar.ayrinti'

/**
 * Mesajlar (karar #88). Adresler: `/mesajlar` (liste), `/mesajlar/<konuşma>` (yazışma), `/mesajlar/ilan/<no>` (ilandan
 * "Satıcıya yaz": konuşma varsa ona geçer, yoksa ilk mesaj yazılınca açılır). Süzgeç ve arama adreste (`?filtre=okunmamis&q=`).
 */
export function MessagesPage() {
  const { id, no } = useParams()
  const [params, setParams] = useSearchParams()
  const filter = (MESSAGE_FILTERS as readonly string[]).includes(params.get('filtre') ?? '')
    ? (params.get('filtre') as MessageFilter)
    : 'tumu'
  const query = params.get('q') ?? ''
  const unread = useUnreadMessages()
  useDocumentTitle(unread ? `(${unread}) Mesajlar` : 'Mesajlar')

  const setParam = useCallback(
    (key: string, value: string, fallback: string) =>
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          if (value === fallback) next.delete(key)
          else next.set(key, value)
          return next
        },
        { replace: true },
      ),
    [setParams],
  )
  const onQuery = useCallback((q: string) => setParam('q', q, ''), [setParam])

  const [side, setSide] = useState(() => localStorage.getItem(SIDE_KEY) !== '0')
  const toggleSide = () =>
    setSide((s) => {
      localStorage.setItem(SIDE_KEY, s ? '0' : '1')
      return !s
    })

  const listingNo = no && /^[1-9]\d{0,9}$/.test(no) ? Number(no) : null
  const open = !!id || no !== undefined

  // Telefonda açık yazışma tam ekran (messages.css): üst menü ve alt çubuk çekilir
  useEffect(() => {
    if (!open) return
    document.documentElement.dataset.chatOpen = ''
    return () => {
      delete document.documentElement.dataset.chatOpen
    }
  }, [open])

  const all = useConversations('tumu', '')
  const none = all.data?.pages[0]?.total === 0 && !open

  const showSide = side && open

  return (
    <div className="msg">
      <div className="msg-box" data-open={open || undefined} data-side={showSide || undefined}>
        {none ? (
          <Blank title="Henüz mesajınız yok" action={{ to: '/ilanlar', label: 'İlanlara göz at' }} wide />
        ) : (
          <>
            <ConversationList
              activeId={id}
              filter={filter}
              onFilter={(f) => setParam('filtre', f, 'tumu')}
              query={query}
              onQuery={onQuery}
            />
            {id ? (
              <OpenThread key={id} id={id} side={showSide} onToggleSide={toggleSide} />
            ) : no !== undefined ? (
              listingNo === null ? (
                <Blank title="İlan bulunamadı" action={{ to: '/mesajlar', label: 'Konuşmalara dön' }} />
              ) : (
                <DraftThread key={listingNo} no={listingNo} side={showSide} onToggleSide={toggleSide} />
              )
            ) : (
              <section className="msg-thread max-md:hidden" aria-label="Konuşma">
                <div className="msg-blank">
                  <div>
                    <MessagesArt />
                    <p className="mt-4 text-lg font-bold tracking-[-0.02em]">Bir konuşma seçin</p>
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Açılmış konuşma */
function OpenThread({ id, side, onToggleSide }: { id: string; side: boolean; onToggleSide: () => void }) {
  const qc = useQueryClient()
  // Açılıştaki okunmamış sayısı listeden okunur ("Yeni mesajlar" çizgisi); okundu bilgisi gidince liste sıfırlanır
  const [unreadAtOpen] = useState(() => {
    for (const [, d] of qc.getQueriesData<InfiniteData<ConversationsPage>>({ queryKey: [MESSAGES_KEY, 'list'] })) {
      const hit = d?.pages.flatMap((p) => p.items).find((c) => c.id === id)
      if (hit) return hit.unread
    }
    return 0
  })
  const detail = useConversation(id)
  const d = detail.data
  const model: ThreadModel | null = d ? { id: d.id, role: d.role, other: d.other, listing: d.listing, lock: d.lock } : null

  if (detail.isError && !d) {
    const gone = detail.error instanceof ApiRequestError && detail.error.status === 404
    return gone ? (
      <Blank title="Konuşma bulunamadı" action={{ to: '/mesajlar', label: 'Konuşmalara dön' }} />
    ) : (
      <Blank title="Konuşma yüklenemedi" retry={() => void detail.refetch()} />
    )
  }
  if (!model) return <ThreadLoading side={side} />
  return (
    <>
      <Thread model={model} unreadAtOpen={unreadAtOpen} side={side} onToggleSide={onToggleSide} />
      {side && <ThreadSide model={model} />}
    </>
  )
}

/** İlandan "Satıcıya yaz": konuşma varsa ona geçilir; yoksa ilk mesajla açılır */
function DraftThread({ no, side, onToggleSide }: { no: number; side: boolean; onToggleSide: () => void }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const q = useListingConversation(no)
  const start = useStartConversation()
  const d = q.data
  const model: ThreadModel | null =
    d && !d.conversationId ? { id: null, role: 'buyer', other: d.seller, listing: d.listing, lock: d.lock } : null

  if (d?.conversationId) return <Navigate to={`/mesajlar/${d.conversationId}`} replace />
  if (q.isError) {
    const e = q.error
    if (e instanceof ApiRequestError && e.code === 'OWN_LISTING') {
      return <Blank title="Bu sizin ilanınız" action={{ to: '/ilanlarim', label: 'İlanlarım' }} />
    }
    if (e instanceof ApiRequestError && e.status === 404) {
      return <Blank title="İlan bulunamadı" action={{ to: '/mesajlar', label: 'Konuşmalara dön' }} />
    }
    return <Blank title="Yüklenemedi" retry={() => void q.refetch()} />
  }
  if (!model) return <ThreadLoading side={side} />

  const onStart = async (body: string, clientMessageId: string) => {
    const r = await start.mutateAsync({ listingNo: no, body, clientMessageId })
    // Yeni konuşmanın ekranı boş açılmasın: ilk mesaj ve bilgiler hazır gelsin
    qc.setQueryData<InfiniteData<MessagesPage, string>>(historyKey(r.conversationId), {
      pages: [{ items: [r.message], hasMore: false }],
      pageParams: [''],
    })
    qc.setQueryData(detailKey(r.conversationId), { ...model, id: r.conversationId, clearedAt: null })
    void qc.invalidateQueries({ queryKey: [MESSAGES_KEY, 'listing', no] })
    void navigate(`/mesajlar/${r.conversationId}`, { replace: true })
  }

  return (
    <>
      <Thread model={model} unreadAtOpen={0} side={side} onToggleSide={onToggleSide} onStart={onStart} />
      {side && <ThreadSide model={model} />}
    </>
  )
}

function ThreadLoading({ side }: { side: boolean }) {
  return (
    <>
      <section className="msg-thread" aria-label="Konuşma yükleniyor" aria-busy>
        <div className="msg-tt">
          <span className="size-10.5 animate-pulse rounded-full bg-muted" />
          <span className="grid flex-1 gap-2">
            <span className="h-3.5 w-32 animate-pulse rounded bg-muted" />
            <span className="h-3 w-20 animate-pulse rounded bg-muted" />
          </span>
        </div>
        <div className="msg-scroll" />
      </section>
      {side && <aside className="msg-side" aria-hidden />}
    </>
  )
}

/** Boş ve hata ekranı: çizim, tek başlık, tek düğme */
function Blank({
  title,
  action,
  retry,
  wide = false,
}: {
  title: string
  action?: { to: string; label: string }
  retry?: () => void
  wide?: boolean
}) {
  return (
    <section className={wide ? 'msg-thread col-span-full' : 'msg-thread'} aria-label={title}>
      <div className="msg-blank">
        <div>
          <MessagesArt />
          <h2 className="mt-4 text-xl font-bold tracking-[-0.02em]">{title}</h2>
          {action && (
            <Button asChild className="mt-5 h-11 rounded-full bg-foreground px-5 text-background hover:bg-primary">
              <Link to={action.to}>{action.label}</Link>
            </Button>
          )}
          {retry && (
            <Button variant="outline" className="mt-5 h-11 rounded-full px-5" onClick={retry}>
              Yeniden dene
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
