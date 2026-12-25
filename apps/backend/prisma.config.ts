import { defineConfig } from 'prisma/config';
import { assertCommandAllowed } from './prisma/not-live.js';
import { loadOwnerEnv } from './src/env.js';
import { migrationUrl } from './src/live/site-role.js';

try {
  process.loadEnvFile('.env');
} catch {
  // .env yoksa ortam değişkenleri kullanılır
}

// Canlıda tabloları sahip kullanıcı günceller (karar #113); yerelde tek kullanıcı vardır
loadOwnerEnv();
const url = migrationUrl();

// Canlı veritabanında yalnız izinli komutlar çalışır (karar #106); öteki her `prisma` komutu burada durur
await assertCommandAllowed(process.argv.slice(2), { ...process.env, DATABASE_URL: url });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // `prisma generate` veritabanı adresine ihtiyaç duymaz; bu yüzden .env yokken de
  // kurulum çalışır. Migrate/seed komutları adres yoksa açık bir hata verir.
  datasource: {
    url,
  },
});
