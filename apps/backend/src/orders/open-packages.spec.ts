import { restocksOnCancel } from '@sepotto/shared';
import { openPackagesOf } from './open-packages.js';

describe('stok ve hesap kapatma kuralları', () => {
  it('iptalde stok yalnız ürün satıcıda duruyorsa geri gelir', () => {
    for (const reason of ['OUT_OF_STOCK', 'DAMAGED']) expect(restocksOnCancel(reason)).toBe(false);
    for (const reason of ['BUYER_ASKED', 'CHANGED_MIND', 'SELLER_LATE', 'SECURITY', 'OTHER', null, undefined]) expect(restocksOnCancel(reason)).toBe(true);
  });

  it('satıcının iade süresi (ikinci el 3, sıfır 14 gün) ve itiraz süresi (7 gün) dolmamış satışı süren sipariş sayılır', () => {
    const text = JSON.stringify(openPackagesOf('kisi', new Date('2026-12-29T12:00:00Z')));
    for (const day of ['2026-12-26', '2026-12-15', '2026-12-22']) expect(text).toContain(`"gte":"${day}T12:00:00.000Z"`);
  });
});
