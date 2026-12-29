import { extendedDeadline, restocksOnCancel } from '@sepotto/shared';
import { openPackagesOf } from './open-packages.js';

describe('stok ve hesap kapatma kuralları', () => {
  it('iptalde stok yalnız ürün satıcıda duruyorsa geri gelir', () => {
    for (const reason of ['OUT_OF_STOCK', 'DAMAGED', 'NOT_DELIVERED']) expect(restocksOnCancel(reason)).toBe(false);
    for (const reason of ['BUYER_ASKED', 'CHANGED_MIND', 'SELLER_LATE', 'SECURITY', 'OTHER', null, undefined]) expect(restocksOnCancel(reason)).toBe(true);
  });

  it('satıcının iade süresi (ikinci el 3, sıfır 14 gün) ve itiraz süresi (7 gün) dolmamış satışı süren sipariş sayılır', () => {
    const text = JSON.stringify(openPackagesOf('kisi', new Date('2026-12-29T12:00:00Z')));
    for (const day of ['2026-12-26', '2026-12-15', '2026-12-22']) expect(text).toContain(`"gte":"${day}T12:00:00.000Z"`);
  });

  it('başka ürünün iadesi ya da itirazı sürerken süre durur; bitmiş süre yeniden açılmaz, vazgeçilen iade uzatmaz', () => {
    const day = (n: number) => new Date(Date.UTC(2026, 11, n));
    const r = (status: string, from: number, to: number, disputes: [number, number][] = []) => ({
      id: String(from),
      status,
      requestedAt: day(from),
      rejectedAt: status === 'REJECTED' ? day(to) : null,
      closedAt: status === 'REJECTED' ? null : day(to),
      disputes: disputes.map(([a, b]) => ({ openedAt: day(a), resolvedAt: day(b) })),
    });
    const until = (...returns: ReturnType<typeof r>[]) => extendedDeadline(day(1), day(4), returns);
    expect(until()).toEqual(day(4));
    expect(until(r('REFUNDED', 2, 12))).toEqual(day(14));
    expect(until(r('REFUNDED', 13, 15), r('REFUNDED', 2, 12))).toEqual(day(16));
    expect(until(r('REJECTED', 2, 5, [[6, 9]]))).toEqual(day(10));
    expect(until(r('REJECTED', 2, 5, [[8, 12]]))).toEqual(day(7));
    expect(until(r('WITHDRAWN', 2, 9))).toEqual(day(4));
  });
});
