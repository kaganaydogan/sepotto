import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile('.env');
} catch {
  // .env yoksa ortam değişkenleri kullanılır
}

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
