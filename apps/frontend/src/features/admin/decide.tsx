import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { TriangleAlertIcon, XIcon } from 'lucide-react'
import { REASON_MAX, REASON_MIN } from '@sepotto/shared'
import { Check, DeskButton, FieldNote } from './desk'

/**
 * Karar bölmesi (karar #75, #89, #105): ilan incelemesinde ve şikâyet dosyasında aynı. Seçenekler, gerekçe ve gönder düğmesi içeriğin
 * yanında; dar ekranda alttaki "Karar ver" çubuğundan açılan levha olur (yazılanlar korunur).
 * Klavye (geniş ekranda): 1 / 2 / 3 seçer, Ctrl + Enter gönderir. Seçmek göndermez. Asıl kurallar sunucuda.
 */

export interface DecideOption<K extends string> {
  key: K
  label: string
  /** Sonucu düğmeye basmadan bilinsin */
  effect: string
  /** Geri dönüşü olmayan ya da ağır karar: kırmızı */
  danger?: boolean
  /** Seçilemez; nedeni `effect`te yazar */
  off?: boolean
  /** Seçilince gösterilen uyarı */
  warning?: string
  /** Gerekçe isteniyorsa: kimin göreceği, ipucu ve kutuya eklenen hazır cümleler (`label` düğmede, `text` kutuda) */
  reason?: { seenBy: string; placeholder: string; presets: { label: string; text: string }[] }
  busyLabel: string
}

/** `null`: karar kaydedildi · `undefined`: vazgeçildi (şifre penceresi) · `reset`: içerik değişti, yeniden seçilsin */
export type DecideResult = { message: string; reset?: boolean } | null | undefined

const WIDE = '(min-width: 68.76rem)'

export function DecidePane<K extends string>({
  label,
  title = 'Karar',
  lead,
  options,
  decide,
  autoNext,
  onAutoNext,
  skip,
  context,
}: {
  /** Bölmenin adı: "Karar ve satıcı" */
  label: string
  title?: string
  /** Seçeneklerin üstünde: talebin tarihi, son günü */
  lead?: React.ReactNode
  options: DecideOption<K>[]
  decide: (key: K, reason: string | undefined) => Promise<DecideResult>
  /** Kuyruktaysa: karardan sonra sıradaki açılsın mı */
  autoNext?: boolean
  onAutoNext?: (v: boolean) => void
  /** Dar ekranda çubuktaki "Atla" */
  skip?: { to: string; state?: unknown }
  /** Kararın altında: satıcı, kurallar (dar ekranda içeriğin altında ayrıca gösterilir) */
  context: React.ReactNode
}) {
  const [picked, setPicked] = useState<K | null>(null)
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const uid = useId()
  const form = useRef<HTMLFormElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const option = options.find((o) => o.key === picked && !o.off)
  const wants = option?.reason
  const text = reason.trim()
  const error = tried && wants && text.length < REASON_MIN ? `En az ${REASON_MIN} karakter yazın` : undefined

  const clear = () => {
    setPicked(null)
    setReason('')
    setTried(false)
  }
  const choose = (o: DecideOption<K>) => {
    if (o.off || busy) return
    setProblem(null)
    if (o.key === picked) return
    // Her seçeneğin gerekçesi ayrıdır: yazılan öbürüne karışmasın
    clear()
    setPicked(o.key)
  }
  const close = () => {
    setOpen(false)
    opener.current?.focus()
  }

  const submit = async () => {
    if (!option || busy) return
    setTried(true)
    if (wants && text.length < REASON_MIN) {
      document.getElementById(`${uid}-reason`)?.focus()
      return
    }
    setProblem(null)
    setBusy(true)
    try {
      const result = await decide(option.key, wants ? text : undefined)
      if (result === undefined) return
      if (result === null) {
        clear()
        setOpen(false)
        return
      }
      setProblem(result.message)
      if (result.reset) clear()
    } finally {
      setBusy(false)
    }
  }

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!window.matchMedia(WIDE).matches || document.querySelector('[role="dialog"]')) return
    const t = e.target as HTMLElement | null
    // Seçenek ve onay kutusu yazı alanı değildir: fareyle seçtikten sonra da 1/2/3 çalışır
    const choice = t instanceof HTMLInputElement && (t.type === 'radio' || t.type === 'checkbox')
    const typing = !!t && !choice && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      // Başka bir kutuda yazılıyorsa (ör. üstteki arama) karar gitmez
      if (typing && !form.current?.contains(t)) return
      e.preventDefault()
      form.current?.requestSubmit()
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || typing) return
    const o = options[Number(e.key) - 1]
    if (!o || o.off) return
    e.preventDefault()
    choose(o)
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey(e)
    document.addEventListener('keydown', listen)
    return () => document.removeEventListener('keydown', listen)
  }, [])

  // Gerekçe isteyen seçenek seçilince kutu görünür ve yazmaya hazır olur
  const wantsReason = !!wants
  useEffect(() => {
    if (!wantsReason) return
    const box = document.getElementById(`${uid}-reason`)
    box?.focus({ preventScroll: true })
    box?.closest('.dk-why')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [picked, wantsReason, uid])

  const toggle = (p: string) => {
    const next = text.includes(p)
      ? text
          .replace(p, '')
          .replace(/\s{2,}/g, ' ')
          .trim()
      : text
        ? `${text} ${p}`
        : p
    setReason(next.slice(0, REASON_MAX))
  }

  return (
    <>
      {open && <div className="dk-scrim" aria-hidden onClick={close} />}
      <aside
        className="dk-side"
        data-sheet
        data-open={open || undefined}
        aria-label={label}
        onKeyDown={(e) => open && e.key === 'Escape' && close()}
      >
        <form
          ref={form}
          noValidate
          aria-label="Karar"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <header>
            <h2>{title}</h2>
            <kbd className="dk-kbd dk-wide-only">Ctrl Enter</kbd>
            <DeskButton kind="plain" icon className="dk-narrow" aria-label="Kapat" onClick={close}>
              <XIcon aria-hidden />
            </DeskButton>
          </header>
          <div className="dk-side-body dk-flush">
            {problem && (
              <p role="alert" className="dk-problem">
                {problem}
              </p>
            )}
            {lead}
            <fieldset disabled={busy} className="dk-choices">
              <legend className="sr-only">Karar seçin</legend>
              {options.map((o, i) => (
                <label key={o.key} data-danger={o.danger || undefined} data-off={o.off || undefined}>
                  <input
                    type="radio"
                    name={`${uid}-karar`}
                    value={o.key}
                    checked={o.key === option?.key}
                    disabled={o.off}
                    onChange={() => choose(o)}
                  />
                  <span>
                    <b>{o.label}</b>
                    <small>{o.effect}</small>
                  </span>
                  <kbd className="dk-kbd dk-wide-only" aria-hidden>
                    {i + 1}
                  </kbd>
                </label>
              ))}
            </fieldset>
            {option?.warning && (
              <p className="dk-warn">
                <TriangleAlertIcon aria-hidden />
                <span>{option.warning}</span>
              </p>
            )}
            {wants && (
              <div className="dk-why" key={picked}>
                <p>
                  <label htmlFor={`${uid}-reason`}>Gerekçe</label>
                  <small>{wants.seenBy}</small>
                </p>
                <div role="group" aria-label="Hazır gerekçeler" hidden={wants.presets.length === 0}>
                  {wants.presets.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      title={p.text}
                      aria-pressed={text.includes(p.text)}
                      disabled={busy}
                      onClick={() => toggle(p.text)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <textarea
                  id={`${uid}-reason`}
                  rows={4}
                  className="dk-input"
                  value={reason}
                  maxLength={REASON_MAX}
                  disabled={busy}
                  placeholder={wants.placeholder}
                  onChange={(e) => setReason(e.target.value)}
                  aria-required
                  aria-invalid={!!error}
                  aria-describedby={error ? `${uid}-hata` : undefined}
                />
                <p>
                  <FieldNote id={`${uid}-hata`} error={error} />
                  <small className="tabular-nums">
                    {reason.length}/{REASON_MAX}
                  </small>
                </p>
              </div>
            )}
            <div className="dk-wide-only">{context}</div>
          </div>
          <footer>
            {onAutoNext && (
              <label className="dk-toggle">
                <Check checked={autoNext} disabled={busy} onChange={(e) => onAutoNext(e.target.checked)} />
                Sonrakine geç
              </label>
            )}
            <DeskButton type="submit" kind={option?.danger ? 'danger' : 'main'} disabled={!option || busy}>
              {busy && option ? option.busyLabel : (option?.label ?? 'Kararı ver')}
            </DeskButton>
          </footer>
        </form>
      </aside>
      <div className="dk-bar dk-decide-bar" data-open>
        {skip && (
          <Link to={skip.to} state={skip.state} className="dk-btn">
            Atla
          </Link>
        )}
        <button ref={opener} type="button" className="dk-btn" data-kind="main" onClick={() => setOpen(true)}>
          Karar ver
        </button>
      </div>
    </>
  )
}

/** "Sonrakine geç" tercihi: sekme içinde, sayfalar arasında korunur (varsayılan açık: kuyruk hızlı ilerlesin) */
export function useAutoNext(key: string): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return sessionStorage.getItem(key) !== '0'
    } catch {
      return true
    }
  })
  return [
    on,
    (v) => {
      setOn(v)
      try {
        sessionStorage.setItem(key, v ? '1' : '0')
      } catch {
        // Tarayıcı depolamayı kapatmışsa tercih yalnız bu sayfada kalır
      }
    },
  ]
}
