import { prepareTestTarget } from './test-target.js';

/** Backend e2e turu başında bir kez: test veritabanını açar / günceller (migration + seed) ve hedefi doğrular. */
export default async function setup() {
  const t = await prepareTestTarget();
  console.log(`Backend e2e testleri: veritabanı ${t.databaseName}, fotoğraflar ${t.storageDir}`);
}
