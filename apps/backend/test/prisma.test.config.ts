import { defineConfig } from 'prisma/config';

/**
 * Test veritabanının prisma yapılandırması (`test-target.ts` › `prepareTestTarget`): `.env` OKUNMAZ. Adres yalnız test hedefi
 * uygulanmış süreçten gelir (`TEST_DATABASE_URL` = `DATABASE_URL`, işaret `SEPOTTO_TEST_TARGET`); biri eksik ya da
 * tutarsızsa komut hiçbir şey yazmadan durur. Yollar bu dosyanın klasörüne göredir.
 */
const url = process.env.TEST_DATABASE_URL;
if (!url || process.env.DATABASE_URL !== url || !process.env.SEPOTTO_TEST_TARGET) {
  throw new Error('prisma.test.config.ts yalnız test hedefi uygulanmış süreçte çalışır (apps/backend/test/test-target.ts).');
}

export default defineConfig({
  schema: '../prisma/schema.prisma',
  migrations: {
    path: '../prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: { url },
});
