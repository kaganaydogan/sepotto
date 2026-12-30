import type { Page } from '@playwright/test'
import type { StaffRolesResponse } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoBrokenWords, expectNoHorizontalOverflow } from './support/layout.ts'
import { actionBar, photoInput, pickCategory } from './support/listing-form.ts'
import { photoFile, runData, sessionFile } from './support/run-data.ts'

/**
 * Telefon (yalnız "telefon" projesinde: 360 px genişlik, dokunmatik ekran). Kritik ekranlarda yatay taşma olmaz ve
 * telefona özel düzenler (sitenin alt çubuğu, mobil menü, formun alt çubuğu, moderatörün alt karar çubuğu) çalışır.
 * Uzun başlık ve boşluksuz uzun kelime bilerek kullanılır: dar ekranda en çok bunlar taşar.
 */

/** Kırılmayan uzun kelime: kullanıcı boşluksuz yazsa da ekran taşmamalı */
const LONG_WORD = 'Süperelastikpolimerkaplamalıtermosbardaksetiyeni'
const longTitle = (tag: string) => `Çok amaçlı katlanabilir bebek arabası ve oto koltuğu seti, az kullanılmış ${tag}`

/** Sayfayı aç, veriler gelene kadar bekle, taşmayı denetle */
async function visit(page: Page, path: string) {
  await page.goto(path)
  await page.locator('main').first().waitFor()
  await page.waitForLoadState('networkidle')
  await expectNoHorizontalOverflow(page, path)
}

/** Telefondaki alt çubuk (karar #68) */
const bottomNav = (page: Page) => page.getByRole('navigation', { name: 'Alt menü' })

/** Alt çubuktan kategori menüsünü aç, açılma animasyonu bitsin */
async function openCategoryMenu(page: Page) {
  await bottomNav(page).getByRole('button', { name: 'Kategoriler' }).tap()
  const menu = page.getByRole('dialog', { name: 'Menü' })
  await expect(menu).toBeVisible()
  await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  return menu
}

/** Düğmeyle pencereyi aç, açılma animasyonu bitsin (ölçüm yarı yoldayken yapılırsa ekran dışında sayılır) */
async function openDialog(page: Page, button: string, title: string) {
  await page.getByRole('button', { name: button, exact: true }).first().tap()
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
}

test('Kayıt Ol metin penceresi: tam metin pencerenin içinde parmakla kayar, düğmeler yerinde kalır, taşmaz; onay kutuyu işaretler', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/kayit')
  for (const [name, confirm, checked] of [
    ['Aydınlatma Metni', 'Okudum, anladım', false],
    ['Kullanım Koşulları', 'Okudum, kabul ediyorum', true],
  ] as const) {
    await openDialog(page, name, name)
    const dialog = page.getByRole('dialog', { name })
    const text = dialog.getByRole('region', { name: `${name} metni` })
    await expectNoHorizontalOverflow(page, `Kayıt Ol › ${name}`)
    await expectNoBrokenWords(page, `Kayıt Ol › ${name}`)
    // Parmakla kaydırma: sayfa değil pencerenin metni kayar, son bölüme ulaşılır
    const box = (await text.boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + 20)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.synthesizeScrollGesture', { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height - 20), yDistance: -4000, speed: 4000 })
    await expect.poll(() => text.evaluate((el) => el.scrollTop)).toBeGreaterThan(200)
    await expect(dialog.getByRole('button', { name: confirm })).toBeInViewport({ ratio: 1 })
    // Parmakla basılan düğmeler yeterince büyük
    for (const target of [dialog.getByRole('button', { name: confirm }), dialog.getByRole('button', { name: 'Pencereyi kapat' })]) {
      expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
    }
    await dialog.getByRole('button', { name: confirm }).tap()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('checkbox')).toBeChecked({ checked })
  }
})

test.describe('yatay taşma yok', () => {
  // Çok sayfalı tarama yavaş makinede (otomatik kontrol) varsayılan 30 saniyeye sığmayabilir (responsive.spec › sweep)
  if (process.env.CI) test.describe.configure({ timeout: 120_000 })

  test('ziyaretçi ekranları', async ({ page }) => {
    for (const path of ['/giris', '/kayit', '/sifremi-unuttum', '/eposta-dogrula', '/kullanim-kosullari', '/aydinlatma-metni', '/cerez-politikasi', '/satis-ve-iade'])
      await visit(page, path)
    // Şifremi Unuttum'un sonuç ekranı (uzun e-posta adresiyle) ve Yeni Şifre'nin "bağlantı geçersiz" ekranı
    await visit(page, '/sifremi-unuttum')
    await page.getByLabel('E-posta').fill(`ui-test-${runData().runId}-cok-uzun-bir-ad-soyad-adresi@sepotto.test`)
    await page.getByRole('button', { name: 'Bağlantı Gönder' }).tap()
    await expect(page.getByRole('status').filter({ hasText: 'E-postanızı kontrol edin' })).toBeVisible()
    await expectNoHorizontalOverflow(page, 'Şifremi Unuttum › sonuç')
    await visit(page, '/yeni-sifre#uydurma-token-degeri-1234567890abcdefghijklmnop')
    await expect(page.getByRole('heading', { name: 'Bağlantı geçersiz' })).toBeVisible()
  })

  test.describe('üye', () => {
    test.use({ storageState: sessionFile('owner') })

    test('Hesabım sekmeleri: beyaz kapsül seçili sekmenin tam üstünde durur (karar #120)', async ({ page }) => {
      await visit(page, '/hesabim/adresler')
      const left = async (selector: string) => Math.round((await page.locator(`.account-tabs ${selector}`).boundingBox())!.x)
      await expect.poll(async () => (await left('.account-tab-pill')) - (await left('[aria-current=page]'))).toBe(0)
    })

    test('ana sayfa, İlanlarım, ilan formu, Favorilerim ve işlem penceresi', async ({ page, api, createListing }) => {
      const tag = uniq()
      const published = await createListing({ title: longTitle(tag), photos: 2, price: 12500 })
      const longWord = await createListing({ title: `${LONG_WORD} ${tag}`, price: 1234567 })
      await createListing({ title: `${LONG_WORD} reddedilen ${tag}`, to: 'REJECTED' })
      await createListing({ title: `${LONG_WORD} kaldırılan ${tag}`, to: 'REMOVED' })
      const draft = await createListing({ title: `${LONG_WORD} taslak ${tag}`, to: 'DRAFT' })

      for (const path of ['/', '/ilanlarim', '/ilanlarim?durum=kaldirilan', '/ilan-ver', `/ilan-ver/${draft.id}`]) {
        await visit(page, path)
      }
      await visit(page, '/olmayan-bir-sayfa')

      // Favorilerim: bölünmeyen uzun kelimeli başlık satırı taşırmaz
      const favorite = await createListing({ title: `${LONG_WORD} favori ${uniq()}`, owner: 'other' })
      expect((await (await api('owner')).put(`/api/v1/my/favorites/${favorite.number}`)).status()).toBe(204)
      await visit(page, '/favorilerim')

      // Hesabım (karar #91): giriş sayfası ve Kişisel bilgiler'de satır içi düzenleme
      await visit(page, '/hesabim')
      await visit(page, '/hesabim/bilgiler')
      await page.getByRole('button', { name: /: Telefon$/ }).tap()
      await expect(page.getByLabel('Cep telefonu')).toBeFocused()
      await expectNoHorizontalOverflow(page, 'Kişisel bilgiler › telefon')

      // Ana sayfa: uzun başlıklı gerçek kartlarla; arama yalnız üst menüde (üst üste iki arama kutusu yok)
      await visit(page, '/')
      const latest = page.getByRole('region', { name: 'Yeni eklenenler' })
      await expect(latest.getByRole('article').filter({ hasText: longWord.title })).toBeVisible()
      await expect(latest.getByRole('article').filter({ hasText: published.title })).toBeVisible()
      await expect(page.getByRole('searchbox').filter({ visible: true })).toHaveCount(1)

      // İlan Ara: uzun başlıklı kartlar, uzun kelimeli filtre etiketi ve filtre çekmecesi
      await visit(page, `/ilanlar?q=${tag}`)
      await expect(page.getByRole('region', { name: 'Arama sonuçları' }).getByRole('article')).toHaveCount(2)
      await visit(page, `/ilanlar?q=${LONG_WORD}&min=100&max=99999999&tarih=30&sirala=fiyat-azalan`)
      await page.getByRole('button', { name: /Filtreler/ }).tap()
      const sheet = page.getByRole('dialog', { name: 'Filtreler' })
      await expect(sheet).toBeVisible()
      // Kayarak açılma animasyonu bitsin (ölçüm yarı yoldayken yapılırsa ekran dışında sayılır)
      await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
      // Çekmece açılınca fiyat kutusuna odaklanmaz (telefonda klavye kendiliğinden açılmasın)
      await expect(sheet.getByLabel('En düşük fiyat')).not.toBeFocused()
      await expectNoHorizontalOverflow(page, 'İlan Ara › filtre çekmecesi')
      await page.keyboard.press('Escape')

      // İlan Detay: uzun başlık, boşluksuz uzun kelime, benzer ilanlar ve büyütme penceresi
      await visit(page, `/ilan/${longWord.number}`)
      await visit(page, `/ilan/${published.number}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(published.title)
      // Fotoğraf şeridi kenardan kenara (karar #74); yana kaydırınca sonraki fotoğraf gelir, kaydırma pencere açmaz
      const strip = page.getByRole('group', { name: 'Fotoğraflar, yana kaydırın' })
      const box = (await strip.boundingBox())!
      expect(Math.round(box.x)).toBe(0)
      expect(Math.round(box.width)).toBe(page.viewportSize()!.width)
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.wheel(box.width, 0)
      // Sayaç fotoğrafın üstünde değil, noktaların yanında (karar #79)
      const counter = page.getByText('Fotoğraf 2 / 2', { exact: true })
      await expect(counter).toBeVisible()
      expect((await counter.boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height)
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await page.getByRole('button', { name: '2. fotoğrafı tam ekran aç' }).tap()
      const viewer = page.getByRole('dialog', { name: `${published.title} — fotoğraflar` })
      await expect(viewer).toBeVisible()
      await viewer.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
      await expectNoHorizontalOverflow(page, 'İlan Detay › büyütme penceresi')
      // Tam ekranda geçilen fotoğraf kapanınca şeritte de görünür (karar #79)
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('Escape')
      // (aynı yazı geniş ekran sahnesinde de var, orada gizli)
      await expect(page.getByText('Fotoğraf 1 / 2', { exact: true }).filter({ visible: true })).toBeVisible()
      await visit(page, '/ilan/abc')

      // Ret gerekçesi satırda açık (karar #86)
      await visit(page, '/ilanlarim?durum=reddedilen')
      await expect(page.getByText('Moderatör düzeltme istedi').first()).toBeVisible()
      await expectNoHorizontalOverflow(page, 'İlanlarım › ret gerekçesi')

      // Yayındaki ilanın düzenleme formu ve önizleme adımı (formun alt çubuğundaki "Önizle")
      await visit(page, `/ilanlarim/${published.id}/duzenle`)
      await page.getByRole('button', { name: 'Önizle', exact: true }).tap()
      await expect(page.getByRole('region', { name: 'İlan sayfası' })).toBeVisible()
      await expectNoHorizontalOverflow(page, 'İlan formu › Önizleme adımı')

      // İşlem penceresi
      await page.goto('/ilanlarim?durum=yayinda')
      // Telefonda ikincil işlemler "⋯" menüsünde (karar #86)
      await page.getByRole('article').filter({ hasText: published.title }).getByRole('button', { name: /^Diğer işlemler/ }).tap()
      await page.getByRole('menuitem', { name: 'Pasife al', exact: true }).tap()
      await expect(page.getByRole('dialog', { name: 'İlan pasife alınsın mı?' })).toBeVisible()
      await expectNoHorizontalOverflow(page, 'İlanlarım › Pasife al penceresi')
    })
  })

  test.describe('moderatör', () => {
    test.use({ storageState: sessionFile('moderator') })

    test('yönetim paneli, ilan listesi, inceleme ve karar penceresi', async ({ page, createListing }) => {
      const tag = uniq()
      const pending = await createListing({
        title: `${LONG_WORD} onay bekleyen ilan ${tag}`,
        to: 'PENDING_REVIEW',
        category: 'telefon',
        attributes: { hafiza: '64 GB', garanti: true },
        photos: 2,
      })
      for (const path of [
        '/yonetim',
        '/yonetim/ilanlar',
        '/yonetim/ilanlar?durum=tumu',
        '/yonetim/sikayetler?durum=tumu',
        '/yonetim/yetkilerim',
        `/yonetim/ilanlar/${pending.id}`,
      ]) {
        await visit(page, path)
      }
      await page.getByRole('button', { name: 'Karar ver', exact: true }).tap()
      const sheet = page.getByRole('complementary', { name: 'Karar ve satıcı' })
      await expect(sheet).toBeVisible()
      await sheet.getByRole('radio', { name: /^Düzeltme iste/ }).check()
      await expect(sheet.getByRole('textbox', { name: 'Gerekçe' })).toBeVisible()
      await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
      await expectNoHorizontalOverflow(page, 'İlan inceleme › karar levhası (Düzeltme iste)')
    })
  })

  test.describe('yönetici', () => {
    test.use({ storageState: sessionFile('admin') })

    test('kullanıcılar, siparişler, roller, raporlar, işlem geçmişi ve kategoriler', async ({ page, api }) => {
      const { accounts, category } = runData()
      const admin = await api('admin')
      const idOf = async (email: string) =>
        ((await (await admin.get(`/api/v1/admin/users?q=${encodeURIComponent(email)}`)).json()) as { items: { id: string }[] }).items[0].id
      const [ownerId, moderatorId] = [await idOf(accounts.owner.email), await idOf(accounts.moderator.email)]
      const roleId = ((await (await admin.get('/api/v1/admin/roles')).json()) as StaffRolesResponse).roles[0].id
      for (const path of [
        '/yonetim/kullanicilar',
        ...['', '?bolum=ilanlar', '?bolum=siparisler', '?bolum=guvenlik', '?bolum=gecmis'].map((s) => `/yonetim/kullanicilar/${ownerId}${s}`),
        `/yonetim/kullanicilar/${moderatorId}?bolum=yetkiler`,
        '/yonetim/siparisler',
        '/yonetim/roller',
        `/yonetim/roller/${roleId}`,
        '/yonetim/roller?gorunum=karsilastir',
        '/yonetim/roller?gorunum=ozel',
        '/yonetim/roller?gorunum=istekler',
        '/yonetim/raporlar?onceki=1',
        '/yonetim/raporlar?gorunum=tablo&olcu=tutar',
        '/yonetim/islem-gecmisi',
        '/yonetim/ayarlar',
        '/yonetim/kategoriler',
        `/yonetim/kategoriler/${category.children.telefon.id}`,
      ]) {
        await visit(page, path)
        // Seçim kutusunun çerçevesi, ok işaretini de içine alan yerin tamamını kaplar (karar #120)
        if (path === '/yonetim/islem-gecmisi') {
          const gap = await page.locator('.dk-tools .dk-select select').evaluate((el) => el.parentElement!.clientWidth - (el as HTMLElement).offsetWidth)
          expect(gap).toBe(0)
        }
      }

      // İşlem pencereleri (yalnız açılır, gönderilmez): alan ekleme ve hesap askıya alma
      await openDialog(page, 'Özel alan', 'Özel alan ekle')
      // Önce ad (gerçek kullanımdaki gibi): boş ad alanından çıkınca uyarı belirip seçenekleri aşağı kaydırır
      await page.getByRole('dialog').getByLabel('Alan adı').fill('Yakıt türü')
      await page.getByRole('dialog').getByRole('radio', { name: /^Seçenek listesi/ }).check()
      await expect(page.getByRole('dialog').getByLabel('Seçenekler')).toBeVisible()
      await expectNoHorizontalOverflow(page, 'Kategori › Özel alan ekle penceresi')
      await page.keyboard.press('Escape')

      await visit(page, `/yonetim/kullanicilar/${ownerId}`)
      await openDialog(page, 'Askıya al', 'Hesabı askıya al')
      await expectNoHorizontalOverflow(page, 'Kullanıcı › Askıya al penceresi')
      await page.keyboard.press('Escape')
    })
  })
})

test('tanıtım filmi: düğme en dar ekrana sığar; film parmakla ilerler ve geri gider, taşmaz, kapanır (karar #99)', async ({ page }) => {
  test.setTimeout(60_000)
  await page.route('**/api/v1/listings/home', (route) => route.fulfill({ json: { shelves: [], counts: {}, covers: {} } }))
  const button = page.getByRole('button', { name: 'Sepotto’yu keşfet' })
  await page.setViewportSize({ width: 320, height: 640 })
  await visit(page, '/')
  await button.scrollIntoViewIfNeeded()
  await expect(button).toBeInViewport({ ratio: 1 })

  await page.setViewportSize({ width: 360, height: 740 })
  await button.tap()
  const film = page.getByRole('dialog', { name: 'Bir hayattan diğerine' })
  const slider = page.frameLocator('.intro-film iframe').getByRole('slider')
  const at = async () => Number(await slider.getAttribute('aria-valuenow'))
  await expect(film.locator('iframe[data-ready]')).toBeVisible({ timeout: 20_000 })
  await expect(slider).toHaveAttribute('aria-valuenow', '0', { timeout: 10_000 })
  await expect(film.getByRole('button', { name: 'Kapat' })).toBeInViewport({ ratio: 1 })
  await expectNoHorizontalOverflow(page, 'Tanıtım filmi')

  // Parmak hareketi: tarayıcının kendi dokunma olaylarıyla
  const cdp = await page.context().newCDPSession(page)
  const swipe = async (from: number, to: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 180, y: from }] })
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y: from + ((to - from) * i) / 10 }] })
      await page.waitForTimeout(16)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await swipe(600, 250)
  await expect.poll(at).toBeGreaterThan(3)
  await page.waitForTimeout(1200)
  await swipe(200, 650)
  await expect.poll(at).toBeLessThan(3)

  // Film hâlâ kayarken ilk dokunuş tarayıcıda yalnız kaymayı durdurur, tıklama sayılmaz: kayma bitsin
  await expect.poll(at).toBe(0)
  await page.waitForTimeout(1200)
  await film.getByRole('button', { name: 'Kapat' }).tap()
  await expect(film).toHaveCount(0)
  await expect(button).toBeFocused()
})

test('misafir, alt çubuk: Hesabım giriş ve kayıt sunar, İlan Ver ve Favoriler girişe götürür (karar #68)', async ({ page }) => {
  await page.goto('/')
  const nav = bottomNav(page)
  // Beş öğe, sırasıyla
  await expect(nav.getByRole('link').or(nav.getByRole('button'))).toHaveText(['Ana sayfa', 'Kategoriler', 'İlan Ver', 'Favoriler', /^Hesabım/])
  await expectNoHorizontalOverflow(page, 'Ana sayfa › alt çubuk')
  // Favoriler Favorilerim'e bağlanır; misafir önce girişe gider
  await expect(nav.getByRole('link', { name: 'Favoriler' })).toHaveAttribute('href', '/favorilerim')
  // Hesabım: menü çubuğun üstünde, ekranın içinde açılır
  await nav.getByRole('button', { name: /^Hesabım/ }).tap()
  const menu = page.getByRole('menu')
  await expect(menu.getByRole('menuitem')).toHaveText(['Giriş Yap', 'Kayıt Ol'])
  await expect(menu).toBeInViewport({ ratio: 1 })
  const [menuBox, navBox] = await Promise.all([menu.boundingBox(), nav.boundingBox()])
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(navBox!.y)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  // İlan Ver ve Favoriler misafiri girişe götürür
  await nav.getByRole('link', { name: 'İlan Ver' }).tap()
  await expect(page).toHaveURL('/giris')
  await page.goto('/')
  await bottomNav(page).getByRole('link', { name: 'Favoriler' }).tap()
  await expect(page).toHaveURL('/giris')
})

test.describe('üye, telefonda', () => {
  test.use({ storageState: sessionFile('owner') })

  for (const [name, url, heading] of [
    ['İlanlarım', '/ilanlarim', 'İlanlarım'],
    ['Hesap ayarları', '/hesabim/bilgiler', 'Kişisel bilgiler'],
  ] as const) {
    test(`alt çubuktaki Hesabım menüsünden ${name} açılır (karar #61, #68)`, async ({ page }) => {
      await page.goto('/')
      await bottomNav(page).getByRole('button', { name: /^Hesabım/ }).tap()
      await page.getByRole('menuitem', { name }).tap()
      await expect(page).toHaveURL(url)
      await expect(page.getByRole('menu')).toBeHidden()
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible()
      // Hesaba ait sayfadayken çubukta Hesabım seçili görünür
      await expect(bottomNav(page).getByRole('button', { name: /^Hesabım/ })).toHaveAttribute('data-active')
    })
  }

  test('mobil menü: kategoriye dokununca alt kategoriler açılır, seçilen kategori sayfası gelir (karar #61, #68)', async ({ page }) => {
    const { parentName, children } = runData().category
    await page.goto('/')
    const menu = await openCategoryMenu(page)
    const group = menu.getByRole('button', { name: parentName, exact: true })
    await expect(group).toHaveAttribute('aria-expanded', 'false')
    await group.tap()
    await expect(group).toHaveAttribute('aria-expanded', 'true')
    await expect(menu.getByRole('link', { name: `Tüm ${parentName} ilanları` })).toBeVisible()
    await expectNoHorizontalOverflow(page, 'Mobil menü › açık kategori')
    await menu.getByRole('link', { name: children.kitap.name, exact: true }).tap()
    // Başlık alt kategorinin adı (karar #71); telefonda ana kategori bandın kısa yolunda seçili durur
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(children.kitap.name)
    await expect(page.getByRole('navigation', { name: 'Kategori kısa yolu' }).getByRole('link', { name: new RegExp(`^${children.kitap.name}`) })).toHaveAttribute('aria-current', 'true')
    await expect(menu).toBeHidden()
    // Yeniden açılınca kapalı başlar; arama sayfasındayken çubukta Kategoriler seçili
    await expect(bottomNav(page).getByRole('button', { name: 'Kategoriler' })).toHaveAttribute('data-active')
    await openCategoryMenu(page)
    await expect(group).toHaveAttribute('aria-expanded', 'false')
  })

  test('arama: kutu yerinde kalır, öneriler altında açılır, taşmaz; dışarı dokununca kapanır (karar #61)', async ({ page, createListing }) => {
    const tag = `telefonda${uniq()}`
    const l = await createListing({ title: `${tag} çok uzun başlıklı bir bisiklet ilanı, az kullanılmış`, price: 12500 })
    await page.goto('/ilanlarim')
    const box = page.getByRole('banner').getByRole('searchbox').filter({ visible: true })
    await box.tap()
    await box.fill(tag)
    const row = page.getByRole('banner').getByRole('region', { name: 'İlanlar' }).getByRole('link', { name: new RegExp(tag) })
    await expect(row).toContainText('12.500 TL')
    await expectNoHorizontalOverflow(page, 'Telefon › açık arama')
    // Dışarıya dokunma: bağlantı olmayan bir yere (sayfa başlığı); sabit bir nokta listedeki bir ilana denk gelebilir
    const heading = await page.getByRole('heading', { level: 1 }).boundingBox()
    await page.touchscreen.tap(heading!.x + 10, heading!.y + heading!.height / 2)
    await expect(row).toBeHidden()
    await box.tap()
    await box.fill(tag)
    await row.tap()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(l.title)
  })

  test('alt çubuk: İlan Ver her sayfada; form odak ekranı: site menüsü ve çubuğu yok, çıkış yolu kendi şeridinde (karar #68, #70)', async ({ page }) => {
    await page.goto('/ilanlarim')
    const banner = page.getByRole('banner')
    // Telefonda hesap, İlan Ver ve hamburger üstte değil: her hedefin tek yeri (karar #61)
    await expect(banner.getByRole('link', { name: 'İlan Ver' })).toBeHidden()
    await expect(banner.getByRole('button', { name: /^Hesap menüsü/ })).toBeHidden()
    await expect(banner.getByRole('button', { name: 'Menüyü aç' })).toBeHidden()
    await bottomNav(page).getByRole('link', { name: 'İlan Ver' }).tap()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ürününüz hangi kategoride?')
    // Odak ekranı (karar #70): site menüsü ve çubuğu kurulmaz; formun kendi şeridi ve alt çubuğu var
    await expect(bottomNav(page)).toHaveCount(0)
    await expect(banner).toHaveCount(0)
    await expect(page.getByRole('link', { name: /^İlanlarım/ })).toBeInViewport()
    await expect(page.getByRole('link', { name: 'Sepotto ana sayfa' })).toBeInViewport()
    await expect(page.getByRole('region', { name: 'İlan işlemleri' }).getByRole('button', { name: 'Devam et' })).toBeInViewport()
  })

  test('alt çubuk ve kaybolan üst menü: çubuğa dokunmak üst menüyü geri getirmez, Hesabım açıkken üst menü gizlenmez (karar #61, #68)', async ({ page }) => {
    await page.goto('/')
    const header = page.locator('header')
    const nav = bottomNav(page)
    // Aşağı kayınca üst menü gizlenir; çubuktaki Hesabım'a dokunmak onu geri getirmez. Sayfa dolmadan kaydırılırsa
    // kayacak yer olmaz: önce bölümler gelsin
    await page.waitForLoadState('networkidle')
    await expect(async () => {
      await page.mouse.wheel(0, 900)
      await expect(header).toHaveAttribute('data-hidden', { timeout: 1000 })
    }).toPass()
    await nav.getByRole('button', { name: /^Hesabım/ }).tap()
    await expect(page.getByRole('menu')).toBeVisible()
    await expect(header).toHaveAttribute('data-hidden')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()
    // Üst menü görünürken Hesabım açılırsa kaydırınca gizlenmez (menü açıkken düzen oynamaz)
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(header).not.toHaveAttribute('data-hidden')
    await nav.getByRole('button', { name: /^Hesabım/ }).tap()
    await expect(page.getByRole('menu')).toBeVisible()
    await page.evaluate(() => window.scrollBy(0, 400))
    await page.evaluate(() => window.scrollBy(0, 400))
    await expect(header).not.toHaveAttribute('data-hidden')
  })

  test('alt çubuk sayfanın sonunu örtmez; yazı yazarken çekilir, bitince döner (karar #68)', async ({ page }) => {
    await page.goto('/')
    const nav = bottomNav(page)
    await expect(nav).toBeInViewport({ ratio: 1 })
    await expect(nav.getByRole('link', { name: 'Ana sayfa' })).toHaveAttribute('aria-current', 'page')
    // En alta inince alt bilginin son satırı çubuğun üstünde biter, zemini ekranın dibine iner
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const footer = page.getByRole('contentinfo')
    await expect(footer.getByText(/© \d{4}/)).toBeInViewport({ ratio: 1 })
    const mail = footer.getByRole('link', { name: /@/ })
    const [mailBox, footerBox, navBox] = await Promise.all([mail.boundingBox(), footer.boundingBox(), nav.boundingBox()])
    expect(mailBox!.y + mailBox!.height).toBeLessThanOrEqual(navBox!.y)
    expect(footerBox!.y + footerBox!.height).toBeGreaterThanOrEqual(navBox!.y + navBox!.height)
    // Arama kutusuna yazarken (ekran klavyesi) çubuk aşağı çekilir
    await page.evaluate(() => window.scrollTo(0, 0))
    const box = page.getByRole('banner').getByRole('searchbox').filter({ visible: true })
    await box.tap()
    await expect(nav).toHaveAttribute('data-typing')
    await expect(nav).not.toBeInViewport()
    await page.keyboard.press('Escape')
    await box.blur()
    await expect(nav).toBeInViewport({ ratio: 1 })
  })

  test('ana sayfa: mobil menüde yasal metinler, alt bilgi bağlantıları çalışır', async ({ page }) => {
    const menu = page.getByRole('dialog', { name: 'Menü' })
    const footer = page.getByRole('contentinfo')
    const openMenu = async () => {
      await page.goto('/')
      await openCategoryMenu(page)
    }
    await openMenu()
    await expectNoHorizontalOverflow(page, 'Ana sayfa › mobil menü')
    await expect(menu).toContainText('destek.sepotto@gmail.com')

    const targets: [string, string, string][] = [
      ['Kullanım Koşulları', '/kullanim-kosullari', 'Kullanım Koşulları'],
      ['Aydınlatma Metni', '/aydinlatma-metni', 'Aydınlatma Metni'],
      ['Çerez Politikası', '/cerez-politikasi', 'Çerez Politikası'],
      ['Satış ve İade Koşulları', '/satis-ve-iade', 'Satış ve İade Koşulları'],
    ]
    for (const [link, url, heading] of targets) {
      await openMenu()
      await menu.getByRole('link', { name: link, exact: true }).tap()
      await expect(page).toHaveURL(url)
      await expect(menu).toBeHidden()
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
    }

    await page.goto('/')
    await expect(footer).toContainText('destek.sepotto@gmail.com')
    for (const [link, url, heading] of [...targets, ['İlan Ver', '/ilan-ver', 'Ürününüz hangi kategoride?'], ['Tüm ilanlar', '/ilanlar', 'Tüm ilanlar'], ['İlanlarım', '/ilanlarim', 'İlanlarım']]) {
      await page.goto('/')
      await footer.getByRole('link', { name: link, exact: true }).tap()
      await expect(page).toHaveURL(url)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
    }
  })

  test('İlanlarım kartındaki işlem telefonda da çalışır', async ({ page, createListing, myListing }) => {
    const l = await createListing({ title: `Telefonda pasife alınan ${uniq()}` })
    await page.goto('/ilanlarim?durum=yayinda')
    // Telefonda ikincil işlemler "⋯" menüsünde (karar #86)
    await page.getByRole('article').filter({ hasText: l.title }).getByRole('button', { name: /^Diğer işlemler/ }).tap()
    await page.getByRole('menuitem', { name: 'Pasife al', exact: true }).tap()
    await page.getByRole('dialog', { name: 'İlan pasife alınsın mı?' }).getByRole('button', { name: 'Pasife al', exact: true }).tap()
    await expect(page.getByText('İlan pasife alındı. Artık listelerde görünmüyor.')).toBeVisible()
    expect((await myListing(l.id)).status).toBe('INACTIVE')
  })

  test('ilan formu alttaki sabit çubukla kaydedilir ve onaya gönderilir', async ({ page, api }) => {
    const title = `Telefondan verilen ilan ${uniq()}`
    await page.goto('/ilan-ver')
    // Düğmeler ekranın altındaki sabit çubukta: kaydırmadan ulaşılır
    await expect(actionBar(page).getByRole('button', { name: 'Devam et' })).toBeInViewport()

    await pickCategory(page, 'kitap')
    const save = actionBar(page).getByRole('button', { name: 'Taslak kaydet' })
    await page.getByLabel('İlan başlığı').fill(title)
    await page.getByLabel('Açıklama').fill('Telefondan dolduruldu; yazılar ve fotoğraf eksiksiz.')
    await page.getByLabel('Fiyat', { exact: true }).fill('90')
    await page.getByRole('radio', { name: 'İkinci el' }).tap()
    await page.getByLabel('Şehir', { exact: true }).selectOption('Ankara')
    await expect(save).toBeInViewport() // form uzayınca da çubuk yerinde
    // Telefonda canlı kart en altta: çubuktaki küçük şerit fiyatı ve doluluğu gösterir
    await expect(actionBar(page)).toContainText('90 TL')
    await save.tap()
    await expect(page.getByText('Taslak kaydedildi', { exact: true })).toBeVisible()

    await photoInput(page).setInputFiles(photoFile('foto.jpg'))
    await expect(page.getByText('Fotoğraf eklendi')).toBeVisible()
    await actionBar(page).getByRole('button', { name: 'Önizle' }).tap()
    await expect(page.getByRole('region', { name: 'İlan sayfası' })).toBeVisible()
    await expectNoHorizontalOverflow(page, 'İlan Ver › önizleme adımı')
    await actionBar(page).getByRole('button', { name: 'Onaya gönder' }).tap()
    await expect(page.getByRole('heading', { name: 'İlanınız onaya gönderildi.' })).toBeVisible()
    await expectNoHorizontalOverflow(page, 'İlan Ver › gönderildi ekranı')
    // Bitiş ekranı tek ekran: kaydırma yok
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0)

    const list = await (await (await api('owner')).get(`/api/v1/my/listings?q=${encodeURIComponent(title)}`)).json()
    expect(list.items).toMatchObject([{ title, status: 'PENDING_REVIEW' }])
  })
})

test.describe('alıcı, telefonda', () => {
  test.use({ storageState: sessionFile('other') })

  test('ilan sayfası: "Sepete ekle" yukarıda kalınca fiyat ve düğme altta durur, alt menünün yerini alır (karar #130)', async ({
    page,
    createListing,
  }) => {
    const listing = await createListing({ title: `Sabit çubuk ${uniq()}`, stock: 3 })
    await page.goto(`/ilan/${listing.number}`)
    const bar = page.getByRole('region', { name: 'Satın al' })
    await expect(page.getByRole('button', { name: 'Sepete ekle' })).toHaveCount(1)
    await expect(bottomNav(page)).toBeVisible()
    await page.getByRole('button', { name: /^Adedi artır/ }).click()
    await page.locator('#satici').scrollIntoViewIfNeeded()
    await expect(bar).toBeInViewport({ ratio: 1 })
    await expect(bottomNav(page)).toBeHidden()
    // Çubuk, sayfada seçilen adedi gösterir ve ekler
    await expect(bar).toContainText('2 ×')
    await bar.getByRole('button', { name: 'Sepete ekle' }).click()
    await expect(page.getByText('Sepetinizde 2 adet')).toBeAttached()
    await page.keyboard.press('Escape') // sepet çekmecesi açıldıysa kapanır
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(bar).toHaveCount(0)
    await expect(bottomNav(page)).toBeVisible()
  })
})

test.describe('moderatör, telefonda', () => {
  test.use({ storageState: sessionFile('moderator') })

  test('alttaki sabit "Karar ver" çubuğuyla ilan onaylanır (karar #75)', async ({ page, createListing, myListing }) => {
    const l = await createListing({ title: `Telefonda onaylanan ${uniq()}`, to: 'PENDING_REVIEW' })
    await page.goto(`/yonetim/ilanlar/${l.id}`)
    const open = page.getByRole('button', { name: 'Karar ver', exact: true })
    await expect(open).toBeInViewport()
    await open.tap()
    const sheet = page.getByRole('complementary', { name: 'Karar ve satıcı' })
    await expect(sheet).toBeVisible()
    await sheet.getByRole('radio', { name: /^Onayla/ }).check()
    // Testte aynı ilanda kalınsın (kuyrukta başka testlerin ilanları var)
    await sheet.getByRole('checkbox', { name: 'Sonrakine geç' }).uncheck()
    await expectNoHorizontalOverflow(page, 'İlan inceleme › karar levhası (Onayla)')
    await sheet.getByRole('button', { name: 'Onayla', exact: true }).tap()
    await expect(page.getByText('İlan onaylandı ve yayına alındı.')).toBeVisible()
    await expect(sheet).toBeHidden()
    expect((await myListing(l.id)).status).toBe('PUBLISHED')
    await expect(page.getByRole('main').getByText('Yayında', { exact: true }).first()).toBeVisible()
  })
})
