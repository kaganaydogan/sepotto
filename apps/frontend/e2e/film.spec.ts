import type { Frame, Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { NO_SESSION } from './support/run-data.ts'

/**
 * Tanıtım filmi (karar #99): vitrindeki "Sepotto'yu keşfet" düğmesinden açılır, kaydırdıkça ilerler. Filmin yeri, içindeki
 * kaydırıcının (`role="slider"`) değerinden okunur. Telefondaki hâli `mobile.spec.ts` içinde.
 */
test.use({ storageState: NO_SESSION })

/**
 * Otomatik kontrol makinesinde ekran kartı yok: film orada yazılımla çizilir, kareler atlanmadığı için sona varması uzar (ölçüm: kartla
 * 7 sn, kartsız ve yavaş işlemcide 21 sn). Denetlenenler aynı, yalnız beklenen süre uzundur.
 */
const SLOW = process.env.CI ? 4 : 1
const TO_END = 20_000 * SLOW

const filmButton = (page: Page) => page.getByRole('button', { name: 'Sepotto’yu keşfet' })
const film = (page: Page) => page.getByRole('dialog', { name: 'Bir hayattan diğerine' })
const slider = (page: Page) => page.frameLocator('.intro-film iframe').getByRole('slider')
const at = async (page: Page) => Number(await slider(page).getAttribute('aria-valuenow'))
/** Filmin sayfası, kodu ve sahne görselleri (derlenmiş adlarıyla); açılış karesi (`kapak-…`) ayrıdır */
const FILM_FILES = /tanitim|\/[dm]\d+-[^/]+\.webp$/
const SCENES = /\/[dm]\d+-[^/]+\.webp$/

/** Vitrin tek slaytla: düğme test sırasında kayıp gitmesin */
async function openHome(page: Page) {
  await page.route('**/api/v1/listings/home', (route) => route.fulfill({ json: { shelves: [], counts: {}, covers: {} } }))
  await page.goto('/')
  await expect(filmButton(page)).toBeVisible()
}

/** Filmi açar; açılış (kulaklığın parçalarına ayrılması) bitip kaydırma dinlenene kadar bekler */
async function openFilm(page: Page) {
  await openHome(page)
  await filmButton(page).click()
  await expect(film(page).locator('iframe[data-ready]')).toBeVisible({ timeout: 20_000 })
  await expect(slider(page)).toHaveAttribute('aria-valuenow', '0', { timeout: 10_000 * SLOW })
  await expect(slider(page)).toBeFocused()
}

/** Film kapandı: odak düğmede, sayfa yeniden kayıyor */
async function expectClosed(page: Page) {
  await expect(film(page)).toHaveCount(0)
  await expect(filmButton(page)).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')
}

test('düğmeye basılana kadar filmin hiçbir dosyası istenmez; üstüne gelince yalnız açılış karesi iner', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => asked.push(new URL(r.url()).pathname))
  await openHome(page)
  await page.waitForLoadState('networkidle')
  expect(asked.filter((p) => FILM_FILES.test(p) || p.includes('/kapak-'))).toEqual([])

  await filmButton(page).hover()
  await expect.poll(() => asked.filter((p) => p.includes('/kapak-')).length).toBe(1)
  expect(asked.filter((p) => FILM_FILES.test(p))).toEqual([])
})

test('kaydırdıkça ilerler, bırakınca durur, geri gider; ok tuşları, Home ve End çalışır', async ({ page }) => {
  test.setTimeout(60_000 * SLOW)
  await openFilm(page)
  await page.mouse.move(600, 400)
  await page.mouse.wheel(0, 120)
  await expect.poll(() => at(page)).toBeGreaterThan(0)
  await page.waitForTimeout(1200)
  const stopped = await at(page)
  expect(stopped).toBeLessThan(10)
  await page.waitForTimeout(600)
  expect(await at(page)).toBe(stopped)

  await page.mouse.wheel(0, -600)
  await expect.poll(() => at(page)).toBe(0)
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => at(page)).toBeGreaterThan(0)

  await page.keyboard.press('End')
  await expect(slider(page)).toHaveAttribute('aria-valuenow', '100', { timeout: TO_END })
  await page.keyboard.press('Home')
  await expect(slider(page)).toHaveAttribute('aria-valuenow', '0', { timeout: 10_000 * SLOW })
})

test('ne kadar hızlı kaydırılırsa kaydırılsın sahneler atlanmaz, dört yazıda kısa durulur', async ({ page }) => {
  test.setTimeout(90_000 * SLOW)
  await openFilm(page)
  const frame = page.frames().find((f) => f.url().includes('tanitim')) as Frame
  // Filmin yeri ve sahnenin adı, her karede
  await frame.evaluate(() => {
    const w = window as unknown as { seen: { t: number; at: number; label: string }[] }
    w.seen = []
    const canvas = document.querySelector('[role=slider]')!
    const tick = () => {
      w.seen.push({ t: performance.now(), at: Number(canvas.getAttribute('aria-valuenow')), label: canvas.getAttribute('aria-valuetext')! })
      requestAnimationFrame(tick)
    }
    tick()
  })
  await page.mouse.move(600, 400)
  // Film sona varınca durur: sonda kaydırmayı sürdürmek siteye geçirir
  for (const end = Date.now() + 60_000; Date.now() < end && (await at(page)) < 99; ) {
    await page.mouse.wheel(0, 1000)
    await page.waitForTimeout(60)
  }
  const seen = await frame.evaluate(() => (window as unknown as { seen: { t: number; at: number; label: string }[] }).seen)
  // Bir saniyede en çok %12 yol (yuvarlama payıyla 14)
  let from = 0
  let most = 0
  seen.forEach((s, i) => {
    while (seen[from + 1] && s.t - seen[from + 1].t >= 1000) from++
    if (i > 0 && s.t - seen[from].t <= 1100) most = Math.max(most, s.at - seen[from].at)
  })
  expect(most).toBeLessThanOrEqual(14)
  const labels = [...new Set(seen.map((s) => s.label))]
  const titles = ['Senin ritmin.', 'Senin zamanın.', 'Senin adımın.', 'Senin köşen.']
  expect(labels.filter((l) => titles.includes(l))).toEqual(titles)
  for (const title of titles) {
    // Duruş iki kare arasında başlar ve biter: önceki kareden sonraki kareye ölçülür (yavaş makinede kareler seyrek)
    const still = new Map<number, number[]>()
    seen.forEach((s, i) => {
      if (s.label === title) still.set(s.at, [...(still.get(s.at) ?? []), i])
    })
    const longest = Math.max(...[...still.values()].map((i) => (seen[i.at(-1)! + 1] ?? seen[i.at(-1)!]).t - (seen[i[0] - 1] ?? seen[i[0]]).t))
    expect(longest, title).toBeGreaterThan(600)
  }
})

test('düğmeyle ve Escape ile kapanır: odak düğmeye döner, sayfa yerinde kalır; yeniden açılır', async ({ page }) => {
  test.setTimeout(60_000 * SLOW)
  await openFilm(page)
  await film(page).getByRole('button', { name: 'Kapat' }).click()
  await expectClosed(page)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  // Odak filmin içindeyken de Escape çalışır
  await page.keyboard.press('Enter')
  await expect(film(page).locator('iframe[data-ready]')).toBeVisible({ timeout: 20_000 })
  await page.keyboard.press('Escape')
  await expectClosed(page)

  // Film daha açılırken de
  await page.keyboard.press('Enter')
  await expect(film(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expectClosed(page)
})

test('film bitince "Alışverişe başla" siteye geçirir; logo menüdeki yerinde kalır', async ({ page }) => {
  test.setTimeout(60_000 * SLOW)
  await openFilm(page)
  await page.keyboard.press('End')
  const start = page.frameLocator('.intro-film iframe').getByRole('button', { name: 'Alışverişe başla' })
  await expect(start).toBeVisible({ timeout: TO_END })
  await start.click()
  await expectClosed(page)
  await expect(page).toHaveURL('/')
  const logo = page.getByRole('banner').getByRole('link', { name: /Ana Sayfa$/ })
  await expect(logo).toBeVisible()
  await expect.poll(() => logo.locator('svg').first().evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
})

test('yazı daha belirirken kaydırılsa da "Kaydırarak keşfet" kaybolur', async ({ page }) => {
  await openFilm(page)
  const hint = page.frameLocator('.intro-film iframe').getByText('Kaydırarak keşfet')
  await page.mouse.move(600, 400)
  await page.mouse.wheel(0, 120)
  await expect(hint).toHaveCSS('visibility', 'hidden')
})

test('tuvalin kendi bulanıklaştırması olmayan tarayıcıda (Safari) kapanışın arka planı yine bulanıktır', async ({ page }) => {
  test.setTimeout(90_000 * SLOW)
  /** Son karede koltuğun olduğu yerde komşu piksellerin farkı: net görüntüde yüksek, bulanıkta sıfıra yakın */
  const sharpness = async () => {
    await page.keyboard.press('End')
    await expect(slider(page)).toHaveAttribute('aria-valuenow', '100', { timeout: TO_END })
    return slider(page).evaluate((el) => {
      const canvas = el as HTMLCanvasElement
      const [w, h] = [Math.round(canvas.width * 0.2), Math.round(canvas.height * 0.25)]
      const copy = document.createElement('canvas')
      copy.width = w
      copy.height = h
      const c = copy.getContext('2d')!
      c.drawImage(canvas, canvas.width * 0.7, canvas.height * 0.1, w, h, 0, 0, w, h)
      const { data } = c.getImageData(0, 0, w, h)
      let sum = 0
      for (let i = 4; i < data.length; i += 4) sum += Math.abs(data[i] - data[i - 4])
      return sum / (w * h)
    })
  }
  await openFilm(page)
  const own = await sharpness()
  await page.keyboard.press('Escape')
  await expectClosed(page)

  await page.addInitScript(() => {
    delete (CanvasRenderingContext2D.prototype as { filter?: string }).filter
  })
  await openFilm(page)
  expect(await page.evaluate(() => 'filter' in CanvasRenderingContext2D.prototype)).toBe(false)
  expect(await sharpness()).toBeLessThan(own + 0.5)
})

for (const [what, files] of [
  ['görselleri', SCENES],
  ['sayfası', /\/tanitim\.html$/],
  ['kodu', /\/tanitim-[^/]+\.js$/],
] as const) {
  test(`filmin ${what} inmezse kullanıcı bekletilmez: kapanır ve haber verir`, async ({ page }) => {
    await page.route((url) => files.test(url.pathname), (route) => route.abort())
    await openHome(page)
    await filmButton(page).click()
    await expect(page.getByText('Film açılamadı')).toBeVisible({ timeout: 8000 })
    await expectClosed(page)
  })
}

test('filmin adresi elle açılırsa ana sayfaya gider', async ({ page }) => {
  await page.goto('/tanitim.html')
  await expect(page).toHaveURL('/')
  await expect(filmButton(page)).toBeVisible()
})
