export interface FrozenState {
  email: string
  password: string
  /** Silme talebi var: "Vazgeç, hesabımı aç" */
  deletion: boolean
  /** Sunucunun mesajı (silme talebinde son günü içerir) */
  message: string
}

/** Ekranın başlığı; giriş sayfasında sayfanın başlığı olur */
export const frozenTitle = (state: FrozenState) => (state.deletion ? 'Hesabınız kapanmak üzere' : 'Tekrar hoş geldiniz')
