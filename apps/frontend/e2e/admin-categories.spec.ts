import type { APIRequestContext, Page } from '@playwright/test'
import type { AdminCategoryDetail } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { NO_SESSION, sessionFile } from './support/run-data.ts'

/**
 * Yönetim › Kategoriler: temel akış tarayıcıda (yönetici gözünden).
 * Testler bu turun ana kategorisine dokunmaz (başka testler ilan açarken onu kullanır); kendi ana kategorilerini
 * "UI Test " önekiyle açar, tur sonunda alt kategorileri ve alanlarıyla birlikte silinir.
 * Sunucu kuralları (sıra, taşıma, alan anahtarı, eş zamanlı değişiklik, sınırlar) backend e2e testlerinde.
 */

/**
 * Temizliğin tanıdığı önekle ("UI Test "), testler arasında ayrışan ad (en fazla 50 karakter). Bilerek turun
 * kategori adıyla ("UI Test <tur>") BAŞLAMAZ: ilan formu testleri o ana kategoriyi adının başından bulur.
 */
const rootName = (what: string) => `UI Test ${what} ${uniq()}`

async function categoryDetail(admin: APIRequestContext, id: string): Promise<AdminCategoryDetail> {
  const res = await admin.get(`/api/v1/admin/categories/${id}`)
  expect(res.status()).toBe(200)
  return (await res.json()) as AdminCategoryDetail
}

/** Ana kategori + alt kategorileri gerçek API'den (arayüzden ekleme ayrı testte) */
async function createTree(admin: APIRequestContext, root: string, children: string[]) {
  const post = async (name: string, parentId: string | null) => {
    const res = await admin.post('/api/v1/admin/categories', { data: { name, parentId } })
    expect(res.status(), await res.text()).toBe(201)
    return ((await res.json()) as { id: string }).id
  }
  const rootId = await post(root, null)
  const ids: string[] = []
  for (const name of children) ids.push(await post(name, rootId))
  return { rootId, ids }
}

const dialog = (page: Page, title: string) => page.getByRole('dialog', { name: title })
const rootsPane = (page: Page) => page.getByRole('region', { name: 'Ana kategoriler' })
const rootPanel = (page: Page) => page.locator('section[aria-labelledby="secili-ana-kategori"]')

test.describe('Yönetim › Kategoriler', () => {
  test.use({ storageState: sessionFile('admin') })

  test('ana kategori ve altına alt kategori eklenir; yenileyince doğru üst kategorinin altında', async ({ page, api }) => {
    const root = rootName('Spor')
    const child = `Kamp Malzemesi ${uniq()}`

    await page.goto('/yonetim/kategoriler')
    await rootsPane(page).getByRole('button', { name: 'Ekle' }).click()
    const addRoot = dialog(page, 'Yeni ana kategori')
    // Boş ad gönderilmez: hata alanın altında
    await addRoot.getByRole('button', { name: 'Ekle', exact: true }).click()
    await expect(addRoot.getByLabel('Kategori adı')).toHaveAttribute('aria-invalid', 'true')
    await addRoot.getByLabel('Kategori adı').fill(root)
    await addRoot.getByRole('button', { name: 'Ekle', exact: true }).click()
    await expect(addRoot).toBeHidden()

    // Yeni ana kategori seçili açılır (adres ?ana=<id>)
    await expect(rootPanel(page).getByRole('heading', { name: root, exact: true })).toBeVisible()
    await expect(page).toHaveURL(/[?&]ana=/)
    const rootId = new URL(page.url()).searchParams.get('ana')!
    await expect(rootPanel(page)).toContainText('Bu ana kategoride alt kategori yok')

    await rootPanel(page).getByRole('button', { name: 'Alt kategori ekle' }).click()
    const addChild = dialog(page, 'Alt kategori ekle')
    await expect(addChild).toContainText(root)
    await addChild.getByLabel('Kategori adı').fill(child)
    await addChild.getByRole('button', { name: 'Ekle', exact: true }).click()

    // Yeni alt kategorinin sayfası açılır: özel alanları tanımlamak için
    await expect(page.getByRole('heading', { level: 1, name: child })).toBeVisible()
    await expect(page.getByRole('link', { name: `Ana kategori: ${root}` })).toBeVisible()

    // Listeyi yenile: alt kategori doğru ana kategorinin altında
    await page.goto(`/yonetim/kategoriler?ana=${rootId}`)
    await page.reload()
    await expect(rootPanel(page).getByRole('heading', { name: root, exact: true })).toBeVisible()
    await expect(rootPanel(page).getByRole('listitem')).toHaveCount(1)
    await expect(rootPanel(page).getByRole('link', { name: child })).toBeVisible()
    await expect(rootsPane(page).getByRole('link', { name: new RegExp(`^${root}`) })).toContainText('1 alt kategori')

    // Sunucudaki kayıt da aynı
    const saved = await categoryDetail(await api('admin'), rootId)
    expect(saved.children.map((c) => c.name)).toEqual([child])
  })

  test('sayı alanı ve seçenekli alan eklenir, düzenlenir; tür, zorunluluk ve seçenekler saklanır', async ({ page, api }) => {
    const admin = await api('admin')
    const { ids } = await createTree(admin, rootName('Vasıta'), [`Otomobil ${uniq()}`])
    const childId = ids[0]
    await page.goto(`/yonetim/kategoriler/${childId}`)
    const fields = page.getByRole('region', { name: /Özel alanlar/ })
    await expect(fields.getByText('Henüz özel alan yok')).toBeVisible()

    await test.step('zorunlu sayı alanı: Kilometre', async () => {
      await fields.getByRole('button', { name: 'Alan ekle' }).click()
      const add = dialog(page, 'Özel alan ekle')
      await add.getByLabel('Alan adı').fill('Kilometre')
      await add.getByRole('radio', { name: /^Sayı/ }).check()
      await add.getByRole('checkbox', { name: 'Zorunlu alan' }).check()
      await add.getByRole('button', { name: 'Alanı ekle' }).click()
      await expect(add).toBeHidden()
    })

    await test.step('isteğe bağlı seçenekli alan: Yakıt türü (en az 2 seçenek kuralı)', async () => {
      await fields.getByRole('button', { name: 'Alan ekle' }).click()
      const add = dialog(page, 'Özel alan ekle')
      await add.getByLabel('Alan adı').fill('Yakıt türü')
      await add.getByRole('radio', { name: /^Seçenek listesi/ }).check()
      const options = add.getByLabel('Seçenekler')
      await options.fill('Benzin')
      await add.getByRole('button', { name: 'Alanı ekle' }).click()
      await expect(options).toHaveAttribute('aria-invalid', 'true')
      await expect(options).toHaveAccessibleDescription(/en az 2 seçenek/)

      // Boş satırlar ve baştaki/sondaki boşluklar atılır
      await options.fill('Benzin\n\n  Dizel \nLPG\n')
      await add.getByRole('button', { name: 'Alanı ekle' }).click()
      await expect(add).toBeHidden()
    })

    const rows = fields.getByRole('list').first().locator(':scope > li')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText('Kilometre')
    await expect(rows.nth(0)).toContainText('Zorunlu')
    await expect(rows.nth(0)).toContainText('Sayı')
    await expect(rows.nth(1)).toContainText('Yakıt türü')
    await expect(rows.nth(1)).toContainText('İsteğe bağlı')
    await expect(rows.nth(1).getByRole('list', { name: 'Yakıt türü seçenekleri' }).getByRole('listitem')).toHaveText([
      'Benzin',
      'Dizel',
      'LPG',
    ])

    await test.step('seçenekli alanı düzenle: seçenek ekle, zorunlu yap; tür değiştirilemez', async () => {
      await fields.getByRole('button', { name: 'Yakıt türü için işlemler' }).click()
      await page.getByRole('menuitem', { name: 'Düzenle' }).click()
      const edit = dialog(page, 'Alanı düzenle')
      await expect(edit.getByRole('radio')).toHaveCount(0)
      await expect(edit).toContainText('Tür sonradan değiştirilemez')
      await edit.getByLabel('Seçenekler').fill('Benzin\nDizel\nLPG\nElektrik')
      await edit.getByRole('checkbox', { name: 'Zorunlu alan' }).check()
      await edit.getByRole('button', { name: 'Kaydet' }).click()
      await expect(edit).toBeHidden()
      await expect(rows.nth(1)).toContainText('Zorunlu')
    })

    // Yenileyince ve sunucuda aynı: tür, zorunluluk, seçenekler
    await page.reload()
    await expect(rows.nth(1).getByRole('list', { name: 'Yakıt türü seçenekleri' }).getByRole('listitem')).toHaveText([
      'Benzin',
      'Dizel',
      'LPG',
      'Elektrik',
    ])
    const saved = await categoryDetail(admin, childId)
    expect(saved.fields.map(({ label, type, required, options, isActive }) => ({ label, type, required, options, isActive }))).toEqual([
      { label: 'Kilometre', type: 'NUMBER', required: true, options: [], isActive: true },
      { label: 'Yakıt türü', type: 'SELECT', required: true, options: ['Benzin', 'Dizel', 'LPG', 'Elektrik'], isActive: true },
    ])

    // Üyenin ilan formunda önizlemesi: alanlar bu sırayla sorulur
    const preview = page.getByRole('complementary', { name: 'İlan formunda önizleme' })
    await expect(preview).toContainText('Kilometre')
    await expect(preview).toContainText('Yakıt türü')
  })

  test('pasife alınan alt kategori: kayıt korunur, aktif listeden çıkar, ilan formunda seçilemez', async ({
    page,
    browser,
    baseURL,
    api,
    createListing,
  }) => {
    const admin = await api('admin')
    const root = rootName('Ev')
    const [closing, staying] = [`Mutfak ${uniq()}`, `Bahçe ${uniq()}`]
    const { rootId, ids } = await createTree(admin, root, [closing, staying])

    // Pasife almadan önce bu kategoride verilmiş (taslak) bir ilan
    const owner = await api('owner')
    const draftRes = await owner.post('/api/v1/my/listings', {
      data: { createKey: crypto.randomUUID(), categoryId: ids[0], title: `Tencere seti ${uniq()}`, attributes: {} },
    })
    expect(draftRes.status(), await draftRes.text()).toBe(201)
    const draftId = ((await draftRes.json()) as { id: string }).id
    // ...ve yayındaki bir ilan: kategori kapanınca herkese kapanır, açılınca geri gelir (karar #69)
    const published = await createListing({ title: `Döküm tava ${uniq()}`, categoryId: ids[0] })
    const guestCtx = await browser.newContext({ baseURL, storageState: NO_SESSION })
    const guest = await guestCtx.newPage()
    const guestSees = async () => {
      await guest.goto(`/ilan/${published.number}`)
      return guest.getByRole('heading', { level: 1 })
    }
    await expect(await guestSees()).toHaveText(published.title)

    // Üye tarafı: ilan formunda iki alt kategori de görünüyor
    const ownerCtx = await browser.newContext({ baseURL, storageState: sessionFile('owner') })
    const form = await ownerCtx.newPage()
    const pickerChildren = async () => {
      await form.goto('/ilan-ver')
      const section = form.locator('#kategori')
      await section.getByRole('button', { name: new RegExp(`^${root}`) }).click()
      return section
    }
    let picker = await pickerChildren()
    await expect(picker.getByRole('button', { name: new RegExp(`^${closing}`) })).toBeVisible()

    // Yönetici pasife alır: onay penceresi sonuçları madde madde söyler
    await page.goto(`/yonetim/kategoriler?ana=${rootId}`)
    await rootPanel(page).getByRole('button', { name: `${closing} alt kategorisi için işlemler` }).click()
    await page.getByRole('menuitem', { name: 'Pasife al' }).click()
    const confirm = dialog(page, 'Kategoriyi pasife al')
    await expect(confirm).toContainText(closing)
    await expect(confirm).toContainText('Kayıt silinmez')
    await expect(confirm).toContainText('Yeni ilan verirken bu kategori seçilemez.')
    await expect(confirm).toContainText('Yayındaki 1 ilan herkese kapanır')
    await expect(confirm).toContainText('kategori aktifleşince kendiliğinden geri gelir')
    await confirm.getByRole('button', { name: 'Pasife al', exact: true }).click()
    await expect(confirm).toBeHidden()
    await expect(await guestSees()).toHaveText('İlan bulunamadı')

    const closingRow = rootPanel(page).getByRole('listitem').filter({ hasText: closing })
    await expect(closingRow.getByText('Pasif', { exact: true })).toBeVisible()

    // Aktif süzgecinde yok; Pasif süzgecinde var (kayıt korunur)
    const filter = page.getByRole('navigation', { name: 'Durum süzgeci' })
    await filter.getByRole('link', { name: /^Aktif/ }).click()
    await expect(rootPanel(page).getByRole('link', { name: staying })).toBeVisible()
    await expect(rootPanel(page).getByRole('link', { name: closing })).toHaveCount(0)
    await filter.getByRole('link', { name: /^Pasif/ }).click()
    await expect(rootPanel(page).getByRole('link', { name: closing })).toBeVisible()
    await expect(rootPanel(page).getByRole('link', { name: staying })).toHaveCount(0)

    // Sunucuda kayıt duruyor, pasif; ilan formunda artık seçilemiyor
    expect((await categoryDetail(admin, ids[0])).isActive).toBe(false)
    picker = await pickerChildren()
    await expect(picker.getByRole('button', { name: new RegExp(`^${staying}`) })).toBeVisible()
    await expect(picker.getByRole('button', { name: new RegExp(`^${closing}`) })).toHaveCount(0)
    await ownerCtx.close()

    // Eski ilanın kategori bilgisi korunur
    const draft = (await (await owner.get(`/api/v1/my/listings/${draftId}`)).json()) as { category: { name: string } | null }
    expect(draft.category?.name).toBe(closing)

    // Yeniden aktifleştirince pencere yayındaki ilanın geri geleceğini söyler; ilan misafire yeniden açılır
    await page.goto(`/yonetim/kategoriler?ana=${rootId}`)
    await rootPanel(page).getByRole('button', { name: `${closing} alt kategorisi için işlemler` }).click()
    await page.getByRole('menuitem', { name: 'Aktifleştir' }).click()
    const activate = dialog(page, 'Kategoriyi aktifleştir')
    await expect(activate).toContainText('Yayındaki 1 ilan yeniden herkese görünür.')
    await activate.getByRole('button', { name: 'Aktifleştir', exact: true }).click()
    await expect(activate).toBeHidden()
    await expect(await guestSees()).toHaveText(published.title)
    await guestCtx.close()
  })

  test('üye kategori ekleme isteği gönderemez; kayıt oluşmaz', async ({ api }) => {
    const name = rootName('Yetkisiz')
    const res = await (await api('owner')).post('/api/v1/admin/categories', { data: { name, parentId: null } })
    expect(res.status()).toBe(403)
    // Rol denetimi (başka bir korumanın 403'ü değil)
    expect(((await res.json()) as { code: string }).code).toBe('FORBIDDEN')

    const all = (await (await (await api('admin')).get('/api/v1/admin/categories')).json()) as { items: { name: string }[] }
    expect(all.items.map((c) => c.name)).not.toContain(name)
  })
})
