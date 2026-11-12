import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import { PhotoStorage } from './photo-storage.js';

/** Dosya işlemleri yarıda kalınca diskte sahipsiz dosya kalmasın, başarılı kayıt "hata" gibi görünmesin. */
describe('PhotoStorage dosya işlemleri', () => {
  let dir: string;
  let storage: PhotoStorage;
  /** İlan klasöründeki dosyalar (klasör hiç oluşmadıysa boş) */
  const files = () => readdir(path.join(dir, 'listings', 'ilan')).catch(() => [] as string[]);
  const photo = { lg: Buffer.from('buyuk'), sm: Buffer.from('kucuk'), width: 10, height: 10 };

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'foto-'));
    vi.stubEnv('STORAGE_DIR', dir);
    storage = new PhotoStorage();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  it('iki boydan biri yazılamazsa diğeri de silinir', async () => {
    const keys = { lg: storage.key('ilan', 'foto', 'lg'), sm: storage.key('ilan', 'foto', 'sm') };
    const save = storage.save.bind(storage);
    vi.spyOn(storage, 'save').mockImplementation(async (key, data) => {
      // Küçük boy hemen hata verir, büyük boy biraz sonra yazılır (en kötü sıra)
      if (key === keys.sm) throw new Error('disk dolu');
      await new Promise((r) => setTimeout(r, 30));
      await save(key, data);
    });
    await expect(storage.savePhoto(keys, photo)).rejects.toThrow('disk dolu');
    await new Promise((r) => setTimeout(r, 100)); // geç biten yazma da bitsin
    expect(await files()).toEqual([]);
  });

  it('silme hiç hata fırlatmaz (veritabanı işlemi bittikten sonra çağrılır)', async () => {
    const keys = { lg: storage.key('ilan', 'foto', 'lg'), sm: storage.key('ilan', 'foto', 'sm') };
    await storage.savePhoto(keys, photo);
    // Biri geçersiz yol: hata günlüğe yazılır, diğer dosyalar yine silinir
    await expect(storage.remove(['../disarisi.webp', keys.lg, keys.sm, 'listings/yok/yok-lg.webp'])).resolves.toBeUndefined();
    expect(await files()).toEqual([]);
  });
});
