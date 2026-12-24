import { publishedEditSchema, updateListingSchema } from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { completeContent, type SavedContent } from './complete-content.js';

const saved: SavedContent = {
  categoryId: '019b0000-0000-7000-8000-000000000001',
  title: 'Temiz bisiklet',
  description: 'Az kullanıldı',
  price: new Prisma.Decimal('1250.50'),
  currency: 'TRY',
  condition: 'USED',
  brand: 'Bisan',
  city: 'Bursa',
  shippingPayer: 'BUYER',
  shippingFee: new Prisma.Decimal('120'),
  hasInvoice: true,
  warranty: 'ACTIVE',
  attributes: { vites: 21, renk: 'Mavi' },
};
const OTHER = '019b0000-0000-7000-8000-000000000002';

describe('gönderilmeyen alan korunur (karar #108)', () => {
  it('kayıt şemaları eksik alana varsayılan yazmaz', () => {
    expect(updateListingSchema.parse({ contentVersion: 3 })).toEqual({ contentVersion: 3 });
    const edit = { version: '2027-01-01T00:00:00.000Z', photoOrder: [OTHER], editSession: OTHER };
    expect(publishedEditSchema.parse(edit)).toEqual(edit);
    // Boş yazı "marka yok" demektir, "gönderilmedi" değil
    expect(updateListingSchema.parse({ contentVersion: 3, brand: '' })).toEqual({ contentVersion: 3, brand: null });
  });

  it('yalnız gönderilen değişir', () => {
    expect(completeContent(saved, { title: 'Yeni başlık' })).toEqual({ ...saved, title: 'Yeni başlık', price: 1250.5, shippingFee: 120 });
  });

  it('açıkça boş gönderilen alan boşalır', () => {
    const c = completeContent(saved, { price: null, brand: null, city: null, hasInvoice: null, warranty: null, title: '' });
    expect(c).toMatchObject({ price: null, brand: null, city: null, hasInvoice: null, warranty: null, title: '' });
  });

  it('özel alanlar tek tek korunur; kategori değişince eskisinin değerleri taşınmaz', () => {
    expect(completeContent(saved, { attributes: { renk: null } }).attributes).toEqual({ vites: 21, renk: null });
    expect(completeContent(saved, { categoryId: saved.categoryId }).attributes).toEqual({ vites: 21, renk: 'Mavi' });
    expect(completeContent(saved, { categoryId: OTHER }).attributes).toEqual({});
    expect(completeContent(saved, { categoryId: OTHER, attributes: { alan: 90 } }).attributes).toEqual({ alan: 90 });
    expect(completeContent(saved, { categoryId: null }).attributes).toEqual({});
  });

  it('kargo ücreti ödeyenle birlikte tutarlı kalır', () => {
    expect(completeContent(saved, { shippingPayer: 'SELLER' }).shippingFee).toBeNull();
    expect(completeContent({ ...saved, shippingPayer: 'SELLER', shippingFee: null }, { shippingFee: 90 }).shippingFee).toBeNull();
    expect(completeContent(saved, { shippingFee: 90 })).toMatchObject({ shippingPayer: 'BUYER', shippingFee: 90 });
  });

  it('dövizli eski ilanın tutarı sessizce TL olmaz; yeni yazılan fiyat TL olur', () => {
    const usd = { ...saved, currency: 'USD' };
    expect(completeContent(usd, { title: 'x' })).toMatchObject({ price: 1250.5, currency: 'USD' });
    expect(completeContent(usd, { price: 40000 })).toMatchObject({ price: 40000, currency: 'TRY' });
  });
});
