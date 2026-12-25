import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test as base, expect, request, type APIRequestContext, type APIResponse, type Page } from '@playwright/test'
import type { MyListing } from '@sepotto/shared'
import { NO_SESSION, photoFile, runData, sessionFile, type CategoryKey, type Who } from './run-data.ts'

/**
 * Testlerin ortak parçaları:
 *  - `api(who)`: o rolün oturumuyla API istemcisi (deneme verisini arayüze girmeden, gerçek uçlardan kurmak için)
 *  - `createListing(...)`: ilanı istenen duruma getirir (taslak → foto → onaya gönder → moderatör kararı)
 *  - `openPage(who?)`: aynı testte ikinci bir kişi, kendi tarayıcısıyla (rol verilmezse oturumsuz)
 *  - Her testte otomatik: API'den 5xx veya 429 dönerse ya da sayfa içerik kuralını (CSP, security-headers.ts) ihlal ederse test
 *    başarısız olur (arayüz hatayı yutsa bile görülsün)
 */

export type ListingTarget = 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'REJECTED' | 'REMOVED' | 'INACTIVE'

export interface CreatedListing {
  id: string
  number: number
  title: string
}

export const REJECT_REASON = 'Fotoğraf ürünün kendisini göstermiyor; lütfen gerçek fotoğraf ekleyin.'
export const REMOVE_REASON = 'Yasaklı ürün olduğu için satışa çıkarılamaz.'

/** Başlıkları testler arasında ayırmak için kısa ek (ör. "Ahşap kitaplık 3f9a") */
export const uniq = () => randomUUID().slice(0, 4)

interface Fixtures {
  api: (who: Who) => Promise<APIRequestContext>
  createListing: (opts: {
    title: string
    to?: ListingTarget
    owner?: Who
    price?: number
    /** Ürün bilgisi (karar #69). Varsayılan: İkinci el, İstanbul, markasız, 1 adet */
    condition?: 'NEW' | 'USED'
    city?: string
    brand?: string
    stock?: number
    /** Kargo, fatura, garanti (karar #81). Varsayılan: ücretsiz kargo, fatura ve garanti belirtilmemiş */
    shippingFee?: number
    hasInvoice?: boolean
    warranty?: 'NONE' | 'ACTIVE' | 'EXPIRED'
    /** Varsayılan: özel alanı olmayan "Kitap" */
    category?: CategoryKey
    /** Testin kendi kurduğu bir alt kategori (`category` yerine) */
    categoryId?: string
    attributes?: Record<string, string | number | boolean>
    /** Fotoğraf sayısı (taslak dışında en az 1); ikincisi farklı renkte */
    photos?: 1 | 2
  }) => Promise<CreatedListing>
  /** İlanın sunucudaki hâli (sahibinin gözünden): ekranda görünenin gerçekten kaydedildiğini doğrulamak için */
  myListing: (id: string, who?: Who) => Promise<MyListing>
  /**
   * Ayrı bir kişinin tarayıcısı: kendi çerezleriyle yeni sayfa, testin oturumunu devralmaz. `who` verilmezse oturumsuz (misafir ya da
   * formdan kayıt olacak kişi). Bekçi bu sayfada da çalışır; test bitince kapanır.
   */
  openPage: (who?: Who) => Promise<Page>
  /**
   * Testin `page.route` ile BİLEREK ürettiği 5xx yanıtların API yolları (ör. `['/api/v1/listings']`): bekçi bunları hata
   * saymaz. Yalnız sahte yanıtla hata ekranını deneyen testte `test.use({ expectedApiErrors: [...] })`.
   */
  expectedApiErrors: string[]
  apiErrorGuard: void
}

// Fixture'ın ikinci parametresi Playwright belgelerinde `use` diye geçer; burada `provide` denir, çünkü lint'in
// React kuralı (rules-of-hooks) `use(...)` çağrısını hook sanıp hata verir. Adın Playwright için önemi yoktur.
export const test = base.extend<Fixtures>({
  api: async ({ baseURL }, provide) => {
    const contexts = new Map<Who, APIRequestContext>()
    await provide(async (who) => {
      let ctx = contexts.get(who)
      if (!ctx) {
        ctx = await request.newContext({ baseURL, storageState: sessionFile(who) })
        contexts.set(who, ctx)
      }
      return ctx
    })
    for (const ctx of contexts.values()) await ctx.dispose()
  },

  createListing: async ({ api }, provide) => {
    await provide(async (opts) => {
      const { title, to = 'PUBLISHED', owner = 'owner', price = 450, category = 'kitap', attributes = {}, photos = 1 } = opts
      const { condition = 'USED', city = 'İstanbul', brand = null, stock = 1 } = opts
      const me = await api(owner)
      const created = await ok(
        await me.post('/api/v1/my/listings', {
          data: {
            createKey: randomUUID(),
            categoryId: opts.categoryId ?? runData().category.children[category].id,
            title,
            description: 'Az kullanıldı, temiz durumda. Elden teslim edilebilir.',
            price,
            condition,
            city,
            brand,
            stock,
            attributes,
            shippingPayer: opts.shippingFee === undefined ? 'SELLER' : 'BUYER',
            shippingFee: opts.shippingFee ?? null,
            hasInvoice: opts.hasInvoice ?? null,
            warranty: opts.warranty ?? null,
          },
        }),
        'ilan oluştur',
      )
      const listing = { id: created.id as string, number: created.number as number, title }
      if (to === 'DRAFT') return listing

      for (const name of ['foto.jpg', 'foto-2.jpg'].slice(0, photos) as ('foto.jpg' | 'foto-2.jpg')[]) {
        await ok(
          await me.post(`/api/v1/my/listings/${listing.id}/photos`, {
            multipart: { photo: { name, mimeType: 'image/jpeg', buffer: readFileSync(photoFile(name)) } },
          }),
          'fotoğraf yükle',
        )
      }
      await ok(await me.post(`/api/v1/my/listings/${listing.id}/submit`), 'onaya gönder')
      if (to === 'PENDING_REVIEW') return listing

      const mod = await api('moderator')
      const detail = await ok(await mod.get(`/api/v1/admin/listings/${listing.id}`), 'moderatör: ilanı aç')
      const version = detail.updatedAt as string
      const decide = async (action: 'approve' | 'reject' | 'remove', reason?: string) =>
        ok(await mod.post(`/api/v1/admin/listings/${listing.id}/${action}`, { data: { version, reason } }), action)
      if (to === 'REJECTED') await decide('reject', REJECT_REASON)
      else if (to === 'REMOVED') await decide('remove', REMOVE_REASON)
      else await decide('approve')
      // Pasif: yayına girdikten sonra sahibi pasife alır (gerçek akıştaki gibi)
      if (to === 'INACTIVE') await ok(await me.post(`/api/v1/my/listings/${listing.id}/deactivate`), 'pasife al')
      return listing
    })
  },

  myListing: async ({ api }, provide) => {
    await provide(async (id, who = 'owner') => {
      const res = await (await api(who)).get(`/api/v1/my/listings/${id}`)
      return (await ok(res, 'ilanı oku')) as unknown as MyListing
    })
  },

  openPage: async ({ browser, baseURL, expectedApiErrors }, provide) => {
    const opened: { page: Page; problems: string[] }[] = []
    await provide(async (who) => {
      const context = await browser.newContext({ baseURL, storageState: who ? sessionFile(who) : NO_SESSION })
      const page = await context.newPage()
      opened.push({ page, problems: await watchApi(page, expectedApiErrors) })
      return page
    })
    for (const { page } of opened) await page.context().close()
    expect(opened.flatMap((o) => o.problems), API_PROBLEM).toEqual([])
  },

  expectedApiErrors: [[], { option: true }],
  apiErrorGuard: [
    async ({ page, expectedApiErrors }, provide) => {
      const problems = await watchApi(page, expectedApiErrors)
      await provide()
      expect(problems, API_PROBLEM).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

/** Yanıt başarılı değilse ne yapılırken neyin döndüğünü yazarak durur (test kurulumundaki hata kolay bulunsun). */
async function ok(res: APIResponse, what: string): Promise<Record<string, unknown>> {
  if (!res.ok()) throw new Error(`Test verisi kurulamadı (${what}): ${res.status()} ${await res.text()}`)
  return res.status() === 204 ? {} : ((await res.json()) as Record<string, unknown>)
}

const API_PROBLEM = 'Test sırasında sunucu hatası, istek sınırı yanıtı ya da içerik kuralı ihlali oldu'

/** Sayfayı izler: 5xx ve 429 yanıtlar ile tarayıcının engellediği içerik dizide birikir (test sonunda boş olmalı) */
async function watchApi(page: Page, expected: string[]): Promise<string[]> {
  // Veritabanındaki deneme ilanlarının fotoğrafları istenmez: kaç deneme ilanı olursa olsun tur, fotoğraf istek
  // sınırına (karar #51) takılmasın. `page.route` değil CDP: tarayıcının önbelleği açık kalır. CDP yalnız Chrome'da vardır;
  // Firefox ve WebKit turunda aynı işi `route` yapar.
  const { otherPhotos } = runData()
  if (page.context().browser()?.browserType().name() === 'chromium') {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.setBlockedURLs', { urls: otherPhotos.map((id) => `*/listing-photos/${id}/*`) })
  } else if (otherPhotos.length > 0) {
    const blocked = new Set(otherPhotos)
    await page.route(
      (url) => blocked.has(/\/listing-photos\/([^/]+)\//.exec(url.pathname)?.[1] ?? ''),
      (route) => route.abort(),
    )
  }
  const problems: string[] = []
  // İhlali tarayıcı konsola yazar (çerçevelerinki de gelir): yeni eklenen bir özellik kurala takılırsa burada görünür
  page.on('console', (m) => {
    // Playwright iz tutarken fotoğraf önizlemesini (blob:) kendisi yeniden ister; o istek kaynak dosyasız gelir. Sitenin kodundan gelen ihlalin dosyası bellidir.
    if (/^Connecting to 'blob:/.test(m.text()) && !m.location().url) return
    if (m.type() === 'error' && /Content.Security.Policy/i.test(m.text())) problems.push(`İçerik kuralı: ${m.text().slice(0, 300)}`)
  })
  page.on('response', (res) => {
    const { pathname } = new URL(res.url())
    if (res.url().includes('/api/') && !expected.includes(pathname) && (res.status() >= 500 || res.status() === 429)) {
      problems.push(`${res.status()} ${res.request().method()} ${pathname}`)
    }
  })
  return problems
}
