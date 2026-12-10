import { APPROVED_TEST_LAST4, cardBrandOf, cartInstallments, luhnValid, testCardOf } from '@sepotto/shared';

/**
 * Karar #84 · sepetin taksit seçenekleri (en dar kural) ve test kartı yardımcıları (packages/shared/src/schemas/orders.ts).
 */
const counts = (r: ReturnType<typeof cartInstallments>) => r.options.map((o) => o.count);

describe('cartInstallments', () => {
  it('hepsi sıfır, sınır yok: İlan Detay tablosu (2–3 peşin fiyatına, 6–12 vade farklı)', () => {
    const r = cartInstallments([{ condition: 'NEW', maxInstallments: 12 }], 1000);
    expect(counts(r)).toEqual([1, 2, 3, 6, 9, 12]);
    expect(r.limitedBy).toBeNull();
    expect(r.options.filter((o) => o.interestFree).map((o) => o.count)).toEqual([1, 2, 3]);
    expect(r.options.find((o) => o.count === 6)?.total).toBe(1060);
  });

  it('sepette ikinci el varsa: yalnız peşin fiyatına, en çok 3', () => {
    const r = cartInstallments(
      [
        { condition: 'NEW', maxInstallments: 12 },
        { condition: 'USED', maxInstallments: 12 },
      ],
      500,
    );
    expect(counts(r)).toEqual([1, 2, 3]);
    expect(r.limitedBy).toBe('USED');
    expect(r.options.every((o) => o.interestFree && o.total === 500)).toBe(true);
  });

  it('kategori sınırlarının en düşüğü geçerli; telefon (0) sepette varsa yalnız tek çekim', () => {
    expect(
      counts(
        cartInstallments(
          [
            { condition: 'NEW', maxInstallments: 4 },
            { condition: 'NEW', maxInstallments: 9 },
          ],
          900,
        ),
      ),
    ).toEqual([1, 2, 3]);
    const phone = cartInstallments(
      [
        { condition: 'NEW', maxInstallments: 0 },
        { condition: 'USED', maxInstallments: 12 },
      ],
      900,
    );
    expect(phone).toMatchObject({ options: [{ count: 1, total: 900 }], limitedBy: 'CATEGORY' });
  });

  it('kuruş: taksitlerin toplamı tutara eşit, artan kuruş son taksitte', () => {
    const three = cartInstallments([{ condition: 'USED', maxInstallments: 12 }], 100).options.find((o) => o.count === 3)!;
    expect(three).toMatchObject({ monthly: 33.33, last: 33.34, total: 100 });
  });
});

describe('test kartları', () => {
  it('yalnız onaylanan test kartlarının son 4 hanesi sunucuda geçer; reddedilen kart geçmez', () => {
    expect(APPROVED_TEST_LAST4).toEqual(['4242', '4444']);
    expect(testCardOf('4000000000000002')?.result).toBe('DECLINED');
    expect(testCardOf('4111111111111111')).toBeUndefined();
  });
  it('marka ilk hanelerden; Luhn denetimi', () => {
    expect(cardBrandOf('4242')).toBe('VISA');
    expect(cardBrandOf('5555')).toBe('MASTERCARD');
    expect(cardBrandOf('2221000000000009')).toBe('MASTERCARD');
    expect(cardBrandOf('9792')).toBe('TROY');
    expect(cardBrandOf('3714')).toBeNull();
    expect(luhnValid('4242424242424242')).toBe(true);
    expect(luhnValid('4242424242424241')).toBe(false);
  });
});
