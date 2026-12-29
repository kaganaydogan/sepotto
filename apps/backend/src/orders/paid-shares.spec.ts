import { describe, expect, it } from 'vitest';
import { packageShipping, returnRefund } from '@sepotto/shared';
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


/** Karar #126 · satıcı başına tek kargo ücreti */
it('packageShipping: en yüksek ücret bir kez; hepsi ücretsizse 0', () => {
  expect(packageShipping([30, 49.9, 20])).toBe(49.9);
  expect(packageShipping([0, 0])).toBe(0);
  expect(packageShipping([])).toBe(0);
});

/** Karar #124 · seçilen ürünlerin iade tutarı; iadelerin toplamı ödenen tutara kuruşu kuruşuna eşittir */
describe('returnRefund', () => {
  const item = (id: string, unitPrice: number, quantity: number, returnedQuantity = 0) => ({ id, unitPrice, quantity, returnedQuantity });
  const pick = (...rows: [string, number][]) => new Map(rows);

  it('bir bölümü: yalnız ürün tutarı, kargo ücreti yok; tamamı: kargo dahil ödenen', () => {
    const p = { paidTotal: 280, itemsTotal: 250, shippingFee: 30, items: [item('a', 100, 2), item('b', 50, 1)] };
    expect(returnRefund(p, pick(['a', 1]))).toBe(100);
    expect(returnRefund(p, pick(['a', 2], ['b', 1]))).toBe(280);
    expect(returnRefund(p, pick())).toBe(0);
  });

  it('son ürün de dönünce kalan (kargo ve kuruşlar) eklenir', () => {
    const p = { paidTotal: 280, itemsTotal: 250, shippingFee: 30, items: [item('a', 100, 2, 2), item('b', 50, 1)] };
    expect(returnRefund(p, pick(['b', 1]))).toBe(80);
  });

  it('taksitli pakette vade farkı paylaşılır; parça parça iadelerin toplamı ödenen tutardır', () => {
    const items = [item('a', 33.33, 3), item('b', 0.99, 7)];
    const p = { paidTotal: 131.17, itemsTotal: 106.92, shippingFee: 12.5, items };
    let sum = 0;
    for (const id of ['b', 'a', 'b', 'a', 'b', 'b', 'a', 'b', 'b', 'b']) {
      const n = returnRefund(p, pick([id, 1]));
      expect(n).toBeGreaterThan(0);
      sum += Math.round(n * 100);
      items.find((i) => i.id === id)!.returnedQuantity += 1;
    }
    expect(sum).toBe(13_117);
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
