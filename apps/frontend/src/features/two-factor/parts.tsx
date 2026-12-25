import { DownloadIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLogout } from '@/features/auth/use-logout'
import { useCopy } from './use-copy'
import './two-factor.css'

export function LogoutLine() {
  const logout = useLogout()
  return (
    <button
      type="button"
      className="font-medium text-foreground underline-offset-4 hover:underline"
      disabled={logout.isPending}
      onClick={() => logout.mutate()}
    >
      Çıkış yap
    </button>
  )
}

/** Yedek kodlar: yalnız üretildikleri anda bu listede görünür. Dosya tarayıcıda hazırlanır, hiçbir yere gönderilmez. */
export function BackupCodeList({ codes, email }: { codes: string[]; email: string }) {
  const { copied, copy, Icon } = useCopy(codes.join('\n'))
  const download = () => {
    const text = ['Sepotto yedek kodları', email, 'Her kod bir kez kullanılır.', '', ...codes, ''].join('\r\n')
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'sepotto-yedek-kodlar.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <div className="grid gap-4">
      <ul className="tf-codes" aria-label="Yedek kodlar">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" size="lg" className="h-10 rounded-full" onClick={download}>
          <DownloadIcon aria-hidden /> İndir
        </Button>
        <Button type="button" variant="outline" size="lg" className="h-10 rounded-full" onClick={() => void copy()}>
          <Icon aria-hidden /> {copied ? 'Kopyalandı' : 'Kopyala'}
        </Button>
      </div>
    </div>
  )
}
