import { defineConfig } from 'vitest/config';
import { testTarget } from './test/test-target.js';

// Testler geliştirme verisine dokunmaz: test veritabanı ve `storage-test/` (bkz. test/test-target.ts, karar #72).
// Hedef burada hesaplanır (bağlanmadan); globalSetup veritabanını hazırlar ve sunucuya sorarak doğrular, setupFiles her test
// dosyasından önce ortamın hâlâ o hedefi gösterdiğini denetler.
const target = testTarget();

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    // Testler GERÇEK e-posta göndermesin: .env'deki SMTP ayarı burada kapatılır (karar #65).
    // DATABASE_URL / STORAGE_DIR .env'dekini ezer (backend .env'i yalnız tanımsız değişkenler için okur).
    env: { SMTP_HOST: '', DATABASE_URL: target.databaseUrl, TEST_DATABASE_URL: target.databaseUrl, STORAGE_DIR: target.storageDir },
    globalSetup: ['./test/e2e-global-setup.ts'],
    setupFiles: ['./test/e2e-setup.ts'],
    include: ['**/*.e2e-spec.ts'],
    // Bütün e2e dosyaları AYNI veritabanını kullanır. Paralel çalışınca bir dosyanın oluşturduğu kayıt, diğerinin
    // genel sayımını (ör. onay kuyruğundaki ilan sayısı) bozabilir: testler sırayla çalışır, sonuç her seferinde aynıdır.
    fileParallelism: false,
  },
});
