import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpIcon, BanIcon, LockIcon, TriangleAlertIcon } from 'lucide-react'
import { MESSAGE_MAX, findContactInfo, type ConversationRole, type MessageLock } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { paymentWarning } from './format'

const QUICK: Record<ConversationRole, string[]> = {
  buyer: ['Merhaba, ürün hâlâ satışta mı?', 'Kargoyla gönderebilir misiniz?', 'Ürünün bir kusuru var mı?', 'Faturası ve garantisi var mı?'],
  seller: ['Merhaba, evet satışta.', 'Bugün kargoya verebilirim.', 'Faturası ve garantisi var.'],
}

/** Konuşmalar arasında geçerken yazılan taslak kaybolmaz (yalnız bu sekmede, sayfa yenilenince silinir) */
const drafts = new Map<string, string>()

/**
 * Yazma alanı: satır sayısına göre uzar (en çok ~6 satır), Enter gönderir, Shift + Enter yeni satır. Hiç yazmadıysam hazır
 * cümleler önerilir (dokununca alana yazılır, gönderilmez). Site dışı ödeme ya da iletişim bilgisi yazılınca sarı uyarı çıkar;
 * mesaj yine gönderilebilir (karar #88: uyarır, karar vermez).
 */
export function Composer({
  draftKey,
  role,
  showQuick,
  placeholder,
  onSend,
  autoFocus,
}: {
  draftKey: string
  role: ConversationRole
  showQuick: boolean
  placeholder: string
  onSend: (body: string) => void
  autoFocus: boolean
}) {
  const [value, setValue] = useState(() => drafts.get(draftKey) ?? '')
  const ta = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (value) drafts.set(draftKey, value)
    else drafts.delete(draftKey)
  }, [draftKey, value])

  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 152)}px`
  }, [value])

  useEffect(() => {
    if (autoFocus) ta.current?.focus({ preventScroll: true })
  }, [autoFocus, draftKey])

  const send = () => {
    const body = value.trim()
    if (!body || body.length > MESSAGE_MAX) return
    onSend(body)
    setValue('')
    ta.current?.focus()
  }

  const warning = paymentWarning(value) ? 'payment' : findContactInfo(value).length > 0 ? 'contact' : null
  const len = value.length

  return (
    <div className="msg-cmp">
      {warning && (
        <div className="msg-warn" role="status">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {warning === 'payment' ? (
            <p>
              <b className="font-bold">Ödemeyi Sepotto dışında istemeyin ve yapmayın.</b> Site dışı ödemede satın alma koruması yok.
            </p>
          ) : (
            <p>
              <b className="font-bold">İletişimi Sepotto dışına taşımayın.</b> Yazışma burada kalırsa bir sorun olduğunda yardımcı olabiliriz.
            </p>
          )}
        </div>
      )}
      {showQuick && !value && (
        <div className="msg-quick" role="group" aria-label="Hazır cümleler">
          {QUICK[role].map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setValue(q)
                ta.current?.focus()
              }}
            >
              {q}
            </button>
          ))}
        </div>
      )}
      <div className="msg-field">
        <label htmlFor="msg-input" className="sr-only">
          Mesaj
        </label>
        <textarea
          id="msg-input"
          ref={ta}
          rows={1}
          value={value}
          maxLength={MESSAGE_MAX}
          placeholder={placeholder}
          enterKeyHint="send"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        <button type="button" className="msg-send" aria-label="Gönder" disabled={!value.trim()} onClick={send}>
          <ArrowUpIcon className="size-4.5" strokeWidth={2.4} aria-hidden />
        </button>
      </div>
      {/* Sayaç yalnız sınıra yaklaşınca; kısayol yazısı yok (sitede öğretici metin olmaz) */}
      {len > MESSAGE_MAX - 200 && (
        <div className="msg-hint">
          <span className="tabular-nums" data-over={len >= MESSAGE_MAX || undefined}>
            {len}/{MESSAGE_MAX}
          </span>
        </div>
      )}
    </div>
  )
}

/** Yazma alanının yerine: neden yazılamadığı (engel, karşı taraf, ilan) */
export function LockedComposer({
  lock,
  name,
  onUnblock,
  busy,
}: {
  lock: MessageLock
  name: string
  /** Yalnız açılmış konuşmada (engel o konuşmadan kaldırılır) */
  onUnblock?: () => void
  busy: boolean
}) {
  const [Icon, title, sub] =
    lock === 'BLOCKED'
      ? [BanIcon, `${name} engellendi.`, 'Birbirinize mesaj gönderemezsiniz.']
      : lock === 'UNAVAILABLE'
        ? [BanIcon, 'Bu kişiye şu an mesaj gönderilemiyor.', 'Eski mesajlar burada kalır.']
        : [LockIcon, 'İlan satışta değil.', 'Yeni mesaj gönderilemez; eski mesajlar burada kalır.']
  return (
    <div className="msg-cmp">
      <div className="msg-locked" role="status">
        <span className="msg-locked-ico">
          <Icon className="size-4" aria-hidden />
        </span>
        <p className="min-w-0 flex-1 leading-snug">
          <b className="font-semibold">{title}</b>
          <br />
          <span className="text-[0.8125rem] text-muted-foreground">{sub}</span>
        </p>
        {lock === 'BLOCKED' && onUnblock && (
          <Button variant="outline" className="h-9 shrink-0 rounded-full px-4" disabled={busy} onClick={onUnblock}>
            Engeli kaldır
          </Button>
        )}
      </div>
    </div>
  )
}
