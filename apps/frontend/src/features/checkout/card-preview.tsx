import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { bankFor, brandOf, digitsOf, groupDigits, type CardFields } from './card'

type Field = keyof CardFields

/**
 * Kart önizlemesi (karar #84). Kart bilgileri formun içine değil KARTIN ÜSTÜNE yazılır: alanlar kartın
 * kendi yerlerinde (numara, kart sahibi, son kullanma; arkada güvenlik kodu). Güvenlik koduna geçince kart 3B döner, geri gelince
 * döner. Odaktaki alanın çevresinde bir çerçeve kayar. İlk 6 hane yazılınca banka adı belirir ve kartın üstünden bir ışık geçer.
 * Kart numarası hiçbir yere gönderilmez; tarayıcının kayıtlı kart önerisi kapalı (`autocomplete="off"`).
 */
export function CardPreview({
  value,
  onChange,
  invalid,
  idPrefix = 'card',
}: {
  value: CardFields
  onChange: (next: CardFields) => void
  /** Hatalı alan: çerçeve kırmızıya döner, alan `aria-invalid` olur */
  invalid: Field | null
  idPrefix?: string
}) {
  const card = useRef<HTMLDivElement>(null)
  const front = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLSpanElement>(null)
  const [flipped, setFlipped] = useState(false)
  const [turning, setTurning] = useState(false)
  const [focused, setFocused] = useState<Field | null>(null)
  const [shining, setShining] = useState(false)
  const digits = digitsOf(value.number)
  const brand = brandOf(digits)
  const bank = bankFor(digits)
  const bankKey = bank ? `${bank.name}|${bank.kind}` : ''

  // Işık: sayfa açılınca bir kez, banka her değiştiğinde bir kez
  const shine = () => {
    setShining(false)
    requestAnimationFrame(() => requestAnimationFrame(() => setShining(true)))
  }
  useEffect(() => {
    const t = setTimeout(shine, 900)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => {
    if (!bankKey) return
    const t = setTimeout(shine, 0)
    return () => clearTimeout(t)
  }, [bankKey])

  const turn = (next: boolean) => {
    if (next === flipped) return
    setTurning(true)
    requestAnimationFrame(() => setFlipped(next))
  }
  useEffect(() => {
    if (!turning) return
    const t = setTimeout(() => setTurning(false), 880)
    return () => clearTimeout(t)
  }, [turning, flipped])

  // Odak çerçevesi: odaktaki alanın kutusuna kayar (ön yüzde); arkada güvenlik kodu kendi beyaz kutusunda
  useLayoutEffect(() => {
    const el = ring.current
    const face = front.current
    if (!el || !face) return
    const place = () => {
      if (!focused || focused === 'cvc') {
        el.style.opacity = '0'
        return
      }
      const box = face.querySelector<HTMLElement>(`[data-f="${focused}"]`)
      if (!box) return
      const r = box.getBoundingClientRect()
      const p = face.getBoundingClientRect()
      const pad = Math.max(5, p.width * 0.018)
      Object.assign(el.style, {
        left: `${r.left - p.left - pad}px`,
        top: `${r.top - p.top - pad}px`,
        width: `${r.width + pad * 2}px`,
        height: `${r.height + pad * 2}px`,
        opacity: '1',
      })
    }
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [focused])

  const set = (f: Field, v: string) => onChange({ ...value, [f]: v })
  const focusNext = (f: Field) => requestAnimationFrame(() => document.getElementById(`${idPrefix}-${f}`)?.focus())
  const bind = (f: Field) => ({
    id: `${idPrefix}-${f}`,
    autoComplete: 'off',
    'aria-invalid': invalid === f || undefined,
    onFocus: () => {
      setFocused(f)
      turn(f === 'cvc')
    },
    onBlur: () => {
      setFocused((cur) => (cur === f ? null : cur))
      // Odak kartın dışına çıkınca kart ön yüzüne döner (güvenlik kodundan sonra sayfada ilerlenince)
      setTimeout(() => {
        if (!card.current?.contains(document.activeElement)) turn(false)
      }, 0)
    },
  })

  return (
    <div
      className="pay-card-wrap pay-card-enter"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        card.current?.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`)
        card.current?.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`)
      }}
    >
      <div ref={card} className={cn('pay-card', flipped && 'is-flipped', turning && 'is-turning', shining && 'is-shining')}>
        <div ref={front} className="pay-card-face pay-card-front">
          <span className="pay-card-lines" aria-hidden />
          <span key={bankKey} className={cn('pay-card-bank', bank && 'is-new')} aria-live="polite">
            <b>{bank ? bank.name : 'sepotto'}</b>
            <small>{bank ? bank.kind : 'test kartı'}</small>
          </span>
          {brand && <BrandMark brand={brand} />}
          <span className="pay-card-chip" aria-hidden />
          <svg className="pay-card-nfc" viewBox="0 0 24 26" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M6 8a8 8 0 0 1 0 10M11 5a13 13 0 0 1 0 16M16 2a18 18 0 0 1 0 22" />
          </svg>
          <label className="pay-card-field" data-f="number">
            <span>Kart numarası</span>
            <input
              {...bind('number')}
              inputMode="numeric"
              maxLength={19}
              placeholder="0000 0000 0000 0000"
              value={value.number}
              onChange={(e) => {
                const d = digitsOf(e.target.value).slice(0, 16)
                set('number', groupDigits(d))
                if (d.length === 16) focusNext('holder')
              }}
            />
          </label>
          <label className="pay-card-field" data-f="holder">
            <span>Kart sahibi</span>
            <input
              {...bind('holder')}
              maxLength={26}
              placeholder="AD SOYAD"
              value={value.holder}
              onChange={(e) => set('holder', e.target.value.toLocaleUpperCase('tr-TR').replace(/[^A-ZÇĞİÖŞÜ ]/g, ''))}
            />
          </label>
          <label className="pay-card-field" data-f="expiry">
            <span>Son kul.</span>
            <input
              {...bind('expiry')}
              inputMode="numeric"
              maxLength={5}
              placeholder="AA/YY"
              aria-label="Son kullanma tarihi (AA/YY)"
              value={value.expiry}
              onChange={(e) => {
                const d = digitsOf(e.target.value).slice(0, 4)
                set('expiry', d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d)
                if (d.length === 4) focusNext('cvc')
              }}
            />
          </label>
          <span ref={ring} className={cn('pay-card-focus', invalid && invalid === focused && 'is-bad')} aria-hidden />
        </div>
        <div className="pay-card-face pay-card-back" aria-hidden={!flipped}>
          <span className="pay-card-stripe" aria-hidden />
          <div className="pay-card-sign">
            <label className="pay-card-field" data-f="cvc">
              <span>CVC</span>
              <input
                {...bind('cvc')}
                inputMode="numeric"
                maxLength={3}
                placeholder="•••"
                aria-label="Güvenlik kodu (kartın arkasındaki 3 hane)"
                value={value.cvc}
                onChange={(e) => set('cvc', digitsOf(e.target.value).slice(0, 3))}
              />
            </label>
          </div>
          <span className="pay-card-note" aria-hidden>
            Kartın arkasındaki 3 haneli kod
          </span>
          {brand && <BrandMark brand={brand} />}
        </div>
      </div>
    </div>
  )
}

function BrandMark({ brand }: { brand: string }) {
  return (
    <span className="pay-card-brand" data-brand={brand} aria-label={brand === 'MASTERCARD' ? 'Mastercard' : brand}>
      {brand === 'MASTERCARD' ? (
        <>
          <i />
          <i />
        </>
      ) : brand === 'VISA' ? (
        'VISA'
      ) : (
        'TROY'
      )}
    </span>
  )
}
