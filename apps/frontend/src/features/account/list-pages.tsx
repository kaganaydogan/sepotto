import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { BanIcon, ImageIcon, MessageCircleQuestionIcon, StarIcon } from 'lucide-react'
import type { ReviewedItem } from '@sepotto/shared'
import { Pager } from '@/components/list-page'
import { usePendingReviews } from '@/features/reviews/queries'
import { ItemReview } from '@/features/reviews/review-dialog'
import { Stars } from '@/features/reviews/stars'
import { ratingLabel } from '@/features/reviews/rating-format'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AccountPage, LINK, LoadFailed, Skeleton } from './account-shell'
import { WithdrawQuestion } from '@/features/questions/withdraw-question'
import { useBlockedPeople, useMyQuestions, useUnblock, useWrittenReviews } from './queries'
import { dateShort } from './format'

/*
 * Karar #91 · Hesabım'ın liste sayfaları: Değerlendirmelerim (bekleyenler · yazdıklarım), Sorularım (tümü · cevap bekleyen) ve
 * Engellediklerim. Sekme ve sayfa adreste (?sekme=, ?sayfa=). Her listede yükleniyor, boş ve hata hâli.
 */

function Tabs<T extends string>({
  value,
  tabs,
  onChange,
}: {
  value: T
  tabs: { slug: T; label: string; count?: number }[]
  onChange: (t: T) => void
}) {
  return (
    <div role="tablist" className="flex gap-7 overflow-x-auto border-b px-5 pt-4 [scrollbar-width:none] sm:px-7">
      {tabs.map((t) => (
        <button
          key={t.slug}
          type="button"
          role="tab"
          aria-selected={t.slug === value}
          onClick={() => onChange(t.slug)}
          className={cn(
            '-mb-px border-b-2 pb-3.5 text-[0.97rem] whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
            t.slug === value
              ? 'border-foreground font-semibold text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 tabular-nums">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

function Thumb({ url }: { url: string | null }) {
  return (
    <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted sm:size-18">
      {url ? (
        <img src={url} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
      )}
    </span>
  )
}

function Empty({ icon: Icon, title, children }: { icon: typeof StarIcon; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 px-6 py-14 text-center">
      <span aria-hidden className="grid size-20 place-items-center rounded-full bg-muted">
        <Icon className="size-9 text-brand-deep" strokeWidth={1.4} />
      </span>
      <h2 className="text-[1.15rem] font-semibold">{title}</h2>
      {children}
    </div>
  )
}

function usePageParam() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('sayfa')) || 1)
  const set = (patch: Record<string, string | null>) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { preventScrollReset: true },
    )
  return { params, page, set }
}

/** Son sayfadaki son kayıt gidince (geri çekilen soru) sayfa boş kalmaz: dolu olan son sayfaya geçilir */
function useFilledPage(d: { items: unknown[]; total: number; page: number; pageSize: number } | undefined, set: ReturnType<typeof usePageParam>['set']) {
  const last = d && d.total > 0 && d.items.length === 0 ? Math.ceil(d.total / d.pageSize) : null
  useEffect(() => {
    if (last !== null) set({ sayfa: last > 1 ? String(last) : null })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `set` her çizimde yenidir
  }, [last])
}

// ───────────────────────── Değerlendirmelerim ─────────────────────────

export function MyReviewsPage() {
  const { params, page, set } = usePageParam()
  const tab = params.get('sekme') === 'yazdiklarim' ? 'yazdiklarim' : 'bekleyen'
  const pending = usePendingReviews(true)
  const written = useWrittenReviews(page)
  useFilledPage(tab === 'yazdiklarim' ? written.data : undefined, set)

  return (
    <AccountPage title="Değerlendirmelerim">
      <section className="min-w-0 rounded-2xl border bg-card">
        <Tabs
          value={tab}
          onChange={(t) => set({ sekme: t === 'bekleyen' ? null : t, sayfa: null })}
          tabs={[
            { slug: 'bekleyen', label: 'Bekleyenler', count: pending.data?.total },
            { slug: 'yazdiklarim', label: 'Yazdıklarım', count: written.data?.total },
          ]}
        />
        <div className="px-5 sm:px-7">
          {tab === 'bekleyen' ? (
            pending.isPending ? (
              <div className="py-5">
                <Skeleton rows={2} height="h-20" />
              </div>
            ) : pending.isError ? (
              <div className="py-5">
                <LoadFailed message="Liste yüklenemedi." onRetry={() => void pending.refetch()} />
              </div>
            ) : pending.data.total === 0 ? (
              <Empty icon={StarIcon} title="Değerlendirme bekleyen ürününüz yok" />
            ) : (
              <ul className="account-rise">
                {pending.data.items.map(({ item, sellerName, deliveredAt }) => (
                  <ReviewRow
                    key={item.id}
                    item={item}
                    sellerName={sellerName}
                    meta={`${dateShort(deliveredAt)} tarihinde teslim edildi · ${sellerName}`}
                  />
                ))}
              </ul>
            )
          ) : written.isPending ? (
            <div className="py-5">
              <Skeleton rows={3} height="h-24" />
            </div>
          ) : written.isError ? (
            <div className="py-5">
              <LoadFailed message="Liste yüklenemedi." onRetry={() => void written.refetch()} />
            </div>
          ) : written.data.total === 0 ? (
            <Empty icon={StarIcon} title="Henüz değerlendirme yazmadınız" />
          ) : (
            <>
              {/* key: sayfa değişince satırlar yeniden yükselerek gelir */}
              <ul key={written.data.page} className="account-rise">
                {written.data.items.map(({ item, sellerName, createdAt }) => (
                  <ReviewRow key={item.id} item={item} sellerName={sellerName} meta={dateShort(createdAt)} written />
                ))}
              </ul>
              <Pager
                page={written.data.page}
                pageSize={written.data.pageSize}
                total={written.data.total}
                onPage={(p) => set({ sayfa: p > 1 ? String(p) : null })}
              />
            </>
          )}
        </div>
      </section>
    </AccountPage>
  )
}

function ReviewRow({ item, sellerName, meta, written }: { item: ReviewedItem; sellerName: string; meta: string; written?: boolean }) {
  const r = item.review
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 border-b py-5 last:border-b-0">
      <Thumb url={item.coverThumbUrl} />
      <div className="min-w-0">
        <Link to={`/ilan/${item.listingNo}`} className="text-[1rem] font-semibold break-words hover:underline">
          {item.title}
        </Link>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.9rem] text-muted-foreground">
          {written && r && !r.removed && (
            <>
              <Stars value={r.rating} size="size-3.5" />
              <span className="sr-only">{ratingLabel(r.rating)}</span>
            </>
          )}
          {meta}
        </p>
        {written && r?.comment && <p className="mt-2.5 text-[0.97rem] leading-relaxed break-words text-foreground/85">{r.comment}</p>}
        {written && r?.reply && (
          <p className="mt-2.5 border-l-2 pl-3.5 text-[0.94rem] break-words text-foreground/85">
            <b className="font-semibold text-foreground">Satıcının yanıtı</b> · {r.reply.text}
          </p>
        )}
        {written && r?.removed ? (
          <p className="mt-2 text-[0.9rem] text-destructive-strong">Kurallara uymadığı için yayından kaldırıldı.</p>
        ) : (
          <ItemReview item={item} sellerName={sellerName} />
        )}
      </div>
    </li>
  )
}

// ───────────────────────── Sorularım ─────────────────────────

export function MyQuestionsPage() {
  const { params, page, set } = usePageParam()
  const tab = params.get('sekme') === 'bekleyen' ? 'waiting' : 'all'
  const q = useMyQuestions(tab, page)
  const d = q.data
  useFilledPage(d, set)

  return (
    <AccountPage title="Sorularım">
      <section id="sorularim" aria-label="Sorularım" className="min-w-0 rounded-2xl border bg-card outline-none">
        <Tabs
          value={tab}
          onChange={(t) => set({ sekme: t === 'waiting' ? 'bekleyen' : null, sayfa: null })}
          tabs={[
            { slug: 'all', label: 'Tümü', count: d?.counts.all },
            { slug: 'waiting', label: 'Cevap bekleyen', count: d?.counts.waiting },
          ]}
        />
        <div className="px-5 sm:px-7">
          {q.isPending ? (
            <div className="py-5">
              <Skeleton rows={3} height="h-20" />
            </div>
          ) : q.isError ? (
            <div className="py-5">
              <LoadFailed
                message={q.error instanceof ApiRequestError ? q.error.message : 'Liste yüklenemedi.'}
                onRetry={() => void q.refetch()}
              />
            </div>
          ) : d!.total === 0 ? (
            <Empty icon={MessageCircleQuestionIcon} title={tab === 'waiting' ? 'Cevap bekleyen sorunuz yok' : 'Henüz soru sormadınız'} />
          ) : (
            <>
              <ul key={d!.page} className="account-rise">
                {d!.items.map((x) => (
                  <li key={x.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 border-b py-5 last:border-b-0">
                    <Thumb url={x.listing.thumbUrl} />
                    <div className="min-w-0">
                      {x.listing.open ? (
                        <Link to={`/ilan/${x.listing.number}`} className="text-[1rem] font-semibold break-words hover:underline">
                          {x.listing.title}
                        </Link>
                      ) : (
                        <span className="text-[1rem] font-semibold break-words text-foreground/70">{x.listing.title}</span>
                      )}
                      <p className="mt-0.5 text-[0.9rem] text-muted-foreground">
                        {dateShort(x.createdAt)}
                        {!x.listing.open && ' · ilan yayında değil'}
                      </p>
                      <p className="mt-2.5 text-[0.97rem] font-medium break-words">{x.text}</p>
                      {x.status === 'ANSWERED' && x.answer ? (
                        <p className="mt-2 border-l-2 pl-3.5 text-[0.95rem] break-words text-foreground/85">
                          <b className="font-semibold text-foreground">Satıcı</b> · {x.answer}
                        </p>
                      ) : x.status === 'PENDING' ? (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.9rem]">
                          <p className="min-w-0 font-semibold [overflow-wrap:anywhere] text-warning-strong">Cevap bekleniyor</p>
                          <WithdrawQuestion id={x.id} text={x.text} focusId="sorularim" />
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[0.9rem] text-muted-foreground">Yayımlanmadı</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <Pager page={d!.page} pageSize={d!.pageSize} total={d!.total} onPage={(p) => set({ sayfa: p > 1 ? String(p) : null })} />
            </>
          )}
        </div>
      </section>
    </AccountPage>
  )
}

// ───────────────────────── Engellediklerim ─────────────────────────

export function BlockedPage() {
  const blocked = useBlockedPeople()
  const unblock = useUnblock()
  const [leaving, setLeaving] = useState<string | null>(null)
  const list = blocked.data ?? []

  return (
    <AccountPage
      title="Engellediklerim"
      aside={
        <section className="rounded-2xl border bg-card px-5 py-5 sm:px-7 sm:py-6">
          <h2 className="text-[1.02rem] font-semibold tracking-[-0.01em]">Engellediğiniz kişi</h2>
          <p className="mt-1.5 text-[0.92rem] text-muted-foreground">
            Size mesaj yazamaz, siz de ona yazamazsınız. İlanlarını görmeye devam edersiniz.
          </p>
        </section>
      }
    >
      <section className="min-w-0 rounded-2xl border bg-card px-5 sm:px-7">
        {blocked.isPending ? (
          <div className="py-5">
            <Skeleton rows={2} height="h-14" />
          </div>
        ) : blocked.isError ? (
          <div className="py-5">
            <LoadFailed message="Liste yüklenemedi." onRetry={() => void blocked.refetch()} />
          </div>
        ) : list.length === 0 ? (
          <Empty icon={BanIcon} title="Engellediğiniz kimse yok" />
        ) : (
          <ul>
            {list.map((b) => (
              <li
                key={b.handle}
                className={cn('flex items-center gap-4 border-b py-4.5 last:border-b-0', leaving === b.handle && 'account-leaving')}
              >
                <span
                  aria-hidden
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-muted text-[0.9rem] font-semibold text-foreground/80"
                >
                  {b.initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">{b.name}</p>
                  <p className="text-[0.9rem] text-muted-foreground">{dateShort(b.since)} tarihinde engellendi</p>
                </div>
                <button
                  type="button"
                  className={LINK}
                  disabled={unblock.isPending}
                  onClick={() => {
                    setLeaving(b.handle)
                    setTimeout(
                      () =>
                        unblock.mutate(b.handle, {
                          onSuccess: () => toast.success('Engel kaldırıldı'),
                          onError: () => toast.error('Engel kaldırılamadı'),
                          onSettled: () => setLeaving(null),
                        }),
                      250,
                    )
                  }}
                >
                  Engeli kaldır<span className="sr-only">: {b.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AccountPage>
  )
}
