import type { ReactNode } from 'react'
import { autoCancelDay, carrierName, isShipLate, parseIsoDay, reasonLabel, type PackageActor, type PackageCoreView } from '@sepotto/shared'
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

/** Karar #92 · reddedilen iadeye Sepotto'ya itiraz edilebilir mi (bir kez, süresinde; sunucu da denetler) */
export const canDispute = (p: PackageCoreView, now: Date) =>
  p.status === 'DELIVERED' && !!p.dispute && !p.dispute.opened && new Date(p.dispute.until) > now

const pad = (n: number) => String(n).padStart(2, '0')
/** Kargoya verilmezse kendiliğinden iptal edileceği gün ("2026-12-17"; o gün bitince iptal) */
export const autoCancelIso = (shipBy: string) => {
  const d = autoCancelDay(parseIsoDay(shipBy))
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`
}

/** İptal edenin adı, bakanın gözünden (karar #92: Sepotto ve kendiliğinden iptal) */
function cancelledBy(by: PackageActor, side: 'buyer' | 'seller'): string {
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

/** İade istenebilir mi (sunucu da aynı kuralı denetler) */
export const canRequestReturn = (p: PackageCoreView, now: Date) =>
  p.status === 'DELIVERED' && !p.returnRequest?.rejectedAt && !!p.returnDeadline && new Date(p.returnDeadline) > now

const late = (shipBy: string) => (
  <>
    <b className="font-semibold text-destructive-strong">Satıcı {calDay(shipBy)} gününe kadar kargoya vermedi.</b> İsterseniz siparişi iptal
    edebilirsiniz; {calDay(autoCancelIso(shipBy))} gününe kadar kargoya verilmezse kendiliğinden iptal edilir.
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
      const opened = p.dispute?.opened
      if (opened && !opened.decision) {
        return {
          tone: 'warn',
          title: 'İtirazınız inceleniyor',
          note: (
            <>
              Sepotto en geç <b className="font-semibold">{calDay(opened.decideDay)}</b> karar verir; o güne kadar karar verilmezse
              itirazınız kabul edilir.
            </>
          ),
        }
      }
      if (opened?.decision) {
        return {
          tone: 'ok',
          title: 'Teslim edildi',
          note: <>İtirazınız sonuçlandı: satıcının iade reddi geçerli.{opened.decision.note && <> “{opened.decision.note}”</>}</>,
        }
      }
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
            {canDispute(p, now) && p.dispute && <> {dayMonth(p.dispute.until)} tarihine kadar Sepotto'ya itiraz edebilirsiniz.</>}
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
    case 'RETURNED': {
      const decision = p.dispute?.opened?.decision
      return {
        tone: 'mute',
        title: 'İade edildi',
        note: (
          <>
            {decision?.by === 'PLATFORM' && <>İtirazınız kabul edildi.{decision.note && <> “{decision.note}”</>} </>}
            {decision?.by === 'SYSTEM' && <>İtirazınız süresinde sonuçlanmadığı için kabul edildi. </>}
            {tl(p.paidTotal)} kartınıza iade edildi.
          </>
        ),
      }
    }
    case 'CANCELLED':
      return {
        tone: 'err',
        title: 'İptal edildi',
        note: p.cancel ? (
          <>
            {cancelledBy(p.cancel.by, 'buyer')} · {dayMonth(p.cancel.at)} · {reasonLabel(p.cancel.reason)}.
            {p.cancel.note && <> “{p.cancel.note}”</>} Tutar kartınıza iade edildi.
          </>
        ) : null,
      }
  }
}

export function sellerState(p: PackageCoreView): StateText {
  const opened = p.dispute?.opened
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
      if (opened && !opened.decision) {
        return {
          tone: 'warn',
          title: 'İtiraz inceleniyor',
          note: (
            <>
              Alıcı iade reddinize itiraz etti. Sepotto en geç <b className="font-semibold">{calDay(opened.decideDay)}</b> karar verir.
            </>
          ),
        }
      }
      return {
        tone: 'ok',
        title: 'Teslim edildi',
        note: (
          <>
            {p.deliveredAt && <>{dayMonthYear(p.deliveredAt)} tarihinde teslim edildi.</>}
            {p.returnRequest?.rejectedAt && !opened && <> İade isteğini reddettiniz.</>}
            {opened?.decision && (
              <> Alıcının itirazı sonuçlandı: reddiniz geçerli.{opened.decision.note && <> “{opened.decision.note}”</>}</>
            )}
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
    case 'RETURNED': {
      const decision = opened?.decision
      return {
        tone: 'mute',
        title: 'İade edildi',
        note: (
          <>
            {decision?.by === 'PLATFORM' && <>İtirazda alıcı haklı bulundu.{decision.note && <> “{decision.note}”</>} </>}
            {decision?.by === 'SYSTEM' && <>İtiraz süresinde sonuçlanmadığı için alıcı lehine kapandı. </>}
            Stok ilanınıza geri eklendi; tutar alıcıya iade edildi.
          </>
        ),
      }
    }
    case 'CANCELLED':
      return {
        tone: 'err',
        title: 'İptal edildi',
        note: p.cancel ? (
          <>
            {cancelledBy(p.cancel.by, 'seller')} · {dayMonth(p.cancel.at)} · {reasonLabel(p.cancel.reason)}.
            {p.cancel.by === 'PLATFORM' && p.cancel.note && <> “{p.cancel.note}”</>} Stok ilanınıza geri eklendi.
          </>
        ) : null,
      }
  }
}
