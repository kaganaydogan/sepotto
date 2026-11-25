import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { FormNotice } from '@/components/form-notice'

/** Sunucu da aynı hesaba 60 saniyede bir e-posta gönderir (email-verification.service.ts) */
const COOLDOWN_SECONDS = 60

/**
 * "Doğrulama e-postasını yeniden gönder" (karar #62). Sunucu hesap olsa da olmasa da aynı yanıtı verir; ekran da hep
 * aynı mesajı gösterir. `justSent`: kayıttan hemen sonra e-posta zaten gitti, geri sayımla başlar.
 */
export function ResendVerification({ email, justSent = false }: { email: string; justSent?: boolean }) {
  const [seconds, setSeconds] = useState(justSent ? COOLDOWN_SECONDS : 0)
  const resend = useMutation({
    mutationFn: () => api('/auth/verification/resend', { method: 'POST', body: { email } }),
    onSuccess: () => setSeconds(COOLDOWN_SECONDS),
  })

  useEffect(() => {
    if (seconds <= 0) return
    const timer = setTimeout(() => setSeconds((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [seconds])

  return (
    <div className="space-y-3">
      {resend.isError && <FormNotice notice={{ tone: 'error', message: resend.error.message }} />}
      {resend.isSuccess && (
        <FormNotice
          notice={{ tone: 'success', message: 'İstek alındı. Adres doğrulama bekliyorsa yeni bağlantı birazdan gelir.' }}
        />
      )}
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="h-10 w-full"
        disabled={seconds > 0 || resend.isPending}
        onClick={() => resend.mutate()}
      >
        {seconds > 0 ? `Yeniden gönder (${seconds} sn)` : resend.isPending ? 'Gönderiliyor…' : 'Doğrulama e-postasını yeniden gönder'}
      </Button>
    </div>
  )
}
