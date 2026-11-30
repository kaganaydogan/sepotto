/**
 * Test hedefinin planı (karar #72): hangi veritabanına ve klasöre yazılacağı, HİÇBİR bağlantı açılmadan. Adresler uydurmadır.
 * Asıl tehlike: test ortamı uygulandıktan sonra DATABASE_URL test adresini gösterir; geliştirme kimliği kaybolursa "test = geliştirme"
 * denetimi boşa düşer. Bu yüzden kimlik uygulanmadan önce belirlenir ve alt süreçlere işaretle taşınır.
 */
import path from 'node:path';
import { APPLIED_VAR, planTestTarget, testEnv, type TargetInputs } from './test-target.js';

const ROOT = path.resolve('/depo/apps/backend');
const DEV = 'postgresql://kullanici:parola@localhost:5432/magaza?schema=public';
const plan = (envFile: TargetInputs['envFile'], env: TargetInputs['env'] = {}) => planTestTarget({ envFile, env, backendRoot: ROOT });
/** Bu planın uygulanmış sürecinin (ve çalışanlarının) ortamı */
const appliedEnv = (envFile: TargetInputs['envFile'], env: TargetInputs['env'] = {}) => ({ ...env, ...testEnv(plan(envFile, env)) });

describe('Test hedefi planı', () => {
  it('.env varsa: geliştirme adının sonuna _test, aynı sunucu; fotoğraflar storage-test/', () => {
    const t = plan({ DATABASE_URL: DEV });
    expect(t.databaseName).toBe('magaza_test');
    expect(new URL(t.databaseUrl).hostname).toBe('localhost');
    expect(t.storageDir).toBe(path.resolve('/depo/storage-test'));
    expect(t.dev.databases).toEqual(['local:5432/magaza']);
  });

  it('.env yokken DATABASE_URL ile TEST_DATABASE_URL aynı veritabanıysa reddeder (yazmadan önce)', () => {
    const same = 'postgresql://k:p@localhost:5432/magaza_test';
    expect(() => plan(null, { DATABASE_URL: same, TEST_DATABASE_URL: same })).toThrow(/geliştirme veritabanıyla aynı/);
    // Aynı veritabanının farklı yazımı da aynıdır (localhost = 127.0.0.1, port yazılmadıysa 5432)
    expect(() =>
      plan(null, { DATABASE_URL: 'postgresql://k:p@127.0.0.1/magaza_test', TEST_DATABASE_URL: same }),
    ).toThrow(/geliştirme veritabanıyla aynı/);
  });

  it('kabuktaki DATABASE_URL .env\'dekinden farklıysa ikisi de geliştirme sayılır', () => {
    const shell = 'postgresql://k:p@localhost:5432/baska_test';
    expect(() => plan({ DATABASE_URL: DEV }, { DATABASE_URL: shell, TEST_DATABASE_URL: shell })).toThrow(/aynı/);
  });

  it('.env ve DATABASE_URL yokken yalnız açıkça verilen test adresi (CI) kabul edilir', () => {
    expect(plan(null, { TEST_DATABASE_URL: 'postgresql://k:p@localhost:5432/ci_test' }).databaseName).toBe('ci_test');
    expect(() => plan(null, {})).toThrow(/DATABASE_URL tanımlı değil/);
  });

  it('uygulanmış süreçte (DATABASE_URL artık test adresi) geliştirme kimliği işaretten okunur, denetim sürer', () => {
    const env = appliedEnv({ DATABASE_URL: DEV });
    expect(env.DATABASE_URL).toContain('/magaza_test');
    // .env okunamasa bile (ör. çalışan süreç başka klasörde) geliştirme kimliği kaybolmaz
    const child = plan(null, env);
    expect(child.databaseName).toBe('magaza_test');
    expect(child.dev.databases).toEqual(['local:5432/magaza']);
  });

  it('işaret bozuksa, başka test veritabanına aitse ya da ortam sonradan değiştiyse reddeder', () => {
    const env = appliedEnv({ DATABASE_URL: DEV });
    expect(() => plan(null, { ...env, [APPLIED_VAR]: '{bozuk' })).toThrow(/bozuk/);
    expect(() => plan(null, { ...env, [APPLIED_VAR]: '{}' })).toThrow(/bozuk/);
    const other = 'postgresql://k:p@localhost:5432/diger_test';
    expect(() => plan(null, { ...env, TEST_DATABASE_URL: other, DATABASE_URL: other })).toThrow(/işareti bu test veritabanına ait değil/);
    // Uygulanmış süreçte DATABASE_URL yeniden geliştirme adresine döndüyse
    expect(() => plan(null, { ...env, DATABASE_URL: DEV })).toThrow(/test hedefini göstermiyor/);
    expect(() => plan(null, { ...env, STORAGE_DIR: path.resolve('/depo/storage') })).toThrow(/test hedefini göstermiyor/);
  });

  it('adı _test ile bitmeyen ya da başka makinedeki veritabanı reddedilir', () => {
    expect(() => plan(null, { TEST_DATABASE_URL: 'postgresql://k:p@localhost/magaza' })).toThrow(/_test/);
    expect(() => plan(null, { TEST_DATABASE_URL: 'postgresql://k:p@db.example.com/magaza_test' })).toThrow(/bu bilgisayarda/);
  });

  it('geliştirme fotoğraf klasörü test klasörüyle aynı ya da iç içeyse reddeder', () => {
    expect(() => plan({ DATABASE_URL: DEV, STORAGE_DIR: '../../storage-test' })).toThrow(/fotoğraf klasörü/);
    expect(() => plan({ DATABASE_URL: DEV }, { STORAGE_DIR: path.resolve('/depo') })).toThrow(/iç içe/);
    expect(() => plan({ DATABASE_URL: DEV, STORAGE_DIR: '../../storage' })).not.toThrow();
  });
});
