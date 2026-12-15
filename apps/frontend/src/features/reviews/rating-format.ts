/** "4,6" (bir ondalık, Türkçe) */
export const formatRating = (n: number) => n.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** "5 üzerinden 4,6 yıldız" (ekran okuyucu: yıldızlar yalnız görseldir) */
export const ratingLabel = (n: number) => `5 üzerinden ${formatRating(n)} yıldız`
