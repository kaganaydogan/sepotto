import path from 'node:path';
import { testTarget } from './test-target.js';

// Her test dosyasından önce: ortam hâlâ test hedefini gösteriyor mu (yanlış yapılandırmada ilk yazmadan önce durur)
const t = testTarget();
if (process.env.DATABASE_URL !== t.databaseUrl || path.resolve(process.env.STORAGE_DIR ?? '') !== t.storageDir) {
  throw new Error('Backend e2e testleri yalnız test veritabanı ve storage-test/ ile çalışır (vitest.config.e2e.ts).');
}
