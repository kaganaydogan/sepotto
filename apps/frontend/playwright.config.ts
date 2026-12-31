import { defineConfig, devices } from '@playwright/test'
import { OUTBOX_DIR } from './e2e/support/run-data.ts'

/**
 * Arayüz testleri (Playwright): gerçek tarayıcıda, gerçek backend ve veritabanıyla kritik akışlar.
 * Çalıştır: proje kökünden `pnpm test:ui` (rapor: `pnpm --filter @sepotto/frontend exec playwright show-report`).
 *
 * Testler KENDİ sunucularını açar ve sonunda kapatır (açık duran `pnpm dev`'e dokunmaz):
 *   - backend 3100'de, `dist-ui-test/` klasörüne derlenmiş hâliyle. Her turda yeni süreç: giriş/kayıt istek
 *     sınırları (IP başına 15 dk'da 30 giriş) sıfırdan başlar, testler birbirinin sınırını tüketmez.
 *   - frontend 5180'de, derlenmiş (production) hâliyle `vite preview`: kullanıcının göreceği paket test edilir.
 * Veri: geliştirme veritabanına ve `storage/` klasörüne HİÇ dokunulmaz. Test sunucusu, veri kurulumu ve temizlik aynı test
 * hedefini kullanır (`apps/backend/test/test-target.ts`: `<veritabanı>_test` + `storage-test/`; sunucu açılırken hazırlanır
 * ve doğrulanır). Her turun kendi klasörü var (`e2e/.cache/runs/<tur>/`, kimlik `support/run-data.ts`): `e2e/global-setup.ts`
 * bu tur için hesap ve kategori kurar; ilanları testler gerçek API'den açar; e-postalar turun `posta/` klasörüne yazılır
 * (`support/mailbox.ts` okur); `e2e/global-teardown.ts` yalnız bu turun kimliklerini siler.
 *
 * Tarayıcı: bilgisayarda kurulu Google Chrome (`channel: 'chrome'`); ayrıca tarayıcı indirilmez.
 */
const WEB_PORT = 5180
const API_PORT = 3100
const WEB_URL = `http://localhost:${WEB_PORT}`
const API_URL = `http://localhost:${API_PORT}`

export default defineConfig({
  testDir: './e2e',
  // Bütün testler aynı veritabanını kullanır: sırayla çalışır (backend e2e testleriyle aynı karar)
  fullyParallel: false,
  workers: 1,
  // Kırmızı test gizlenmesin: yeniden deneme yok. `test.only` unutulursa CI'da tur başarısız sayılır.
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  // GitHub'da düşen testin adı ve satırı koşu sayfasında not olarak görünür
  reporter: [['list'], ['html', { open: 'never' }], ...(process.env.CI ? ([['github']] as const) : [])],
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: WEB_URL,
    channel: 'chrome',
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    // Başarısız testte adım adım kayıt ve ekran görüntüsü (playwright-report içinde)
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Rol başına bir kez giriş yapılır, oturum dosyaya yazılır; testler oradan devam eder
    { name: 'hazirlik', testMatch: /\.setup\.ts$/ },
    {
      name: 'masaustu',
      testIgnore: [/\.setup\.ts$/, /mobile\.spec\.ts$/],
      dependencies: ['hazirlik'],
      use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1366, height: 768 } },
    },
    {
      // Telefon: yaygın en dar Android genişliği (360 px), dokunmatik ekran ve mobil tarayıcı kimliği.
      // Yalnız telefona özel testler (mobile.spec.ts): taşma ve telefona özel düzenler.
      name: 'telefon',
      testMatch: /mobile\.spec\.ts$/,
      dependencies: ['hazirlik'],
      use: { ...devices['Pixel 7'], channel: 'chrome', viewport: { width: 360, height: 740 } },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @sepotto/backend test:ui-server',
      url: `${API_URL}/api/v1/health`,
      // .env'deki değerleri ezer (backend .env'i yalnız tanımsız değişkenler için okur). WEB_URL: CSRF denetimi
      // bu adresten gelen istekleri kabul eder. MAIL_OUTBOX_DIR: e-postalar terminal yerine bu klasöre yazılır,
      // şifre yenileme testi bağlantıyı oradan okur (karar #54; yalnız yerel adreste geçerli).
      env: { PORT: String(API_PORT), WEB_URL, MAIL_OUTBOX_DIR: OUTBOX_DIR },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: `pnpm exec vite build --outDir dist-ui-test --emptyOutDir --logLevel warn && pnpm exec vite preview --outDir dist-ui-test --port ${WEB_PORT}`,
      url: WEB_URL,
      env: { API_PROXY_TARGET: API_URL },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
})
