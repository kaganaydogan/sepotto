import type { Address } from '@sepotto/shared'

/* Adres kutusunun türleri ve tek satır adres biçimi (bileşen dosyasından ayrı: hızlı yenileme yalnız bileşen dosyasında çalışır) */

export interface Billing {
  same: boolean
  addressId: string | null
}
export interface Corporate {
  on: boolean
  companyName: string
  taxNumber: string
  taxOffice: string
}
export const NO_CORPORATE: Corporate = { on: false, companyName: '', taxNumber: '', taxOffice: '' }

export const addressLine = (a: Pick<Address, 'neighborhood' | 'line' | 'district' | 'city'>) =>
  `${a.neighborhood} ${a.line}, ${a.district} / ${a.city}`
