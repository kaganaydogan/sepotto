import { defineConfig } from 'vitest/config';
import { testEnv, testTarget } from './test/test-target.js';

// Testler geliştirme verisine dokunmaz: test veritabanı ve `storage-test/` (bkz. test/test-target.ts, karar #72).
// Hedef burada, test ortamı uygulanmadan hesaplanır (bağlanmadan); globalSetup veritabanını hazırlar ve sunucuya sorarak doğrular, setupFiles her test
// dosyasından önce ortamın hâlâ o hedefi gösterdiğini denetler.
const target = testTarget();

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    // Testler GERÇEK e-posta göndermesin: .env'deki SMTP ayarı burada kapatılır (karar #65).
    // DATABASE_URL / STORAGE_DIR .env'dekini ezer (backend .env'i yalnız tanımsız değişkenler için okur).
    // Geliştirme hedefinin kimliği de çalışanlara geçer (SEPOTTO_TEST_TARGET): test adresi hiçbir süreçte "geliştirme" sanılmaz.
    env: { SMTP_HOST: '', ...testEnv(target) },
    globalSetup: ['./test/e2e-global-setup.ts'],
    setupFiles: ['./test/e2e-setup.ts'],
    include: ['**/*.e2e-spec.ts'],
    // Bütün e2e dosyaları AYNI veritabanını kullanır. Paralel çalışınca bir dosyanın oluşturduğu kayıt, diğerinin
    // genel sayımını (ör. onay kuyruğundaki ilan sayısı) bozabilir: testler sırayla çalışır, sonuç her seferinde aynıdır.
    fileParallelism: false,
  },
});
