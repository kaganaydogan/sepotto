import { createContext, useContext, useEffect, useId, useRef, useState } from 'react'
import { useBlocker } from 'react-router'
import { ChevronDownIcon, SearchIcon, XIcon } from 'lucide-react'
import { REASON_MAX, addDays, isoDayOf } from '@sepotto/shared'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { UserAvatar } from '@/components/user-avatar'
import { cn } from '@/lib/utils'
import { formatDay } from './days'
import './desk.css'

/**
 * Yönetim panelinin yeni dili (karar #105): ekranı dolduran bitişik bölmeler ve ortak küçük parçaları. Görünüm `desk.css`'te.
 */

// ───────────── Düğme ─────────────

export function DeskButton({
  kind,
  size,
  icon,
  className,
  type = 'button',
  ...props
}: Omit<React.ComponentProps<'button'>, 'size'> & {
  /** main: ekranın asıl işi · danger: geri dönüşü olmayan iş · plain: çerçevesiz */
  kind?: 'main' | 'danger' | 'plain'
  size?: 'sm'
  /** Yalnız simge (kare) */
  icon?: boolean
}) {
  return (
    <button type={type} data-kind={kind} data-size={size} data-icon={icon || undefined} className={cn('dk-btn', className)} {...props} />
  )
}

// ───────────── Girdi parçaları ─────────────

/** Onay kutusu; `some`: alandaki yetkilerin bir kısmı açık */
export function Check({ some = false, className, ...props }: React.ComponentProps<'input'> & { some?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some
  }, [some])
  return <input ref={ref} type="checkbox" className={cn('dk-check', className)} {...props} />
}

export function SearchBox({ label, className, ...props }: React.ComponentProps<'input'> & { label: string }) {
  return (
    <span className={cn('dk-search', className)}>
      <SearchIcon aria-hidden />
      <input type="search" aria-label={label} placeholder={label} {...props} />
    </span>
  )
}

export function SelectBox({ children, className, ...props }: React.ComponentProps<'select'>) {
  return (
    <span className="dk-select">
      <select className={cn('dk-input', className)} {...props}>
        {children}
      </select>
      <ChevronDownIcon aria-hidden />
    </span>
  )
}

export function FieldNote({ id, error }: { id?: string; error?: string }) {
  if (!error) return null
  return (
    <span id={id} role="alert" className="dk-error">
      {error}
    </span>
  )
}

/** Her yetki değişikliğinde istenen gerekçe */
export function ReasonBox({
  value,
  onChange,
  error,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  error?: string
  placeholder: string
}) {
  const id = useId()
  return (
    <div className="dk-field">
      <label htmlFor={id}>Gerekçe</label>
      <textarea
        id={id}
        rows={3}
        maxLength={REASON_MAX}
        className="dk-input"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-required
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-hata` : undefined}
      />
      <FieldNote id={`${id}-hata`} error={error} />
    </div>
  )
}

// ───────────── Süre ─────────────

export interface Term {
  kind: '' | '7' | '30' | 'day'
  day: string
}
export const today = () => isoDayOf(new Date())
export const openTerm = (until: string | null = null): Term => ({ kind: until ? 'day' : '', day: until ?? addDays(today(), 30) })
/** Son geçerli gün (dahil); süresizse null */
export const termUntil = (t: Term): string | null => (t.kind === '' ? null : t.kind === 'day' ? t.day : addDays(today(), Number(t.kind)))

const TERMS = [
  ['', 'Süresiz'],
  ['7', '1 hafta'],
  ['30', '1 ay'],
  ['day', 'Tarih'],
] as const

export function TermField({ value, onChange, error }: { value: Term; onChange: (t: Term) => void; error?: string }) {
  const name = useId()
  return (
    <fieldset className="dk-field">
      <legend>Süre</legend>
      <div className="dk-seg">
        {TERMS.map(([kind, label]) => (
          <label key={kind}>
            <input type="radio" name={name} checked={value.kind === kind} onChange={() => onChange({ ...value, kind })} />
            {label}
          </label>
        ))}
      </div>
      {value.kind === 'day' ? (
        <input
          type="date"
          className="dk-input"
          aria-label="Son geçerli gün"
          min={today()}
          value={value.day}
          aria-invalid={!!error}
          onChange={(e) => onChange({ ...value, day: e.target.value })}
        />
      ) : (
        value.kind && <p className="dk-note">Son gün {formatDay(termUntil(value)!)}</p>
      )}
      <FieldNote error={error} />
    </fieldset>
  )
}

/** Kalan süre: "12 gün", "Bugün bitiyor", "Süresiz". Bir hafta ve altı kırmızı. */
export function TimeLeft({ until }: { until: string | null }) {
  if (!until) return <>Süresiz</>
  const days = Math.round((Date.parse(until) - Date.parse(today())) / 86_400_000)
  return <span className={days <= 7 ? 'dk-soon' : undefined}>{days <= 0 ? 'Bugün bitiyor' : `${days} gün`}</span>
}

// ───────────── Kişi ─────────────

export interface PersonLike {
  firstName: string
  lastName: string
}
export const fullName = (p: PersonLike) => `${p.firstName} ${p.lastName}`

/** Avatar + ad + altında kısa bilgi */
export function Who({ person, note }: { person: PersonLike; note: React.ReactNode }) {
  return (
    <div className="dk-who">
      <UserAvatar firstName={person.firstName} lastName={person.lastName} size="sm" />
      <span>
        <b>{fullName(person)}</b>
        <small>{note}</small>
      </span>
    </div>
  )
}

// ───────────── Pencere ─────────────

const DialogOpen = createContext(true)

/**
 * Sayfanın pencereleri: `show((close) => <X onClose={close} />)`, `host` sayfanın sonunda durur. Kapanan pencere kapanış hareketi bitene
 * kadar yerinde kalır; her açılışta baştan kurulur (yazılmış gerekçe sonraki pencereye taşınmaz).
 */
export function useDeskDialogs() {
  const [state, setState] = useState<{ id: number; open: boolean; node: React.ReactNode }>({ id: 0, open: false, node: null })
  const close = () => setState((s) => ({ ...s, open: false }))
  return {
    show: (render: (close: () => void) => React.ReactNode) => setState((s) => ({ id: s.id + 1, open: true, node: render(close) })),
    host: (
      <DialogOpen.Provider key={state.id} value={state.open}>
        {state.node}
      </DialogOpen.Provider>
    ),
  }
}

/** Panel penceresi: başlık, kayan gövde, altta düğmeler. Gönderim sürerken kapanmaz. */
export function DeskDialog({
  title,
  description,
  open: openProp,
  onClose,
  onSubmit,
  submitLabel,
  cancelLabel = 'Vazgeç',
  danger = false,
  wide = false,
  busy = false,
  problem,
  children,
}: {
  title: string
  /** Yalnız ekran okuyucuya */
  description: string
  /** Verilmezse `useDeskDialogs` yönetir */
  open?: boolean
  onClose: () => void
  onSubmit: () => void
  submitLabel: string
  /** `null`: yalnız tek düğme */
  cancelLabel?: string | null
  danger?: boolean
  wide?: boolean
  busy?: boolean
  problem?: string | null
  children: React.ReactNode
}) {
  const hosted = useContext(DialogOpen)
  return (
    <Dialog open={openProp ?? hosted} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        showCloseButton={false}
        className={cn('dk-dialog max-h-[calc(100svh-2rem)] gap-0 p-0', wide ? 'sm:max-w-[46rem]' : 'sm:max-w-[28rem]')}
        onOpenAutoFocus={(e) => {
          // Yazılacak ilk kutu; yoksa (ya da dokunmatikte klavye açılmasın diye) pencerenin kendisi
          e.preventDefault()
          const box = e.currentTarget as HTMLElement
          const field = box.querySelector<HTMLElement>('.dk-dialog-body :is(input:not([type=radio], [type=checkbox]), textarea, select):enabled')
          ;(field && matchMedia('(hover: hover)').matches ? field : box).focus()
        }}
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            // Pencere bir formun içinden açılabilir (React olayı üst forma da taşınır)
            e.stopPropagation()
            if (!busy) onSubmit()
          }}
        >
          <header>
            <DialogTitle>{title}</DialogTitle>
            <DeskButton kind="plain" icon aria-label="Kapat" disabled={busy} onClick={onClose}>
              <XIcon aria-hidden />
            </DeskButton>
          </header>
          <DialogDescription className="sr-only">{description}</DialogDescription>
          <div className="dk-dialog-body">
            {problem && (
              <p role="alert" className="dk-problem">
                {problem}
              </p>
            )}
            {children}
          </div>
          <footer>
            {cancelLabel !== null && (
              <DeskButton disabled={busy} onClick={onClose}>
                {cancelLabel}
              </DeskButton>
            )}
            <DeskButton type="submit" kind={danger ? 'danger' : 'main'} disabled={busy}>
              {busy ? 'Kaydediliyor…' : submitLabel}
            </DeskButton>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Kaydedilmemiş değişiklik varken sayfadan çıkılırsa sorar (panel içi gezinme, sekme kapatma ve yenileme) */
export function UnsavedGuard({ count }: { count: number }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => count > 0 && `${currentLocation.pathname}${currentLocation.search}` !== `${nextLocation.pathname}${nextLocation.search}`)
  useEffect(() => {
    if (count === 0) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [count])
  return (
    <DeskDialog
      title="Kaydedilmemiş değişiklik var"
      description="Sayfadan çıkarsanız değişiklikler silinir."
      open={blocker.state === 'blocked'}
      onClose={() => blocker.reset?.()}
      onSubmit={() => blocker.proceed?.()}
      submitLabel="Kaydetmeden çık"
      cancelLabel="Sayfada kal"
      danger
    >
      <p>{count} değişiklik kaydedilmeden silinecek.</p>
    </DeskDialog>
  )
}

/** Bölmelerin yan yana durduğu genişlik (desk.css'teki sınırla aynı); altında karar ve onay bölmeleri alttan açılan levhadır */
export const DESK_WIDE = '(min-width: 68.76rem)'

/**
 * Dar ekrandaki levhanın klavyesi: açılınca odak içine girer, Tab içinde döner, Escape kapatır, kapanınca odak açan düğmeye geri gelir.
 * Geniş ekranda bölme zaten yandadır, hiçbir şey yapmaz.
 */
export function useSheet(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const sheet = ref.current
    if (!open || !sheet || window.matchMedia(DESK_WIDE).matches) return
    const opener = document.activeElement
    const first = ['input[type=radio]:checked', 'input:enabled', 'button'].map((s) => sheet.querySelector<HTMLElement>(s)).find(Boolean)
    first?.focus({ preventScroll: true })
    return () => {
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true })
    }
  }, [open])
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!open || window.matchMedia(DESK_WIDE).matches) return
    if (e.key === 'Escape') return onClose()
    if (e.key !== 'Tab') return
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('a[href], :is(button, input, textarea, select):enabled')].filter(
      (el) => el.offsetParent !== null,
    )
    const [from, to] = e.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]]
    if (document.activeElement !== from) return
    e.preventDefault()
    to?.focus()
  }
  return { ref, onKeyDown }
}

/** Ctrl / ⌘ + S: değişiklik varken kaydet */
export function useSaveKey(active: boolean, save: () => void) {
  const latest = useRef(save)
  useEffect(() => {
    latest.current = save
  })
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's' || document.querySelector('[role=dialog]')) return
      e.preventDefault()
      latest.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}

/** Aramayı yazarken bekletir */
export function useSettled<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return settled
}
