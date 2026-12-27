import { expect, test } from './support/fixtures.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Üyenin listeleri sunucu hatasında: hata "listeniz boş" diye gösterilmez (kullanıcı siparişinin ya da ilanının silindiğini
 * sanırdı), sayfa ayakta kalır, düğmesi listeyi geri getirir. Boş hâlleri `ana-senaryo.spec.ts`'te yeni açılmış hesapla; Favorilerim,
 * arama ve ana sayfanın hataları kendi dosyalarında.
 */
const LISTS = [
  { page: '/ilanlarim', api: '/api/v1/my/listings', error: 'İlanlarınız yüklenemedi.', empty: 'Henüz ilanınız yok' },
  { page: '/siparislerim', api: '/api/v1/my/orders', error: 'Siparişleriniz yüklenemedi.', empty: 'Henüz siparişiniz yok' },
  { page: '/satislarim', api: '/api/v1/my/sales', error: 'Satışlarınız yüklenemedi.', empty: 'Henüz satışınız yok' },
  { page: '/bildirimler', api: '/api/v1/my/notifications', error: 'Bildirimleriniz yüklenemedi.', empty: 'Henüz bildiriminiz yok' },
  { page: '/mesajlar', api: '/api/v1/my/conversations', error: 'Konuşmalar yüklenemedi.', empty: 'Henüz mesajınız yok' },
  { page: '/sepetim', api: '/api/v1/my/cart', error: 'Veriler yüklenemedi', empty: 'Sepetiniz şimdilik boş.' },
]

test.describe('sunucu hatası', () => {
  test.use({ storageState: sessionFile('owner'), expectedApiErrors: LISTS.map((l) => l.api) })

  for (const l of LISTS) {
    test(`${l.page}: boş liste değil hata görünür; yeniden deneyince liste gelir`, async ({ page }) => {
      const only = (url: URL) => url.pathname === l.api
      await page.route(only, (route) =>
        route.fulfill({ status: 500, json: { statusCode: 500, code: 'INTERNAL_ERROR', message: 'Beklenmeyen bir hata oluştu' } }),
      )
      await page.goto(l.page)
      // Site sunucu hatasında isteği iki kez daha dener (1 + 2 sn), sonra söyler
      const main = page.getByRole('main')
      await expect(main.getByText(l.error)).toBeVisible({ timeout: 12_000 })
      await expect(main.getByText(l.empty)).toHaveCount(0)

      await page.unroute(only)
      const answered = page.waitForResponse((r) => only(new URL(r.url())) && r.request().method() === 'GET' && r.ok())
      await main.getByRole('button', { name: /^(Yeniden|Tekrar) dene$/ }).first().click()
      await answered
      await expect(main.getByText(l.error)).toHaveCount(0)
    })
  }
})
