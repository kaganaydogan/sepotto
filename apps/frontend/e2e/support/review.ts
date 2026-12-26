import type { Locator } from '@playwright/test'

/** Değerlendirme penceresinde yıldız seç. Pencere büyüyerek açılır: hareket bitmeden basılan tıklama yavaş makinede yıldızı ıskalar. */
export async function pickStar(dialog: Locator, name: string) {
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await dialog.getByRole('radio', { name }).check({ force: true })
}
