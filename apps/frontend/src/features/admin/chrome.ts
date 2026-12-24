import { createContext, useContext } from 'react'
import type { Permission } from '@sepotto/shared'

/**
 * Yönetim iskeletinin üst çubuğundaki konum yolu yeri (karar #78). Sayfa kendi konumunu `<Breadcrumb>` ile verir;
 * bileşen onu buraya taşır (her hedefin tek yeri olsun, sayfanın içinde tekrar etmesin). İskeletin dışında (ör. test) boştur.
 */
export const CrumbSlotContext = createContext<HTMLElement | null>(null)
export const useCrumbSlot = () => useContext(CrumbSlotContext)

/** "Menüsünü gör": yan menü bu kişinin yetkilerine göre çizilir. Yalnız görüntü; oturum ve yetkiler değişmez. */
export interface MenuOwner {
  name: string
  permissions: readonly Permission[]
}
export const ShowMenuContext = createContext<(owner: MenuOwner) => void>(() => {})
export const useShowMenu = () => useContext(ShowMenuContext)
