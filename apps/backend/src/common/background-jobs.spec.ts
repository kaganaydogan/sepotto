import { trackWork, workSettled } from './background-jobs.js';
import { Cooldown } from './cooldown.js';

const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe('kapanışta süren işler (karar #106)', () => {
  it('süren iş ve onun başlattığı iş bitene kadar beklenir; hatalı iş beklemeyi bozmaz', async () => {
    const done: string[] = [];
    void trackWork(
      later(20).then(() => {
        done.push('ilk');
        void trackWork(later(20).then(() => done.push('ikinci')));
      }),
    );
    trackWork(later(5).then(() => Promise.reject(new Error('gönderilemedi')))).catch(() => done.push('hata'));
    expect(await workSettled(2_000)).toBe(true);
    expect(done).toEqual(['hata', 'ilk', 'ikinci']);
  });

  it('bitmeyen iş kapanışı sonsuza kadar tutmaz', async () => {
    let finish = () => {};
    void trackWork(new Promise<void>((r) => (finish = r)));
    expect(await workSettled(30)).toBe(false);
    finish();
    expect(await workSettled(1_000)).toBe(true);
  });
});

describe('tekrar aralığı', () => {
  it('aynı anahtara süre dolmadan ikinci kez izin vermez; başka anahtarı etkilemez', () => {
    const c = new Cooldown(1_000);
    expect(c.take('a', 0)).toBe(true);
    expect(c.take('a', 999)).toBe(false);
    expect(c.take('b', 999)).toBe(true);
    expect(c.take('a', 1_000)).toBe(true);
  });

  it('tutulan anahtar sayısı sınırlıdır (uydurma adreslerle bellek doldurulamaz)', () => {
    const c = new Cooldown(1_000, 3);
    for (const key of ['a', 'b', 'c', 'd']) c.take(key, 0);
    expect(c.take('d', 1)).toBe(false);
    expect(c.take('a', 1)).toBe(true); // en eskisi çıkarıldı
  });
});
