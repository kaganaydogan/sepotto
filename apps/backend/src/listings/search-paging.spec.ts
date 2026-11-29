import { SEARCH_PAGE_MAX, SEARCH_PAGE_SIZE, listingSearchQuerySchema, nextSearchPage } from '@sepotto/shared';

/**
 * İlan Ara sayfa sınırı: arayüz, ortak sınırın (1000 sayfa × 24 = 24.000 sonuç) ötesine istek
 * atmaz; sunucu da o sayfayı reddeder. İkisi aynı sabitten.
 */
describe('nextSearchPage', () => {
  const page = (n: number, total: number) => ({ page: n, pageSize: SEARCH_PAGE_SIZE, total });

  it('sonuç bitmediyse sonraki sayfa', () => {
    expect(nextSearchPage(page(1, 25))).toBe(2);
    expect(nextSearchPage(page(1, 24))).toBeUndefined();
    expect(nextSearchPage(page(2, 48))).toBeUndefined();
  });

  it('24.000 sonuç: 1000. sayfa son sayfa', () => {
    expect(SEARCH_PAGE_MAX * SEARCH_PAGE_SIZE).toBe(24_000);
    expect(nextSearchPage(page(999, 24_000))).toBe(1000);
    expect(nextSearchPage(page(1000, 24_000))).toBeUndefined();
  });

  it('24.001 sonuç: 1001. sayfa istenmez (sunucu sınırı)', () => {
    expect(nextSearchPage(page(1000, 24_001))).toBeUndefined();
    expect(listingSearchQuerySchema.safeParse({ page: '1000' }).success).toBe(true);
    expect(listingSearchQuerySchema.safeParse({ page: '1001' }).success).toBe(false);
  });
});

describe('marka süzgeci sınırı (sunucu)', () => {
  const brands = (n: number) => Array.from({ length: n }, (_, i) => `marka${i}`).join(',');

  it('10 marka kabul, 11 marka reddedilir', () => {
    expect(listingSearchQuerySchema.safeParse({ brands: brands(10) }).success).toBe(true);
    const eleven = listingSearchQuerySchema.safeParse({ brands: brands(11) });
    expect(eleven.success).toBe(false);
    expect(eleven.error?.issues[0]?.message).toBe('En fazla 10 marka seçilebilir');
  });
});
