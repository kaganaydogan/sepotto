import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test as base, expect, request, type APIRequestContext, type APIResponse } from '@playwright/test'
import type { MyListing } from '@sepotto/shared'
import { photoFile, runData, sessionFile, type CategoryKey, type Who } from './run-data.ts'

/**
 * Testlerin ortak parçaları:
 *  - `api(who)`: o rolün oturumuyla API istemcisi (deneme verisini arayüze girmeden, gerçek uçlardan kurmak için)
 *  - `createListing(...)`: ilanı istenen duruma getirir (taslak → foto → onaya gönder → moderatör kararı)
 *  - Her testte otomatik: API'den 5xx veya 429 dönerse test başarısız olur (arayüz hatayı yutsa bile görülsün)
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

  expectedApiErrors: [[], { option: true }],
  apiErrorGuard: [
    async ({ page, expectedApiErrors }, provide) => {
      // Veritabanındaki deneme ilanlarının fotoğrafları istenmez: kaç deneme ilanı olursa olsun tur, fotoğraf istek
      // sınırına (karar #51) takılmasın. `page.route` değil CDP: tarayıcının önbelleği açık kalır.
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.setBlockedURLs', { urls: runData().otherPhotos.map((id) => `*/listing-photos/${id}/*`) })
      const problems: string[] = []
      page.on('response', (res) => {
        const expected = expectedApiErrors.includes(new URL(res.url()).pathname)
        if (res.url().includes('/api/') && !expected && (res.status() >= 500 || res.status() === 429)) {
          problems.push(`${res.status()} ${res.request().method()} ${new URL(res.url()).pathname}`)
        }
      })
      await provide()
      expect(problems, 'Test sırasında sunucu hatası veya istek sınırı yanıtı geldi').toEqual([])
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
