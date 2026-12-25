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

/** Tabloların sahibi olan veritabanı kullanıcısı (karar #113). Yalnız kurulum komutları okur; çalışan site OKUMAZ. */
export function loadOwnerEnv() {
  try {
    process.loadEnvFile(new URL('../.env.owner', import.meta.url));
  } catch {
    // dosya yoksa ortam değişkeni kullanılır
  }
}

/**
 * Backend'in dinlediği adres (karar #57). Varsayılan yalnız bu bilgisayar: aynı ağdaki (ör. ortak Wi-Fi) başka bir cihaz
 * API'ye doğrudan bağlanamaz; site API'ye aynı bilgisayardaki Vite / ters proxy üzerinden ulaşır. Proxy başka bir
 * makinedeyse API_HOST bilerek ayarlanır; unutulursa dışarıya kapalı kalır.
 */
export function listenHost(env: NodeJS.ProcessEnv = process.env): string {
  return env.API_HOST?.trim() || '127.0.0.1';
}
