import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'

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
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSuccess: () => window.location.replace('/giris'),
    // Sunucu oturumu kapatamadıysa "çıktınız" denmez; oturum sunucuda açık kalırdı
    onError: () => toast.error('Çıkış yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.'),
  })
}
