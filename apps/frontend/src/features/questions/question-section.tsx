import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { ClockIcon, EyeOffIcon, Loader2Icon } from 'lucide-react'
import {
  ANSWER_MAX,
  ANSWER_MIN,
  QUESTION_INBOX_LIMIT,
  QUESTION_MAX,
  QUESTION_MIN,
  REASON_MAX,
  answerQuestionSchema,
  askQuestionSchema,
  reasonRequiredSchema,
  type InboxQuestion,
  type ListingDetail,
  type OwnQuestion,
  type PublicQuestion,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { cn } from '@/lib/utils'
import { ReauthCancelled } from '@/features/admin/reauth-request'
import { useMe } from '@/features/auth/use-me'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { formatDate } from '@/features/admin-users/format'
import { ReportLink } from '@/features/reports/report-dialog'
import { WithdrawQuestion } from './withdraw-question'
import { useAnswerQuestion, useAskQuestion, useListingQuestions, useRejectQuestion, useRemoveQuestion } from './queries'

/*
 * Karar #82 · İlan sayfasının "Soru ve cevap" bölümü.
 * Sıra: satıcıya cevap bekleyen sorular → sorana henüz yayımlanmamış kendi soruları → herkese açık sorular ve cevaplar →
 * "Satıcıya soru sor". Soranın adı hiçbir yerde yazılmaz. Cevap bir kez verilir, değiştirilemez.
 */

/** Açılışta gösterilen cevaplanmış soru sayısı; "Tüm soruları göster" gerisini açar */
const FIRST_SHOWN = 5

/** Soru ya da cevapta satır sonları korunur; boşluksuz uzun metin kutudan taşmaz */
const TEXT = 'whitespace-pre-line [overflow-wrap:anywhere]'

/** Durumu değişmiş soruya işlem (başka sekmede cevaplandı, moderatör kaldırdı): bölüm tazelenir, form kapanır */
const STALE_CODES = ['QUESTION_ALREADY_ANSWERED', 'QUESTION_REMOVED', 'QUESTION_WITHDRAWN', 'QUESTION_NOT_FOUND', 'LISTING_NOT_FOUND']
const isStale = (e: unknown) => e instanceof ApiRequestError && STALE_CODES.includes(e.code)

export function QuestionSection({ listing: l }: { listing: ListingDetail }) {
  const query = useListingQuestions(l.number)
  // Kodun 12 saati dolunca sunucu yetkiyi göstermez; düğme yine durur, basınca kod sorulur (karar #110)
  const mayRemove = useMe().data?.permissions.includes('question.remove') && !l.isOwn
  const inbox = query.data?.pages[0]?.inbox
  // Satıcı bir soruyu cevaplayınca ya da yayımlamayınca soru kutudan çıkar, odaktaki düğmesi de kaybolur: odak sıradaki sorunun
  // "Cevapla" düğmesine, soru kalmadıysa bölüm başlığına geçer (bölüm yenilendikten SONRA, soru gerçekten çıkınca)
  const leaving = useRef<{ id: string; index: number } | null>(null)
  useEffect(() => {
    const left = leaving.current
    if (!left || !inbox || inbox.some((q) => q.id === left.id)) return
    const buttons = document.querySelectorAll<HTMLElement>('#soru-ve-cevap [data-inbox-answer]')
    const target = buttons[Math.min(left.index, buttons.length - 1)] ?? document.getElementById('soru-ve-cevap-baslik')
    if (target) {
      if (target.tagName === 'H2') target.tabIndex = -1
      target.focus()
    }
    leaving.current = null
  }, [inbox])

  if (query.isPending) {
    return (
      <div aria-busy="true" aria-label="Sorular yükleniyor" className="space-y-3">
        <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-muted/70" />
      </div>
    )
  }
  // Yalnız hiç veri yokken bütün bölüm hata gösterir; sonraki sayfa yüklenemezse yüklenenler kalır (hata "Daha fazla"nın yanında)
  if (!query.data) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border px-4 py-3.5 text-sm">
        <span className="min-w-0 flex-1">
          <b className="block font-semibold">Sorular yüklenemedi</b>
          <span className="text-muted-foreground">{query.error?.message}</span>
        </span>
        <Button variant="outline" className="h-10 px-4" onClick={() => void query.refetch()}>
          Tekrar dene
        </Button>
      </div>
    )
  }

  const first = query.data.pages[0]!
  // Sayfalar arasında kayma olursa (bu arada yeni cevap geldi) aynı soru iki kez yazılmaz
  const seen = new Set<string>()
  const answered = query.data.pages.flatMap((p) => p.answered.items).filter((q) => !seen.has(q.id) && seen.add(q.id))
  const total = query.data.pages.at(-1)!.answered.total

  return (
    <div className="space-y-8">
      {first.inbox.length > 0 && <Inbox number={l.number} questions={first.inbox} onLeave={(id, index) => (leaving.current = { id, index })} />}
      {first.mine.length > 0 && <OwnQuestions questions={first.mine} />}
      <AnsweredList
        questions={answered}
        total={total}
        hasMore={query.hasNextPage}
        loadingMore={query.isFetchingNextPage}
        moreFailed={query.isFetchNextPageError}
        loadMore={() => void query.fetchNextPage()}
        isOwn={l.isOwn}
        moderateIn={first.canModerate || mayRemove ? l.number : null}
      />
      <AskArea number={l.number} canAsk={first.canAsk} blocked={first.askBlocked} />
    </div>
  )
}

/**
 * Form kapanınca odak onu açan düğmeye döner. Kapanma çizildikten SONRA (etki): gönderim zaman uyumsuz bittiğinde düğme ancak
 * React yeniden çizince ekrandadır; bir sonraki kareye güvenmek yarışır.
 */
function useReturnFocus(open: boolean, button: React.RefObject<HTMLButtonElement | null>) {
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus()
    wasOpen.current = open
  }, [open, button])
}

/** Herkese açık sorular: önce 5 tanesi, "Tüm soruları göster" gerisini açar; sunucuda daha varsa sırayla istenir */
function AnsweredList({
  questions,
  total,
  hasMore,
  loadingMore,
  moreFailed,
  loadMore,
  isOwn,
  moderateIn,
}: {
  questions: PublicQuestion[]
  total: number
  hasMore: boolean
  loadingMore: boolean
  /** Sonraki sayfa yüklenemedi: düğmenin yanında söylenir, düğme yeniden dener */
  moreFailed: boolean
  loadMore: () => void
  isOwn: boolean
  /** Moderatör ve yöneticide ilan numarası: her soruda "Kaldır" */
  moderateIn: number | null
}) {
  const [all, setAll] = useState(false)
  const [removing, setRemoving] = useState<PublicQuestion | null>(null)
  const [focusFrom, setFocusFrom] = useState<number | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const shown = all ? questions : questions.slice(0, FIRST_SHOWN)

  // "Göster" düğmesi kaybolunca odak boşa düşmesin: yeni açılan ilk soruya geçer
  useEffect(() => {
    if (focusFrom === null) return
    const item = listRef.current?.children[focusFrom] as HTMLElement | undefined
    if (!item) return
    item.focus()
    setFocusFrom(null)
  }, [focusFrom, shown.length])

  if (questions.length === 0) {
    return (
      <p className="text-[0.95rem] text-muted-foreground">
        {isOwn ? 'Henüz cevaplanmış soru yok.' : 'Henüz cevaplanmış soru yok. Ürünle ilgili merak ettiğinizi satıcıya sorabilirsiniz.'}
      </p>
    )
  }

  return (
    <div>
      <ul ref={listRef} aria-label="Sorular ve cevaplar">
        {shown.map((q) => (
          <li key={q.id} tabIndex={-1} className="border-b py-4 outline-none first:pt-0 focus-visible:ring-3 focus-visible:ring-ring/50">
            <p className={cn('text-[0.94rem] font-semibold', TEXT)}>{q.text}</p>
            <div className="mt-2 border-l-3 border-primary pl-3.5 text-[0.9rem] leading-relaxed text-foreground/85">
              <p className={TEXT}>{q.answer}</p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[0.78rem] text-muted-foreground">
                <p>
                  Satıcı · <time dateTime={q.answeredAt}>{formatDate(q.answeredAt)}</time>
                  {q.mine && ' · Sizin sorunuz'}
                </p>
                {/* Karar #128: kendi sorusunda ve kendi ilanında yok; yetkili "Kaldır"ı kullanır */}
                {!q.mine && !isOwn && moderateIn === null && (
                  <ReportLink className="text-[0.78rem]" subject={{ type: 'QUESTION', questionId: q.id, title: q.text, caption: q.answer }} />
                )}
              </div>
            </div>
            {moderateIn !== null && (
              <Button
                variant="ghost"
                className="mt-2 h-9 px-2.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setRemoving(q)}
                aria-label={`Kaldır: ${q.text.slice(0, 60)}`}
              >
                Kaldır
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!all && total > FIRST_SHOWN && (
        <button
          type="button"
          onClick={() => {
            setAll(true)
            setFocusFrom(FIRST_SHOWN)
          }}
          className="mt-3 text-sm font-semibold text-primary hover:underline"
        >
          Tüm soruları göster ({total})
        </button>
      )}
      {all && hasMore && (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => {
            setFocusFrom(questions.length)
            loadMore()
          }}
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline disabled:opacity-60"
        >
          {loadingMore && <Loader2Icon className="size-4 animate-spin" aria-hidden />}
          {moreFailed ? 'Tekrar dene' : 'Daha fazla soru göster'}
        </button>
      )}
      {all && hasMore && moreFailed && !loadingMore && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          Sorular yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.
        </p>
      )}
      {moderateIn !== null && <RemoveDialog number={moderateIn} question={removing} onClose={() => setRemoving(null)} />}
    </div>
  )
}

/** Sorana: henüz yayımlanmamış kendi soruları (cevap bekliyor ya da yayımlanmadı). Yalnız kendisi görür. */
function OwnQuestions({ questions }: { questions: OwnQuestion[] }) {
  return (
    <section aria-labelledby="own-questions-heading" className="rounded-md border p-4.5 sm:p-5">
      <h3 id="own-questions-heading" className="font-semibold">
        Sorularınız
      </h3>
      <p className="mt-1 text-[0.82rem] text-muted-foreground">Yalnız siz görüyorsunuz.</p>
      <ul className="mt-3">
        {questions.map((q) => (
          <li key={q.id} className="border-t py-3 first:border-t-0 first:pt-1 last:pb-0">
            <p className={cn('text-[0.92rem]', TEXT)}>{q.text}</p>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[0.8rem] text-muted-foreground">
              <p className="flex items-center gap-1.5">
                {q.status === 'PENDING' ? (
                  <>
                    <ClockIcon className="size-3.5 shrink-0" aria-hidden />
                    <span>
                      Satıcının cevabı bekleniyor · <time dateTime={q.askedAt}>{formatDate(q.askedAt)}</time>
                    </span>
                  </>
                ) : (
                  <>
                    <EyeOffIcon className="size-3.5 shrink-0" aria-hidden />
                    Yayımlanmadı: satıcı ya da Sepotto bu soruyu yayımlamadı.
                  </>
                )}
              </p>
              {q.status === 'PENDING' && <WithdrawQuestion id={q.id} text={q.text} focusId="soru-ve-cevap-baslik" />}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** İlan sahibine: cevap bekleyen sorular (en eski önce). Her birine cevap ya da "Yayımlama". */
function Inbox({
  number,
  questions,
  onLeave,
}: {
  number: number
  questions: InboxQuestion[]
  /** Soru cevaplandı ya da yayımlanmadı (ya da bu arada başkası yaptı): kutudan çıkacak */
  onLeave: (id: string, index: number) => void
}) {
  return (
    <section aria-labelledby="inbox-heading" className="rounded-md border border-primary/35 p-4.5 sm:p-5">
      <h3 id="inbox-heading" className="font-semibold">
        Cevap bekleyen sorular ({questions.length})
      </h3>
      <p className="mt-1 text-[0.82rem] leading-relaxed text-muted-foreground">
        Cevap ilanda herkese açık görünür ve sonradan değiştirilemez.
        {questions.length >= QUESTION_INBOX_LIMIT &&
          ` Bir seferde en eski ${QUESTION_INBOX_LIMIT} soru gösterilir; cevapladıkça sıradakiler gelir.`}
      </p>
      <ul className="mt-2">
        {questions.map((q, i) => (
          <InboxItem key={q.id} number={number} question={q} onLeave={() => onLeave(q.id, i)} />
        ))}
      </ul>
    </section>
  )
}

function InboxItem({ number, question: q, onLeave }: { number: number; question: InboxQuestion; onLeave: () => void }) {
  const [answering, setAnswering] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const answer = useAnswerQuestion(number)
  const answerButton = useRef<HTMLButtonElement>(null)

  const close = () => setAnswering(false)
  useReturnFocus(answering, answerButton)

  return (
    <li className="border-t py-3.5 first:border-t-0 last:pb-0">
      <p className={cn('text-[0.94rem] font-semibold', TEXT)}>{q.text}</p>
      <p className="mt-1 text-[0.78rem] text-muted-foreground">
        Soruldu: <time dateTime={q.askedAt}>{formatDate(q.askedAt)}</time>
      </p>
      {answering ? (
        <div className="mt-3">
          <TextForm
            kind="answer"
            id={`answer-${q.id}`}
            label="Cevabınız"
            submitLabel="Cevabı yayımla"
            onCancel={close}
            onSubmit={async (text) => {
              try {
                await answer.mutateAsync({ id: q.id, text })
                onLeave()
                toast.success('Cevabınız yayımlandı.')
              } catch (e) {
                if (!isStale(e)) throw e
                onLeave()
                toast.error((e as ApiRequestError).message)
              }
            }}
          />
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button ref={answerButton} data-inbox-answer className="h-10 px-4" onClick={() => setAnswering(true)}>
            Cevapla
          </Button>
          <Button variant="ghost" className="h-10 px-3 text-muted-foreground" onClick={() => setRejecting(true)}>
            Yayımlama
          </Button>
        </div>
      )}
      <RejectDialog number={number} question={q} open={rejecting} onClose={() => setRejecting(false)} onLeave={onLeave} />
    </li>
  )
}

/** "Yayımlama" onayı: geri alınamaz; odak "Vazgeç"te başlar. İstek sürerken pencere kapanmaz. */
function RejectDialog({
  number,
  question,
  open,
  onClose,
  onLeave,
}: {
  number: number
  question: InboxQuestion
  open: boolean
  onClose: () => void
  onLeave: () => void
}) {
  const reject = useRejectQuestion(number)
  const [error, setError] = useState<string | null>(null)
  const busy = reject.isPending

  const confirm = () => {
    setError(null)
    reject.mutate(question.id, {
      onSuccess: () => {
        onLeave()
        onClose()
        toast.success('Soru yayımlanmayacak.')
      },
      onError: (e) => {
        if (isStale(e)) {
          onLeave()
          onClose()
          toast.error(e.message)
        } else setError(e.message)
      },
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent showCloseButton={false} className="gap-5 sm:max-w-md">
        <DialogHeader className="pr-0">
          <DialogTitle>Bu soru yayımlanmasın mı?</DialogTitle>
          <DialogDescription className="sr-only">İşlemin sonucu aşağıda açıklanıyor.</DialogDescription>
        </DialogHeader>
        <p className={cn('rounded-md bg-muted/60 px-3.5 py-2.5 text-sm', TEXT)}>{question.text}</p>
        <ul className="space-y-2 text-sm">
          {[
            'Soru ilanda görünmez ve cevaplanamaz.',
            'Soran, sorusunun yayımlanmadığını görür.',
            'Bu işlem geri alınamaz. Uygunsuz bir soruysa bildirmek yerine yayımlamamanız yeterli.',
          ].map((p) => (
            <li key={p} className="flex gap-2.5">
              <span aria-hidden className="mt-[0.45rem] size-1.5 shrink-0 rounded-full bg-destructive" />
              {/* Dar ekranda büyük yazıyla uzun kelime ("yayımlanmadığını") pencereden taşmasın */}
              <span className="min-w-0 [overflow-wrap:anywhere]">{p}</span>
            </li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" size="lg" className="h-10" onClick={onClose} disabled={busy} autoFocus>
            Vazgeç
          </Button>
          <Button size="lg" className="h-10 bg-destructive text-white hover:bg-destructive/90" onClick={confirm} disabled={busy}>
            {busy && <Loader2Icon className="animate-spin" aria-hidden />}
            Yayımlama
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * "Satıcıya soru sor": misafir giriş sayfasına gider, girişten sonra aynı ilana döner (soru kendiliğinden gönderilmez).
 * Kendi ilanında ya da tükenen ilanda düğme yerine neden yazılır.
 */
function AskArea({ number, canAsk, blocked }: { number: number; canAsk: boolean; blocked: 'OWN_LISTING' | 'SOLD_OUT' | null }) {
  const { data: me, isPending: mePending } = useMe()
  const navigate = useNavigate()
  const location = useLocation()
  const ask = useAskQuestion(number)
  const [open, setOpen] = useState(false)
  const askButton = useRef<HTMLButtonElement>(null)

  const close = () => setOpen(false)
  useReturnFocus(open, askButton)

  if (!canAsk) {
    return (
      <p className="text-sm text-muted-foreground">
        {blocked === 'OWN_LISTING'
          ? 'Kendi ilanınıza soru soramazsınız. Alıcıların soruları geldiğinde burada cevaplarsınız.'
          : 'Ürün tükendiği için şu an soru sorulamaz.'}
      </p>
    )
  }

  const note = 'Sorular ve cevaplar herkese açıktır; telefon ve e-posta yazılamaz. Satıcı cevaplayınca soru burada görünür.'

  if (open && me) {
    return (
      <div>
        <TextForm
          kind="ask"
          id={`ask-${number}`}
          label="Satıcıya sorunuz"
          hint={`${note} Adınız gösterilmez.`}
          placeholder="Ör. Kutusu ve faturası duruyor mu?"
          submitLabel="Soruyu gönder"
          onCancel={close}
          onSubmit={async (text) => {
            await ask.mutateAsync({ text })
            toast.success('Sorunuz satıcıya iletildi. Cevaplanınca burada görünecek.')
            close()
          }}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <Button
        ref={askButton}
        variant="outline"
        disabled={mePending}
        onClick={() => {
          if (me) return setOpen(true)
          const state: LoginRedirectState = { from: location.pathname + location.search }
          void navigate('/giris', { state })
        }}
        className="h-auto min-h-11 max-w-full border-primary px-4.5 py-2 text-[0.92rem] font-semibold whitespace-normal text-primary hover:bg-primary/5 hover:text-primary"
      >
        Satıcıya soru sor
      </Button>
      <p className="min-w-[min(100%,16rem)] flex-1 text-[0.8rem] leading-relaxed text-muted-foreground">{note}</p>
    </div>
  )
}

const TEXT_FIELDS = ['text'] as const
const LIMITS = {
  ask: { schema: askQuestionSchema, min: QUESTION_MIN, max: QUESTION_MAX, rows: 3 },
  answer: { schema: answerQuestionSchema, min: ANSWER_MIN, max: ANSWER_MAX, rows: 3 },
} as const

/**
 * Soru ve cevap formu: tarayıcıda da sunucudaki kural (aynı şema). Sunucunun alan hatası (ör. telefon numarası) alanın altına,
 * sınır hataları ("en çok 3 bekleyen soru") formun üstüne yazılır. Gönderilirken form kilitlenir (çift gönderim yok).
 * `onSubmit` hata atarsa form açık kalır; başarıda kapatmak çağıranın işidir.
 */
function TextForm({
  kind,
  id,
  label,
  hint,
  placeholder,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  kind: keyof typeof LIMITS
  id: string
  label: string
  hint?: string
  placeholder?: string
  submitLabel: string
  onSubmit: (text: string) => Promise<void>
  onCancel: () => void
}) {
  const { schema, min, max, rows } = LIMITS[kind]
  const [notice, setNotice] = useState<string | null>(null)
  const form = useForm({
    resolver: zodResolver(schema as typeof askQuestionSchema),
    defaultValues: { text: '' },
    mode: 'onTouched',
  })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form
  const length = useWatch({ control: form.control, name: 'text' }).length

  const submit = form.handleSubmit(async ({ text }) => {
    setNotice(null)
    try {
      await onSubmit(text)
    } catch (e) {
      setNotice(applyApiErrors(e, form.setError, TEXT_FIELDS))
    }
  })

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
      {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}
      <FormField
        id={id}
        label={label}
        error={errors.text}
        hint={hint ?? `En az ${min} karakter.`}
        aside={
          <>
            <span aria-hidden>
              {length}/{max}
            </span>
            <span className="sr-only">
              {max} karakterden {length} karakter yazıldı
            </span>
          </>
        }
      >
        {(field) => (
          <Textarea
            {...field}
            {...register('text')}
            autoFocus
            rows={rows}
            maxLength={max}
            placeholder={placeholder}
            readOnly={isSubmitting}
            className="min-h-24 bg-card text-[0.94rem] md:text-[0.94rem]"
          />
        )}
      </FormField>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-auto min-h-10 max-w-full px-4 py-2 whitespace-normal" disabled={isSubmitting}>
          {isSubmitting && <Loader2Icon className="animate-spin" aria-hidden />}
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" className="h-10 px-3" onClick={onCancel} disabled={isSubmitting}>
          Vazgeç
        </Button>
      </div>
    </form>
  )
}

/**
 * Moderatör / yönetici: soruyu gerekçeyle kaldırır (karar #82). Gerekçe işlem geçmişine yazılır; soran sorusunu "Yayımlanmadı"
 * görür. Kaldırılan soru listeden düşer; düğmesi kalmadığı için odak bölüm başlığına geçer.
 */
function RemoveDialog({ number, question, onClose }: { number: number; question: PublicQuestion | null; onClose: () => void }) {
  const remove = useRemoveQuestion(number)
  const busy = remove.isPending
  // Kapanırken içerik boşalıp titremesin: son soru kapanma süresince yerinde kalır
  const [shown, setShown] = useState(question)
  if (question && question !== shown) setShown(question)

  return (
    <Dialog open={question !== null} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent showCloseButton={false} className="gap-5 sm:max-w-md">
        {shown && <RemoveForm key={shown.id} question={shown} remove={remove} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function RemoveForm({
  question: q,
  remove,
  onClose,
}: {
  question: PublicQuestion
  remove: ReturnType<typeof useRemoveQuestion>
  onClose: () => void
}) {
  const [notice, setNotice] = useState<string | null>(null)
  const form = useForm({ resolver: zodResolver(reasonRequiredSchema), defaultValues: { reason: '' }, mode: 'onTouched' })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form
  const length = useWatch({ control: form.control, name: 'reason' }).length

  const done = () => {
    onClose()
    requestAnimationFrame(() => {
      const heading = document.getElementById('soru-ve-cevap-baslik')
      if (!heading) return
      heading.tabIndex = -1
      heading.focus()
    })
  }

  const submit = form.handleSubmit(async ({ reason }) => {
    setNotice(null)
    try {
      await remove.mutateAsync({ id: q.id, reason })
      toast.success('Soru kaldırıldı.')
      done()
    } catch (e) {
      if (e instanceof ReauthCancelled) return
      if (e instanceof ApiRequestError && e.status === 404) {
        toast.error(e.message)
        done()
        return
      }
      setNotice(applyApiErrors(e, form.setError, REASON_FIELDS))
    }
  })

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-5">
      <DialogHeader className="pr-0">
        <DialogTitle>Soruyu kaldır</DialogTitle>
        <DialogDescription>
          Soru ve cevabı ilandan kalkar; gerekçeyi yalnız yönetim görür.
        </DialogDescription>
      </DialogHeader>
      <div className="rounded-md bg-muted/60 px-3.5 py-2.5 text-sm">
        <p className={cn('font-semibold', TEXT)}>{q.text}</p>
        <p className={cn('mt-1 text-foreground/80', TEXT)}>{q.answer}</p>
      </div>
      {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}
      <FormField
        id="question-remove-reason"
        label="Gerekçe"
        required
        error={errors.reason}
        hint="Ör. iletişim bilgisi, hakaret, ürünle ilgisiz içerik."
        aside={`${length}/${REASON_MAX}`}
      >
        {(field) => <Textarea {...field} {...register('reason')} autoFocus rows={3} maxLength={REASON_MAX} readOnly={isSubmitting} />}
      </FormField>
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" className="h-10" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <Button type="submit" size="lg" className="h-10 bg-destructive text-white hover:bg-destructive/90" disabled={isSubmitting}>
          {isSubmitting && <Loader2Icon className="animate-spin" aria-hidden />}
          Kaldır
        </Button>
      </DialogFooter>
    </form>
  )
}

const REASON_FIELDS = ['reason'] as const
