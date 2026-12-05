import { describeListingChanges, listingChanges, type ListingContent } from '@sepotto/shared';

/**
 * Yayındaki ilanın düzenlemesinde "neler değişti" hesabı (packages/shared). Sunucu durum geçmişine yazar
 * (moderatör görür), form onay penceresinde gösterir; boşsa kayıt yapılmaz.
 */
describe('listingChanges', () => {
  const KEYS = ['jant', 'renk', 'not'];
  const current: ListingContent = {
    categoryId: 'k1',
    title: 'Bisiklet',
    description: 'Az kullanılmış çocuk bisikleti',
    price: 1500,
    currency: 'TRY',
    condition: 'USED',
    brand: 'Bisan',
    city: 'İzmir',
    shippingPayer: 'BUYER',
    shippingFee: 120,
    hasInvoice: true,
    warranty: 'ACTIVE',
    attributes: { jant: 20, renk: 'Mavi' },
    photoIds: ['a', 'b', 'c'],
  };
  const next = {
    categoryId: 'k1',
    title: 'Bisiklet',
    description: 'Az kullanılmış çocuk bisikleti',
    price: 1500,
    currency: 'TRY',
    condition: 'USED' as const,
    brand: 'Bisan',
    city: 'İzmir',
    shippingPayer: 'BUYER' as const,
    shippingFee: 120,
    hasInvoice: true,
    warranty: 'ACTIVE' as const,
    attributes: { renk: 'Mavi', jant: 20, not: null }, // anahtar sırası farklı, boş alan var: değişiklik değil
  };
  const listingChangesOf = (after: Omit<ListingContent, 'photoIds'>, photoIds: string[]) =>
    listingChanges(current, { ...after, photoIds }, KEYS);

  it('hiçbir şey değişmediyse boş', () => {
    expect(listingChangesOf(next, ['a', 'b', 'c'])).toEqual([]);
  });

  it('fiyat, para birimi ve özellikler', () => {
    expect(listingChangesOf({ ...next, price: 1499.99 }, ['a', 'b', 'c'])).toEqual(['price']);
    expect(listingChangesOf({ ...next, currency: 'EUR' }, ['a', 'b', 'c'])).toEqual(['price']);
    expect(listingChangesOf({ ...next, price: null }, ['a', 'b', 'c'])).toEqual(['price']);
    expect(listingChangesOf({ ...next, attributes: { jant: 24, renk: 'Mavi' } }, ['a', 'b', 'c'])).toEqual(['attributes']);
  });

  it('ürün durumu, marka (yazılışı dahil) ve şehir (karar #69)', () => {
    expect(listingChangesOf({ ...next, condition: 'NEW' }, ['a', 'b', 'c'])).toEqual(['condition']);
    expect(listingChangesOf({ ...next, brand: 'BISAN' }, ['a', 'b', 'c'])).toEqual(['brand']);
    expect(listingChangesOf({ ...next, brand: null }, ['a', 'b', 'c'])).toEqual(['brand']);
    expect(listingChangesOf({ ...next, city: 'Ankara' }, ['a', 'b', 'c'])).toEqual(['city']);
    expect(describeListingChanges(current, { ...next, condition: 'NEW', city: 'Ankara', photoIds: ['a', 'b', 'c'] }, KEYS)).toEqual([
      'Ürün durumu',
      'Şehir',
    ]);
  });

  it('kargo (kim öder ve ücret), fatura ve garanti (karar #81); kargo eski ve yeni tutarıyla yazılır', () => {
    expect(listingChangesOf({ ...next, shippingFee: 120.0 }, ['a', 'b', 'c'])).toEqual([]);
    expect(listingChangesOf({ ...next, shippingFee: 119.99 }, ['a', 'b', 'c'])).toEqual(['shipping']);
    expect(listingChangesOf({ ...next, shippingPayer: 'SELLER', shippingFee: null }, ['a', 'b', 'c'])).toEqual(['shipping']);
    expect(listingChangesOf({ ...next, hasInvoice: false }, ['a', 'b', 'c'])).toEqual(['invoice']);
    expect(listingChangesOf({ ...next, hasInvoice: null }, ['a', 'b', 'c'])).toEqual(['invoice']);
    expect(listingChangesOf({ ...next, warranty: 'EXPIRED' }, ['a', 'b', 'c'])).toEqual(['warranty']);
    expect(
      describeListingChanges(current, { ...next, shippingFee: 900, warranty: null, photoIds: ['a', 'b', 'c'] }, KEYS),
    ).toEqual(['Kargo (Kargo 120 TL (alıcı öder) → Kargo 900 TL (alıcı öder))', 'Garanti']);
    expect(
      describeListingChanges(current, { ...next, shippingPayer: 'SELLER', shippingFee: null, photoIds: ['a', 'b', 'c'] }, KEYS),
    ).toEqual(['Kargo (Kargo 120 TL (alıcı öder) → Ücretsiz kargo)']);
  });

  it('yalnız kapak değiştiyse (fotoğraf başa alındı) "Kapak fotoğrafı"', () => {
    expect(listingChangesOf(next, ['c', 'a', 'b'])).toEqual(['cover']);
  });

  it('kapak dışındaki sıra, eklenen ve kaldırılan fotoğraf "Fotoğraflar"', () => {
    expect(listingChangesOf(next, ['a', 'c', 'b'])).toEqual(['photos']);
    expect(listingChangesOf(next, ['a', 'b', 'c', 'yeni'])).toEqual(['photos']);
    expect(listingChangesOf(next, ['a', 'b'])).toEqual(['photos']);
    expect(listingChangesOf(next, ['yeni', 'b', 'c'])).toEqual(['cover', 'photos']);
  });

  it('kategori, başlık ve açıklama', () => {
    expect(listingChangesOf({ ...next, categoryId: 'k2', title: 'Yeni', description: 'Yeni açıklama metni' }, ['a', 'b', 'c']))
      .toEqual(['category', 'title', 'description']);
  });

  it('yönetici bir alanı pasife aldıysa eski değeri "değişiklik" sayılmaz', () => {
    // "jant" artık aktif değil: formda yok, kayıtlı ilanda duruyor
    expect(listingChanges(current, { ...next, attributes: { renk: 'Mavi' }, photoIds: ['a', 'b', 'c'] }, ['renk'])).toEqual([]);
    expect(listingChanges(current, { ...next, attributes: { renk: 'Kırmızı' }, photoIds: ['a', 'b', 'c'] }, ['renk'])).toEqual([
      'attributes',
    ]);
  });

  it('özet: fiyat eski ve yeni değeriyle, diğerleri adıyla', () => {
    expect(describeListingChanges(current, { ...next, price: 1250.5, photoIds: ['c', 'a', 'b'] }, KEYS)).toEqual([
      'Fiyat (1.500 TL → 1.250,50 TL)',
      'Kapak fotoğrafı',
    ]);
    expect(describeListingChanges(current, { ...next, price: 0, currency: 'EUR', photoIds: ['a', 'b', 'c'] }, KEYS)).toEqual([
      'Fiyat (1.500 TL → Ücretsiz)',
    ]);
  });
});
