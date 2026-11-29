import { Injectable } from '@nestjs/common';
import { PRICE_HINT_MIN_LISTINGS, type PriceHintQuery, type PriceHintResponse } from '@sepotto/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/decorators.js';
import { LISTED_WHERE } from './listing-visibility.js';

/** En yeni bu kadar ilana bakılır: sorgu hep küçük kalır, aralık güncel fiyatları yansıtır. */
const SAMPLE = 200;

/**
 * Fiyat yardımcısı: İlan Ver'de "Benzer ilanlar: 18.000 – 27.500 TL". Yalnız herkesin zaten gördüğü ilanlardan
 * (`LISTED_WHERE`: yayında, sahibi aktif, kategorisi açık, stoklu, TL) hesaplanır; satıcının kendi ilanları sayılmaz.
 * Tek ilanın fiyatı ortaya çıkmasın ve az ilanla yanıltmasın diye en az `PRICE_HINT_MIN_LISTINGS` ilan şart.
 */
@Injectable()
export class PriceHintService {
  constructor(private readonly prisma: PrismaService) {}

  async hint(user: AuthUser, query: PriceHintQuery): Promise<PriceHintResponse> {
    if (query.condition) {
      const prices = await this.prices(user, query.categoryId, query.condition);
      if (prices.length >= PRICE_HINT_MIN_LISTINGS) return { hint: { ...priceRange(prices), condition: query.condition } };
    }
    const prices = await this.prices(user, query.categoryId);
    return { hint: prices.length >= PRICE_HINT_MIN_LISTINGS ? { ...priceRange(prices), condition: null } : null };
  }

  private async prices(user: AuthUser, categoryId: string, condition?: PriceHintQuery['condition']): Promise<number[]> {
    const rows = await this.prisma.listing.findMany({
      where: { ...LISTED_WHERE, categoryId, ownerId: { not: user.id }, price: { not: null }, ...(condition && { condition }) },
      select: { price: true },
      // Aynı anda yayımlanan ilanlarda da örnek her istekte aynı olsun (aralık ziyaretten ziyarete oynamasın)
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      take: SAMPLE,
    });
    return rows.map((r) => Number(r.price));
  }
}

/**
 * Fiyatların alt ve üst çeyreği (doğrusal ara değerle), okunur sayılara yuvarlanmış: alt değer aşağı, üst değer yukarı.
 * En ucuz ve en pahalı uç ilanlar aralığı bozmaz. Boş liste için çağrılmaz.
 */
export function priceRange(prices: readonly number[]): { count: number; low: number; high: number } {
  const sorted = [...prices].sort((a, b) => a - b);
  const quantile = (q: number) => {
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const next = sorted[Math.min(base + 1, sorted.length - 1)];
    return sorted[base] + (next - sorted[base]) * (pos - base);
  };
  const low = quantile(0.25);
  const high = quantile(0.75);
  const step = roundingStep(high);
  // Alt değer 0'a yuvarlanmasın (fiyat en az 1 TL)
  return { count: sorted.length, low: Math.max(1, Math.floor(low / step) * step), high: Math.ceil(high / step) * step };
}

/** 1.000 altı 10'a, 10.000 altı 50'ye, 100.000 altı 500'e, üstü 1.000'e yuvarlanır ("18.000 – 27.500") */
function roundingStep(n: number): number {
  if (n < 1_000) return 10;
  if (n < 10_000) return 50;
  if (n < 100_000) return 500;
  return 1_000;
}
