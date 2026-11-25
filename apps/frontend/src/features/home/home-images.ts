import araba from './images/kategori-araba.webp'
import bebek from './images/kategori-bebek.webp'
import bina from './images/kategori-bina.webp'
import bisiklet from './images/kategori-bisiklet.webp'
import giyim from './images/kategori-giyim.webp'
import kitap from './images/kategori-kitap.webp'
import koltuk from './images/kategori-koltuk.webp'
import tel from './images/kategori-tel.webp'
import cocuk from './images/derleme-bebek.webp'
import ev from './images/derleme-berjer.webp'
import kitaplar from './images/derleme-kitaplar.webp'
import calisma from './images/derleme-ofis.webp'
import yatak from './images/derleme-yatak.webp'

/* Ana sayfanın fotoğrafları (Unsplash Lisansı: ücretsiz, kaynak göstermek zorunlu değil). */

export const collectionPhotos = { ev, calisma, kitap: kitaplar, cocuk, yatak }

/** Ana kategori adına göre fotoğraf (Türkçe küçük harfle). Eşleşme yoksa kategori simgesi gösterilir; hata değildir. */
const CATEGORY_PHOTOS: [keyword: string, photo: string][] = [
  ['vasıta', araba],
  ['elektronik', tel],
  ['emlak', bina],
  ['moda', giyim],
  ['giyim', giyim],
  ['spor', bisiklet],
  ['çocuk', bebek],
  ['bebek', bebek],
  ['ev ve', koltuk],
  ['kitap', kitap],
  ['diğer', kitap],
]

export function categoryPhoto(name: string): string | undefined {
  const n = name.toLocaleLowerCase('tr')
  return CATEGORY_PHOTOS.find(([k]) => n.includes(k))?.[1]
}
