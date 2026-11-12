import {
  BabyIcon,
  BookOpenIcon,
  Building2Icon,
  CarIcon,
  ShapesIcon,
  SofaIcon,
  SmartphoneIcon,
  TagIcon,
  type LucideIcon,
} from 'lucide-react'

/**
 * Ana kategori adına göre simge. Yönetici yeni bir kategori eklerse eşleşme bulunamaz
 * ve genel etiket simgesi (TagIcon) gösterilir; bu bir hata değildir.
 * Karşılaştırma Türkçe küçük harfle yapılır ("VASITA" = "vasıta").
 */
const ICONS: [keyword: string, icon: LucideIcon][] = [
  ['vasıta', CarIcon],
  ['araç', CarIcon],
  ['elektronik', SmartphoneIcon],
  ['ev', SofaIcon],
  ['emlak', Building2Icon],
  ['kitap', BookOpenIcon],
  ['bebek', BabyIcon],
  ['diğer', ShapesIcon],
]

export function categoryIcon(name: string): LucideIcon {
  const n = name.toLocaleLowerCase('tr')
  return ICONS.find(([k]) => n.includes(k))?.[1] ?? TagIcon
}
