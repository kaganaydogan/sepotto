import type { AdminCategoryField } from '@sepotto/shared'

/** Pasife alma / aktifleştirme onayı için kategori bilgisi. */
interface StatusTarget {
  name: string
  isActive: boolean
  /** null → ana kategori */
  parentId: string | null
  parentActive: boolean
  listingCount: number
  /** Bunlardan yayındakiler: pasife alınınca herkese kapanır (karar #69) */
  publishedCount: number
  /** Ana kategoride alt kategori sayısı */
  childCount: number
}

export interface ConfirmCopy {
  title: string
  /** Kime yapılıyor */
  subject: string
  /** İşlemin sonuçları */
  effects: string[]
  /** Dikkat çekilecek not (sarı) */
  warning?: string
  confirm: string
  done: string
  destructive?: boolean
}

/** Karar #32 ve #69'un ekrandaki karşılığı: işlemin sonuçları. */
export function categoryStatusCopy(c: StatusTarget): ConfirmCopy {
  const isRoot = c.parentId === null
  // Ana kategorisi zaten pasifse ilanlar şu an da kapalıdır: "görünmez olur" demek yanıltır
  const visibilityChanges = c.publishedCount > 0 && (isRoot || c.parentActive)
  if (c.isActive) {
    return {
      title: isRoot ? 'Ana kategoriyi pasife al' : 'Kategoriyi pasife al',
      subject: c.name,
      effects: [
        isRoot && c.childCount > 0 ? `Yeni ilanda ${c.childCount} alt kategorisiyle birlikte seçilemez` : 'Yeni ilanda seçilemez',
        ...(visibilityChanges ? [`Yayındaki ${c.publishedCount} ilan, aktifleşene kadar sitede görünmez`] : []),
        ...(c.listingCount > 0 ? ['Onay bekleyen ilanlar onaylanamaz'] : []),
      ],
      confirm: 'Pasife al',
      done: `${c.name} pasife alındı`,
      destructive: true,
    }
  }
  return {
    title: isRoot ? 'Ana kategoriyi aktifleştir' : 'Kategoriyi aktifleştir',
    subject: c.name,
    effects: [
      isRoot ? 'Aktif alt kategorileriyle birlikte yeniden seçilebilir' : 'Yeni ilanda yeniden seçilebilir',
      ...(visibilityChanges ? [`Yayındaki ${c.publishedCount} ilan yeniden sitede görünür`] : []),
    ],
    warning: !isRoot && !c.parentActive ? 'Ana kategorisi pasif, o aktifleşene kadar seçilemez.' : undefined,
    confirm: 'Aktifleştir',
    done: `${c.name} aktifleştirildi`,
  }
}

/** Alan pasife alma / aktifleştirme onayı (karar #33). */
export function fieldStatusCopy(field: AdminCategoryField): ConfirmCopy {
  return field.isActive
    ? {
        title: 'Alanı pasife al',
        subject: field.label,
        effects: ['Yeni ilanda sorulmaz', 'Eski ilanlardaki değerler korunur'],
        confirm: 'Pasife al',
        done: `${field.label} pasife alındı`,
        destructive: true,
      }
    : {
        title: 'Alanı aktifleştir',
        subject: field.label,
        effects: ['Yeni ilanda yeniden sorulur'],
        confirm: 'Aktifleştir',
        done: `${field.label} aktifleştirildi`,
      }
}
