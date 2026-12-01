import { createContext, useContext } from 'react'

/**
 * Yönetim iskeletinin üst çubuğundaki konum yolu yeri (karar #78). Sayfa kendi konumunu `<Breadcrumb>` ile verir;
 * bileşen onu buraya taşır (her hedefin tek yeri olsun, sayfanın içinde tekrar etmesin). İskeletin dışında (ör. test) boştur.
 */
export const CrumbSlotContext = createContext<HTMLElement | null>(null)
export const useCrumbSlot = () => useContext(CrumbSlotContext)
