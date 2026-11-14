import type { Page } from '@playwright/test'
import { runData, type CategoryKey } from './run-data.ts'

/** İlan formu (İlan Ver, İlan Düzenle) için ortak adımlar. */

/** Kategori seç: önce bu turun ana kategorisi, sonra alt kategori (düğme adında alan etiketleri de yazar). */
export async function pickCategory(page: Page, key: CategoryKey) {
  const { parentName, children } = runData().category
  const section = page.locator('#kategori')
  await section.waitFor() // form yüklendi (önce iskelet görünür)
  // Kategorisi seçili formda tek satırlık özet ve "Değiştir" düğmesi durur
  const change = section.getByRole('button', { name: 'Değiştir' })
  if (await change.isVisible()) await change.click()
  await section.getByRole('button', { name: new RegExp(`^${parentName}`) }).click()
  await section.getByRole('button', { name: new RegExp(`^${children[key].name}`) }).click()
}

/** Fotoğraf seçme kutusu (görünmez; etiketine tıklanınca açılır). Dosya doğrudan verilir. */
export const photoInput = (page: Page) => page.locator('#fotograflar input[type="file"]')

/** Fotoğraf kutucuğu, sırasına göre: 1 = kapak */
export const photoTile = (page: Page, n: number) =>
  page.getByRole('img', { name: new RegExp(`^${n}\\. fotoğraf${n === 1 ? ' \\(kapak\\)' : ''}`) })

/** Formun ana düğmeleri masaüstünde sağdaki "Hazırlık durumu" kartında */
export const sidePanel = (page: Page) => page.locator('aside')
