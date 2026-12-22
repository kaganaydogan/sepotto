import type { Page } from '@playwright/test'
import type { Statistics } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { sessionFile } from './support/run-data.ts'

/*
 * Karar #94 · Yönetim › Raporlar ekranı: seçimler adreste, özetten grafiğe, grafikten süzülmüş listeye. Sayıların doğruluğu backend testinde
 * (`apps/backend/test/raporlar.e2e-spec.ts`). Başka testler aynı anda kayıt ekler: sayılar sabit beklenmez.
 */

test.use({ storageState: sessionFile('admin') })

const todayOf = async (page: Page) => ((await (await page.request.get('/api/v1/admin/statistics?aralik=7')).json()) as Statistics).today
const summary = (page: Page) => page.getByRole('group', { name: 'Özet' })
const presets = (page: Page) => page.getByRole('group', { name: 'Tarih aralığı' })
const chart = (page: Page) => page.getByRole('region', { name: 'Grafik' })
const panel = (page: Page, name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) })

test('menüden açılır; ölçü, aralık ve görünüm adrese yazılır, yenileyince korunur', async ({ page }) => {
  await page.goto('/yonetim')
  await page.getByRole('navigation', { name: 'Yönetim menüsü' }).getByRole('link', { name: 'Raporlar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Raporlar' })).toBeVisible()
  await expect(chart(page).getByRole('heading', { level: 2 })).toHaveText('Günlük yeni ilan')

  await summary(page)
    .getByRole('button', { name: /^Yeni üye/ })
    .click()
  await expect(page).toHaveURL('/yonetim/raporlar?olcu=uye')
  await expect(chart(page).getByRole('heading', { level: 2 })).toHaveText('Günlük yeni üye')
  await presets(page).getByRole('button', { name: '7 gün' }).click()
  await chart(page).getByRole('button', { name: 'Tablo' }).click()
  await expect(page).toHaveURL('/yonetim/raporlar?olcu=uye&aralik=7&gorunum=tablo')
  await expect(chart(page).getByRole('table')).toBeVisible()

  await page.reload()
  await expect(presets(page).getByRole('button', { name: '7 gün' })).toHaveAttribute('aria-pressed', 'true')
  await expect(chart(page).getByRole('table')).toBeVisible()
  await expectNoHorizontalOverflow(page, 'Raporlar')
})

test('özel aralık: ters düşen uçta değiştirilen geçerli, ilerideki gün bugüne çekilir', async ({ page }) => {
  const today = await todayOf(page)
  await page.goto('/yonetim/raporlar?bas=2026-06-10&bit=2026-06-20')
  const from = page.getByLabel('Başlangıç')
  const to = page.getByLabel('Bitiş')
  await expect(from).toBeEnabled()
  await expect(from).toHaveValue('2026-06-10')
  await expect(presets(page).locator('[aria-pressed=true]')).toHaveCount(0)

  await from.fill('2026-06-25')
  await from.press('Enter')
  await expect(page).toHaveURL('/yonetim/raporlar?bas=2026-06-25&bit=2026-06-25')
  // Yazma bitince kendiliğinden uygulanır
  await to.fill('2099-01-01')
  await expect(page).toHaveURL(new RegExp(`bit=${today}$`))
  await expect(to).toHaveValue(today)
  // Yılı yarım yazılmış değer uygulanmaz
  const applied = await from.inputValue()
  await from.fill('0002-06-01')
  await from.blur()
  await expect(from).toHaveValue(applied)
  await presets(page).getByRole('button', { name: '30 gün' }).click()
  await expect(page).toHaveURL('/yonetim/raporlar')
})

test('rapordaki satır süzülmüş listeyi açar; tarih süzgeci listeden kaldırılabilir', async ({ page, createListing }) => {
  await createListing({ title: `Rapor ilanı ${uniq()}`, to: 'PUBLISHED' })
  await page.goto('/yonetim/raporlar?aralik=7')
  await panel(page, 'İlanlar')
    .getByRole('link', { name: /^Yayında/ })
    .click()
  await expect(page).toHaveURL(/\/yonetim\/ilanlar\?.*durum=yayinda/)
  await expect(page).toHaveURL(/bas=\d{4}-\d{2}-\d{2}/)
  const chip = page.getByRole('link', { name: /^Onaya geliş:/ })
  await chip.click()
  await expect(chip).toBeHidden()
  await expect(page).not.toHaveURL(/bas=/)

  for (const [path, label] of [
    ['/yonetim/kullanicilar', /^Kayıt:/],
    ['/yonetim/sikayetler', /^Şikâyet:/],
  ] as const) {
    await page.goto(`${path}?bas=2026-06-01&bit=2026-06-30`)
    await page.getByRole('link', { name: label }).click()
    await expect(page).toHaveURL(path)
  }
})

test('şikâyet ve sipariş: "Listede aç" açılacak listenin sayısını söyler; şikâyetlerde Tümü sekmesi açılır (karar #96)', async ({
  page,
}) => {
  await page.goto('/yonetim/raporlar?olcu=siparis&bas=2020-01-01&bit=2020-01-10')
  await expect(chart(page).getByRole('link', { name: 'Listede aç · 0 paket' })).toBeVisible()
  await page.goto('/yonetim/raporlar?olcu=sikayet&bas=2020-01-01&bit=2020-01-10')
  await chart(page).getByRole('link', { name: 'Listede aç · 0 vaka' }).click()
  await expect(page).toHaveURL(/\/yonetim\/sikayetler\?.*durum=tumu/)
  await expect(page.getByRole('link', { name: /^Tümü/ })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('Sonuç bulunamadı')).toBeVisible()
  await expectNoHorizontalOverflow(page, 'Şikâyetler')

  // Dar telefonda seçili (son) sekme kesik kalmaz
  await page.setViewportSize({ width: 320, height: 700 })
  await page.reload()
  await expect(page.getByRole('link', { name: /^Tümü/ })).toBeInViewport({ ratio: 1 })
})

test('grafik klavyeyle gezilir, Enter o günün listesini açar', async ({ page, createListing }) => {
  await createListing({ title: `Rapor ilanı ${uniq()}`, to: 'PUBLISHED' })
  const today = await todayOf(page)
  await page.goto('/yonetim/raporlar?aralik=7')
  await chart(page)
    .getByRole('group', { name: /^Günlük yeni ilan: toplam/ })
    .focus()
  await page.keyboard.press('End')
  await expect(chart(page).getByRole('status')).toContainText('sürüyor')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`/yonetim/ilanlar\\?.*bas=${today}&bit=${today}`))
})

test('CSV seçili aralıkla iner; kaydı olmayan aralık boş görünür', async ({ page }) => {
  await page.goto('/yonetim/raporlar?bas=2020-01-01&bit=2020-01-10')
  await expect(chart(page).getByText('Bu aralıkta kayıt yok')).toBeVisible()
  await expect(chart(page).getByRole('checkbox', { name: 'Önceki dönem' })).toBeDisabled()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV indir' }).click()
  expect((await download).suggestedFilename()).toBe('sepotto-rapor-2020-01-01_2020-01-10.csv')
})

test('"hareketi azalt" açıkken sütunlar doğrudan son boyunda', async ({ page, createListing }) => {
  await createListing({ title: `Rapor ilanı ${uniq()}`, to: 'PUBLISHED' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/yonetim/raporlar?aralik=7')
  const bar = chart(page).locator('.bar').last()
  await expect(bar).toBeVisible()
  const shape = await bar.getAttribute('d')
  await page.waitForTimeout(150)
  expect(await bar.getAttribute('d')).toBe(shape)
})

test('genel bakış: Son 14 gün satırı raporun o ölçüsünü açar', async ({ page }) => {
  await page.goto('/yonetim')
  await panel(page, 'Son 14 gün')
    .getByRole('link', { name: /^Sipariş/ })
    .click()
  await expect(page).toHaveURL('/yonetim/raporlar?olcu=siparis')
  await expect(summary(page).getByRole('button', { name: /^Sipariş\s*\d/ })).toHaveAttribute('aria-pressed', 'true')
})
