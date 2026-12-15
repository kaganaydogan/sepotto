import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { paidShares } from './package-view.js';
import { monthsBack } from './my-orders.service.js';

const D = (n: number) => new Prisma.Decimal(n);
const pkg = (id: string, items: number, ship = 0) => ({ id, itemsTotal: D(items), shippingFee: D(ship) });

/** paketin ödenen tutarı vade farkının payını içerir; paylar ödenen toplama kuruşu kuruşuna eşittir */
describe('paidShares', () => {
  it('tek çekimde paket tutarı', () => {
    const m = paidShares({ total: D(150), installmentTotal: D(150), packages: [pkg('a', 100, 50)] });
    expect(m.get('a')).toBe(150);
  });

  it('tek paket taksitte: ödenen toplamın tamamı', () => {
    const m = paidShares({ total: D(10_000), installmentTotal: D(11_250), packages: [pkg('a', 10_000)] });
    expect(m.get('a')).toBe(11_250);
  });

  it('çok paket: orantılı, artan kuruş son pakette, toplam birebir', () => {
    const order = { total: D(100), installmentTotal: D(112.5), packages: [pkg('c', 33.33), pkg('a', 33.33), pkg('b', 33.34)] };
    const m = paidShares(order);
    const sum = [...m.values()].reduce((a, b) => a + Math.round(b * 100), 0);
    expect(sum).toBe(11_250);
    expect(m.get('a')).toBe(37.49); // 33,33 + floor(3333 × 1250 / 10000) kuruş
    expect(m.get('c')).toBe(37.51); // son paket (kimlik sırasıyla): kalan kuruşlar
  });
});


/** "son 3 / 6 ay" ay sonunda taşmaz */
describe('monthsBack', () => {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  it('31 Mayıs − 3 ay = 28 Şubat (artık yıl değil)', () => expect(day(monthsBack(new Date('2026-05-31T10:00:00Z'), 3))).toBe('2026-02-28'));
  it('31 Mayıs 2028 − 3 ay = 29 Şubat (artık yıl)', () => expect(day(monthsBack(new Date('2028-05-31T10:00:00Z'), 3))).toBe('2028-02-29'));
  it('31 Ağustos − 6 ay = 28 Şubat; 30 Nisan − 3 ay = 30 Ocak', () => {
    expect(day(monthsBack(new Date('2026-08-31T10:00:00Z'), 6))).toBe('2026-02-28');
    expect(day(monthsBack(new Date('2026-04-30T10:00:00Z'), 3))).toBe('2026-01-30');
  });
  it('yıl geçişi: 15 Şubat − 3 ay = 15 Kasım (önceki yıl)', () => expect(day(monthsBack(new Date('2026-02-15T10:00:00Z'), 3))).toBe('2025-11-15'));
});
