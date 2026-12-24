import { request, type APIRequestContext, type Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { NO_SESSION, fullName, runData, sessionFile, type Account } from './support/run-data.ts'

/**
 * Yönetim › Kullanıcılar: temel akış tarayıcıda (yönetici gözünden).
 * Her işlemin kendi hesabı var (applicant, applicantReject, member): testler birbirinin durumunu değiştirmez.
 * Sunucu kuralları (eş zamanlı işlem, ADMIN askısı, izinsiz geçişler, CSRF, sızıntı) backend e2e testlerinde.
 */

const REJECT_REASON = 'Üye listesinde bu adla kayıt bulunamadı.'
const SUSPEND_REASON = 'Kurallara aykırı ilan paylaşımı; inceleme süresince askıda.'
const ACTIVATE_NOTE = 'İnceleme tamamlandı, hesap yeniden açıldı.'

interface UserRow {
  id: string
  status: string
}

/** Hesabın sunucudaki hâli (yönetici gözünden): ekrandaki sonucun gerçekten kaydedildiğini doğrulamak için */
async function serverUser(admin: APIRequestContext, a: Account): Promise<UserRow> {
  const res = await admin.get(`/api/v1/admin/users?q=${encodeURIComponent(a.email)}`)
  expect(res.status()).toBe(200)
  const items = ((await res.json()) as { items: (UserRow & { email: string })[] }).items.filter((u) => u.email === a.email)
  expect(items, `${a.email} listede tek kayıt olmalı`).toHaveLength(1)
  return items[0]
}

/** Giriş denemesi (ayrı istemciyle; yöneticinin oturumu etkilenmez): yanıt kodu ve hata kodu */
async function tryLogin(a: Account) {
  const { password } = runData()
  const ctx = await request.newContext({ baseURL: test.info().project.use.baseURL, storageState: NO_SESSION })
  const res = await ctx.post('/api/v1/auth/login', { data: { email: a.email, password } })
  const body = res.ok() ? {} : ((await res.json()) as { code?: string })
  await ctx.dispose()
  return { status: res.status(), code: body.code }
}

/** Listede ara ve hesabın detayını aç (gerçek kullanım: yönetici adı veya e-postayı yazar) */
async function openFromList(page: Page, a: Account, tab: 'Doğrulama bekleyen' | 'Aktif') {
  await page.goto('/yonetim/kullanicilar')
  const list = page.getByRole('region', { name: 'Kullanıcılar listesi' })
  await page.getByRole('navigation', { name: 'Hesap durumu' }).getByRole('link', { name: new RegExp(`^${tab}`) }).click()
  // Yazarken aranır (karar #105)
  await page.getByRole('textbox', { name: 'Ad, soyad veya e-posta ile ara' }).fill(a.email)
  await expect(page).toHaveURL((url) => url.searchParams.get('ara') === a.email)
  const row = list.getByRole('link', { name: new RegExp(fullName(a)) })
  await expect(row).toHaveCount(1)
  await row.click()
  await expect(page.getByRole('heading', { level: 1, name: fullName(a) })).toBeVisible()
}

/** Üst kısım: ad, durum rozeti, işlem düğmeleri, sayılar ve sekmeler (karar #105) */
const header = (page: Page) => page.locator('.dk-top')
const openTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Bölümler' }).getByRole('link', { name: new RegExp(`^${name}`) }).click()
/** Sağdaki "Son işlemler" */
const recent = (page: Page) => page.getByRole('region', { name: 'Son işlemler' })
const decision = (page: Page) => page.getByRole('form', { name: 'Karar' })
const dialog = (page: Page, title: string) => page.getByRole('dialog', { name: title })

test.describe('Yönetim › Kullanıcılar', () => {
  test.use({ storageState: sessionFile('admin') })

  test('bekleyen hesap listede bulunur, onaylanır; kullanıcı giriş yapabilir, işlem geçmişine yazılır', async ({ page, api }) => {
    const { accounts } = runData()
    const applicant = accounts.applicant
    expect(await tryLogin(applicant)).toEqual({ status: 403, code: 'ACCOUNT_PENDING' })

    await openFromList(page, applicant, 'Doğrulama bekleyen')
    await expect(header(page).getByText('Doğrulama bekliyor', { exact: true })).toBeVisible()
    await expect(recent(page)).toHaveCount(0)

    // Karar sağ bölmede; seçmeden gönderilemez, onayda gerekçe sorulmaz
    await expect(decision(page).getByRole('button', { name: 'Kararı ver' })).toBeDisabled()
    await decision(page).getByRole('radio', { name: /^Kaydı onayla/ }).check()
    await expect(decision(page)).toContainText('e-postanın sahibi olduğundan eminseniz')
    await expect(decision(page).getByRole('textbox')).toHaveCount(0)
    await decision(page).getByRole('button', { name: 'Kaydı onayla' }).click()
    await expect(decision(page)).toHaveCount(0)

    // Ekran güncel duruma geçer: rozet Aktif, artık karar yok; askıya alınabilir, ekibe alınabilir (karar #94)
    await expect(header(page).getByText('Aktif', { exact: true })).toBeVisible()
    await expect(header(page).getByRole('button')).toHaveText(['Askıya al', 'Ekibe al'])
    await expect(recent(page).getByRole('listitem')).toHaveCount(1)
    await expect(recent(page).getByRole('listitem')).toContainText('Kaydı onayladı')
    await expect(recent(page).getByRole('listitem')).toContainText(fullName(accounts.admin))

    expect((await serverUser(await api('admin'), applicant)).status).toBe('ACTIVE')
    expect((await tryLogin(applicant)).status).toBe(200)

    // "Kullanıcılar"a dönünce aynı sekme ve arama açılır; onaylanan hesap artık bekleyenlerde yok
    await page.getByRole('navigation', { name: 'Konum' }).getByRole('link', { name: 'Kullanıcılar' }).click()
    await expect(page).toHaveURL(/ara=/)
    await expect(page.getByText('Sonuç bulunamadı')).toBeVisible()
  })

  test('bekleyen hesap gerekçeyle reddedilir; gerekçe zorunlu, detayda ve işlem geçmişinde görünür', async ({ page, api }) => {
    const { accounts } = runData()
    const applicant = accounts.applicantReject

    await openFromList(page, applicant, 'Doğrulama bekleyen')
    await decision(page).getByRole('radio', { name: /^Kaydı reddet/ }).check()
    const reason = decision(page).getByRole('textbox', { name: 'Gerekçe' })
    const reject = decision(page).getByRole('button', { name: 'Kaydı reddet' })

    // Gerekçesiz gönderilemez: hata kutunun altında, istek gitmez
    const sent: string[] = []
    page.on('request', (req) => req.url().includes('/reject') && sent.push(req.method()))
    await reject.click()
    await expect(reason).toHaveAttribute('aria-invalid', 'true')
    await expect(reason).toHaveAccessibleDescription(/En az 5 karakter yazın/)
    expect(sent).toEqual([])

    await reason.fill(REJECT_REASON)
    await reject.click()
    await expect(decision(page)).toHaveCount(0)

    await expect(header(page).getByText('Reddedildi', { exact: true })).toBeVisible()
    await expect(header(page).getByRole('button')).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Ret gerekçesi' })).toContainText(REJECT_REASON)
    // Geçmiş sekmesi: ne, neden, kim
    await openTab(page, 'Geçmiş')
    const entry = page.getByRole('region', { name: 'Kişi' }).getByRole('listitem')
    await expect(entry).toHaveCount(1)
    await expect(entry).toContainText('Kaydı reddetti')
    await expect(entry).toContainText(REJECT_REASON)
    await expect(entry).toContainText(fullName(accounts.admin))

    const { id, status } = await serverUser(await api('admin'), applicant)
    expect(status).toBe('REJECTED')
    expect(await tryLogin(applicant)).toEqual({ status: 403, code: 'ACCOUNT_REJECTED' })

    // Genel işlem geçmişinde de: kim, hangi hesaba, ne yaptı, gerekçe
    await page.getByRole('link', { name: 'İşlem geçmişinde aç' }).click()
    await expect(page).toHaveURL(`/yonetim/islem-gecmisi?hedef=${id}`)
    const records = page.getByRole('region', { name: 'İşlem geçmişi listesi' })
    // Günlere bölünmüş tablo: Saat | İşlem | Konu (ne değişti) | Yapan; seçilen satırın gerekçesi sağda
    const row = records.getByRole('row').filter({ has: page.getByRole('link', { name: fullName(applicant) }) })
    await expect(row).toHaveCount(1)
    const cells = row.getByRole('cell')
    await expect(cells.nth(0)).toHaveText(/^\d{2}:\d{2}$/)
    await expect(cells.nth(1)).toContainText('Kaydı reddetti')
    await expect(cells.nth(2)).toContainText(fullName(applicant))
    await expect(cells.nth(2)).toContainText('Doğrulama bekliyor → Reddedildi')
    await expect(cells.nth(3)).toContainText(fullName(accounts.admin))
    await expect(page.getByRole('complementary', { name: 'Seçili kayıt' })).toContainText(REJECT_REASON)
    await expect(records.locator('th[scope=colgroup]').first()).toHaveText(/^Bugün, /)
  })

  test('aktif hesap askıya alınınca açık oturumu kapanır; etkinleştirilince yeniden girer', async ({ page, browser, baseURL, api }) => {
    const { accounts, password } = runData()
    const member = accounts.member

    // Kullanıcı kendi tarayıcısında oturum açmış, İlanlarım'da
    const memberCtx = await browser.newContext({ baseURL, storageState: NO_SESSION })
    const memberPage = await memberCtx.newPage()
    expect((await memberCtx.request.post('/api/v1/auth/login', { data: { email: member.email, password } })).status()).toBe(200)
    await memberPage.goto('/ilanlarim')
    await expect(memberPage.getByRole('heading', { name: 'İlanlarım', level: 1 })).toBeVisible()

    await test.step('yönetici gerekçeyle askıya alır', async () => {
      await openFromList(page, member, 'Aktif')
      await header(page).getByRole('button', { name: 'Askıya al' }).click()
      const suspend = dialog(page, 'Hesabı askıya al')
      await expect(suspend).toContainText('Açık oturumları hemen kapanır')
      // Hazır gerekçe kutuyu doldurur, yönetici değiştirebilir
      await suspend.getByRole('button', { name: 'Sahte ilan' }).click()
      await expect(suspend.getByRole('textbox', { name: 'Gerekçe' })).toHaveValue('Sahte veya yanıltıcı ilan.')
      await suspend.getByRole('textbox', { name: 'Gerekçe' }).fill(SUSPEND_REASON)
      await suspend.getByRole('button', { name: 'Askıya al', exact: true }).click()
      // Karar #93: hassas işlem şifre doğrulaması ister (bu oturumda 15 dakika); doğrulanınca işlem kendiliğinden sürer
      const reauth = dialog(page, 'Şifrenizi doğrulayın')
      // Vazgeçilirse işlem yapılmaz ve hata gösterilmez: askı penceresi olduğu gibi kalır
      await reauth.getByRole('button', { name: 'Vazgeç' }).click()
      await expect(reauth).toBeHidden()
      await expect(suspend).toBeVisible()
      await expect(suspend.getByRole('alert')).toHaveCount(0)
      await suspend.getByRole('button', { name: 'Askıya al', exact: true }).click()
      await reauth.getByLabel('Şifreniz').fill('yanlis-sifre-1')
      await reauth.getByRole('button', { name: 'Doğrula ve devam et' }).click()
      await expect(reauth.getByRole('alert')).toContainText('Şifre yanlış')
      await reauth.getByLabel('Şifreniz').fill(password)
      await reauth.getByRole('button', { name: 'Doğrula ve devam et' }).click()
      await expect(reauth).toBeHidden()
      await expect(suspend).toBeHidden()

      await expect(header(page).getByText('Askıya alındı', { exact: true })).toBeVisible()
      await expect(header(page).getByRole('button')).toHaveText(['Etkinleştir'])
      await expect(page.getByRole('region', { name: 'Askı gerekçesi' })).toContainText(SUSPEND_REASON)
    })

    await test.step('kullanıcının önceden açık oturumu reddedilir: korumalı istek 401, sayfa girişe döner', async () => {
      expect((await memberCtx.request.get('/api/v1/my/listings')).status()).toBe(401)
      await memberPage.reload()
      await expect(memberPage).toHaveURL('/giris')
      expect(await tryLogin(member)).toEqual({ status: 403, code: 'ACCOUNT_SUSPENDED' })
    })

    await test.step('yönetici etkinleştirir (not isteğe bağlı); kullanıcı yeniden giriş yapar', async () => {
      await header(page).getByRole('button', { name: 'Etkinleştir' }).click()
      const activate = dialog(page, 'Hesabı etkinleştir')
      await activate.getByRole('textbox', { name: /Not/ }).fill(ACTIVATE_NOTE)
      await activate.getByRole('button', { name: 'Etkinleştir', exact: true }).click()
      await expect(activate).toBeHidden()

      await expect(header(page).getByText('Aktif', { exact: true })).toBeVisible()
      await expect(page.getByRole('region', { name: 'Askı gerekçesi' })).toHaveCount(0)
      expect((await serverUser(await api('admin'), member)).status).toBe('ACTIVE')
      expect((await tryLogin(member)).status).toBe(200)
    })

    // İşlem geçmişi yeniden eskiye: etkinleştirme (notuyla) üstte, askı (gerekçesiyle) altta
    const entries = recent(page).getByRole('listitem')
    await expect(entries).toHaveCount(2)
    await expect(entries.nth(0)).toContainText('Hesabı etkinleştirdi')
    await expect(entries.nth(0)).toContainText(ACTIVATE_NOTE)
    await expect(entries.nth(1)).toContainText('Hesabı askıya aldı')
    await expect(entries.nth(1)).toContainText(SUSPEND_REASON)
    await memberCtx.close()
  })

  test('güvenlik: açık oturum kapatılır, kişi çıkar; şifre bağlantısı onayla gönderilir ve geçmişe yazılır (karar #105)', async ({
    page,
    browser,
    baseURL,
    api,
  }) => {
    const { accounts, password } = runData()
    const member = accounts.member
    const ctx = await browser.newContext({ baseURL, storageState: NO_SESSION })
    expect((await ctx.request.post('/api/v1/auth/login', { data: { email: member.email, password } })).status()).toBe(200)
    // Hassas işlemler şifre doğrulaması ister; penceresi askı testinde denendi
    expect((await page.request.post('/api/v1/my/account/confirm-password', { data: { password } })).status()).toBe(200)
    const { id } = await serverUser(await api('admin'), member)

    await page.goto(`/yonetim/kullanicilar/${id}?bolum=guvenlik`)
    const area = page.getByRole('region', { name: 'Kişi' })
    await expect(area.getByRole('row').nth(1)).toBeVisible()
    await area.getByRole('button', { name: 'Hepsini kapat' }).click()
    const close = dialog(page, 'Bütün oturumlar kapatılsın mı?')
    await close.getByRole('button', { name: 'Hepsini kapat' }).click()
    await expect(close).toBeHidden()
    await expect(area.getByText('Açık oturum yok')).toBeVisible()
    await expect(area.getByRole('button', { name: 'Hepsini kapat' })).toBeDisabled()
    expect((await ctx.request.get('/api/v1/my/listings')).status()).toBe(401)
    await ctx.close()

    // Bağlantının kendisi yönetime gösterilmez
    const answer = page.waitForResponse((r) => r.url().endsWith('/password-link'))
    await area.getByRole('button', { name: 'Gönder' }).click()
    const send = dialog(page, 'Bağlantı gönderilsin mi?')
    await expect(send).toContainText(member.email)
    await send.getByRole('button', { name: 'Bağlantıyı gönder' }).click()
    expect(await (await answer).text()).not.toContain('yeni-sifre')
    await expect(send).toBeHidden()

    await openTab(page, 'Geçmiş')
    await expect(area.getByRole('listitem').nth(0)).toContainText('Şifre bağlantısı gönderdi')
    await expect(area.getByRole('listitem').nth(1)).toContainText('Oturumunu kapattı')
  })

  test('yönetici kendi hesabında işlem yapamaz: düğme yok, sunucu da reddeder', async ({ page, api }) => {
    const { accounts } = runData()
    const admin = await api('admin')
    const me = await serverUser(admin, accounts.admin)

    await page.goto(`/yonetim/kullanicilar/${me.id}`)
    await expect(page.getByRole('heading', { level: 1, name: fullName(accounts.admin) })).toBeVisible()
    await expect(header(page)).toContainText('Kendi durumunuzu değiştiremezsiniz')
    await expect(header(page).getByRole('button')).toHaveCount(0)

    // Arayüzde gizlemek yetki değildir: doğrudan istek de reddedilir, hesap değişmez (şifresi doğrulanmış oturumla da)
    const { password } = runData()
    expect((await admin.post('/api/v1/my/account/confirm-password', { data: { password } })).status()).toBe(200)
    const res = await admin.post(`/api/v1/admin/users/${me.id}/suspend`, { data: { reason: SUSPEND_REASON } })
    expect(res.status()).toBe(403)
    expect(((await res.json()) as { code: string }).code).toBe('SELF_ACTION')
    expect((await serverUser(admin, accounts.admin)).status).toBe('ACTIVE')
  })

  test('üye onay ve askı isteği gönderemez; hesap durumları değişmez', async ({ api }) => {
    const { accounts } = runData()
    const admin = await api('admin')
    const plainMember = await api('owner')
    const pending = await serverUser(admin, accounts.pending)
    const active = await serverUser(admin, accounts.other)

    // Kod da denetlenir: 403 başka bir korumadan (ör. istek kaynağı, BAD_ORIGIN) gelseydi test yanlış sebeple geçerdi
    for (const res of [
      await plainMember.post(`/api/v1/admin/users/${pending.id}/approve`),
      await plainMember.post(`/api/v1/admin/users/${active.id}/suspend`, { data: { reason: SUSPEND_REASON } }),
    ]) {
      expect(res.status()).toBe(403)
      expect(((await res.json()) as { code: string }).code).toBe('FORBIDDEN')
    }
    expect((await serverUser(admin, accounts.pending)).status).toBe('PENDING')
    expect((await serverUser(admin, accounts.other)).status).toBe('ACTIVE')
  })
})
