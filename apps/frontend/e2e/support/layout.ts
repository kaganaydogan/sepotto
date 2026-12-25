import { expect, type Page } from '@playwright/test'

/** Tekerlekle sona (ya da başa) kadar kaydırır. Tek büyük hareket yetmez: Firefox bir tekerlek hareketini en çok bir ekran sayar */
export async function wheelFar(page: Page, direction: 1 | -1) {
  for (let i = 0; i < 60; i++) await page.mouse.wheel(0, direction * 2000)
}

/**
 * Yatay taşma denetimi (telefon). İki şeye bakılır:
 *  1. Sayfanın kendisi yana kaymıyor (belgenin genişliği ekran genişliğini aşmıyor).
 *  2. Ekranın dışına çıkan görünür öğe yok. Yalnız 1. madde yetmez: taşan içerik bir kapsayıcı tarafından sessizce
 *     kırpılırsa sayfa kaymaz ama kullanıcı içeriği göremez.
 * Kasıtlı olarak kayan alanlar (sekme şeridi gibi `overflow-x: auto`) ve süs öğeleri (`aria-hidden`) sayılmaz.
 * Başarısızlıkta taşan öğeler etiket, sınıf ve metniyle yazılır: neyin taştığı doğrudan görülsün. Denetim "yumuşak"tır
 * (expect.soft): test ilk taşan sayfada durmaz, bütün sayfaları gezer ve sonunda hepsini birlikte raporlar.
 */
export async function expectNoHorizontalOverflow(page: Page, where: string) {
  const result = await page.evaluate(async () => {
    // Ana sayfa vitrini kayarken fotoğraf kısa süre ekran dışındadır (karar #67): yerine oturunca, aynı anda ölçülür
    const hero = document.querySelector('.home-hero-photos')
    const moving = () => hero && (!hero.querySelector('[data-state="on"]') || hero.getAnimations({ subtree: true }).length > 0)
    for (let i = 0; i < 300 && moving(); i++) await new Promise(requestAnimationFrame)
    // Logonun açılış hareketi (karar #85): parçalar köşelerden gelirken bir an ekranın birkaç piksel dışındadır. Hareket sürerken
    // (ya da sayfa sakinleşmesini beklerken) logonun parçaları sayılmaz; yerine oturmuş logo her zamanki gibi ölçülür.
    const logoMoving = (l: Element) =>
      l.hasAttribute('data-hold') ||
      // Sürekli süzülme (boş sepet çizimi) hareket sayılmaz: yalnız biten açılış hareketi
      l.getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity)
    const vw = document.documentElement.clientWidth
    const offenders: string[] = []
    const scrollsSideways = (el: Element) => {
      const x = getComputedStyle(el).overflowX
      return x === 'auto' || x === 'scroll'
    }
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      if (r.right <= vw + 1 && r.left >= -1) continue
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || style.display === 'contents') continue
      if (el.closest('[aria-hidden="true"]')) continue
      const logo = el.closest('.brand-logo')
      if (logo && logoMoving(logo)) continue
      let parent = el.parentElement
      let insideScroller = false
      while (parent && parent !== document.body) {
        if (scrollsSideways(parent)) insideScroller = true
        parent = parent.parentElement
      }
      if (insideScroller) continue
      const cls = typeof el.className === 'string' ? el.className.split(' ').slice(0, 4).join('.') : ''
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)
      offenders.push(`<${el.tagName.toLowerCase()} .${cls}> sol ${Math.round(r.left)} sağ ${Math.round(r.right)} "${text}"`)
    }
    return { vw, docWidth: document.documentElement.scrollWidth, offenders: offenders.slice(0, 8) }
  })
  expect.soft(result.docWidth, `${where}: sayfa yana kayıyor (genişlik ${result.docWidth} > ekran ${result.vw})`).toBeLessThanOrEqual(
    result.vw,
  )
  expect.soft(result.offenders, `${where}: ekran dışına taşan öğeler`).toEqual([])
}

/**
 * Ortadan bölünmüş kelime denetimi: dar bir kutuda "Elektronik" → "Elektroni / k" gibi. Taşma denetimi bunu yakalamaz
 * (yazı kutuya sığmıştır). E-posta, adres gibi boşluksuz uzun metinler (25+ harf) ve bilerek kısaltılanlar sayılmaz.
 */
export async function expectNoBrokenWords(page: Page, where: string) {
  const broken = await page.evaluate(() => {
    const found: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement
      if (!parent || parent.closest('script,style,svg,[aria-hidden="true"],.sr-only')) continue
      const style = getComputedStyle(parent)
      if (style.visibility === 'hidden' || style.display === 'none') continue
      for (const match of (node.textContent ?? '').matchAll(/[\p{L}\p{N}]{2,24}/gu)) {
        const range = document.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top)))
        if (tops.size > 1) found.push(match[0])
      }
    }
    return [...new Set(found)].slice(0, 8)
  })
  expect.soft(broken, `${where}: ortadan bölünen kelimeler`).toEqual([])
}
