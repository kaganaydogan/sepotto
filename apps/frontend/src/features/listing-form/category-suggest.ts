import { foldForSearch, type CategoryOption } from '@sepotto/shared'

/**
 * İlan Ver'in kategori araması: kullanıcı ürünün adını yazar, uygun alt kategoriler önerilir. Tarayıcıda çalışır,
 * sunucuya istek atmaz. Kategoriler yönetimden değişebildiği için öneri iki kaynaktan gelir:
 *   1. Kategori adının kendisi ("tablet" → Tablet, "elektronik" → Elektronik'in alt kategorileri)
 *   2. Bilinen alt kategoriler için ürün adları ("iphone" → Telefon). Yeni açılan kategori yalnız adıyla bulunur.
 * Karşılaştırma arama ile aynı harf katlamasıyla yapılır (foldForSearch: "ı" = "i", Türkçe küçük harf).
 */
const KEYWORDS: Record<string, string[]> = {
  telefon: ['iphone', 'samsung', 'galaxy', 'xiaomi', 'redmi', 'huawei', 'oppo', 'cep telefonu', 'akilli telefon'],
  bilgisayar: ['macbook', 'laptop', 'notebook', 'dizustu', 'masaustu', 'monitor', 'lenovo', 'asus', 'msi', 'klavye', 'mouse'],
  tablet: ['ipad'],
  'kulaklik ve ses': ['airpods', 'kulaklik', 'hoparlor', 'jbl', 'soundbar'],
  'akilli saat': ['apple watch', 'saat', 'watch'],
  mobilya: ['koltuk', 'kanepe', 'masa', 'sandalye', 'dolap', 'yatak', 'sehpa', 'kitaplik', 'gardirop', 'berjer'],
  'beyaz esya': ['buzdolabi', 'camasir', 'bulasik', 'firin', 'kurutma', 'arcelik', 'bosch', 'beko'],
  'ev dekorasyonu': ['hali', 'lamba', 'ayna', 'perde', 'tablo', 'vazo', 'avize'],
  'kadin giyim': ['elbise', 'etek', 'bluz', 'kadin', 'mont', 'ceket', 'kazak'],
  'erkek giyim': ['gomlek', 'erkek', 'takim elbise', 'mont', 'ceket', 'pantolon', 'tisort'],
  ayakkabi: ['sneaker', 'bot', 'cizme', 'terlik', 'nike', 'adidas'],
  'canta ve aksesuar': ['canta', 'cuzdan', 'kemer', 'gozluk'],
  bisiklet: ['kask', 'scooter'],
  'spor ekipmani': ['dambil', 'kosu bandi', 'yoga', 'fitness', 'kondisyon'],
  kamp: ['cadir', 'uyku tulumu', 'termos', 'kamp sandalyesi'],
  kitap: ['roman', 'ansiklopedi', 'dergi'],
  'bebek ve cocuk': ['bebek', 'puset', 'oyuncak', 'mama sandalyesi', 'cocuk', 'oto koltugu'],
}

/** Anahtar kelimeleri şapkasız yazdık; kullanıcının yazdığı da şapkasız karşılaştırılır ("çadır" = "cadir"). */
const plain = (text: string) =>
  foldForSearch(text)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .trim()

export interface CategorySuggestion {
  rootName: string
  childId: string
  childName: string
}

/** En uygun en fazla `limit` alt kategori. En az 2 harf yazılmadıysa boş liste. */
export function suggestCategories(categories: readonly CategoryOption[], query: string, limit = 5): CategorySuggestion[] {
  const q = plain(query)
  if (q.length < 2) return []
  const words = q.split(/\s+/)
  const scored: (CategorySuggestion & { score: number })[] = []
  for (const root of categories) {
    const rootName = plain(root.name)
    for (const child of root.children) {
      const name = plain(child.name)
      let score = 0
      if (name.includes(q) || q.includes(name)) score = 3
      else if (rootName.includes(q)) score = 1
      for (const k of KEYWORDS[name] ?? []) {
        // "iphone 13 128 gb": kelimelerden biri anahtarla başlıyorsa da eşleşir
        if (q.includes(k) || words.some((w) => w.length >= 3 && k.startsWith(w))) score = Math.max(score, 2)
      }
      if (score > 0) scored.push({ rootName: root.name, childId: child.id, childName: child.name, score })
    }
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score: _score, ...s }) => s)
}
