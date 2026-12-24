import { expect, test } from './support/fixtures.ts'
import { runData, sessionFile } from './support/run-data.ts'

/**
 * Erişim sınırları (karar #19, #30, #41): her rol yalnız kendi alanını görür. Her sayfa için iki katman denetlenir:
 * arayüz (yönlendirme / "erişim yetkiniz yok") ve sunucu (doğrudan istek). Arayüzde gizlemek tek başına yetki değildir.
 */

test.describe('giriş yapmamış ziyaretçi', () => {
  for (const path of ['/ilanlarim', '/ilan-ver', '/yonetim', '/yonetim/ilanlar', '/yonetim/kullanicilar']) {
    test(`${path} → giriş sayfası; girişten sonra aynı sayfaya dönülür`, async ({ page }) => {
      await page.goto(path)
      await expect(page).toHaveURL('/giris')
      await expect(page.getByRole('status').filter({ hasText: 'Bu sayfayı görmek için giriş yapın.' })).toBeVisible()
    })
  }

  test('oturum gerektiren uçlar 401 döner', async ({ request }) => {
    for (const path of ['/api/v1/my/listings', '/api/v1/admin/listings', '/api/v1/admin/users', '/api/v1/admin/categories']) {
      expect((await request.get(path)).status(), path).toBe(401)
    }
  })
})

test.describe('üye', () => {
  test.use({ storageState: sessionFile('owner') })

  for (const path of ['/yonetim', '/yonetim/ilanlar', '/yonetim/kullanicilar', '/yonetim/kategoriler', '/yonetim/siparisler', '/yonetim/roller', '/yonetim/yetkilerim']) {
    test(`${path} açılmaz`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: 'Bu sayfaya erişim yetkiniz yok' })).toBeVisible()
      await expect(page.getByRole('navigation', { name: 'Yönetim menüsü' })).toHaveCount(0)
    })
  }

  test('yönetim uçları 403 döner; hesap menüsünde yönetim bağlantısı yok', async ({ page }) => {
    for (const path of [
      '/api/v1/admin/listings',
      '/api/v1/admin/listings/summary',
      '/api/v1/admin/users',
      '/api/v1/admin/categories',
      '/api/v1/admin/orders',
      '/api/v1/admin/roles',
      '/api/v1/admin/staff',
      '/api/v1/admin/permission-requests/mine',
    ]) {
      expect((await page.request.get(path)).status(), path).toBe(403)
    }
    await page.goto('/')
    await page.getByRole('button', { name: /^Hesap menüsü/ }).click()
    await expect(page.getByRole('menuitem', { name: 'İlanlarım' })).toBeVisible()
    await expect(page.getByRole('menu').getByRole('menuitem', { name: /Yönetim/ })).toHaveCount(0)
  })
})

test.describe('yönetici', () => {
  test.use({ storageState: sessionFile('admin') })

  test('bütün yönetim alanlarına girer: yan menüde ilanlar, kullanıcılar ve kategoriler', async ({ page }) => {
    await page.goto('/yonetim')
    const menu = page.getByRole('navigation', { name: 'Yönetim menüsü' })
    for (const name of [/^İlanlar/, /^Kullanıcılar/, /^İşlem geçmişi/, /^Kategoriler/, /^Siparişler/, /^Roller ve yetkiler/]) {
      await expect(menu.getByRole('link', { name })).toBeVisible()
    }
    for (const path of ['/yonetim/kullanicilar', '/yonetim/kategoriler', '/yonetim/siparisler']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Bu sayfaya erişim yetkiniz yok' })).toHaveCount(0)
    }
  })
})

test.describe('moderatör', () => {
  test.use({ storageState: sessionFile('moderator') })

  test('yan menüde yalnız kendi alanı: İlanlar var, Kullanıcılar ve Kategoriler yok', async ({ page }) => {
    await page.goto('/yonetim')
    const menu = page.getByRole('navigation', { name: 'Yönetim menüsü' })
    await expect(menu.getByRole('link', { name: /^İlanlar/ })).toBeVisible()
    await expect(menu.getByRole('link', { name: /^Kullanıcılar/ })).toHaveCount(0)
    await expect(menu.getByRole('link', { name: /^Kategoriler/ })).toHaveCount(0)
    await expect(menu.getByRole('link', { name: /^İşlem geçmişi/ })).toHaveCount(0)
    await expect(menu.getByRole('link', { name: /^Siparişler/ })).toHaveCount(0)
    await expect(menu.getByRole('link', { name: /^Ayarlar/ })).toHaveCount(0)
    await expect(menu.getByRole('link', { name: /^Raporlar/ })).toHaveCount(0)
    await expect(menu.getByRole('link', { name: /^Roller ve yetkiler/ })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Son 14 gün' })).toHaveCount(0)
  })

  for (const path of [
    '/yonetim/kullanicilar',
    '/yonetim/raporlar',
    '/yonetim/islem-gecmisi',
    '/yonetim/ayarlar',
    '/yonetim/kategoriler',
    '/yonetim/siparisler',
    '/yonetim/roller',
    '/yonetim/roller?gorunum=istekler',
  ]) {
    test(`yöneticiye ait ${path} açılmaz`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: 'Bu sayfaya erişim yetkiniz yok' })).toBeVisible()
    })
  }

  test('yönetici uçları 403, ilan yönetimi uçları 200 döner', async ({ api }) => {
    const mod = await api('moderator')
    for (const path of [
      '/api/v1/admin/users',
      '/api/v1/admin/categories',
      '/api/v1/admin/orders',
      '/api/v1/admin/orders/summary',
      '/api/v1/admin/statistics',
      '/api/v1/admin/statistics/recent',
      '/api/v1/admin/statistics/export',
      '/api/v1/admin/roles',
      '/api/v1/admin/staff',
      '/api/v1/admin/staff/permissions',
      '/api/v1/admin/permission-requests',
    ]) {
      expect((await mod.get(path)).status(), path).toBe(403)
    }
    for (const path of ['/api/v1/admin/listings', '/api/v1/admin/listings/summary']) {
      expect((await mod.get(path)).status(), path).toBe(200)
    }
  })
})

test.describe('rol düşürülünce (karar #96)', () => {
  test.use({ storageState: sessionFile('admin') })

  test('yönetimde görülmüş kişi verisi bellekte kalmaz', async ({ page }) => {
    const { email } = runData().accounts.other
    const focus = () => page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await page.goto(`/yonetim/kullanicilar?durum=tumu&ara=${encodeURIComponent(email)}`)
    const row = page.getByRole('main').getByText(email)
    await expect(row.first()).toBeVisible()

    // Sunucu artık üye diyor: sayfa kapanır
    await page.route('**/api/v1/auth/me', async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, json: { ...(await res.json()), role: 'MEMBER' } })
    })
    await focus()
    await expect(page.getByRole('heading', { name: 'Bu sayfaya erişim yetkiniz yok' })).toBeVisible()

    // Sayfa yeniden açılsa da eski liste bellekten gelmez (sunucunun yanıtı bekletilir)
    await page.route('**/api/v1/admin/users?**', () => new Promise(() => {}))
    await page.unroute('**/api/v1/auth/me')
    await focus()
    await expect(page.getByRole('heading', { level: 1, name: 'Kullanıcılar' })).toBeVisible()
    await expect(row).toHaveCount(0)
  })
})
