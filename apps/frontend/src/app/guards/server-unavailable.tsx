import { RefreshCwIcon, ServerOffIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Oturum bilgisi alınamadı çünkü sunucuya ulaşılamadı (ör. backend kapalı). Bu "oturum yok" demek DEĞİL:
 * kullanıcı giriş ekranına atılmaz, sunucu dönünce kaldığı sayfada devam eder.
 */
export function ServerUnavailable({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <div className="mx-auto grid min-h-[60svh] max-w-md place-items-center px-4 py-10 text-center" role="alert">
      <div className="space-y-4">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
          <ServerOffIcon className="size-6" aria-hidden />
        </span>
        <h1 className="text-xl font-semibold">Sunucuya bağlanılamadı</h1>
        <p className="text-muted-foreground">
          Sunucu şu an yanıt vermiyor. Biraz sonra tekrar deneyin; oturumunuz kapanmadı, kaldığınız yerden devam edersiniz.
        </p>
        <Button onClick={onRetry} disabled={retrying}>
          <RefreshCwIcon className={retrying ? 'animate-spin' : undefined} aria-hidden />
          {retrying ? 'Deneniyor…' : 'Tekrar dene'}
        </Button>
      </div>
    </div>
  )
}
