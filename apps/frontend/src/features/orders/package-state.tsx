import type { ReactNode } from 'react'
import {
  autoCancelDay,
  carrierName,
  isShipLate,
  parseIsoDay,
  reasonLabel,
  restocksOnCancel,
  type PackageActor,
  type PackageCoreView,
  type PackageItemView,
  type ReturnView,
} from '@sepotto/shared'
import { calDay, calDayWeekday, dayMonth, dayMonthYear, tl } from './format'

/*
 * Paketin ve iadenin durum başlığı ve tek cümlelik notu, alıcının ve satıcının gözünden (karar #86, #124, #125). Hangi düğmenin
 * çıkacağını belirleyen kurallar sunucuyla aynıdır.
 */

export type Tone = 'default' | 'ok' | 'warn' | 'err' | 'mute'
export type Side = 'buyer' | 'seller'

export interface StateText {
  tone: Tone
  title: string
  note: ReactNode
}

const DAY = 86_400_000
/**
 * İade için kalan gün (yukarı yuvarlı). İade süresinden büyük olamaz: sayfanın tuttuğu "şimdi" teslimden önceye kalabilir
 * (sayfa açıkken "Teslim aldım" denir), o zaman 3 günlük sürede "4 gün kaldı" yazmasın.
 */
const daysLeft = (deadline: string, deliveredAt: string | null, now: Date) => {
  const left = Math.ceil((new Date(deadline).getTime() - now.getTime()) / DAY)
  const total = deliveredAt ? Math.round((new Date(deadline).getTime() - new Date(deliveredAt).getTime()) / DAY) : left
  return Math.min(left, total)
}

export const pkgTotal = (p: Pick<PackageCoreView, 'itemsTotal' | 'shippingFee'>) => p.itemsTotal + p.shippingFee

const pad = (n: number) => String(n).padStart(2, '0')
/** Kargoya verilmezse kendiliğinden iptal edileceği gün ("2026-12-17"; o gün bitince iptal) */
export const autoCancelIso = (shipBy: string) => {
  const d = autoCancelDay(parseIsoDay(shipBy))
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`
}

// ───────────────────────── İadeler ─────────────────────────

/** Ekranda ayrı bölümü olan iadeler, yeniden eskiye. Vazgeçilen ve süresi dolan iade yalnız geçmişte görünür. */
export const shownReturns = (p: PackageCoreView): ReturnView[] => p.returns.filter((r) => r.status !== 'WITHDRAWN').reverse()

const openDisputeOf = (r: ReturnView) => r.disputes.find((d) => !d.decision) ?? null
const decisionOf = (r: ReturnView) => r.disputes.filter((d) => d.decision).at(-1)?.decision ?? null

/** İadedeki ürünler, istenen adetleriyle */
export const returnItems = (p: PackageCoreView, r: ReturnView): PackageItemView[] =>
  r.items.flatMap(({ itemId, quantity }) => {
    const item = p.items.find((i) => i.id === itemId)
    return item ? [{ ...item, quantity }] : []
  })

/** İade bölümlerinde olmayan, alıcıda kalan ürünler */
export function keptItems(p: PackageCoreView): PackageItemView[] {
  const away = shownReturns(p).flatMap((r) => r.items)
  return p.items
    .map((i) => ({ ...i, quantity: i.quantity - away.filter((x) => x.itemId === i.id).reduce((n, x) => n + x.quantity, 0) }))
    .filter((i) => i.quantity > 0)
}

/** İade istenebilir mi (sunucu da aynı kuralı denetler) */
export const canRequestReturn = (p: PackageCoreView, now: Date) =>
  p.status === 'DELIVERED' &&
  !p.returns.some(openDisputeOf) &&
  p.items.some((i) => i.returnableQuantity > 0) &&
  !!p.returnDeadline &&
  new Date(p.returnDeadline) > now

/** Karar #92 · reddedilen iadeye Sepotto'ya itiraz edilebilir mi (her redde bir kez, süresinde; pakette başka inceleme yokken) */
export const canDispute = (p: PackageCoreView, r: ReturnView, now: Date) =>
  p.status === 'DELIVERED' &&
  !p.returns.some(openDisputeOf) &&
  !!r.disputeUntil &&
  new Date(r.disputeUntil) > now

export const isUnderReview = (r: ReturnView) => !!openDisputeOf(r)

const quote = (note: string | null | undefined) => (note ? <> “{note}”</> : null)
const review = (decideDay: string): StateText => ({
  tone: 'warn',
  title: 'Sepotto inceliyor',
  note: (
    <>
      En geç <B>{calDayWeekday(decideDay)}</B> karar verilir.
    </>
  ),
})

function B({ children }: { children: ReactNode }) {
  return <b className="font-semibold text-foreground">{children}</b>
}

export function returnState(p: PackageCoreView, r: ReturnView, side: Side, now: Date): StateText {
  const buyer = side === 'buyer'
  const open = openDisputeOf(r)
  if (open) return review(open.decideDay)
  const decision = decisionOf(r)
  const verdict =
    decision?.outcome === 'BUYER' ? (
      decision.by === 'PLATFORM' ? (
        <>
          {buyer ? 'Sepotto sizi haklı buldu.' : 'Sepotto alıcıyı haklı buldu.'}
          {quote(decision.note)}{' '}
        </>
      ) : (
        <>Süresinde karar verilmediği için {buyer ? 'itirazınız kabul edildi' : 'alıcı haklı sayıldı'}. </>
      )
    ) : null
  switch (r.status) {
    case 'REQUESTED':
      return {
        tone: 'warn',
        title: 'İade istendi',
        note: (
          <>
            {buyer && 'Satıcı '}
            <B>{calDayWeekday(r.autoApproveDay)}</B> gününe kadar {buyer ? 'yanıt vermezse' : 'yanıt vermezseniz'} iade kendiliğinden
            onaylanır.
          </>
        ),
      }
    case 'APPROVED':
      return {
        tone: 'default',
        title: 'İade onaylandı',
        note: (
          <>
            {verdict}
            {buyer ? 'Ürünü ' : 'Alıcı ürünü '}
            {r.shipDay && (
              <>
                <B>{calDayWeekday(r.shipDay)}</B> gününe kadar{' '}
              </>
            )}
            {buyer ? `${carrierName(r.carrier) ?? 'kargo'} ile gönderin.` : 'kargoya verecek.'}
          </>
        ),
      }
    case 'SHIPPED':
      return {
        tone: 'default',
        title: 'İade kargoda',
        note: (
          <>
            {carrierName(r.carrier)} · takip no <b className="font-semibold text-foreground tabular-nums">{r.trackingNo}</b>.{' '}
            {buyer ? (
              'Satıcı teslim alınca tutar kartınıza iade edilir.'
            ) : r.refundDay ? (
              <>
                <B>{calDayWeekday(r.refundDay)}</B> gününe kadar yanıt vermezseniz tutar alıcıya iade edilir.
              </>
            ) : null}
          </>
        ),
      }
    case 'REFUNDED': {
      const n = r.items.reduce((sum, i) => sum + i.quantity, 0)
      return {
        tone: 'ok',
        title: 'İade edildi',
        note: (
          <>
            {verdict}
            <b className="font-semibold text-foreground tabular-nums">{tl(r.amount)}</b> {buyer ? 'kartınıza' : 'alıcıya'} iade edildi.
            {!buyer && r.restocked && <> {n} ürün yeniden satışta.</>}
          </>
        ),
      }
    }
    default:
      if (decision) {
        return {
          tone: 'mute',
          title: 'İade kabul edilmedi',
          note: (
            <>
              Sepotto {buyer ? 'satıcıyı' : 'sizi'} haklı buldu.{quote(decision.note)}
            </>
          ),
        }
      }
      return {
        tone: 'err',
        title: 'İade reddedildi',
        note:
          r.disputeUntil && canDispute(p, r, now) ? (
            <>
              {!buyer && 'Alıcı '}
              <B>{dayMonth(r.disputeUntil)}</B> tarihine kadar {buyer ? "Sepotto'ya itiraz edebilirsiniz." : "Sepotto'ya itiraz edebilir."}
            </>
          ) : null,
      }
  }
}

// ───────────────────────── Paket ─────────────────────────

/** İptal edenin adı, bakanın gözünden (karar #92: Sepotto ve kendiliğinden iptal) */
export function cancelledBy(by: PackageActor, side: Side): string {
  switch (by) {
    case 'PLATFORM':
      return 'Sepotto iptal etti'
    case 'SYSTEM':
      return 'Kendiliğinden iptal edildi'
    case 'BUYER':
      return side === 'buyer' ? 'İptal ettiniz' : 'Alıcı iptal etti'
    case 'SELLER':
      return side === 'buyer' ? 'Satıcı iptal etti' : 'İptal ettiniz'
  }
}

const late = (shipBy: string) => (
  <>
    <b className="font-semibold text-destructive-strong">Satıcı {calDay(shipBy)} gününe kadar kargoya vermedi.</b> İsterseniz siparişi iptal
    edebilirsiniz; {calDay(autoCancelIso(shipBy))} gününe kadar kargoya verilmezse kendiliğinden iptal edilir.
  </>
)

const tracking = (p: PackageCoreView) => (
  <>
    {carrierName(p.carrier)} · takip no <b className="font-semibold text-foreground tabular-nums">{p.trackingNo}</b>
  </>
)

/** Kargoya verildikten sonra kapanan paket: ulaşmadı, tutarı iade edildi (karar #125) */
function refundedState(p: PackageCoreView, side: Side): StateText {
  const c = p.cancel
  const decided = p.issue?.dispute?.decision
  return {
    tone: 'mute',
    title: 'Tutar iade edildi',
    note: (
      <>
        <b className="font-semibold text-foreground tabular-nums">{tl(p.refunded)}</b> {side === 'buyer' ? 'kartınıza' : 'alıcıya'} iade
        edildi.
        {c?.by === 'PLATFORM' && !decided && <> {reasonLabel(c.reason)}.</>}
        {quote(decided ? decided.note : c?.note)}
      </>
    ),
  }
}

/** Teslim edilen paketin notu: hangi gün, kimin kararıyla */
const deliveredNote = (p: PackageCoreView) => {
  const d = p.issue?.dispute?.decision
  if (d?.by === 'PLATFORM') return <>Sepotto paketin teslim edildiğine karar verdi.{quote(d.note)}</>
  return p.deliveredAt ? <>{dayMonthYear(p.deliveredAt)} tarihinde teslim edildi.</> : null
}

export function buyerState(p: PackageCoreView, now: Date): StateText {
  const isLate = isShipLate(p.status, p.shipBy, now)
  switch (p.status) {
    case 'PLACED':
      return {
        tone: 'default',
        title: 'Sipariş alındı',
        note: isLate ? (
          late(p.shipBy)
        ) : (
          <>
            Satıcı en geç <B>{calDayWeekday(p.shipBy)}</B> kargoya verecek.
          </>
        ),
      }
    case 'PREPARING':
      return {
        tone: 'default',
        title: 'Hazırlanıyor',
        note: isLate ? (
          late(p.shipBy)
        ) : (
          <>
            Satıcı paketinizi hazırlıyor. En geç <B>{calDayWeekday(p.shipBy)}</B> kargoda.
          </>
        ),
      }
    case 'SHIPPED': {
      const days = p.shippedAt ? Math.floor((now.getTime() - Date.parse(p.shippedAt)) / DAY) : 0
      return {
        tone: 'default',
        title: 'Kargoda',
        note: (
          <>
            {tracking(p)}
            {p.issue ? '. Satıcı yeniden gönderdi.' : days > 1 ? `. ${days} gündür yolda.` : ''}
          </>
        ),
      }
    }
    case 'NOT_DELIVERED': {
      if (p.issue?.dispute) return review(p.issue.dispute.decideDay)
      return {
        tone: 'warn',
        title: 'Paketiniz araştırılıyor',
        note: p.issue && (
          <>
            Satıcı <B>{calDayWeekday(p.issue.answerDay)}</B> gününe kadar yanıt vermezse Sepotto devreye girer.
          </>
        ),
      }
    }
    case 'CANCELLED':
      if (p.shippedAt) return refundedState(p, 'buyer')
      return {
        tone: 'err',
        title: 'İptal edildi',
        note: p.cancel ? (
          <>
            {cancelledBy(p.cancel.by, 'buyer')} · {dayMonth(p.cancel.at)} · {reasonLabel(p.cancel.reason)}.{quote(p.cancel.note)} Tutar
            kartınıza iade edildi.
          </>
        ) : null,
      }
    default: {
      const left = canRequestReturn(p, now) && p.returnDeadline ? daysLeft(p.returnDeadline, p.deliveredAt, now) : 0
      return {
        tone: 'ok',
        title: 'Teslim edildi',
        note: (
          <>
            {deliveredNote(p)}
            {left > 0 && (
              <>
                {' '}
                İade için <B>{left} gün</B> kaldı.
              </>
            )}
          </>
        ),
      }
    }
  }
}

export function sellerState(p: PackageCoreView): StateText {
  switch (p.status) {
    case 'PLACED':
      return { tone: 'default', title: 'Yeni sipariş', note: 'Hazırlamaya başladığınızda alıcı bunu siparişinde görür.' }
    case 'PREPARING':
      return { tone: 'default', title: 'Hazırlanıyor', note: 'Paketi kargoya verince takip numarasını girin.' }
    case 'SHIPPED':
      return { tone: 'default', title: 'Kargoda', note: <>{tracking(p)}. Alıcı teslim alınca tamamlanır.</> }
    case 'NOT_DELIVERED': {
      if (p.issue?.dispute) return review(p.issue.dispute.decideDay)
      return {
        tone: 'warn',
        title: 'Paket alıcıya ulaşmadı',
        note: p.issue && (
          <>
            <B>{calDayWeekday(p.issue.answerDay)}</B> gününe kadar yanıt verin; vermezseniz Sepotto karar verir.
          </>
        ),
      }
    }
    case 'CANCELLED':
      if (p.shippedAt) return refundedState(p, 'seller')
      return {
        tone: 'err',
        title: 'İptal edildi',
        note: p.cancel ? (
          <>
            {cancelledBy(p.cancel.by, 'seller')} · {dayMonth(p.cancel.at)} · {reasonLabel(p.cancel.reason)}.
            {p.cancel.by === 'PLATFORM' && quote(p.cancel.note)}
            {restocksOnCancel(p.cancel.reason) && <> Stok ilanınıza geri eklendi.</>}
          </>
        ) : null,
      }
    default:
      return { tone: 'ok', title: 'Teslim edildi', note: deliveredNote(p) }
  }
}
