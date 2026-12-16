import { ImageIcon } from 'lucide-react'
import type { MessageLock } from '@sepotto/shared'
import { avatarColor } from './format'

/** İlanın küçük fotoğrafı; satıştan kalkmış ilanda (fotoğraf herkese kapalı) boş kutu */
export function ListingThumb({ url, className }: { url: string | null; className?: string }) {
  return url ? (
    <img src={url} alt="" loading="lazy" decoding="async" className={className} />
  ) : (
    <span aria-hidden className={`msg-ph ${className ?? ''}`}>
      <ImageIcon className="size-5" />
    </span>
  )
}

/** Kişinin baş harfleri, adından türeyen renkte */
export function PersonAvatar({ name, initials, className = 'msg-av' }: { name: string; initials: string; className?: string }) {
  return (
    <span aria-hidden className={className} style={{ background: avatarColor(name) }}>
      {initials}
    </span>
  )
}

/** Listedeki kısa durum etiketi */
export function LockTag({ lock }: { lock: MessageLock | null }) {
  if (lock === 'BLOCKED')
    return (
      <span className="msg-tag" data-tone="err">
        Engellendi
      </span>
    )
  if (lock === 'LISTING_CLOSED') return <span className="msg-tag">Satışta değil</span>
  return null
}

/** Boş ekran çizimi: iki konuşma balonu (yalnız süs) */
export function MessagesArt() {
  return (
    <svg className="msg-art" viewBox="0 0 120 96" aria-hidden>
      <g className="b1">
        <rect x="8" y="14" width="74" height="50" rx="16" className="soft" />
        <path d="M24 63 18 78l18-15" className="soft" />
        <rect x="22" y="30" width="34" height="6" rx="3" className="line" />
        <rect x="22" y="42" width="22" height="6" rx="3" className="line" />
      </g>
      <g className="b2">
        <rect x="40" y="34" width="72" height="46" rx="16" className="main" />
        <path d="M98 79l6 13-18-13" className="main" />
        <circle cx="62" cy="57" r="4" fill="#fff" />
        <circle cx="76" cy="57" r="4" fill="#fff" />
        <circle cx="90" cy="57" r="4" fill="#fff" />
      </g>
    </svg>
  )
}
