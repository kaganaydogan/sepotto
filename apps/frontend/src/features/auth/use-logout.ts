import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'

/**
 * Çıkıştan hemen önce yayınlanan olay: oturum kapanmadan gönderilmesi gereken bekleyen yazmalar (ör. Favorilerim'deki geri
 * alınabilir silme) isteklerini `detail.wait`'e ekler; çıkış onları bekler. Oturum kapandıktan sonra giden istek 401 alırdı.
 */
export const BEFORE_LOGOUT = 'sepotto:oturum-kapanacak'
export type BeforeLogoutDetail = { wait: Promise<unknown>[] }

/**
 * Çıkış Yap: sunucudaki oturumu kapatır ve giriş ekranını SAYFAYI YENİLEYEREK açar.
 *
 * Neden yenileme? (1) Önceki kullanıcının tarayıcı belleğindeki bütün verisi (ilanlar, mesajlar...)
 * kesin olarak silinir; ortak bilgisayar kullanılıyor olabilir. (2) Uygulama içi yönlendirme,
 * korumalı sayfanın "girişten sonra buraya dön" yönlendirmesiyle yarışıp bir sonraki kullanıcıyı
 * öncekinin sayfasına götürebiliyordu.
 */
export function useLogout() {
  return useMutation({
    mutationFn: async () => {
      const detail: BeforeLogoutDetail = { wait: [] }
      window.dispatchEvent(new CustomEvent(BEFORE_LOGOUT, { detail }))
      await Promise.allSettled(detail.wait)
      return api('/auth/logout', { method: 'POST' })
    },
    onSuccess: () => window.location.replace('/giris'),
    // Sunucu oturumu kapatamadıysa "çıktınız" denmez; oturum sunucuda açık kalırdı
    onError: () => toast.error('Çıkış yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.'),
  })
}
