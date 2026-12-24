import type { Page } from '@playwright/test'
import type { Permission, PermissionRequestView, StaffRolesResponse, StaffRoleView, UserPermissionsView } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { fullName, runData, sessionFile, type RunData } from './support/run-data.ts'

/**
 * Karar #104, #105 · Roller ve yetkiler: rol düzenleme, kişiye özel yetki, yetki isteği. Kuralların tamamı backend testinde
 * (`apps/backend/test/roller-yetkiler.e2e-spec.ts`); burada ekranların akışı ve yetkinin gerçekten işlemesi.
 *
 * Moderatör hesabı başka testlerle ortaktır: verilen yetki, bekleyen istek ve açılan rol her testin sonunda geri alınır.
 */
test.use({ storageState: sessionFile('admin') })

const REASON = 'Arayüz testi için geçici'
const ROLE_PREFIX = 'Deneme rolü'
const ROLES = '/yonetim/roller'
const moderator = () => runData().accounts.moderator
const NO_ACCESS = 'Bu sayfaya erişim yetkiniz yok'

const changes = (page: Page) => page.getByRole('complementary', { name: 'Kaydedilmemiş değişiklikler' })
const area = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const reasonBox = (page: Page) => page.getByRole('textbox', { name: 'Gerekçe' })

async function read<T>(page: Page, path: string): Promise<T> {
  const res = await page.request.get(`/api/v1/admin${path}`)
  expect(res.ok(), path).toBe(true)
  return (await res.json()) as T
}
async function send(page: Page, path: string, data: object) {
  const res = await page.request.post(`/api/v1/admin${path}`, { data })
  expect(res.ok(), `${path}: ${res.ok() ? '' : await res.text()}`).toBe(true)
  return res
}
async function userId(page: Page, who: keyof RunData['accounts']) {
  const { email } = runData().accounts[who]
  return (await read<{ items: { id: string }[] }>(page, `/users?q=${encodeURIComponent(email)}`)).items[0].id
}
const createRole = async (page: Page, permissions: Permission[]) =>
  (await (await send(page, '/roles', { name: `${ROLE_PREFIX} ${uniq()}`, permissions })).json()) as StaffRoleView

// Hassas işlemler son 15 dakikada doğrulanmış şifre ister (karar #93). Şifre penceresi siparis-yonetimi ve roller-ayarlar testlerinde
// denenir; burada oturum baştan doğrulanır, pencere araya girmez.
let confirmedAt = 0
test.beforeEach(async ({ page }) => {
  if (Date.now() - confirmedAt < 8 * 60_000) return
  const res = await page.request.post('/api/v1/my/account/confirm-password', { data: { password: runData().password } })
  expect(res.status()).toBe(200)
  confirmedAt = Date.now()
})

test.afterEach(async ({ page, api }) => {
  const id = await userId(page, 'moderator')
  const { extras } = await read<UserPermissionsView>(page, `/staff/${id}/permissions`)
  if (extras.length > 0) await send(page, `/staff/${id}/permissions`, { revoke: extras.map((e) => e.permission), reason: REASON })
  const open = await read<PermissionRequestView[]>(page, '/permission-requests')
  if (open.some((r) => r.user.id === id)) await (await api('moderator')).post('/api/v1/admin/permission-requests/mine/withdraw')
  const member = await userId(page, 'favorer')
  if ((await read<{ role: string }>(page, `/users/${member}`)).role !== 'MEMBER') {
    await send(page, `/users/${member}/role`, { role: 'MEMBER', reason: REASON })
  }
  for (const role of (await read<StaffRolesResponse>(page, '/roles')).roles) {
    if (role.name.startsWith(ROLE_PREFIX)) await send(page, `/roles/${role.id}/delete`, { moveToId: null, reason: REASON })
  }
})

test.describe('roller', () => {
  test('rol açılır, yetkileri değişir, geçmişten geri alınır, kişi eklenir ve silinince kişisi öbür role geçer', async ({ page }) => {
    test.setTimeout(60_000)
    const { favorer } = runData().accounts
    const name = `${ROLE_PREFIX} ${uniq()}`
    await page.goto(ROLES)
    const list = page.getByRole('navigation', { name: 'Roller' })

    // Yeni rol: adsız açılmaz; Moderatör'ün yetkileriyle başlar
    await list.getByRole('button', { name: 'Yeni rol' }).click()
    const form = page.getByRole('dialog', { name: 'Yeni rol' })
    await form.getByRole('button', { name: 'Rolü oluştur' }).click()
    await expect(form.getByRole('textbox', { name: 'Rol adı' })).toHaveAttribute('aria-invalid', 'true')
    await form.getByRole('textbox', { name: 'Rol adı' }).fill(name)
    await form.getByRole('textbox', { name: 'Kısa açıklama' }).fill('Siparişlere bakar')
    await form.getByRole('combobox', { name: 'Başlangıç yetkileri' }).selectOption({ label: 'Moderatör ile aynı (7)' })
    await form.getByRole('button', { name: 'Rolü oluştur' }).click()
    await expect(page.getByText(`${name} rolü oluşturuldu`)).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
    await expect(list.getByRole('link', { name: new RegExp(name) })).toHaveAttribute('aria-current', 'page')
    const roleId = page.url().split('/').at(-1)!

    // "Paketi iptal et" açılınca alanın kapısı olan "Siparişleri gör" de açılır; kişisel veri açtığı söylenir
    const orders = area(page, 'Siparişler')
    await orders.getByRole('checkbox', { name: /^Paketi iptal et/ }).check()
    await expect(orders.getByRole('checkbox', { name: /^Siparişleri gör/ })).toBeChecked()
    const pane = changes(page)
    await expect(pane.getByRole('heading', { name: '2 değişiklik' })).toBeVisible()
    await expect(pane).toContainText('Siparişleri gör: kişisel veri açar')
    // Gerekçesiz kaydedilmez
    await pane.getByRole('button', { name: 'Rolü güncelle' }).click()
    await expect(reasonBox(page)).toHaveAttribute('aria-invalid', 'true')
    await reasonBox(page).fill('İade itirazlarına da bakacaklar')
    // Ctrl + S de kaydeder
    await page.keyboard.press('Control+s')
    await expect(page.getByText(`${name} rolü güncellendi`)).toBeVisible()
    const role = async () => (await read<StaffRolesResponse>(page, '/roles')).roles.find((r) => r.id === roleId)!
    expect((await role()).permissions).toEqual(expect.arrayContaining(['order.view', 'order.cancel']))

    // Geçmiş ne değiştiğini söyler; "geri al" yalnız taslağı hazırlar, kaydı kişi yapar
    const side = page.getByRole('complementary', { name: 'Rolün kişileri ve geçmişi' })
    await expect(side).toContainText('+ Siparişleri gör, + Paketi iptal et')
    await expect(side).toContainText('İade itirazlarına da bakacaklar')
    await side.getByRole('button', { name: 'Bu değişikliği geri al' }).click()
    await expect(pane.getByRole('listitem')).toHaveCount(2)
    expect((await role()).permissions).toContain('order.cancel')
    await pane.getByRole('button', { name: 'Rolü güncelle' }).click()
    await expect(side.getByText('− Siparişleri gör, − Paketi iptal et')).toBeVisible()
    expect((await role()).permissions).toHaveLength(7)

    // Kişi ekle
    await side.getByRole('button', { name: 'Ekle' }).click()
    const add = page.getByRole('dialog', { name: `${name} rolüne kişi ekle` })
    await add.getByRole('searchbox', { name: 'Ad veya e-posta' }).fill(favorer.email)
    await add.getByRole('checkbox', { name: fullName(favorer) }).check()
    await reasonBox(page).fill(REASON)
    await add.getByRole('button', { name: 'Ekle' }).click()
    await expect(page.getByText(`${favorer.firstName} artık ${name}`)).toBeVisible()
    await expect(side.getByRole('link', { name: new RegExp(fullName(favorer)) })).toBeVisible()

    // Sil: roldeki kişi seçilen role geçer
    await page.getByRole('button', { name: 'Rol işlemleri' }).click()
    await page.getByRole('menuitem', { name: 'Rolü sil' }).click()
    const remove = page.getByRole('dialog', { name: `${name} rolünü sil` })
    await remove.getByRole('combobox', { name: /1 kişi şu role geçsin/ }).selectOption({ label: 'Moderatör' })
    await reasonBox(page).fill(REASON)
    await remove.getByRole('button', { name: 'Rolü sil' }).click()
    await expect(page.getByText(`${name} rolü silindi`)).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Moderatör' })).toBeVisible()
    await expect(list.getByRole('link', { name: new RegExp(name) })).toHaveCount(0)
    const moved = await read<UserPermissionsView>(page, `/staff/${await userId(page, 'favorer')}/permissions`)
    expect(moved.staffRole?.name).toBe('Moderatör')
  })

  test('yerleşik roller: Moderatör silinemez, Sistem Yöneticisi değiştirilemez', async ({ page }) => {
    await page.goto(ROLES)
    const list = page.getByRole('navigation', { name: 'Roller' })
    await list.getByRole('link', { name: /^Moderatör/ }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Moderatör' })).toBeVisible()
    await page.getByRole('button', { name: 'Rol işlemleri' }).click()
    await expect(page.getByRole('menuitem', { name: 'Kopyasını oluştur' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Rolü sil' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await list.getByRole('link', { name: /^Sistem Yöneticisi/ }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Sistem Yöneticisi' })).toBeVisible()
    const boxes = area(page, 'Siparişler').getByRole('checkbox')
    await expect(boxes).toHaveCount(6) // 5 yetki + "tümü"
    for (const box of await boxes.all()) {
      await expect(box).toBeChecked()
      await expect(box).toBeDisabled()
    }
  })

  test('kaydedilmemiş değişiklik: sayfadan çıkarken sorulur, tek tek geri alınır, vazgeçince silinir', async ({ page }) => {
    const role = await createRole(page, ['listing.view', 'report.view'])
    await page.goto(`${ROLES}/${role.id}`)
    const reports = area(page, 'Şikâyetler')
    await reports.getByRole('checkbox', { name: /^Karara bağla/ }).check()
    await area(page, 'Kategoriler').getByRole('checkbox', { name: 'Kategoriler: tümü' }).check()
    await expect(changes(page).getByRole('heading', { name: '5 değişiklik' })).toBeVisible()
    await changes(page).getByRole('button', { name: 'Karara bağla: geri al' }).click()
    await expect(changes(page).getByRole('heading', { name: '4 değişiklik' })).toBeVisible()

    await page.getByRole('navigation', { name: 'Roller' }).getByRole('link', { name: 'Rolleri karşılaştır' }).click()
    const ask = page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' })
    await ask.getByRole('button', { name: 'Sayfada kal' }).click()
    await expect(ask).toBeHidden()
    await expect(page).toHaveURL(`${ROLES}/${role.id}`)
    await expect(changes(page)).toBeVisible()

    await changes(page).getByRole('button', { name: 'Vazgeç' }).click()
    await expect(changes(page)).toHaveCount(0)
    await expect(reports.getByRole('checkbox', { name: /^Karara bağla/ })).not.toBeChecked()
    // Değişiklik kalmayınca sorulmadan geçilir
    await page.getByRole('navigation', { name: 'Roller' }).getByRole('link', { name: 'Rolleri karşılaştır' }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Rolleri karşılaştır' })).toBeVisible()
  })

  test('karşılaştırma: yalnız farklar gösterilir, tablo CSV olarak iner', async ({ page }) => {
    const role = await createRole(page, ['listing.view', 'listing.review', 'setting.update'])
    await page.goto(`${ROLES}?gorunum=karsilastir`)
    const table = page.getByRole('region', { name: 'Rolleri karşılaştır' }).getByRole('table')
    await expect(table.getByRole('columnheader', { name: new RegExp(role.name) })).toBeVisible()
    await expect(table.getByText('İlanları gör', { exact: true })).toBeVisible()
    await page.getByRole('checkbox', { name: 'Yalnız farklar' }).check()
    await expect(table.getByText('İlanları gör', { exact: true })).toHaveCount(0) // iki rolde de var
    await expect(table.getByText('Yayından kaldır', { exact: true })).toBeVisible() // yalnız Moderatör'de

    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'CSV indir' }).click()
    expect((await download).suggestedFilename()).toBe('sepotto-yetkiler.csv')
  })

  test('dar ekranda değişiklikler alttaki çubuktan açılan levhada kaydedilir', async ({ page }) => {
    const role = await createRole(page, ['listing.view'])
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto(`${ROLES}/${role.id}`)
    await area(page, 'İlanlar').getByRole('checkbox', { name: /^Onayla ve reddet/ }).check()
    await expect(changes(page)).toBeHidden()
    const review = page.getByRole('button', { name: 'İncele' })
    await expect(review).toBeInViewport({ ratio: 1 })
    await review.click()
    await expect(changes(page)).toBeVisible()
    expect(await changes(page).evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await expectNoHorizontalOverflow(page, 'Rol › değişiklik levhası')
    await page.keyboard.press('Escape')
    await expect(changes(page)).toBeHidden()
    await expect(review).toBeFocused()

    await review.click()
    await reasonBox(page).fill(REASON)
    await changes(page).getByRole('button', { name: 'Rolü güncelle' }).click()
    await expect(page.getByText(`${role.name} rolü güncellendi`)).toBeVisible()
  })
})

test.describe('kişiye özel yetki', () => {
  test('verilen yetki işler: menüye gelir, süresi değişir; kaldırılınca açık sayfa kapanır, menüden düşer', async ({ page, openPage }) => {
    test.setTimeout(60_000)
    const person = fullName(moderator())
    await page.goto(`${ROLES}?gorunum=ozel`)
    await page.getByRole('button', { name: 'Yetki ver', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Kişiye özel yetki ver' })
    await dialog.getByRole('button', { name: 'Yetkiyi ver' }).click()
    await expect(dialog.getByRole('group', { name: 'Kime' })).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog.getByRole('group', { name: 'Hangi yetki' })).toHaveAttribute('aria-invalid', 'true')
    await dialog.getByRole('searchbox', { name: 'Ad veya e-posta' }).fill(moderator().email)
    await dialog.getByRole('group', { name: 'Kime' }).getByRole('checkbox', { name: person }).check()
    const keys = dialog.getByRole('group', { name: 'Hangi yetki' })
    const [view, cancel] = [keys.getByRole('checkbox', { name: /^Siparişleri gör/ }), keys.getByRole('checkbox', { name: /^Paketi iptal et/ })]
    // Bağlı yetki ön koşulunu işaretler; ön koşul kalkınca bağlı da kalkar (işaretsiz görünen yetki verilmez)
    await cancel.check()
    await expect(view).toBeChecked()
    await view.uncheck()
    await expect(cancel).not.toBeChecked()
    await view.check()
    await dialog.getByText('1 hafta', { exact: true }).click()
    await reasonBox(page).fill(REASON)
    await dialog.getByRole('button', { name: 'Yetkiyi ver' }).click()
    await expect(page.getByText(`${moderator().firstName}: 1 yetki verildi`)).toBeVisible()
    const row = page.getByRole('row').filter({ hasText: person }).filter({ hasText: 'Siparişleri gör' })
    await expect(row).toContainText('7 gün')
    await expect(row).toContainText(REASON)

    // Moderatörün ekranında: menüde Siparişler var, sayfa açılır; veremediği kararın düğmesi yok
    const mod = await openPage('moderator')
    await mod.goto('/yonetim/siparisler')
    const menu = mod.getByRole('navigation', { name: 'Yönetim menüsü' })
    await expect(mod.getByRole('heading', { level: 1, name: 'Siparişler' })).toBeVisible()
    await expect(menu.getByRole('link', { name: /^Siparişler/ })).toBeVisible()
    await expect(menu.getByRole('link', { name: /^Kullanıcılar/ })).toHaveCount(0)

    await row.getByRole('button', { name: `${person}, Siparişleri gör: süreyi değiştir` }).click()
    const term = page.getByRole('dialog', { name: 'Süreyi değiştir' })
    await expect(term.getByLabel('Son geçerli gün')).toBeVisible() // şimdiki son günle açılır
    await reasonBox(page).fill(REASON)
    // Geçmiş gün: neden kaydedilmediği yazılır
    await term.getByLabel('Son geçerli gün').fill('2026-01-01')
    await term.getByRole('button', { name: 'Kaydet' }).click()
    await expect(term.getByText('Bitiş günü geçmişte olamaz')).toBeVisible()
    await term.getByText('Süresiz', { exact: true }).click()
    await term.getByRole('button', { name: 'Kaydet' }).click()
    await expect(page.getByText('Süre değişti')).toBeVisible()
    await expect(row).toContainText('Süresiz')

    await row.getByRole('button', { name: `${person}, Siparişleri gör: kaldır` }).click()
    const revoke = page.getByRole('dialog', { name: 'Yetkiyi kaldır' })
    await reasonBox(page).fill(REASON)
    await revoke.getByRole('button', { name: 'Kaldır', exact: true }).click()
    await expect(page.getByText(`${moderator().firstName}: yetki kaldırıldı`)).toBeVisible()
    await expect(row).toHaveCount(0)
    await page.getByRole('navigation', { name: 'Süz' }).getByRole('link', { name: 'Sona erenler' }).click()
    await expect(row.first()).toContainText('Kaldırıldı')

    // Moderatör sayfayı yenilemeden: sıradaki isteği 403 alır, yetkisi tazelenir
    await mod.getByRole('main').getByRole('search').getByRole('textbox').fill('SP-1')
    await expect(mod.getByRole('heading', { name: NO_ACCESS })).toBeVisible()
    await mod.goto('/yonetim')
    await expect(menu.getByRole('link', { name: /^İlanlar/ })).toBeVisible()
    await expect(menu.getByRole('link', { name: /^Siparişler/ })).toHaveCount(0)
  })

  test('kullanıcı sayfasının Yetkiler bölümü: rolden gelen kilitli, ek yetki verilir ve kaldırılır', async ({ page }) => {
    const id = await userId(page, 'moderator')
    await page.goto(`/yonetim/kullanicilar/${id}?bolum=yetkiler`)
    const grid = page.getByRole('region', { name: 'Yetkiler', exact: true })
    const side = page.getByRole('complementary', { name: 'Kişiye özel yetkiler' })
    await expect(side).toContainText('Özel yetkisi yok')
    const fromRole = grid.getByRole('checkbox', { name: /^İlanları gör/ })
    await expect(fromRole).toBeChecked()
    await expect(fromRole).toBeDisabled()

    await page.getByRole('searchbox', { name: 'Yetki ara' }).fill('raporları')
    await expect(grid.getByRole('checkbox', { name: /^Raporları gör/ })).toBeVisible()
    await expect(grid.getByRole('checkbox', { name: /^İlanları gör/ })).toHaveCount(0)
    await grid.getByRole('checkbox', { name: /^Raporları gör/ }).check()
    await reasonBox(page).fill(REASON)
    await changes(page).getByRole('button', { name: 'Yetkiyi ver' }).click()
    await expect(page.getByText(`${moderator().firstName}: 1 yetki verildi`)).toBeVisible()
    await expect(side.getByRole('listitem')).toContainText(['Raporları gör'])

    await page.getByRole('searchbox', { name: 'Yetki ara' }).fill('')
    await page.getByRole('group', { name: 'Süz' }).getByRole('button', { name: 'Özel' }).click()
    await expect(grid.getByRole('checkbox', { name: /^Raporları gör/ })).toBeChecked()
    await expect(grid.getByRole('checkbox', { name: /^İlanları gör/ })).toHaveCount(0)

    await side.getByRole('button', { name: 'Raporları gör: kaldır' }).click()
    await reasonBox(page).fill(REASON)
    await changes(page).getByRole('button', { name: 'Yetkiyi kaldır' }).click()
    await expect(page.getByText(`${moderator().firstName}: 1 yetki kaldırıldı`)).toBeVisible()
    await expect(side).toContainText('Özel yetkisi yok')
  })

  test('"Menüsünü gör": yan menü kişinin yetkilerine göre süzülür, basınca gezinmez; Kapat ile ya da başka sayfada kendi menüsü döner', async ({
    page,
  }) => {
    const id = await userId(page, 'moderator')
    await send(page, `/staff/${id}/permissions`, { grant: [{ permission: 'statistics.view', until: null }], reason: REASON })
    await page.goto(`/yonetim/kullanicilar/${id}?bolum=yetkiler`)
    const menu = page.getByRole('navigation', { name: 'Yönetim menüsü' })
    const bar = page.getByRole('status').filter({ hasText: 'Yan menüyü' })
    const show = page.getByRole('button', { name: 'Menüsünü gör' })

    await show.click()
    await expect(bar).toContainText(`Yan menüyü ${fullName(moderator())} gibi görüyorsunuz`)
    for (const name of [/^İlanlar/, /^Şikâyetler/, /^Raporlar/]) await expect(menu.getByRole('link', { name })).toBeVisible()
    for (const name of [/^Kullanıcılar/, /^Roller ve yetkiler/, /^Ayarlar/]) await expect(menu.getByRole('link', { name })).toHaveCount(0)
    await menu.getByRole('link', { name: /^İlanlar/ }).click()
    await expect(page.getByText('gezinmek için görünümü kapatın')).toBeVisible()
    await expect(page).toHaveURL(new RegExp(id))

    await bar.getByRole('button', { name: 'Kapat' }).click()
    await expect(menu.getByRole('link', { name: /^Roller ve yetkiler/ })).toBeVisible()

    await show.click()
    await page.getByRole('navigation', { name: 'Konum' }).getByRole('link', { name: 'Kullanıcılar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Kullanıcılar' })).toBeVisible()
    await expect(bar).toHaveCount(0)
    await expect(menu.getByRole('link', { name: /^Ayarlar/ })).toBeVisible()
  })

  test('yönetici kendi yetkisini değiştiremez', async ({ page }) => {
    await page.goto(`/yonetim/kullanicilar/${await userId(page, 'admin')}?bolum=yetkiler`)
    await expect(page.getByText('Kendi yetkinizi değiştiremezsiniz')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Rolü değiştir' })).toHaveCount(0)
    for (const box of await area(page, 'Siparişler').getByRole('checkbox').all()) await expect(box).toBeDisabled()
  })
})

test('yetki isteği: moderatör ister ve geri çeker; reddin gerekçesini görür; yeniden isteyince yönetici verir', async ({ page, openPage }) => {
  test.setTimeout(60_000)
  const person = fullName(moderator())
  const mod = await openPage('moderator')
  await mod.goto('/yonetim')
  await mod.getByRole('button', { name: /^Hesap menüsü/ }).click()
  await mod.getByRole('menuitem', { name: 'Yetkilerim' }).click()
  await expect(mod.getByRole('heading', { level: 1, name: 'Yetkilerim' })).toBeVisible()
  const mine = mod.getByRole('complementary', { name: 'Yetki istekleriniz' })

  const ask = async (reason: string) => {
    await area(mod, 'Raporlar').getByRole('checkbox', { name: /^Raporları gör/ }).check()
    await expect(changes(mod).getByRole('heading', { name: '1 yetki isteniyor' })).toBeVisible()
    await reasonBox(mod).fill(reason)
    await changes(mod).getByRole('button', { name: 'Yetki iste' }).click()
    await expect(mine.getByRole('listitem').filter({ hasText: reason })).toContainText('Bekliyor')
    // Bekleyen istek varken yenisi istenemez
    await expect(area(mod, 'Raporlar').getByRole('checkbox', { name: /^Raporları gör/ })).toBeDisabled()
  }

  await ask('Haftalık özet için')
  await mine.getByRole('button', { name: 'Geri çek' }).click()
  await expect(mod.getByText('İstek geri çekildi')).toBeVisible()
  await expect(mine.getByText('Haftalık özet için')).toHaveCount(0)

  // Reddet
  await ask('Aylık özet için')
  await page.goto(`${ROLES}?gorunum=istekler`)
  const row = page.getByRole('row').filter({ hasText: person })
  await expect(row).toContainText('Raporları gör')
  await expect(row).toContainText('Aylık özet için')
  await row.getByRole('button', { name: `${person}: isteği reddet` }).click()
  const reject = page.getByRole('dialog', { name: 'İsteği reddet' })
  await reasonBox(page).fill('Özeti yönetici gönderiyor')
  await reject.getByRole('button', { name: 'Reddet' }).click()
  await expect(page.getByText(`${moderator().firstName}: istek reddedildi`)).toBeVisible()
  await expect(row).toHaveCount(0)
  await mod.reload()
  await expect(mine.getByRole('listitem').first()).toContainText('Reddedildi')
  await expect(mine.getByRole('listitem').first()).toContainText('Özeti yönetici gönderiyor')

  // Ver: kişi, yetki ve gerekçe istekten gelir
  await ask('Yıl sonu özeti için')
  await page.reload()
  await row.getByRole('button', { name: `${person}: yetkiyi ver` }).click()
  const give = page.getByRole('dialog', { name: 'Kişiye özel yetki ver' })
  await expect(give.getByRole('checkbox', { name: person })).toBeChecked()
  await expect(give.getByRole('checkbox', { name: /^Raporları gör/ })).toBeChecked()
  await expect(reasonBox(page)).toHaveValue('Yıl sonu özeti için')
  await give.getByRole('button', { name: 'Yetkiyi ver' }).click()
  await expect(page.getByText(`${moderator().firstName}: 1 yetki verildi`)).toBeVisible()
  await mod.reload()
  await expect(mine.getByRole('listitem').first()).toContainText('Verildi')
  await expect(mod.getByRole('navigation', { name: 'Yönetim menüsü' }).getByRole('link', { name: /^Raporlar/ })).toBeVisible()

  // Sonuçlananlar listesinde ikisi de
  await page.getByRole('navigation', { name: 'Süz' }).getByRole('link', { name: 'Sonuçlanan' }).click()
  await expect(row.filter({ hasText: 'Yıl sonu özeti için' })).toContainText('Verildi')
  await expect(row.filter({ hasText: 'Aylık özet için' })).toContainText('Özeti yönetici gönderiyor')
})
