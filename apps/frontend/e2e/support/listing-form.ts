import type { Page } from '@playwright/test'
import { runData, type CategoryKey } from './run-data.ts'

/**
 * İlan formu (İlan Ver, İlan Düzenle) için ortak adımlar. Yeni tasarım: üç adım
 * (1 Kategori, 2 İlan detayları, 3 Önizleme ve onay); düğmeler ekranın altındaki çubukta (`actionBar`).
 */

/**
 * Kategori seç ve 2. adıma geç: önce bu turun ana kategorisi, sonra alt kategori, sonra "Devam et".
 * 2. adımdaysa (kategorisi seçili kayıtlı ilan) önce özet satırındaki "Değiştir" ile 1. adıma dönülür.
 */
export async function pickCategory(page: Page, key: CategoryKey) {
  const { parentName, children } = runData().category
  const section = page.locator('#kategori')
  const change = page.locator('#kategori-ozet').getByRole('button', { name: 'Değiştir' })
  await section.or(change).first().waitFor() // form yüklendi (önce iskelet görünür)
  if (await change.isVisible()) await change.click()
  await section.getByRole('group', { name: 'Ana kategori' }).getByRole('button', { name: new RegExp(`^${parentName}`) }).click()
  await section.getByRole('button', { name: new RegExp(`^${children[key].name}`) }).click()
  await actionBar(page).getByRole('button', { name: 'Devam et' }).click()
  await page.locator('#fotograflar').waitFor()
}

/** Fotoğraf seçme kutusu (görünmez; etiketine tıklanınca açılır). Dosya doğrudan verilir. */
export const photoInput = (page: Page) => page.locator('#fotograflar input[type="file"]')

/** Fotoğraf kutucuğu, sırasına göre: 1 = kapak */
export const photoTile = (page: Page, n: number) =>
  page.getByRole('img', { name: new RegExp(`^${n}\\. fotoğraf${n === 1 ? ' \\(kapak\\)' : ''}`) })

/** Formun alt çubuğu: Devam et / Taslak kaydet / Önizle / Düzenle / Onaya gönder ve kayıt durumu */
export const actionBar = (page: Page) => page.getByRole('region', { name: 'İlan işlemleri' })
