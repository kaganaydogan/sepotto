import { closeSync, openSync } from 'node:fs';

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
 * Çalışan site sahibin dosyasını okuyabiliyor mu? Okuyabiliyorsa siteye sızan da okur ve kısıtlı kullanıcının anlamı kalmaz: canlıda
 * sunucu açılmaz (karar #120). Site ile bakım komutları ayrı sistem kullanıcılarıyla çalışır (docs/YAYIN-VE-ISLETIM.md).
 */
export function assertOwnerFileHidden(file: URL | string = new URL('../.env.owner', import.meta.url)): void {
  try {
    closeSync(openSync(file, 'r'));
  } catch {
    return; // yok ya da izin yok
  }
  throw new Error(
    'Siteyi çalıştıran sistem kullanıcısı apps/backend/.env.owner dosyasını okuyabiliyor. Site ayrı bir kullanıcıyla çalışmalı (docs/YAYIN-VE-ISLETIM.md › Hazırlık).',
  );
}

/**
 * Backend'in dinlediği adres (karar #57). Varsayılan yalnız bu bilgisayar: aynı ağdaki (ör. ortak Wi-Fi) başka bir cihaz
 * API'ye doğrudan bağlanamaz; site API'ye aynı bilgisayardaki Vite / ters proxy üzerinden ulaşır. Proxy başka bir
 * makinedeyse API_HOST bilerek ayarlanır; unutulursa dışarıya kapalı kalır.
 */
export function listenHost(env: NodeJS.ProcessEnv = process.env): string {
  return env.API_HOST?.trim() || '127.0.0.1';
}
