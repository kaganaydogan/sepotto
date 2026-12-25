import { AxeBuilder } from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import type { Address, CartResponse } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Karar #117 · erişilebilirlik (WCAG 2.2 A ve AA). İki bölüm:
 *  1. Otomatik denetim: ana ekranlarda karşıtlık, adı olmayan düğme, etiketsiz alan, bozuk rol. Yönetim açık ve koyu temada.
 *  2. Klavye: fareye hiç dokunmadan ürün bulunur, sepete konur, ödenir; odak hiçbir durakta kaybolmaz.
 * Otomatik denetim sorunların bir bölümünü bulur; ekran okuyucuyla dinleme ayrıca yapılır.
 */
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Bilerek bırakılanlar (kural → öğe) */
const ACCEPTED: Record<string, RegExp> = {
  // Baş harfler, saat ve "5 ★ 9" çubuğu: ad aynı bilgiyi cümleyle söyler
  'label-content-name-mismatch': /aria-label="Hesap menüsü: |class="msg-cv |aria-label="\d yıldız: /,
  // Baş harf simgesi: denetleyici ince halkayı da zemine katıyor (gerçek karşıtlık 4,98)
  'color-contrast': /^<span aria-hidden="true" class="[^"]*bg-primary\/10 font-semibold text-primary ring-1/,
  // Genel bakış'taki 14 günlük ince çubuklar: aynı günler ve sayılar Raporlar'da büyük hedeflerle var (WCAG 2.5.8 "eşdeğer" istisnası)
  'target-size': /aria-label="\d+ \S+ \S+: /,
}

/** Sayfa oturunca denetler; bulunanları "kural: öğe" satırlarıyla yazar. Yumuşaktır: bütün ekranlar gezilir, hepsi birlikte raporlanır */
async function expectAccessible(page: Page, where: string) {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached()
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
  // Açılış hareketi sürerken yarı saydam yazının karşıtlığı yanlış ölçülür; sürekli hareketler beklenmez
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.timeline !== document.timeline || a.effect?.getComputedTiming().endTime === Infinity),
  )
  const { violations } = await new AxeBuilder({ page }).withTags(RULES).analyze()
  const found = violations.flatMap((v) =>
    v.nodes.filter((n) => !ACCEPTED[v.id]?.test(n.html)).map((n) => `${v.id}: ${n.target.join(' ')} · ${n.any[0]?.message ?? v.help}`),
  )
  expect.soft(found, `${where}: erişilebilirlik`).toEqual([])
}

test('herkese açık ekranlar', async ({ page, createListing }) => {
  test.setTimeout(120_000)
  const l = await createListing({ title: `Erişilebilir ürün ${uniq()}`, price: 320, photos: 2 })
  for (const path of ['/', '/ilanlar', `/ilan/${l.number}`, '/sepetim', '/giris', '/kayit', '/sifremi-unuttum', '/lisanslar', '/olmayan-sayfa']) {
    await page.goto(path)
    await expectAccessible(page, path)
  }
})

test.describe('üye', () => {
  test.use({ storageState: sessionFile('owner') })

  test('hesap, ilan ve sipariş ekranları', async ({ page, createListing }) => {
    test.setTimeout(150_000)
    await createListing({ title: `Erişilebilir ilan ${uniq()}`, price: 90 })
    for (const path of [
      '/ilanlarim',
      '/ilan-ver',
      '/favorilerim',
      '/mesajlar',
      '/bildirimler',
      '/siparislerim',
      '/satislarim',
      '/hesabim',
      '/hesabim/bilgiler',
      '/hesabim/guvenlik',
      '/hesabim/adresler',
      '/hesabim/bildirimler',
      '/hesabim/verilerim',
      '/hesabim/degerlendirmeler',
      '/hesabim/sorular',
      '/hesabim/engellenenler',
    ]) {
      await page.goto(path)
      await expectAccessible(page, path)
    }
  })
})

test.describe('yönetim', () => {
  test.use({ storageState: sessionFile('admin') })

  for (const theme of ['light', 'dark'] as const) {
    test(`yönetim ekranları, ${theme === 'dark' ? 'koyu' : 'açık'} tema`, async ({ page, createListing }) => {
      test.setTimeout(150_000)
      await createListing({ title: `Erişilebilir onay ${uniq()}`, price: 75, to: 'PENDING_REVIEW' })
      await page.addInitScript((t) => localStorage.setItem('sepotto-panel-tema', t), theme)
      for (const path of [
        '/yonetim',
        '/yonetim/ilanlar',
        '/yonetim/sikayetler',
        '/yonetim/kullanicilar',
        '/yonetim/siparisler',
        '/yonetim/kategoriler',
        '/yonetim/raporlar',
        '/yonetim/islem-gecmisi',
        '/yonetim/roller',
        '/yonetim/yetkilerim',
        '/yonetim/ayarlar',
      ]) {
        await page.goto(path)
        await expectAccessible(page, `${path} (${theme})`)
      }
    })
  }
})

/** Yalnız Tab ile hedefe gider. Her durakta odak görünür bir öğede olmalı (gizli ya da ekran dışı öğeye düşmemeli) */
async function tabTo(page: Page, target: Locator, max = 90) {
  await expect(target).toBeVisible()
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('Tab')
    const lost = await page.evaluate(() => {
      const el = document.activeElement
      if (!el || el === document.body) return null // tarayıcının kendi çubuğu: sıradaki Tab sayfaya döner
      const seen = el.checkVisibility({ visibilityProperty: true }) || !!el.closest('label')
      return seen ? null : el.outerHTML.slice(0, 160)
    })
    expect(lost, 'odak görünmeyen bir öğede').toBeNull()
  }
  throw new Error(`Tab ile ulaşılamadı: ${target}`)
}

test.describe('klavye', () => {
  test.use({ storageState: sessionFile('other') })

  test('fareye dokunmadan ürün bulunur, sepete konur, ödenir', async ({ page, api, createListing }) => {
    test.setTimeout(120_000)
    const buyer = await api('other')
    const cart = (await (await buyer.get('/api/v1/my/cart')).json()) as CartResponse
    for (const n of [...cart.lines.map((x) => x.number), ...cart.unavailable.map((x) => x.number)]) await buyer.delete(`/api/v1/my/cart/items/${n}`)
    if (((await (await buyer.get('/api/v1/my/addresses')).json()) as Address[]).length === 0) {
      const data = { title: 'Ev', fullName: 'Kerem Öztürk', phone: '05000002747', city: 'İzmir', district: 'Konak', neighborhood: 'Alsancak Mah.', line: 'Kıbrıs Şehitleri Cad. No: 1' }
      expect((await buyer.post('/api/v1/my/addresses', { data })).ok()).toBe(true)
    }
    const l = await createListing({ title: `Klavye ürünü ${uniq()}${uniq()}`, price: 260 })

    // İlk durak "İçeriğe geç": menüyü atlar
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'İçeriğe geç' })).toBeFocused()

    await tabTo(page, page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).filter({ visible: true }))
    await page.keyboard.type(l.title)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/ilanlar\?/)
    const results = page.getByRole('region', { name: 'Arama sonuçları' })
    await expect(results.getByRole('article')).toHaveCount(1)
    await tabTo(page, results.getByRole('heading', { level: 3 }).getByRole('link', { name: l.title }))
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(`/ilan/${l.number}`)

    const box = page.getByRole('complementary', { name: 'İlan özeti' })
    await tabTo(page, box.getByRole('button', { name: /^Sepete ekle/ }))
    await page.keyboard.press('Enter')
    const drawer = page.getByRole('dialog', { name: 'Sepete eklendi' })
    await expect(drawer).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await tabTo(page, box.getByRole('link', { name: 'Sepete git' }))
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/sepetim')

    const consents = page.getByRole('group', { name: 'Sipariş onayları' }).getByRole('checkbox')
    for (const n of [0, 1]) {
      await tabTo(page, consents.nth(n))
      await page.keyboard.press('Space')
      await expect(consents.nth(n)).toBeChecked()
    }
    await tabTo(page, page.getByRole('button', { name: 'Alışverişi tamamla' }).filter({ visible: true }))
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/odeme')
    await expectAccessible(page, '/odeme')

    await tabTo(page, page.getByRole('button', { name: 'Test kartını doldur' }))
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menuitem').first()).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#pay-card-cvc')).toHaveValue('123', { timeout: 8000 })
    await tabTo(page, page.getByRole('button', { name: 'Ödemeyi tamamla' }).filter({ visible: true }))
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/siparis\/SP-\d{8}$/, { timeout: 10_000 })
    await expectAccessible(page, '/siparis/:no')
  })
})
