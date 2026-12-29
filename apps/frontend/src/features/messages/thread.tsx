import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import {
  ArrowDownIcon,
  CheckCheckIcon,
  CheckIcon,
  ChevronLeftIcon,
  ClockIcon,
  InfoIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import type { ConversationDetail, ConversationRole, MessageLock, MessageView } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ApiRequestError } from '@/lib/api'
import { useAddToCartFlow } from '@/features/cart/use-add-to-cart-flow'
import { StarIcon } from '@/features/reviews/stars'
import { formatRating } from '@/features/reviews/rating-format'
import { Composer, LockedComposer } from './composer'
import { clock, dayKey, dayLabel, paymentWarning, tl } from './format'
import { ListingThumb, PersonAvatar } from './parts'
import { ReportDialog } from '@/features/reports/report-dialog'
import { useReported } from '@/features/reports/queries'
import { useConversationAction, useMarkRead, useMessages, useRefreshConversation, useSendMessage } from './queries'

/** Yazışmanın gösterdiği konuşma: açılmış konuşma (`id`) ya da ilandan yeni başlayan taslak (`id: null`) */
export interface ThreadModel {
  id: string | null
  role: ConversationRole
  other: ConversationDetail['other']
  listing: ConversationDetail['listing']
  lock: MessageLock | null
}

/** Gönderilmekte olan / gönderilemeyen mesaj (sunucu kaydı gelince listeden düşer) */
interface Outgoing {
  cid: string
  body: string
  at: string
  failed: string | null
}

interface Row {
  key: string
  body: string
  mine: boolean
  at: string
  readAt: string | null
  out?: Outgoing
}

const GROUP_MS = 5 * 60_000

/**
 * Ortadaki sütun. Açık konuşmada mesajlar 15 sn'de bir yenilenir; gönderilen mesaj hemen görünür (saat simgesi), sunucu
 * onaylayınca tek tik, karşı taraf okuyunca çift tik ve "Görüldü". Ekran alttayken gelen mesajla aşağı kayar; yukarıdayken
 * "Yeni mesaj" düğmesi çıkar. En üste yaklaşınca eski mesajlar yüklenir, ekran yerinde kalır.
 */
export function Thread({
  model,
  unreadAtOpen,
  side,
  onToggleSide,
  onStart,
}: {
  model: ThreadModel
  unreadAtOpen: number
  side: boolean
  onToggleSide: () => void
  /** Taslakta ilk mesaj: konuşmayı açar */
  onStart?: (body: string, cid: string) => Promise<void>
}) {
  const id = model.id
  const navigate = useNavigate()
  const history = useMessages(id ?? undefined)
  const send = useSendMessage(id ?? '')
  const { mutate: markRead } = useMarkRead()
  const action = useConversationAction()
  const [outgoing, setOutgoing] = useState<Outgoing[]>([])
  const [confirm, setConfirm] = useState<'block' | 'clear' | null>(null)
  const [reporting, setReporting] = useState(false)
  const reportedAlready = useReported({ type: 'CONVERSATION', conversationId: id ?? '' })
  const refreshConversation = useRefreshConversation()

  const server = useMemo(() => (history.data ? [...history.data.pages].reverse().flatMap((p) => p.items) : []), [history.data])
  const known = useMemo(() => new Set(server.filter((m) => m.clientMessageId).map((m) => m.clientMessageId)), [server])
  const rows: Row[] = useMemo(
    () => [
      // Kendi mesajım gönderilirken verdiğim kimlikle anılır: onaylanınca satır yeniden kurulmaz (ikinci kez kaymaz)
      ...server.map((m: MessageView) => ({ key: m.clientMessageId ?? m.id, body: m.body, mine: m.mine, at: m.at, readAt: m.readAt })),
      ...outgoing.filter((o) => !known.has(o.cid)).map((o) => ({ key: o.cid, body: o.body, mine: true, at: o.at, readAt: null, out: o })),
    ],
    [server, outgoing, known],
  )
  const loaded = !id || history.isSuccess
  const atStart = !id || (history.isSuccess && !history.hasNextPage)

  // "Yeni mesajlar" çizgisi açılıştaki okunmamış sayısına göre bir kez konur (okundu olunca kaybolmaz, okuyan yeri bulsun)
  const [marker, setMarker] = useState<string | null | undefined>(undefined)
  if (marker === undefined && loaded) {
    const incoming = rows.filter((r) => !r.mine)
    setMarker(unreadAtOpen > 0 && incoming.length >= unreadAtOpen ? incoming[incoming.length - unreadAtOpen].key : null)
  }

  // Okundu: yeni gelen mesaj görülünce (sekme önde iken) sunucuya bildirilir
  const lastIncoming = [...server].reverse().find((m) => !m.mine)?.id
  const reported = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!id || !lastIncoming) return
    const report = () => {
      if (document.visibilityState !== 'visible' || reported.current === lastIncoming) return
      reported.current = lastIncoming
      markRead(id)
    }
    report()
    document.addEventListener('visibilitychange', report)
    return () => document.removeEventListener('visibilitychange', report)
  }, [id, lastIncoming, markRead])

  // ───── Kaydırma ─────
  const scroller = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  const olderFrom = useRef<number | null>(null)
  const placed = useRef(false)
  const lastKey = useRef<string | undefined>(undefined)
  const [jump, setJump] = useState(false)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = history

  const toBottom = (smooth: boolean) => {
    const el = scroller.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'instant' })
    setJump(false)
  }

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !loaded || marker === undefined) return
    const last = rows[rows.length - 1]
    if (!placed.current) {
      placed.current = true
      const mark = el.querySelector<HTMLElement>('.msg-newmark')
      el.scrollTop = mark ? mark.offsetTop - 96 : el.scrollHeight
    } else if (olderFrom.current !== null) {
      el.scrollTop += el.scrollHeight - olderFrom.current
      olderFrom.current = null
    } else if (last && last.key !== lastKey.current) {
      if (nearBottom.current || last.mine) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
      else setJump(true)
    }
    lastKey.current = last?.key
  }, [rows, loaded, marker])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96
    if (nearBottom.current && jump) setJump(false)
    if (el.scrollTop < 120 && hasNextPage && !isFetchingNextPage && olderFrom.current === null) {
      olderFrom.current = el.scrollHeight
      void fetchNextPage().catch(() => (olderFrom.current = null))
    }
  }

  // ───── Gönderme ─────
  const deliver = async (o: Outgoing) => {
    try {
      if (id) await send.mutateAsync({ body: o.body, clientMessageId: o.cid })
      else await onStart?.(o.body, o.cid)
      setOutgoing((list) => (id ? list.filter((x) => x.cid !== o.cid) : list))
    } catch (e) {
      if (e instanceof ApiRequestError && (e.code === 'MESSAGE_LOCKED' || e.status === 429 || e.status === 404)) {
        setOutgoing((list) => list.filter((x) => x.cid !== o.cid))
        toast.error(e.message, { id: 'msg-send' })
        return
      }
      const reason = e instanceof ApiRequestError ? e.message : 'Gönderilemedi'
      setOutgoing((list) => list.map((x) => (x.cid === o.cid ? { ...x, failed: reason } : x)))
    }
  }
  const submit = (body: string) => {
    const o: Outgoing = { cid: crypto.randomUUID(), body, at: new Date().toISOString(), failed: null }
    setOutgoing((list) => [...list, o])
    nearBottom.current = true
    void deliver(o)
  }
  const retry = (o: Outgoing) => {
    setOutgoing((list) => list.map((x) => (x.cid === o.cid ? { ...x, failed: null } : x)))
    void deliver({ ...o, failed: null })
  }

  const runAction = (kind: 'block' | 'unblock' | 'clear') => {
    if (!id) return
    action.mutate(
      { id, action: kind },
      {
        onSuccess: () => {
          setConfirm(null)
          if (kind === 'clear') {
            toast.success('Konuşma silindi')
            void navigate('/mesajlar', { replace: true })
          } else toast.success(kind === 'block' ? `${model.other.name} engellendi` : 'Engel kaldırıldı')
        },
        onError: (e) => toast.error(e instanceof ApiRequestError ? e.message : 'İşlem yapılamadı. Tekrar deneyin.'),
      },
    )
  }

  const { other, listing, role } = model
  const mineSent = rows.some((r) => r.mine)
  const lastRow = rows[rows.length - 1]
  const seen = lastRow?.mine && lastRow.readAt

  return (
    <section className="msg-thread" aria-label={`${other.name} ile konuşma`}>
      {/* Başlık: kişi, puanı, seçenekler */}
      <div className="msg-tt">
        <Link to="/mesajlar" className="msg-icon-btn msg-back" aria-label="Konuşmalara dön">
          <ChevronLeftIcon className="size-5.5" aria-hidden />
        </Link>
        <PersonAvatar name={other.name} initials={other.initials} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[0.96875rem] font-bold">{other.name}</h2>
          <p className="sub">
            {role === 'buyer' ? (
              <>
                <span>Satıcı</span>
                {other.rating && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-foreground/85">
                      <StarIcon className="size-3 text-rating" />
                      {formatRating(other.rating.average)}
                    </span>
                    <span>({other.rating.count})</span>
                  </>
                )}
              </>
            ) : (
              <span>Alıcı · ilanınıza yazıyor</span>
            )}
          </p>
        </div>
        <button type="button" className="msg-icon-btn msg-info-btn" aria-label="Ayrıntılar" aria-pressed={side} onClick={onToggleSide}>
          <InfoIcon className="size-5" aria-hidden />
        </button>
        {id && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger
              className="msg-icon-btn outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              aria-label="Konuşma seçenekleri"
            >
              <MoreHorizontalIcon className="size-5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-60 p-1.5">
              {listing.open && (
                <DropdownMenuItem asChild className="px-3 py-2.5">
                  <Link to={`/ilan/${listing.number}`}>İlana git</Link>
                </DropdownMenuItem>
              )}
              {other.sellerHandle && (
                <DropdownMenuItem asChild className="px-3 py-2.5">
                  <Link to={`/satici/${other.sellerHandle}`}>Satıcının sayfası</Link>
                </DropdownMenuItem>
              )}
              {(listing.open || other.sellerHandle) && <DropdownMenuSeparator />}
              {model.lock === 'BLOCKED' ? (
                <DropdownMenuItem className="px-3 py-2.5" onSelect={() => runAction('unblock')}>
                  Engeli kaldır
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem variant="destructive" className="px-3 py-2.5" onSelect={() => setConfirm('block')}>
                  {other.name} adlı kişiyi engelle
                </DropdownMenuItem>
              )}
              <DropdownMenuItem className="px-3 py-2.5" onSelect={() => setConfirm('clear')}>
                Konuşmayı sil
              </DropdownMenuItem>
              {/* Karar #89: karşı taraf yazmışsa şikâyet edilebilir (sunucu da denetler) */}
              {server.some((m) => !m.mine) && (
                <>
                  <DropdownMenuSeparator />
                  {reportedAlready ? (
                    <DropdownMenuItem disabled className="px-3 py-2.5">
                      Şikâyet ettiniz
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem variant="destructive" className="px-3 py-2.5" onSelect={() => setReporting(true)}>
                      Şikâyet et
                    </DropdownMenuItem>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Konuşmanın ilanı */}
      <ListingStrip listing={listing} canBuy={role === 'buyer' && listing.canBuy} />

      {/* Mesajlar */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={scroller} className="msg-scroll" onScroll={onScroll} tabIndex={0} role="log" aria-label="Mesajlar" aria-live="polite" aria-relevant="additions">
          {isFetchingNextPage && (
            <div className="grid place-items-center py-2 text-muted-foreground" aria-label="Eski mesajlar yükleniyor">
              <Loader2Icon className="size-4 animate-spin" aria-hidden />
            </div>
          )}
          {atStart && <SafetyNote />}
          {!loaded ? (
            <ThreadSkeleton />
          ) : history.isError && server.length === 0 ? (
            <div className="grid place-items-center gap-3 py-10 text-center text-sm text-muted-foreground">
              Mesajlar yüklenemedi.
              <Button variant="outline" className="h-9 rounded-full px-4" onClick={() => void history.refetch()}>
                Yeniden dene
              </Button>
            </div>
          ) : (
            <MessageRows rows={rows} marker={marker ?? null} otherName={other.name} onRetry={retry} />
          )}
          {seen && <div className="msg-under">Görüldü</div>}
        </div>
        {jump && (
          <button type="button" className="msg-jump bottom-3" onClick={() => toBottom(true)}>
            <ArrowDownIcon className="size-4" aria-hidden />
            Yeni mesaj
          </button>
        )}
      </div>

      {model.lock ? (
        <LockedComposer
          lock={model.lock}
          name={other.name}
          busy={action.isPending}
          onUnblock={id ? () => runAction('unblock') : undefined}
        />
      ) : (
        <Composer
          draftKey={id ?? `ilan-${listing.number}`}
          role={role}
          showQuick={loaded && atStart && !mineSent}
          placeholder={id ? 'Mesaj yaz…' : `${other.name} adlı satıcıya yaz…`}
          autoFocus={!window.matchMedia('(pointer: coarse)').matches}
          onSend={submit}
        />
      )}

      {id && (
        <ReportDialog
          open={reporting}
          onOpenChange={setReporting}
          subject={{ type: 'CONVERSATION', conversationId: id, title: other.name, caption: listing.title, thumbUrl: listing.thumbUrl }}
          onDone={({ blocked }) => blocked && refreshConversation(id)}
        />
      )}

      <Dialog open={confirm !== null} onOpenChange={(o) => !o && !action.isPending && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{confirm === 'block' ? `${other.name} engellensin mi?` : 'Konuşma silinsin mi?'}</DialogTitle>
            <DialogDescription>
              {confirm === 'block'
                ? 'Birbirinize mesaj gönderemezsiniz. Eski mesajlar kalır; engeli istediğiniz zaman kaldırabilirsiniz.'
                : 'Konuşma yalnız sizin listenizden kalkar. Yeni mesaj gelirse yeniden görünür.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-10 rounded-full px-5" disabled={action.isPending} onClick={() => setConfirm(null)}>
              Vazgeç
            </Button>
            <Button
              className="h-10 rounded-full bg-destructive-strong px-5 text-white hover:bg-destructive-strong/90"
              disabled={action.isPending}
              onClick={() => confirm && runAction(confirm)}
            >
              {action.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
              {confirm === 'block' ? 'Engelle' : 'Sil'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function ListingStrip({ listing, canBuy }: { listing: ThreadModel['listing']; canBuy: boolean }) {
  const cart = useAddToCartFlow()
  const box = useRef<HTMLDivElement>(null)
  return (
    <div ref={box} className="msg-item">
      <ListingThumb url={listing.thumbUrl} className="msg-item-img" />
      <div className="min-w-0 flex-1">
        {listing.open ? (
          <Link to={`/ilan/${listing.number}`} className="block truncate text-sm font-semibold hover:underline">
            {listing.title}
          </Link>
        ) : (
          <p className="truncate text-sm font-semibold">{listing.title}</p>
        )}
        <p className="mt-0.5 flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
          {listing.price !== null && <b className="text-sm font-bold text-foreground tabular-nums">{tl(listing.price)}</b>}
          {listing.open ? (
            <span className="msg-pill" data-tone={listing.stock > 0 ? 'ok' : 'off'}>
              <i />
              {listing.stock > 0 ? 'Satışta' : 'Tükendi'}
            </span>
          ) : (
            <span className="msg-pill" data-tone="off">
              <i />
              Satışta değil
            </span>
          )}
        </p>
      </div>
      {canBuy && (
        <Button
          variant="cta"
          className="h-9 shrink-0 rounded-full px-3.5 text-[0.8125rem]"
          disabled={cart.pending}
          onClick={() => cart.add(listing.number, 1, box.current?.querySelector('img'))}
        >
          {cart.pendingNumber === listing.number ? <Loader2Icon className="animate-spin" aria-hidden /> : <ShoppingCartIcon aria-hidden />}
          Sepete ekle
        </Button>
      )}
      {listing.open && (
        <Button asChild variant="outline" className="h-9 shrink-0 rounded-full px-3.5 text-[0.8125rem] max-sm:hidden">
          <Link to={`/ilan/${listing.number}`}>İlana git</Link>
        </Button>
      )}
    </div>
  )
}

function SafetyNote() {
  return (
    <div className="msg-safe">
      <span className="msg-safe-ico">
        <ShieldCheckIcon className="size-4.5" aria-hidden />
      </span>
      <p>
        <b className="font-semibold text-foreground">Güvenli alışveriş:</b> ödemeyi yalnız Sepotto'da yapın. Havale ya da IBAN isteyen
        mesajlara itibar etmeyin; iade ve itiraz yalnız Sepotto'dan verilen siparişte yapılır.
      </p>
    </div>
  )
}

/** Mesajlar günlere ayrılır (yapışkan gün etiketi her günün kendi grubunda); aynı kişinin 5 dk içindeki mesajları birleşir */
function MessageRows({
  rows,
  marker,
  otherName,
  onRetry,
}: {
  rows: Row[]
  marker: string | null
  otherName: string
  onRetry: (o: Outgoing) => void
}) {
  const days: { key: string; label: string; rows: Row[] }[] = []
  for (const r of rows) {
    const k = dayKey(r.at)
    const day = days[days.length - 1]
    if (day?.key === k) day.rows.push(r)
    else days.push({ key: k, label: dayLabel(r.at), rows: [r] })
  }
  // Ekran açıldıktan sonra yazılan mesajlar kayarak girer (açılışta hepsi birden oynamasın)
  const [openedAt] = useState(() => Date.now())

  return days.map((d) => (
    <div key={d.key}>
      <div className="msg-day">
        <span>{d.label}</span>
      </div>
      {d.rows.map((r, i) => {
        const prev = d.rows[i - 1]
        const grouped = !!prev && prev.mine === r.mine && Date.parse(r.at) - Date.parse(prev.at) < GROUP_MS && r.key !== marker
        const fresh = !!r.out || Date.parse(r.at) > openedAt
        const status = r.out ? (r.out.failed ? 'başarısız' : 'gönderiliyor') : r.mine ? (r.readAt ? 'görüldü' : 'gönderildi') : ''
        return (
          <Fragment key={r.key}>
            {r.key === marker && (
              <div className="msg-newmark" role="separator">
                Yeni mesajlar
              </div>
            )}
            <div
              className="msg-row"
              data-me={r.mine || undefined}
              data-first={!grouped || undefined}
              data-new={fresh || undefined}
              data-pending={(r.out && !r.out.failed) || undefined}
              data-failed={r.out?.failed ? true : undefined}
            >
              <div className="msg-bub">
                {r.body}
                <span className="msg-meta" data-read={r.readAt ? true : undefined} aria-hidden>
                  {clock(r.at)}
                  {r.out && !r.out.failed ? (
                    <ClockIcon className="size-3" />
                  ) : r.mine && !r.out ? (
                    r.readAt ? (
                      <CheckCheckIcon className="size-3.5" />
                    ) : (
                      <CheckIcon className="size-3.5" />
                    )
                  ) : null}
                </span>
                <span className="sr-only">
                  , {r.mine ? 'siz' : otherName}, {clock(r.at)}
                  {status && `, ${status}`}
                </span>
              </div>
            </div>
            {/* Site dışı ödeme isteyen mesajda uyarı, mesajı ALAN kişiye de çıkar */}
            {!r.mine && paymentWarning(r.body) && (
              <p className="msg-warn msg-warn-in">
                <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  <b className="font-bold">Ödeme yalnız Sepotto üzerinden yapılır.</b> Site dışı ödeme isteyen kişiyi şikâyet edin.
                </span>
              </p>
            )}
            {r.out?.failed && (
              <div className="msg-under" data-failed>
                {r.out.failed} ·
                <button type="button" onClick={() => r.out && onRetry(r.out)}>
                  Yeniden dene
                </button>
              </div>
            )}
          </Fragment>
        )
      })}
    </div>
  ))
}

function ThreadSkeleton() {
  const w = ['w-48', 'w-64', 'w-40', 'w-56', 'w-36']
  return (
    <div className="grid gap-3 py-4" aria-label="Mesajlar yükleniyor" aria-busy>
      {w.map((c, i) => (
        <div key={c} className={i % 2 ? 'flex justify-end' : 'flex'} aria-hidden>
          <span className={`h-9 ${c} max-w-[70%] animate-pulse rounded-2xl bg-card`} />
        </div>
      ))}
    </div>
  )
}
