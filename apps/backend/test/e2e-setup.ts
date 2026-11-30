import { APPLIED_VAR, testTarget } from './test-target.js';

// Her test dosyasından önce: ortam test hedefine uygulanmış mı ve hâlâ onu gösteriyor mu (yanlış yapılandırmada ilk yazmadan
// önce durur). Tutarlılık denetimi (işaret, DATABASE_URL, STORAGE_DIR) `testTarget()`'ın içindedir.
if (process.env[APPLIED_VAR] === undefined) {
  throw new Error('Backend e2e testleri yalnız test veritabanı ve storage-test/ ile çalışır (vitest.config.e2e.ts).');
}
testTarget();
