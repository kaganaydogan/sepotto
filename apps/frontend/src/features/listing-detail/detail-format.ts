/** İlan Detay'ın düz yardımcıları (bileşen dosyası yalnız bileşen dışa aktarır: hızlı yenileme bozulmasın) */

/**
 * Stok yazısı (karar #74): 5 ve üstü "Stokta", 2–4 "Son N adet", 1 "Son 1 adet", 0 "Tükendi". Alıcıyı sıkıştıran
 * baskı ("acele edin") yazılmaz; az kalan stok yalnız sakin bir uyarı rengiyle söylenir.
 */
export function stockStatus(stock: number): { tone: 'ok' | 'low' | 'out'; label: string } {
  if (stock <= 0) return { tone: 'out', label: 'Tükendi' }
  if (stock < 5) return { tone: 'low', label: `Son ${stock} adet` }
  return { tone: 'ok', label: 'Stokta' }
}

/** Satın alma alanının "ne zaman, nerede" altyazısı için uzun tarih: "28 Kasım 2026" */
export const longDate = (iso: string) =>
  new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' }).format(new Date(iso))

