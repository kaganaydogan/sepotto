import { CircleCheckIcon, EyeOffIcon } from 'lucide-react'
import type { AdminCategoryField } from '@sepotto/shared'
import type { ConfirmCopy } from './dialogs'

/** Pasife alma / aktifleştirme onayı için kategori bilgisi. */
export interface StatusTarget {
  id: string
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

const count = (n: number, word: string) => `${n} ${word}`

/** Karar #32 ve #69'un ekrandaki karşılığı: işlemin etkileri madde madde. */
export function categoryStatusCopy(c: StatusTarget): ConfirmCopy {
  const isRoot = c.parentId === null
  if (c.isActive) {
    const effects = ['Kayıt silinmez; yönetimde "Pasif" olarak görünmeye devam eder.']
    effects.push(isRoot ? 'Yeni ilan verirken bu ana kategori seçilemez.' : 'Yeni ilan verirken bu kategori seçilemez.')
    if (isRoot && c.childCount > 0) {
      effects.push(
        `Altındaki ${count(c.childCount, 'alt kategori')} de seçilemez. Kendi durumları korunur; ana kategori aktifleşince geri gelir.`,
      )
    }
    // Ana kategorisi zaten pasifse ilanlar şu an da kapalıdır: "kapanır" demek yanıltır
    if (c.publishedCount > 0 && (isRoot || c.parentActive)) {
      effects.push(
        `Yayındaki ${count(c.publishedCount, 'ilan')} herkese kapanır: aramada, ana sayfada ve ilan sayfasında görünmez. İlanlar silinmez, durumları değişmez; kategori aktifleşince kendiliğinden geri gelir.`,
      )
    } else if (c.listingCount > 0) {
      effects.push(`Bu kategorideki ${count(c.listingCount, 'ilan')} silinmez, durumları değişmez.`)
    }
    effects.push(
      c.listingCount > 0
        ? 'Onay bekleyen ilan varsa onaylanamaz: moderatör reddeder, sahibi yeni kategori seçip yeniden gönderir.'
        : 'Bu kategoride ilan yok.',
    )
    effects.push('İstediğiniz zaman yeniden aktifleştirebilirsiniz.')
    return {
      title: isRoot ? 'Ana kategoriyi pasife al' : 'Kategoriyi pasife al',
      subject: c.name,
      effects,
      confirm: 'Pasife al',
      confirming: 'Pasife alınıyor…',
      destructive: true,
      icon: EyeOffIcon,
    }
  }
  return {
    title: 'Kategoriyi aktifleştir',
    subject: c.name,
    effects: [
      isRoot ? 'Ana kategori ve aktif alt kategorileri yeniden seçilebilir.' : 'Yeni ilan verirken yeniden seçilebilir.',
      ...(c.publishedCount > 0 && (isRoot || c.parentActive)
        ? [`Yayındaki ${count(c.publishedCount, 'ilan')} yeniden herkese görünür.`]
        : []),
    ],
    warning:
      !isRoot && !c.parentActive
        ? 'Ana kategorisi pasif: ana kategori aktifleşene kadar yeni ilanlarda yine seçilemez.'
        : undefined,
    confirm: 'Aktifleştir',
    confirming: 'Aktifleştiriliyor…',
    icon: CircleCheckIcon,
  }
}

/** Alan pasife alma / aktifleştirme onayı (karar #33). */
export function fieldStatusCopy(field: AdminCategoryField): ConfirmCopy {
  if (field.isActive) {
    return {
      title: 'Alanı pasife al',
      subject: field.label,
      effects: [
        'Yeni ilan verirken bu alan sorulmaz.',
        'Eski ilanlarda girilmiş değerler silinmez, korunur.',
        'İstediğiniz zaman yeniden aktifleştirebilirsiniz.',
      ],
      confirm: 'Pasife al',
      confirming: 'Pasife alınıyor…',
      destructive: true,
      icon: EyeOffIcon,
    }
  }
  return {
    title: 'Alanı aktifleştir',
    subject: field.label,
    effects: ['Yeni ilan verirken bu alan yeniden sorulur.'],
    confirm: 'Aktifleştir',
    confirming: 'Aktifleştiriliyor…',
    icon: CircleCheckIcon,
  }
}
