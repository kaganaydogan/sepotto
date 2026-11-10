/**
 * apps/backend/.env dosyasını yükler. Komut hangi klasörden çalıştırılırsa çalıştırılsın
 * aynı dosyayı bulur (src/env.ts ve dist/env.js ikisi de bir üst klasöre bakar).
 */
export function loadEnv() {
  try {
    process.loadEnvFile(new URL('../.env', import.meta.url));
  } catch {
    // .env yoksa ortam değişkenleri kullanılır (ör. sunucuda)
  }
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL tanımlı değil. apps/backend/.env.example dosyasını .env olarak kopyalayıp düzenleyin.',
    );
  }
}
