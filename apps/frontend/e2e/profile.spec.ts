import type { APIRequestContext, Page } from '@playwright/test'
import type { MyProfile } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { fullName, runData, sessionFile } from './support/run-data.ts'

/**
 * Profilim: temel akış + Vazgeç, hata durumları, tarayıcıda (karar #56).
 * Hesap "owner"; sayılar testin başında sunucudan okunur ve ona göre beklenir (testler tek işçiyle sırayla çalışır).
 * Her test sonunda telefon temizlenir: başka testlerin satıcı özeti beklentisi değişmesin.
 */
test.use({ storageState: sessionFile('owner') })

test.afterEach(async ({ api }) => {
  await (await api('owner')).patch('/api/v1/my/profile', { data: { phone: '', showPhone: false } })
})

const profileOf = async (me: APIRequestContext) => (await (await me.get('/api/v1/my/profile')).json()) as MyProfile

const contact = (page: Page) => page.getByRole('region', { name: 'İletişim bilgileri' })
const countLink = (page: Page, label: string) => page.getByRole('link', { name: new RegExp(`^${label}: \\d+\\.`) })

test('1. profilde ad, üyelik tarihi ve doğru ilan sayıları; hesap menüsünden açılır', async ({ page, api, createListing }) => {
  const before = await profileOf(await api('owner'))
  const tag = uniq()
  await createListing({ title: `Profil yayında ${tag}` })
  const done = await createListing({ title: `Profil tamamlanan ${tag}` })
  await (await api('owner')).post(`/api/v1/my/listings/${done.id}/complete`)
  await createListing({ title: `Profil taslak ${tag}`, to: 'DRAFT' }) // sayılmaz

  await page.goto('/')
  await page.getByRole('button', { name: /^Hesap menüsü/ }).click()
  await page.getByRole('menuitem', { name: 'Profilim' }).click()
  await expect(page).toHaveURL('/profilim')
  await expect(page.getByRole('heading', { name: 'Profilim', level: 1 })).toBeVisible()

  const owner = runData().accounts.owner
  await expect(page.getByRole('region', { name: 'Özet' })).toContainText(fullName(owner))
  const since = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })
    .format(new Date(before.memberSince))
  await expect(page.getByRole('region', { name: 'Özet' })).toContainText(`${since} tarihinden beri üye`)
  await expect(countLink(page, 'Yayındaki ilanlar')).toHaveAccessibleName(
    `Yayındaki ilanlar: ${before.listingCounts.published + 1}. İlanlarım'da göster`,
  )
  await expect(countLink(page, 'Tamamlanan ilanlar')).toHaveAccessibleName(
    `Tamamlanan ilanlar: ${before.listingCounts.completed + 1}. İlanlarım'da göster`,
  )

  // Sistemin yönettiği bilgiler salt okunur: düzenlenecek alan yok
  const account = page.getByRole('region', { name: 'Hesap bilgileri' })
  await expect(account).toContainText(owner.email)
  await expect(account).toContainText('Üye')
  await expect(account.getByRole('textbox')).toHaveCount(0)
})

test('2. telefon kaydedilir, yenilemede korunur; Vazgeç değişikliği atar', async ({ page, api }) => {
  await page.goto('/profilim')
  const section = contact(page)
  await expect(section).toContainText('Girilmemiş')

  // Vazgeç: değer atılır, odak "Düzenle"ye döner
  await section.getByRole('button', { name: 'Düzenle' }).click()
  await expect(section.getByLabel('Telefon', { exact: true })).toBeFocused()
  await section.getByLabel('Telefon', { exact: true }).fill('0500 000 00 00')
  await section.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(section.getByRole('button', { name: 'Düzenle' })).toBeFocused()
  await expect(section).toContainText('Girilmemiş')
  expect((await profileOf(await api('owner'))).phone).toBeNull()

  // Telefon boşken "göster" seçilemez
  await section.getByRole('button', { name: 'Düzenle' }).click()
  const show = section.getByRole('checkbox', { name: 'Telefonumu ilanlarımın satıcı özetinde göster' })
  await expect(show).toBeDisabled()
  await section.getByLabel('Telefon', { exact: true }).fill('0500 000 22 33')
  await expect(show).toBeEnabled()
  await show.check()
  await section.getByRole('button', { name: 'Kaydet' }).click()

  await expect(section.getByRole('status')).toContainText('İletişim bilgileriniz kaydedildi.')
  await expect(section.getByRole('button', { name: 'Düzenle' })).toBeFocused()
  await expect(section).toContainText('Telefonum gösteriliyor')

  await page.reload()
  await expect(contact(page)).toContainText('0500 000 22 33')
  await expect(contact(page)).toContainText('Telefonum gösteriliyor')
  expect(await profileOf(await api('owner'))).toMatchObject({ phone: '0500 000 22 33', showPhone: true })
})

test('hatalı telefon alanın altında yazar; sunucu hatasında girilen değerler kaybolmaz', async ({ page, api }) => {
  await page.goto('/profilim')
  const section = contact(page)
  await section.getByRole('button', { name: 'Düzenle' }).click()
  const phone = section.getByLabel('Telefon', { exact: true })

  // Tarayıcıdaki doğrulama (shared şema): istek gitmez
  await phone.fill('0532-abc')
  await section.getByRole('button', { name: 'Kaydet' }).click()
  await expect(phone).toHaveAccessibleDescription('Telefon yalnız rakam, boşluk, +, ( ) ve - içerebilir')
  await expect(phone).toHaveValue('0532-abc')

  // Sunucudan alan hatası gelirse de aynı yere yazılır, değerler formda kalır
  await page.route('**/api/v1/my/profile', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 400,
          json: { code: 'VALIDATION_ERROR', message: 'Formda hatalı alanlar var', fieldErrors: { phone: ['Sunucu: numara geçersiz'] } },
        })
      : route.fallback(),
  )
  await phone.fill('0500 000 88 77')
  await section.getByRole('checkbox').check()
  await section.getByRole('button', { name: 'Kaydet' }).click()
  await expect(phone).toHaveAccessibleDescription('Sunucu: numara geçersiz')
  await expect(phone).toHaveValue('0500 000 88 77')
  await expect(section.getByRole('checkbox')).toBeChecked()

  // Bağlantı koptu: form üstünde mesaj, değerler yine yerinde; kaydetme sürerken düğme "Kaydediliyor…"
  await page.unroute('**/api/v1/my/profile')
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  await page.route('**/api/v1/my/profile', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    await held
    await route.abort('connectionfailed')
  })
  await section.getByRole('button', { name: 'Kaydet' }).click()
  await expect(section.getByRole('button', { name: 'Kaydediliyor…' })).toBeDisabled()
  release()
  await expect(section.getByRole('alert')).toBeVisible()
  await expect(phone).toHaveValue('0500 000 88 77')
  await expect(section.getByRole('button', { name: 'Kaydet' })).toBeEnabled()
  expect((await profileOf(await api('owner'))).phone).toBeNull()
})

test('3. kendi ilanını tamamla: sayı güncellenir, bağlantı Tamamlanan sekmesini açar', async ({ page, createListing }) => {
  const sold = await createListing({ title: `Profil satılan ${uniq()}` })
  await page.goto('/profilim')
  const published = Number((await countLink(page, 'Yayındaki ilanlar').getByTestId('count-value').textContent()) ?? '')
  const completed = Number((await countLink(page, 'Tamamlanan ilanlar').getByTestId('count-value').textContent()) ?? '')

  // Yayındaki sayısı → İlanlarım'ın Yayında sekmesi
  await countLink(page, 'Yayındaki ilanlar').click()
  await expect(page).toHaveURL('/ilanlarim?durum=yayinda')
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: sold.title, exact: true }) })
  await card.getByRole('button', { name: 'Tamamlandı', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'İlan tamamlandı olarak işaretlensin mi?' })
    .getByRole('button', { name: 'Tamamlandı olarak işaretle' })
    .click()
  await expect(page.getByText('İlan tamamlandı olarak işaretlendi.')).toBeVisible()

  // Sayfa yenilenmeden (uygulama içi geçiş) Profilim yeni sayıyı gösterir
  await page.getByRole('button', { name: /^Hesap menüsü/ }).click()
  await page.getByRole('menuitem', { name: 'Profilim' }).click()
  await expect(countLink(page, 'Yayındaki ilanlar').getByTestId('count-value')).toHaveText(String(published - 1))
  await expect(countLink(page, 'Tamamlanan ilanlar').getByTestId('count-value')).toHaveText(String(completed + 1))

  await countLink(page, 'Tamamlanan ilanlar').click()
  await expect(page).toHaveURL('/ilanlarim?durum=tamamlanan')
  await expect(page.getByRole('navigation', { name: 'İlan durumu' }).getByRole('link', { name: /^Tamamlanan/ })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(page.getByRole('heading', { name: sold.title, exact: true })).toBeVisible()
})

test('4. rol profil isteğiyle değişmez; gizli telefon satıcı özetine çıkmaz', async ({ page, api, browser, createListing }) => {
  const listing = await createListing({ title: `Profil satıcı ${uniq()}` })
  const me = await api('owner')

  // Rol, durum, ad gibi alanlarla gelen istek tümden reddedilir; telefon da yazılmaz
  const attack = await page.request.patch('/api/v1/my/profile', {
    data: { phone: '0500 000 55 66', showPhone: true, role: 'ADMIN', isAdmin: true, permissions: ['*'] },
  })
  expect(attack.status()).toBe(400)
  expect((await attack.json()).code).toBe('VALIDATION_ERROR')
  expect((await (await me.get('/api/v1/auth/me')).json()).role).toBe('MEMBER')
  expect((await profileOf(me)).phone).toBeNull()

  await page.goto('/profilim')
  await expect(page.getByRole('region', { name: 'Hesap bilgileri' })).toContainText('Üye')
  await expect(page.getByRole('link', { name: 'Yönetim paneli' })).toHaveCount(0)

  // Telefon kaydedilir ama "göster" işaretli değil: başka üye satıcı özetinde görmez
  const section = contact(page)
  await section.getByRole('button', { name: 'Düzenle' }).click()
  await section.getByLabel('Telefon', { exact: true }).fill('0500 000 55 66')
  await section.getByRole('button', { name: 'Kaydet' }).click()
  await expect(section).toContainText('Telefonum gösterilmiyor')
  await expect(section).toContainText('Telefon gösterilmiyor') // önizleme

  const otherContext = await browser.newContext({ storageState: sessionFile('other') })
  const other = await otherContext.newPage()
  await other.goto(`/ilan/${listing.number}`)
  const seller = other.getByRole('region', { name: 'Satıcı özeti' })
  await expect(seller).toContainText('Ayla S.')
  await expect(seller).not.toContainText('444 55 66')
  await expect(other.locator('body')).not.toContainText(runData().accounts.owner.email)
  await expect(other.getByRole('link', { name: /444 55 66/ })).toHaveCount(0)

  // İzin verilince yalnız telefon görünür
  await section.getByRole('button', { name: 'Düzenle' }).click()
  await section.getByRole('checkbox').check()
  await section.getByRole('button', { name: 'Kaydet' }).click()
  await expect(section).toContainText('Telefonum gösteriliyor')
  await other.reload()
  await expect(other.getByRole('region', { name: 'Satıcı özeti' }).getByRole('link', { name: '0500 000 55 66' })).toHaveAttribute(
    'href',
    'tel:05000005566',
  )
  await expect(other.locator('body')).not.toContainText(runData().accounts.owner.email)
  await otherContext.close()
})
