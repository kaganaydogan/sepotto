import type { ReactNode } from 'react'
import { carrierName, isShipLate, reasonLabel, type PackageCoreView } from '@sepotto/shared'
import { calDay, calDayWeekday, dayMonth, dayMonthYear, tl } from './format'

/*
 * Paketin durum başlığı ve tek cümlelik notu, alıcının ve satıcının gözünden (karar #86). İade süresi ve "iade
 * istenebilir mi" kuralı sunucuyla aynı (`returnDeadline`, reddedilen paket yeniden istenemez).
 */

export type Tone = 'default' | 'ok' | 'warn' | 'err' | 'mute'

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

/** İade istenebilir mi (sunucu da aynı kuralı denetler) */
export const canRequestReturn = (p: PackageCoreView, now: Date) =>
  p.status === 'DELIVERED' && !p.returnRequest?.rejectedAt && !!p.returnDeadline && new Date(p.returnDeadline) > now

const late = (shipBy: string) => (
  <>
    <b className="font-semibold text-destructive-strong">Satıcı {calDay(shipBy)} gününe kadar kargoya vermedi.</b> İsterseniz siparişi iptal
    edebilirsiniz.
  </>
)

const tracking = (p: PackageCoreView) => (
  <>
    {carrierName(p.carrier)} · takip no <b className="font-semibold tabular-nums">{p.trackingNo}</b>
  </>
)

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
            Satıcı en geç <b className="font-semibold">{calDayWeekday(p.shipBy)}</b> kargoya verecek.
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
            Satıcı paketinizi hazırlıyor. En geç <b className="font-semibold">{calDayWeekday(p.shipBy)}</b> kargoda.
          </>
        ),
      }
    case 'SHIPPED':
      return { tone: 'default', title: 'Kargoda', note: tracking(p) }
    case 'DELIVERED': {
      const left = canRequestReturn(p, now) && p.returnDeadline ? daysLeft(p.returnDeadline, p.deliveredAt, now) : 0
      const rejected = p.returnRequest?.rejectedAt ? p.returnRequest.rejectReason : null
      return {
        tone: 'ok',
        title: 'Teslim edildi',
        note: (
          <>
            {p.deliveredAt && <>{dayMonthYear(p.deliveredAt)} tarihinde teslim edildi.</>}
            {rejected && (
              <>
                {' '}
                <span className="text-destructive-strong">İade isteğiniz reddedildi: “{rejected}”</span>
              </>
            )}
            {left > 0 && (
              <>
                {' '}
                İade için <b className="font-semibold">{left} gün</b> kaldı.
              </>
            )}
          </>
        ),
      }
    }
    case 'RETURN_REQUESTED':
      return {
        tone: 'warn',
        title: 'İade istendi',
        note: p.returnRequest ? (
          <>Satıcı {calDay(p.returnRequest.autoApproveDay)} gününe kadar yanıt vermezse iade kendiliğinden onaylanır.</>
        ) : null,
      }
    case 'RETURNED':
      return { tone: 'mute', title: 'İade edildi', note: <>{tl(p.paidTotal)} kartınıza iade edildi.</> }
    case 'CANCELLED':
      return {
        tone: 'err',
        title: 'İptal edildi',
        note: p.cancel ? (
          <>
            {p.cancel.by === 'SELLER' ? 'Satıcı iptal etti' : 'İptal ettiniz'} · {dayMonth(p.cancel.at)} · {reasonLabel(p.cancel.reason)}.
            {p.cancel.note && <> “{p.cancel.note}”</>} Tutar kartınıza iade edildi.
          </>
        ) : null,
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
      return {
        tone: 'default',
        title: 'Kargoda',
        note: <>{tracking(p)}. Alıcı teslim alınca tamamlanır.</>,
      }
    case 'DELIVERED':
      return {
        tone: 'ok',
        title: 'Teslim edildi',
        note: (
          <>
            {p.deliveredAt && <>{dayMonthYear(p.deliveredAt)} tarihinde teslim edildi.</>}
            {p.returnRequest?.rejectedAt && <> İade isteğini reddettiniz.</>}
          </>
        ),
      }
    case 'RETURN_REQUESTED':
      return {
        tone: 'warn',
        title: 'İade istendi',
        note: p.returnRequest ? (
          <>{calDay(p.returnRequest.autoApproveDay)} gününe kadar yanıt vermezseniz iade kendiliğinden onaylanır.</>
        ) : null,
      }
    case 'RETURNED':
      return { tone: 'mute', title: 'İade edildi', note: 'Stok ilanınıza geri eklendi; tutar alıcıya iade edildi.' }
    case 'CANCELLED':
      return {
        tone: 'err',
        title: 'İptal edildi',
        note: p.cancel ? (
          <>
            {p.cancel.by === 'SELLER' ? 'İptal ettiniz' : 'Alıcı iptal etti'} · {dayMonth(p.cancel.at)} · {reasonLabel(p.cancel.reason)}.
            Stok ilanınıza geri eklendi.
          </>
        ) : null,
      }
  }
}
