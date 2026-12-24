import { defineConfig } from 'prisma/config';
import { assertCommandAllowed } from './prisma/not-live.js';

try {
  process.loadEnvFile('.env');
} catch {
  // .env yoksa ortam değişkenleri kullanılır
}

// Canlı veritabanında yalnız izinli komutlar çalışır (karar #106); öteki her `prisma` komutu burada durur
await assertCommandAllowed(process.argv.slice(2));

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // `prisma generate` veritabanı adresine ihtiyaç duymaz; bu yüzden .env yokken de
  // kurulum çalışır. Migrate/seed komutları adres yoksa açık bir hata verir.
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
